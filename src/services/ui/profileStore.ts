import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { appDurable } from '../storage/store';
import { mergeProfile, PROFILE_KEY, readProfile, type Profile } from './listenerProfile';

let profile: Profile | undefined;
let pending: Promise<Profile> | undefined;
let writing = false;
const listeners = new Set<() => void>();
const snapshot = () => profile;
function publish(next: Profile) {
  profile = next;
  listeners.forEach(cb => cb());
  return next;
}

export function loadProfile() {
  return pending ??= AsyncStorage.getItem(PROFILE_KEY).then(raw => publish(readProfile(raw)))
    .finally(() => { pending = undefined; });
}
function changed(event: StorageEvent) {
  if (event.key === PROFILE_KEY || event.key === null) void loadProfile().catch(() => {});
}
function subscribe(cb: () => void) {
  if (!listeners.size) {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener?.('storage', changed);
    void loadProfile().catch(() => {});
  }
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
    if (!listeners.size && Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener?.('storage', changed);
  };
}
export const useProfile = () => useSyncExternalStore(subscribe, snapshot, snapshot);

// Never include this record in an appearance change or a Signature file.
// Persist the photo + signature + opt-in together, then confirm the exact bytes.
export async function saveProfile(base: Profile, draft: Profile) {
  if (writing) throw Error('Profile save in progress');
  writing = true;
  const commit = async () => {
    const latest = readProfile(await AsyncStorage.getItem(PROFILE_KEY));
    const result = mergeProfile(base, latest, draft);
    if (!result.next) {
      publish(latest);
      return result;
    }
    const wrote = await appDurable.writeChecked(PROFILE_KEY, result.next);
    if (!wrote || await AsyncStorage.getItem(PROFILE_KEY) !== JSON.stringify(result.next)) {
      throw Error('Profile was not saved');
    }
    publish(result.next);
    return result;
  };
  try {
    return Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.locks?.request
      ? await navigator.locks.request(PROFILE_KEY, commit) : await commit();
  } finally { writing = false; }
}
