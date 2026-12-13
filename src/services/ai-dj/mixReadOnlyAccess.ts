// Peeking at Home or auditioning a suggestion is not a storage migration. Never
// let a damaged primary grant be replaced with an old consent or blocklist.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {filterEligibleMixRows,mixPreferencesKey} from './mixLibrary';
import type {MixJob} from './mixWorkspace';

export async function readStoredMixGrant(recipient?:string,stamp?:string){
  const [settings,config]=await Promise.all([
    AsyncStorage.getItem('@holysic/ai/settings_v1'),
    AsyncStorage.getItem('@holysic/ai/custom_provider_v1'),
  ]);
  const runtime:typeof import('../ai/appRuntime')=require('../ai/appRuntime');
  return runtime.resolveStoredMixGrant(JSON.parse(settings??'null'),JSON.parse(config??'null'),recipient,stamp);
}
export async function assertStoredMixAccess(job:Pick<MixJob,'recipient'|'grantStamp'|'candidates'>):Promise<void>{
  const [,prefs]=await Promise.all([
    readStoredMixGrant(job.recipient,job.grantStamp),
    AsyncStorage.getItem(mixPreferencesKey),
  ]);
  if(filterEligibleMixRows(job.candidates,JSON.parse(prefs??'{}')).length!==job.candidates.length)throw Error('mix_tracks_changed');
}
