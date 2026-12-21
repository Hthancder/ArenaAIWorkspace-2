import AsyncStorage from '@react-native-async-storage/async-storage';
import {Platform} from 'react-native';
import {DEFAULT_PREFERENCES} from '../../constants/preferences';
import {replaySourceFromStored} from '../library/replaySource';
import {enabledAiDjCatalogSources} from './catalogSearch';
const key='@holysic/preferences_v1';
export const readCataloguePrefs=()=>AsyncStorage.getItem(key);
/** Validate the actual source policy without loading listening events or player state. */
export function cataloguePolicyAtDisplay(observed:string|null){
  const raw=Platform.OS==='web'?window.localStorage.getItem(key):observed;
  const {blocked}=replaySourceFromStored(null,raw);
  const rawMods=(raw===null?undefined:JSON.parse(raw)?.enabledModules) as unknown;
  if(rawMods!==undefined&&(!rawMods||typeof rawMods!=='object'||Array.isArray(rawMods)||
      Object.values(rawMods).some(v=>typeof v!=='boolean')))throw Error('Invalid module settings');
  const modules={...DEFAULT_PREFERENCES.enabledModules,...(rawMods||{})};
  const revision=raw===null?undefined:JSON.parse(raw)?.djCatalogueRevision;
  if(revision!==undefined && (typeof revision!=='string'||!/^[a-z0-9-]{1,96}$/i.test(revision)))throw Error('Invalid source revision');
  return {revision:revision as string|undefined,allowed:enabledAiDjCatalogSources(modules,Platform.OS),blocked};
}
