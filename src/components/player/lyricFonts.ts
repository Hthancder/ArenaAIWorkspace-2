import {useEffect, useState} from 'react';
import {Platform} from 'react-native';
import {Directory, File, Paths} from 'expo-file-system';
import * as Font from 'expo-font';
import {resolveFontFamily} from '../../constants/theme';
import type {AppFontStyle} from '../../constants/preferences';
import {validFamily, type LyricFamily} from '../../services/lyrics/lyricStyle';

const fontAlias = (id: string) => 'HolyLyrics' + id.slice(5,-4);
const localFile = (id: string) => new File(Paths.document, 'lyric-fonts', id);

// Store a blob on web rather than a transient picker URL or base64 in preferences.
async function webFont(key: string, data?: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('HolySicLyrics', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('fonts');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('fonts', data ? 'readwrite' : 'readonly');
      const store = tx.objectStore('fonts');
      const request = data ? store.put(data, key) : store.get(key);
      tx.oncomplete = () => {
        db.close();
        const blob = data || request.result;
        if (blob instanceof Blob) resolve(blob);
        else reject(new Error('missing_font'));
      };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
const loading = new Map<string,Promise<void>>();
async function load(id: string, blob?: Blob) {
  if (!validFamily(id) || !id.startsWith('file-')) throw new Error('invalid_font');
  const alias = fontAlias(id);
  if (Font.isLoaded(alias)) return;
  const uri = Platform.OS === 'web' ? URL.createObjectURL(blob || await webFont(id)) : localFile(id).uri;
  try { await Font.loadAsync(alias, {uri}); }
  finally { if (Platform.OS === 'web') URL.revokeObjectURL(uri); }
}
export function useLyricFont(family: LyricFamily, app: AppFontStyle) {
  const [loaded, setLoaded] = useState('');
  const [failed, setFailed] = useState('');
  useEffect(() => {
    if (!family.startsWith('file-')) return;
    let live = true;
    const task = loading.get(family) ?? load(family).finally(() => loading.delete(family));
    loading.set(family, task);
    task.then(() => { if (live) { setLoaded(family); setFailed(''); } },
      () => { if (live) setFailed(family); });
    return () => {live = false;};
  }, [family]);
  const custom = family.startsWith('file-');
  const fontFamily = custom && (loaded === family || Font.isLoaded(fontAlias(family)))
    ? fontAlias(family) : resolveFontFamily(family === 'app' || custom ? app : family as AppFontStyle);
  return {fontFamily, missing: failed === family};
}

export async function importLyricFont() {
  const picker = await import('expo-document-picker');
  const result = await picker.getDocumentAsync({type:Platform.OS === 'web' ? ['.ttf','.otf'] : '*/*', base64:false, multiple:false, copyToCacheDirectory:true});
  if (result.canceled) return;
  const item = result.assets[0];
  // The picker creates a blob URL of its own. Load from the File below.
  if (Platform.OS === 'web' && item.uri.startsWith('blob:')) URL.revokeObjectURL(item.uri);
  const suffix = item.name.toLowerCase().match(/\.(otf|ttf)$/)?.[1];
  const size = Platform.OS === 'web' ? item.file?.size : new File(item.uri).size;
  if (!suffix || !size || size > 12 * 1024 * 1024) throw new Error('invalid_font');
  const id = `file-${Date.now().toString(36)}${Math.random().toString(36).slice(2,9)}.${suffix}` as LyricFamily;
  if (Platform.OS === 'web') {
    if (!item.file) throw new Error('missing_font');
    await load(id, item.file);
    await webFont(id, item.file);
  } else {
    const folder = new Directory(Paths.document, 'lyric-fonts');
    folder.create({idempotent:true, intermediates:true});
    const dest = localFile(id);
    new File(item.uri).copy(dest);
    try { await load(id); }
    catch (error) { if (dest.exists) dest.delete(); throw error; }
  }
  return {id, name:item.name.replace(/\.(otf|ttf)$/i, '').slice(0,64)};
}
