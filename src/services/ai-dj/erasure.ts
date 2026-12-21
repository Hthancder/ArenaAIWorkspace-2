// An already-mounted chat must forget its in-memory snapshot when settings erases local AI data.
type Kind = 'notes' | 'sessions';
const version: Record<Kind, number> = { notes: 0, sessions: 0 };
const pending: Record<Kind, number> = { notes: 0, sessions: 0 };
const listeners = new Set<(part: Kind) => void>();
export const aiDjStorageVersion = (part: Kind) => version[part];
export const aiDjStorageCurrent = (part: Kind, expected: number) => pending[part] === 0 && version[part] === expected;
export function onAiDjErase(listener: (part: Kind) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export async function whileErasingAiDj(part: Kind, erase: () => Promise<void>): Promise<void> {
  ++version[part]; ++pending[part];
  try {
    for (const listener of listeners) listener(part);
    await erase();
  } finally { --pending[part]; }
}
