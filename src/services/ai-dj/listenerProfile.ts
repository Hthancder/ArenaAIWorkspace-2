import {sha256Hex} from '../crypto/sha2';

/** The only projection allowed out of the app profile. It is not a user ID,
 * a saved note, a journal entry or an instruction. No account fallback. */
export interface DjListenerProfile {
  readonly preferredName: string;
  readonly playerStyle?: string;
}

function record(raw:unknown):raw is Record<string,unknown>{
  return !!raw && typeof raw==='object' && !Array.isArray(raw);
}

export function djListenerProfile(raw:unknown):DjListenerProfile|undefined {
  if(!record(raw) || (raw.guestMode!==undefined && raw.guestMode!==false))return;
  const name=typeof raw.profileName==='string'?raw.profileName.trim():'';
  // Keep international nicknames (including joint emoji), not pasted links,
  // contact addresses, line breaks, hidden direction controls or a cut surrogate.
  if(!name || name.length>24 || /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069@/\\<>]|www\.|\w+:|[\ud800-\udfff]/iu.test(name))return;
  const style=raw.playerStyle;
  return Object.freeze({preferredName:name,...(typeof style==='string' &&
    ['FLAGSHIP','TURNTABLE','IPOD','POSTER','BEDSIDE','GALLERY','CINEMATIC','LIQUID','TYPOGRAPHY'].includes(style)
    ? {playerStyle:style} : {})});
}

/** Even calls from an internal client never forward the caller's object verbatim. */
export function checkedListenerProfile(raw:unknown) {
  return record(raw)?djListenerProfile({profileName:raw.preferredName,playerStyle:raw.playerStyle,guestMode:raw.guestMode}):undefined;
}

/** Only a matching durable+live profile may be used. During an edit or an
 * unavailable storage read, continue without profile, never from stale state. */
export function currentListenerProfile(live:unknown,stored:string|null) {
  try {
    const view=djListenerProfile(live);
    const saved=stored && djListenerProfile(JSON.parse(stored));
    if(!view || !saved || view.preferredName!==saved.preferredName)return;
    if(saved.playerStyle && view.playerStyle!==saved.playerStyle)return;
    return saved;
  } catch {return;}
}

/** Local transcript provenance. Do not persist the projected fields a second
 * time or create an identifier shared across providers. Never send this marker. */
export function listenerProfileStamp(profile:DjListenerProfile|undefined,route:string|undefined,grant:number|undefined,owner?:string) {
  if(!profile||!route||!owner||!/^[a-f0-9]{64}$/.test(owner)||!grant||!Number.isSafeInteger(grant)||grant<1)return;
  return sha256Hex(JSON.stringify(['dj:listener:v2',owner,route,grant,profile.preferredName,profile.playerStyle]));
}
