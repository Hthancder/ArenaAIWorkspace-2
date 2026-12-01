// Up / down / new on a chart — Apple's RSS feed only gives today's order, so the app remembers
// the order it saw last time (on the device) and compares. The comparison base only moves when
// the chart itself changes, so the arrows stay put all day instead of resetting on every open.
// Pure (the storage glue is in chartMovesStore.ts) so the tests can check it.

export type ChartMove = number | 'new';

export interface ChartSnap {
  /** when this order was first seen */
  at: number;
  ids: string[];
  /** the order before it (what the arrows compare with) */
  base: string[] | null;
  /** last opened (for pruning) */
  seen?: number;
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** places moved for each id: + up, − down, 0 same, 'new' not in the base */
export function movesBetween(base: string[], ids: string[]): Map<string, ChartMove> {
  const at = new Map(base.map((id, i) => [id, i]));
  const out = new Map<string, ChartMove>();
  ids.forEach((id, i) => {
    const j = at.get(id);
    out.set(id, j === undefined ? 'new' : j - i);
  });
  return out;
}

/** Today's list against what was saved → the arrows to show and the snapshot to save. */
export function nextSnap(
  prev: ChartSnap | null | undefined,
  ids: string[],
  now = Date.now()
): { snap: ChartSnap; moves: Map<string, ChartMove> | null } {
  if (!ids.length) return { snap: prev || { at: now, ids, base: null }, moves: null };
  if (!prev || !Array.isArray(prev.ids) || !prev.ids.length)
    return { snap: { at: now, ids, base: null }, moves: null };
  if (same(prev.ids, ids)) {
    const base = Array.isArray(prev.base) && prev.base.length ? prev.base : null;
    return { snap: prev, moves: base ? movesBetween(base, ids) : null };
  }
  return { snap: { at: now, ids, base: prev.ids }, moves: movesBetween(prev.ids, ids) };
}

/** keep the store small: the most recently seen charts only */
export function pruneSnaps(all: Record<string, ChartSnap>, keep = 40): Record<string, ChartSnap> {
  const keys = Object.keys(all).sort(
    (a, b) => (all[b]?.seen || all[b]?.at || 0) - (all[a]?.seen || all[a]?.at || 0)
  );
  const out: Record<string, ChartSnap> = {};
  for (const k of keys.slice(0, keep)) out[k] = all[k];
  return out;
}
