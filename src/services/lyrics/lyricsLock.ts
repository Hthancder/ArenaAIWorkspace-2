/** Serialize local mutations; web tabs must also coordinate or fail closed. */
const tails = new Map<string, Promise<unknown>>();
export function lyricsLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  const prev = tails.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      if (typeof navigator === 'undefined' || !navigator.locks?.request) throw Error('lyrics_locked');
      return navigator.locks.request(key, run);
    }
    return run();
  });
  tails.set(key, next);
  void next.finally(() => { if (tails.get(key) === next) tails.delete(key); }).catch(() => {});
  return next;
}
