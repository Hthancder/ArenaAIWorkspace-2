// Only a new listening queue ends the opt-in DJ session. Reordering and
// manually adding songs within the same queue must not be mistaken for a switch.
const observers = new Set<() => void>();
export function onQueueReplacement(stop: () => void) {
  observers.add(stop);
  return () => { observers.delete(stop); };
}
export function notifyQueueReplacement() {
  observers.forEach(stop => stop());
}
