import { Platform } from 'react-native';

export function isKeyboardTarget(item: Element | null) {
  return !!item && typeof CSS !== 'undefined' && CSS.supports?.('selector(:focus-visible)') &&
    item.matches(':focus-visible') && !item.matches(':active');
}

// The floating dock or a modal header overlays the list. Tab considers rows behind it
// visible, so reveal only a keyboard target and only inside this list.
function reveal(id: string, headerId?: string) {
  if (Platform.OS !== 'web') return;
  const item = document.activeElement;
  const list = item?.closest<HTMLElement>(`[data-testid="${id}"]`);
  if (!item || !list || item === list || !isKeyboardTarget(item)) return;
  const header = headerId ? document.getElementById(headerId) : null;
  const dock = headerId ? null : document.querySelector('[data-testid="app-bottom-dock"]');
  const bounds = list.getBoundingClientRect();
  const top = Math.max(bounds.top, header?.getBoundingClientRect().bottom ?? 0) + 2;
  const bottom = Math.min(bounds.bottom, dock?.getBoundingClientRect().top ?? innerHeight) - 2;
  const row = item.getBoundingClientRect();
  if (bottom <= top || (row.top >= top && row.bottom <= bottom)) return;
  // If a large-text row cannot fit, favour its title but keep the checkbox in reach.
  const y = row.height > bottom - top
    ? Math.min(top, bottom - row.height / 2 - Math.min(10, (bottom - top) / 2))
    : row.top < top ? top : bottom - row.height;
  list.scrollTop += row.top - y;
}

export function browseFocus(id: string, headerId?: string) {
  const show = () => reveal(id, headerId);
  return Platform.OS === 'web' ? { onFocus: show, onLayout: show } : {};
}
