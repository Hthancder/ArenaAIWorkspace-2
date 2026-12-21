export type Selection<T extends string> = T | readonly T[];

export function selected(filter: Selection<string>, id: string): boolean {
  return typeof filter === 'string' ? filter === id : filter.includes(id);
}

export function toggleSource<T extends string>(sources: readonly T[], id: T): T[] {
  return sources.includes(id) ? sources.filter(item => item !== id) : [...sources, id];
}
