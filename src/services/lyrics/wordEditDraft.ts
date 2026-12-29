export type WordEditDraft = { i: number; value: string };

export function discardWordEditDraft(ref: { current: WordEditDraft | null }) {
  ref.current = null;
}
