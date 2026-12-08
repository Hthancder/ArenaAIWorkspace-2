import AsyncStorage from '@react-native-async-storage/async-storage';

export interface LyricsDraftStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const MAX_DRAFT_CHARS = 500_000;
const keyFor = (trackId: string) => `@holysic/lyrics_draft_v1/${encodeURIComponent(trackId)}`;

/** Separate from saved lyrics: a draft survives playback/editor remounts without replacing the active lyrics. */
export function createLyricsDraftStore(storage: LyricsDraftStorage) {
  const writes = new Map<string, Promise<void>>();

  const queue = (key: string, write: () => Promise<void>) => {
    const previous = writes.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(write);
    writes.set(key, next);
    void next.finally(() => {
      if (writes.get(key) === next) writes.delete(key);
    }).catch(() => undefined);
    return next;
  };

  return {
    async load(trackId: string): Promise<string | null> {
      const key = keyFor(trackId);
      await writes.get(key)?.catch(() => undefined);
      try {
        const value = await storage.getItem(key);
        return value !== null && value.length <= MAX_DRAFT_CHARS ? value : null;
      } catch {
        return null;
      }
    },
    save(trackId: string, text: string): Promise<void> {
      if (text.length > MAX_DRAFT_CHARS) return Promise.resolve();
      return queue(keyFor(trackId), () => storage.setItem(keyFor(trackId), text));
    },
    clear(trackId: string): Promise<void> {
      return queue(keyFor(trackId), () => storage.removeItem(keyFor(trackId)));
    },
  };
}

const drafts = createLyricsDraftStore(AsyncStorage);
export const loadLyricsDraft = drafts.load;
export const saveLyricsDraft = drafts.save;
export const clearLyricsDraft = drafts.clear;
