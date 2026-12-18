import { useRef } from 'react';
import { Platform } from 'react-native';

// RN Web already activates buttons on Space and all Pressables on Enter.
// Radio/checkbox Space otherwise scrolls past the choice. Dispatch on release
// so a held key cannot reopen a picker after focus goes back to its trigger.
export function useCheckedKeys(scope: 'choices' | 'switches' = 'choices') {
  const selector = scope === 'switches'
    ? '[aria-checked][role=switch]:not([aria-disabled=true])'
    : '[aria-checked]:is([role=radio],[role=checkbox]):not([aria-disabled=true])';
  const pressed = useRef<HTMLElement | null>(null);
  const space = (e: React.KeyboardEvent<HTMLElement>) => {
    const held = pressed.current;
    pressed.current = null;
    if (e.key !== ' ' || e.defaultPrevented || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    const item = e.target;
    if (!(item instanceof HTMLElement) || item !== document.activeElement ||
      !item.matches(selector)) return;
    e.preventDefault();
    // Releasing on a different row must not choose it.
    if (e.type === 'keydown') {
      if (!e.repeat || held === item) pressed.current = item;
    } else if (held === item) item.click();
  };
  return Platform.OS === 'web'
    ? {onKeyDown: space, onKeyUp: space, onBlur: () => { pressed.current = null; }} : {};
}
