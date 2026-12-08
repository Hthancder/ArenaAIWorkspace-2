// When did the finger really land? A touch carries its own timestamp; if the app was busy for a
// moment (a re-render, the garbage collector), the handler runs a little late — but the time it
// writes shouldn't move with it. This is how long ago the touch happened, in seconds.
//
// The touch clock and performance.now() share the same base on iOS / Android / the web; if they
// ever don't (an odd platform), the difference is nonsense (negative or huge) and it's ignored —
// the tap then simply uses "now", as before.

type TouchLike = { nativeEvent?: { timestamp?: number } } | null | undefined;

const MAX_AGE_MS = 600;

export function touchAgeSec(e: TouchLike): number {
  const ts = e?.nativeEvent?.timestamp;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return 0;
  const perf = (globalThis as { performance?: { now?: () => number } }).performance;
  if (!perf?.now) return 0;
  const age = perf.now() - ts;
  return age > 0 && age < MAX_AGE_MS ? age / 1000 : 0;
}
