// The one durable store the whole app saves through (see durable.ts). Kept tiny so any service
// can import it without pulling in the rest of the storage code.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import { createDurable, DurableEvent } from './durable';

/** notable storage events this session (restored from backup…), shown once by the app */
export const storageNotices: DurableEvent[] = [];

export const appDurable = createDurable(AsyncStorage, {
  onEvent: (e) => {
    storageNotices.push(e);
    if (__DEV__) console.warn('[storage]', e.type, e.key, 'error' in e ? e.error : '');
  },
});

// queued saves reach the disk before iOS suspends the app
try {
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') appDurable.flush().catch(() => undefined);
  });
} catch {
  // no AppState (tests)
}
