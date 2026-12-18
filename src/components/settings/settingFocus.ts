import type React from 'react';
import { useCheckedKeys } from '../ui/useCheckedKeys';
import { Platform, type Animated, type ScrollView } from 'react-native';

// No scroll subscription: sample only on navigation, not on every frame of the list.
export type SettingsPlace = { row: string; y: number; keyboard: boolean };
const webList = (scroll: ScrollView | null): HTMLElement | undefined =>
  Platform.OS === 'web' ? scroll?.getScrollableNode?.() : undefined;

export function savePlace(scroll: ScrollView | null, offset: Animated.Value, row: string): SettingsPlace {
  const list = webList(scroll);
  const place = { row, y: list?.scrollTop ?? 0, keyboard: !!list && isKeyFocus(document.activeElement) };
  if (Platform.OS !== 'web') offset.stopAnimation(y => { place.y = Math.max(0, y); });
  return place;
}

function isKeyFocus(item: Element | null): item is HTMLElement {
  return typeof CSS !== 'undefined' && !!CSS.supports?.('selector(:focus-visible)')
    && item instanceof HTMLElement && item.matches(':focus-visible');
}

// A floating MiniPlayer isn't part of ScrollView's layout. The browser
// considers rows underneath it visible, even when the entire button is hidden.
function expose(item: HTMLElement, list: HTMLElement) {
  const bounds = list.getBoundingClientRect();
  const dock = document.querySelector('[data-testid="app-bottom-dock"]');
  const top = bounds.top + (list.querySelector('[data-testid="settings-index"]') ? 46 : 3);
  const bottom = Math.min(bounds.bottom, dock?.getBoundingClientRect().top ?? innerHeight) - 3;
  const row = item.getBoundingClientRect();
  if (bottom <= top || (row.top >= top && row.bottom <= bottom)) return;
  const y = row.height > bottom - top ? (top + bottom - row.height) / 2
    : row.top < top ? top : bottom - row.height;
  list.scrollTop += row.top - y;
}

export function restorePlace(scroll: ScrollView | null, place: SettingsPlace) {
  scroll?.scrollTo({ y: place.y, animated: false });
  const list = webList(scroll);
  const row = list?.querySelector<HTMLElement>('[data-testid="' + place.row + '"]');
  if (!list || !row) return;
  if (place.keyboard) row.focus({ preventScroll: true });
  expose(row, list);
}

function reveal() {
  const item = document.activeElement;
  if (!isKeyFocus(item) || item.matches(':active')) return;
  const list = item.closest<HTMLElement>('[data-testid="settings-scroll"]');
  if (list && list !== item) expose(item, list);
}

// The shared checked-control handler activates radio choices on key-up,
// including hold and blur cancellation. Tabs and custom switches are separate.
export function useSettingsKeys() {
  const checked = useCheckedKeys();
  if (Platform.OS !== 'web') return {};
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    checked.onKeyDown?.(e);
    const item = e.target;
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ||
      !(item instanceof HTMLElement) || item !== document.activeElement ||
      !item.matches('div:is([role=tab],[role=radio],[role=switch]):not([aria-disabled=true])')) return;
    if (e.key === ' ' && !item.matches('[role=radio][aria-checked]')) {
      e.preventDefault();
      if (!e.repeat) item.click();
      return;
    }
    // Scoped to the current group only: never move a text caret, focus a
    // disabled choice, or turn an arrow press into a transport shortcut.
    const role = item.getAttribute('role');
    const group = item.closest(role === 'tab' ? '[role=tablist]' : '[role=radiogroup]');
    if (!group || role === 'switch' || !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
    const choices = Array.from(group.querySelectorAll<HTMLElement>('[role=' + role + ']:not([aria-disabled=true])'));
    const i = choices.indexOf(item);
    if (i < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? choices.length - 1
      : (i + (e.key === 'ArrowLeft' ? -1 : 1) + choices.length) % choices.length;
    if (next !== i) {
      choices[next].focus({ preventScroll: true });
      choices[next].click();
    }
  };
  return { ...checked, onFocus: reveal, onLayout: reveal, onKeyDown };
}
