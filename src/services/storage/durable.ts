// Durable key/value layer for HolySic's saved data (settings, likes, playlists, history…).
//
// Plain AsyncStorage has four ways to lose a user's library that this layer closes:
//
//  1. Corrupt value → the reader falls back to "empty" and the next save overwrites the only
//     copy. Here a value that fails to parse (or has the wrong shape) is first quarantined under
//     `<key>::corrupt`, then the last known-good backup `<key>::bak` is restored.
//  2. Saves racing each other (two quick likes, a save while the previous one is still being
//     written) → out-of-order writes. Here writes are serialised per key and coalesced: only the
//     newest value is written next, and nothing is ever written out of order.
//  3. Saving before the saved data was read (slow storage after an update, an action in the
//     first seconds) → a near-empty list overwrites the real one. Keys can be *gated*: writes
//     are held until the owner has loaded and merged, then opens the gate.
//  4. No way back after a bad update. Backups are refreshed at most once a day from values that
//     were just read and validated, and forced right before migrations run.
//
// The backend is injected (AsyncStorage in the app, a Map in tests), so this file has no
// React Native imports.

export interface KV {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export type DurableEvent =
  | { type: 'restored'; key: string }
  | { type: 'quarantined'; key: string }
  | { type: 'write-failed'; key: string; error: string }
  | { type: 'read-failed'; key: string; error: string };

export type ReadSource = 'stored' | 'empty' | 'backup' | 'fallback' | 'unreadable';

export interface ReadResult<T> {
  value: T;
  source: ReadSource;
}

export interface ReadOptions<T> {
  fallback: T;
  /** shape check; a value that fails it is treated like a corrupt one */
  validate?: (v: unknown) => boolean;
  /** Read only the current key: no quarantine, backup, or recovery side effects. */
  primaryOnly?: boolean;
  /** keep a rolling known-good copy of this key */
  backup?: boolean;
  /** Generation-specific recovery. The caller keeps its owner lock through the backup. */
  backupKey?: string;
}

export const BAK = (key: string) => `${key}::bak`;
export const CORRUPT = (key: string) => `${key}::corrupt`;
export const BACKUP_INDEX_KEY = '@holysic/backup_index_v1';

const DAY = 24 * 60 * 60 * 1000;

export const isPlainObject = (v: unknown): v is Record<string, any> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

export function createDurable(
  kv: KV,
  opts: {
    now?: () => number;
    backupEveryMs?: number;
    retryDelayMs?: number;
    onEvent?: (e: DurableEvent) => void;
  } = {}
) {
  const now = opts.now ?? Date.now;
  const backupEvery = opts.backupEveryMs ?? DAY;
  const retryDelay = opts.retryDelayMs ?? 400;
  const emit = (e: DurableEvent) => {
    try {
      opts.onEvent?.(e);
    } catch {
      // a listener must never break storage
    }
  };

  /** newest not-yet-written value per key */
  const pending = new Map<string, string>();
  const running = new Map<string, Promise<boolean>>();
  const gated = new Set<string>();
  /** keys whose stored value could not be read this session: never overwrite them */
  const unreadable = new Set<string>();
  let backupIndex: Record<string, number> | null = null;

  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  async function pump(key: string): Promise<boolean> {
    let successful = true;
    while (pending.has(key)) {
      const value = pending.get(key) as string;
      pending.delete(key);
      try {
        await kv.setItem(key, value);
      } catch {
        await sleep(retryDelay);
        // A newer value wins; its successful write satisfies all coalesced callers.
        if (pending.has(key)) continue;
        try {
          await kv.setItem(key, value);
        } catch (error: any) {
          if (pending.has(key)) continue;
          successful = false;
          emit({ type: 'write-failed', key, error: String(error?.message || error) });
        }
      }
    }
    return successful;
  }

  function kick(key: string): Promise<boolean> {
    const current = running.get(key);
    if (current) return current;
    const operation = pump(key).then((successful) => {
      running.delete(key);
      // A write may arrive after the pump's last loop check but before this continuation.
      return pending.has(key) ? kick(key) : successful;
    }, () => {
      running.delete(key);
      return false;
    });
    running.set(key, operation);
    return operation;
  }

  function writeRaw(key: string, raw: string): Promise<void> {
    if (unreadable.has(key) || gated.has(key)) return Promise.resolve();
    pending.set(key, raw);
    return kick(key).then(() => undefined);
  }

  async function loadBackupIndex(): Promise<Record<string, number>> {
    if (backupIndex) return backupIndex;
    try {
      const raw = await kv.getItem(BACKUP_INDEX_KEY);
      const j = raw ? JSON.parse(raw) : {};
      backupIndex = isPlainObject(j) ? (j as Record<string, number>) : {};
    } catch {
      backupIndex = {};
    }
    return backupIndex;
  }

  async function backupRaw(key: string, raw: string, force: boolean, slot=BAK(key)) {
    const idx = await loadBackupIndex();
    if (!force && idx[key] && now() - idx[key] < backupEvery) return;
    try {
      await kv.setItem(slot, raw);
      idx[key] = now();
      await kv.setItem(BACKUP_INDEX_KEY, JSON.stringify(idx));
    } catch {
      // a missing backup is not worth failing a read for
    }
  }

  function parse(raw: string, validate?: (v: unknown) => boolean): { ok: boolean; value?: any } {
    try {
      const v = JSON.parse(raw);
      if (validate && !validate(v)) return { ok: false };
      return { ok: true, value: v };
    } catch {
      return { ok: false };
    }
  }

  async function fromBackup<T>(key: string, o: ReadOptions<T>): Promise<T | undefined> {
    let rawB: string | null = null;
    try {
      rawB = await kv.getItem(o.backupKey ?? BAK(key));
    } catch {
      return undefined;
    }
    if (rawB == null) return undefined;
    const b = parse(rawB, o.validate);
    if (!b.ok) return undefined;
    try {
      await kv.setItem(key, rawB);
    } catch {
      // still use it for this session
    }
    emit({ type: 'restored', key });
    return b.value as T;
  }

  return {
    async read<T>(key: string, o: ReadOptions<T>): Promise<ReadResult<T>> {
      let raw: string | null;
      try {
        raw = await kv.getItem(key);
      } catch (e: any) {
        // storage itself failed: protect whatever is on disk from this session's saves
        unreadable.add(key);
        emit({ type: 'read-failed', key, error: String(e?.message || e) });
        return { value: o.fallback, source: 'unreadable' };
      }
      if (raw == null) {
        // the key vanished but a backup survived (e.g. a half-finished write): bring it back
        if (o.backup && !o.primaryOnly) {
          const b = await fromBackup(key, o);
          if (b !== undefined) return { value: b, source: 'backup' };
        }
        return { value: o.fallback, source: 'empty' };
      }
      const p = parse(raw, o.validate);
      if (p.ok) {
        if (o.backup && !o.primaryOnly) {
          if (o.backupKey) await backupRaw(key, raw, false, o.backupKey);
          else void backupRaw(key, raw, false);
        }
        return { value: p.value as T, source: 'stored' };
      }
      if (o.primaryOnly) return { value: o.fallback, source: 'fallback' };
      // corrupt: keep the bytes for a later rescue, then try the last good copy
      try {
        await kv.setItem(CORRUPT(key), raw);
      } catch {
        // ignore
      }
      emit({ type: 'quarantined', key });
      const b = await fromBackup(key, o);
      if (b !== undefined) return { value: b, source: 'backup' };
      return { value: o.fallback, source: 'fallback' };
    },

    /** serialised, coalesced save; resolves once this (or a newer) value is on disk */
    write(key: string, value: unknown): Promise<void> {
      let raw: string;
      try {
        raw = JSON.stringify(value);
      } catch (e: any) {
        emit({ type: 'write-failed', key, error: String(e?.message || e) });
        return Promise.resolve();
      }
      if (raw === undefined) return Promise.resolve();
      return writeRaw(key, raw);
    },

    /** Save and report whether storage actually accepted the final coalesced value. */
    writeChecked(key: string, value: unknown): Promise<boolean> {
      if (unreadable.has(key) || gated.has(key)) return Promise.resolve(false);
      let raw: string;
      try {
        raw = JSON.stringify(value) as string;
      } catch (error: any) {
        emit({ type: 'write-failed', key, error: String(error?.message || error) });
        return Promise.resolve(false);
      }
      if (raw === undefined) return Promise.resolve(false);
      pending.set(key, raw);
      return kick(key);
    },

    /**
     * Save even through a gate (migrations and repairs run before the owner loads), still in
     * order with every other save of the key. Resolves once it is on disk.
     */
    writeNow(key: string, value: unknown): Promise<void> {
      if (unreadable.has(key)) return Promise.resolve();
      let raw: string;
      try {
        raw = JSON.stringify(value);
      } catch (e: any) {
        emit({ type: 'write-failed', key, error: String(e?.message || e) });
        return Promise.resolve();
      }
      if (raw === undefined) return Promise.resolve();
      pending.set(key, raw);
      return kick(key).then(() => undefined);
    },

    async remove(key: string) {
      pending.delete(key);
      await running.get(key);
      try {
        await kv.removeItem(key);
      } catch {
        // ignore
      }
    },

    async removeChecked(key: string): Promise<boolean> {
      pending.delete(key);
      await running.get(key);
      try {
        await kv.removeItem(key);
        return true;
      } catch {
        return false;
      }
    },

    /** hold saves to these keys until open() — used while the owner loads and merges */
    gate(keys: string[]) {
      keys.forEach((k) => gated.add(k));
    },
    /** let saves through again (anything held is dropped: the owner saves the merged result) */
    open(keys: string[]) {
      keys.forEach((k) => gated.delete(k));
    },
    isGated: (key: string) => gated.has(key),
    isUnreadable: (key: string) => unreadable.has(key),

    /** force a fresh known-good copy of each key that currently holds a valid value */
    async snapshot(keys: { key: string; backupKey?: string; validate?: (v: unknown) => boolean }[]) {
      for (const { key, validate, backupKey } of keys) {
        try {
          const raw = await kv.getItem(key);
          if (raw != null && parse(raw, validate).ok) await backupRaw(key, raw, true, backupKey);
        } catch {
          // ignore
        }
      }
    },

    /** wait for every queued save (call when the app goes to the background) */
    async flush() {
      while (running.size) await Promise.all([...running.values()]);
    },
  };
}

export type Durable = ReturnType<typeof createDurable>;
