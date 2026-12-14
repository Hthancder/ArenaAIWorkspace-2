/** The ONE object whose display label the person can explicitly send with an Ask DJ question.
 * Matching the recipient is a local gate, never metadata sent to a provider. No local IDs or
 * file, artwork, playlist membership or playback records are accepted by this contract. */
export interface AiDjSelectedSubject {
  kind:'track'|'playlist'; title:string; artist?:string; recipient:string;
}
export function aiDjSafeItemLabel(value:unknown):string|undefined {
  if(typeof value!=='string' || value.length>120 || !value.trim() ||
     /(?:[a-z][a-z0-9+.-]*:\/\/|www\.|(?:^|[\s(])(?:[a-z]:[\\/]|~?\/|\\\\)|[\u0000-\u001f\u007f])/i.test(value)) return;
  if(/[\u202a-\u202e\u2066-\u2069]|[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bsk-[a-z0-9_-]{12,}/i.test(value))return;
  return value.trim();
}
export function aiDjSelectedSubject(raw:unknown):AiDjSelectedSubject|undefined {
  if(!raw || typeof raw!=='object' || Array.isArray(raw))return;
  const r=raw as Record<string,unknown>,title=aiDjSafeItemLabel(r.title),artist=aiDjSafeItemLabel(r.artist);
  if(!title || (r.kind!=='track' && r.kind!=='playlist') || typeof r.recipient!=='string' ||
     !r.recipient || r.recipient.length>500 || Object.keys(r).some(k=>!['kind','title','artist','recipient'].includes(k)) ||
     (r.artist!==undefined && (!artist || r.kind!=='track')))return;
  return {kind:r.kind,title,...(artist?{artist}:{}),recipient:r.recipient};
}
