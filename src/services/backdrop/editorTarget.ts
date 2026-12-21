// Keep the editor and its underlying decoration mutually exclusive.
import { useSyncExternalStore } from 'react';

export type BackdropTarget =
  { scope: 'app' } | { scope: 'page'; key: string; title: string; cover?: string };

let target: BackdropTarget | null = null;
const subs = new Set<() => void>();
export function openBackdropEditor(t: BackdropTarget | null) {
  target = t;
  subs.forEach((f) => f());
}
const subscribe = (cb: () => void) => {
  subs.add(cb);
  return () => {
    subs.delete(cb);
  };
};
export const useBackdropEditorTarget = () =>
  useSyncExternalStore(
    subscribe,
    () => target,
    () => target
  );
