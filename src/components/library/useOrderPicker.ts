import { useLayoutEffect, useRef, useState } from 'react';
import { Platform, type View } from 'react-native';
import { isKeyboardTarget } from './browseFocus';
import { useCheckedKeys } from '../ui/useCheckedKeys';

// Inline choices, not a modal: leave Tab alone. A keyboard opening starts on
// the selected order. Changing order or cancelling returns to the same trigger.
export function useOrderPicker(selected: number, returnToTop: () => void) {
  const [open, show] = useState(false);
  const trigger = useRef<View>(null);
  const items = useRef<(View | null)[]>([]);
  const move = (index: number) => {
    const element = items.current[index] as unknown as HTMLElement | null;
    element?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || !open) return;
    const el = trigger.current as unknown as HTMLElement | null;
    if (isKeyboardTarget(el)) move(selected);
  }, [open, selected]);

  const close = () => {
    if (Platform.OS === 'web' && isKeyboardTarget(document.activeElement)) {
      (trigger.current as unknown as HTMLElement | null)?.focus({ preventScroll: true });
    }
    show(false);
    returnToTop();
  };
  const checkedKeys = useCheckedKeys();
  const keys = Platform.OS === 'web' && open ? {
    ...checkedKeys,
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
      checkedKeys.onKeyDown?.(event);
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      const i = items.current.indexOf(event.target as unknown as View);
      if (i < 0) return;
      const n = items.current.length;
      const next = event.key === 'ArrowDown' ? (i + 1) % n : event.key === 'ArrowUp' ? (i + n - 1) % n
        : event.key === 'Home' ? 0 : event.key === 'End' ? n - 1 : -1;
      if (next < 0) return;
      event.preventDefault();
      move(next);
    },
  } : {};
  return {
    open, close, keys,
    trigger: { ref: trigger, onPress: () => show(!open), accessibilityState: {expanded: open}, 'aria-expanded': open },
    item: (i: number) => Platform.OS === 'web' ? {ref: (el: View | null) => { items.current[i] = el; }} : {},
  };
}
