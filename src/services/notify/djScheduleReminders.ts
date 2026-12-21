import { aiAvailableNow, aiOnlineEpoch, sameAiConnection } from '../net/aiAvailability';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { HolySicNotifyNative } from '../../../modules/holysic-notify';
import { scheduleReadyAlert, scheduleReminderEntries, type MusicSchedule } from '../ai-dj/musicSchedule';
import { AI_SETTINGS_STORAGE_KEY } from '../ai/settings/settingsRepository';

let cached: HolySicNotifyNative | null | undefined;
function getModule(): HolySicNotifyNative | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const { Platform } = require('react-native') as typeof import('react-native');
    if (Platform.OS === 'ios') {
      cached = (require('../../../modules/holysic-notify') as typeof import('../../../modules/holysic-notify')).HolySicNotifyModule;
    }
  } catch {
    // Web, plain Node fixtures and native builds without this Expo module have no iOS alerts.
  }
  return cached;
}

export const djRemindersSupported = () => !!getModule()?.syncDjReminders;
export function djReadyAlertsSupported() {
  const module = getModule();
  return !!(module?.syncDjReadyAlerts && module.beginDjWork && module.isDjWorkActive && module.endDjWork);
}

export async function enableDjReminderAccess() {
  const module = getModule();
  if (!module || !aiAvailableNow()) return false;
  const epoch = aiOnlineEpoch();
  const settings = await module.getPermission();
  if (!sameAiConnection(epoch)) return false;
  const updated = settings.status === 'notDetermined' ? await module.requestPermission() : settings;
  return updated.status === 'granted' || updated.status === 'provisional';
}

export function openDjReminderSettings() {
  getModule()?.openSettings();
}

export async function beginDjWork() {
  if (!aiAvailableNow() || !djReadyAlertsSupported()) return false;
  return await getModule()?.beginDjWork?.().catch(()=>false) ?? false;
}

export async function isDjWorkActive() {
  return await getModule()?.isDjWorkActive?.().catch(()=>false) ?? false;
}

export async function endDjWork() {
  await getModule()?.endDjWork?.().catch(()=>undefined);
}

export function subscribeDjReadyTap(onTap: (id:string) => void) {
  const module = getModule();
  if (!djReadyAlertsSupported() || !module?.consumeDjReadyTap) return () => {};
  let active = true;
  const consume = async () => {
    const epoch = aiOnlineEpoch();
    const available = aiAvailableNow();
    const tap = await module.consumeDjReadyTap?.().catch(()=>null);
    if (active && available && sameAiConnection(epoch) && tap && Date.now()/1000 - tap.at < 60) onTap(tap.id);
  };
  const sub = module.addListener('onDjReadyTap',()=>void consume());
  void consume();
  return () => { active = false; sub.remove(); };
}

async function alertsAllowed() {
  try {
    const raw = await AsyncStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    const settings = raw === null ? null : JSON.parse(raw);
    return settings?.version === 1 && settings.masterEnabled === true &&
      Array.isArray(settings.enabledFeatureIds) && settings.enabledFeatureIds.includes('ai-dj');
  } catch { return false; }
}

/** Synchronizes OS state under the exclusive schedule lock; old receipts are never sent again. */
export async function syncDjNotifications(rows: readonly MusicSchedule[], ready: readonly MusicSchedule[],
  previous: readonly MusicSchedule[]) {
  if (!djRemindersSupported() && !djReadyAlertsSupported()) return true;
  try {
    const epoch = aiOnlineEpoch();
    const allowed = !!rows.length && aiAvailableNow() && await alertsAllowed() && sameAiConnection(epoch);
    const now = Date.now();
    const old = new Set(previous.flatMap(row=>scheduleReadyAlert(row,now)?.id ?? []));
    const entries = allowed ? scheduleReminderEntries(rows,now) : [];
    const reminders = await getModule()?.syncDjReminders?.(entries) ?? true;
    const alerts = allowed && ready.length && await alertsAllowed() && sameAiConnection(epoch)
      ? ready.flatMap(row=>scheduleReadyAlert(row) ?? []) : [];
    const result = await getModule()?.syncDjReadyAlerts?.(alerts.map(alert=>alert.id),
      alerts.filter(alert=>!old.has(alert.id))) ?? true;
    return result && reminders;
  } catch {
    return false;
  }
}
