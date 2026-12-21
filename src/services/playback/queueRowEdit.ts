// A row edit always projects from the exact queue the listener saw. Two visits
// to the same recording are separate occurrences, even if the object is shared.

export type QueueRowChange<T> = {
  queue: T[];
  index: number;
  restore: () => T[] | undefined;
};

export function editRows<T>(rows: readonly T[], current: number, from: number, to?: number) {
  const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < rows.length;
  if (!valid(current) || !valid(from)) return;
  if (to === undefined ? current === from : !valid(to) || to === from) return;
  const queue = rows.slice();
  const [track] = queue.splice(from, 1);
  let index = current - Number(from < current);
  if (to !== undefined) {
    queue.splice(to, 0, track);
    index = from === current ? to : index + Number(to <= index);
  }
  return {queue, index};
}

// Keep the viewport stationary when removing/reordering; clamp when shortened.
// Only a deliberate grip move should bring the destination fully into view.
export function editOffset(offset: number, height: number, count: number, rowHeight: number,
  footer: number, follow?: number) {
  const end = count * rowHeight + footer - height;
  const anchor = follow == null ? offset :
    Math.min(follow * rowHeight, Math.max(offset, (follow + 1) * rowHeight - height));
  return Math.max(0, Math.min(end, anchor));
}
