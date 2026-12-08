// Open / close the "Sửa trang chủ" sheet from anywhere (Home's ⋯, a section's fold menu,
// Settings › Giao diện). It lives in the shared sheet slot, like the tag sheet.

import { useSyncExternalStore } from 'react';

let open = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export const HomeEditorStore = {
  open() {
    open = true;
    emit();
  },
  close() {
    open = false;
    emit();
  },
  subscribe(cb: () => void) {
    subs.add(cb);
    return () => {
      subs.delete(cb);
    };
  },
};

export const useHomeEditorOpen = () =>
  useSyncExternalStore(
    HomeEditorStore.subscribe,
    () => open,
    () => open
  );
