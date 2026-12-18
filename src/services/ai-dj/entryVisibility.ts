// A live entry requires a positive connection and the saved master switch, not a configured provider.
import {aiAvailableNow,onAiOffline,useAiOnline} from '../net/aiAvailability';
// This projection never migrates settings, opens a session, reads a secret, or grants consent.
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { aiSettingsRepository } from '../ai/appRuntime';
import { AI_SETTINGS_STORAGE_KEY } from '../ai/settings/settingsRepository';
import { appDurable } from '../storage/store';
import { onMixStorageEvent } from './mixStorageEvents';

let enabled = false, generation = 0, reads = 0;
const views = new Set<() => void>();
let dispose: undefined | (() => void);
const notify = (next: boolean) => {
  if (enabled === next) return;
  enabled = next;
  if (!next) ++generation;
  for (const view of views) view();
};
export async function readAiDjMasterEnabled() {
  try {
    const record = await appDurable.read<unknown>(AI_SETTINGS_STORAGE_KEY, { fallback: null, primaryOnly: true });
    return record.source === 'stored' && !!record.value && typeof record.value === 'object' &&
      'version' in record.value && record.value.version === 1 &&
      'masterEnabled' in record.value && record.value.masterEnabled === true;
  } catch { return false; }
}
async function refresh() {
  const own = ++reads, next = await readAiDjMasterEnabled();
  if (own === reads) notify(next);
}
const subscribe = (view: () => void) => {
  views.add(view);
  if (!dispose) {
    const disconnect=onAiOffline(()=>{++generation;});
    const local = aiSettingsRepository.subscribe(refresh);
    const storage = onMixStorageEvent(event => {
      if (event.key !== null && event.key !== AI_SETTINGS_STORAGE_KEY) return;
      // A quick OFF→ON must still retire the previous entrance and pending return.
      try { if (JSON.parse(event.newValue ?? 'null')?.masterEnabled !== true) notify(false); }
      catch { notify(false); }
      void refresh();
    });
    const active = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    dispose = () => { disconnect(); local(); storage(); active.remove(); };
    void refresh();
  }
  return () => {
    views.delete(view);
    if (!views.size && dispose) { dispose(); dispose=undefined; ++reads; notify(false); }
  };
};
const snapshot = () => enabled;
export const useAiMasterSwitch = () => useSyncExternalStore(subscribe, snapshot, () => false);
export function useAiDjEntries(){
  const master=useAiMasterSwitch(), online=useAiOnline();
  return master && online;
}
// Capture a ticket before delayed menu dismissal / leaving the chat for Settings.
export const aiDjEntryTicket = () => generation;
export async function withAiDjEntry(open: () => void, ticket = generation) {
  if (!enabled || !aiAvailableNow() || ticket !== generation) return;
  const current = await readAiDjMasterEnabled();
  if (!current) { notify(false); return; }
  if (enabled && aiAvailableNow() && ticket === generation) open();
}
