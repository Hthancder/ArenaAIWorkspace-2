// Saves the last-seen order of each chart on the device (see chartMoves.ts for the logic).

import { appDurable } from '../storage/store';
import { isPlainObject } from '../storage/durable';
import { ChartMove, ChartSnap, nextSnap, pruneSnaps } from './chartMoves';

const KEY = '@holysic/chart_snaps_v1';
let cache: Record<string, ChartSnap> | null = null;
let loading: Promise<Record<string, ChartSnap>> | null = null;

function load(): Promise<Record<string, ChartSnap>> {
  if (cache) return Promise.resolve(cache);
  loading ??= appDurable
    .read<Record<string, ChartSnap>>(KEY, { fallback: {}, validate: isPlainObject })
    .then((r) => (cache = r.value || {}))
    .catch(() => (cache = {}));
  return loading;
}

/** the arrows for this chart (null on the first look), and remember today's order */
export async function chartMovesFor(
  key: string,
  ids: string[]
): Promise<Map<string, ChartMove> | null> {
  const all = await load();
  const { snap, moves } = nextSnap(all[key], ids);
  if (ids.length) {
    cache = pruneSnaps({ ...all, [key]: { ...snap, seen: Date.now() } });
    appDurable.write(KEY, cache).catch(() => undefined);
  }
  return moves;
}

export const chartKey = (country: string, genre: number | null) => `${country}|${genre ?? 'all'}`;
