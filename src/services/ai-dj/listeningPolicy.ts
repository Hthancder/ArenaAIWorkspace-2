// Dedicated, local-only opt-in. Chat grants, scheduled runs, artwork permissions,
// and even the AI master switch on their own confer no authority to suggest.
export type ListeningPolicy = Readonly<{
  enabled: boolean;
  interval: 0 | 5 | 15 | 30;
  pauseUntil: number;
  history: boolean;
  revision: number;
}>;
export const quiet: ListeningPolicy = Object.freeze({
  enabled:false, interval:15, pauseUntil:0, history:false, revision:0,
});

export function listeningPolicy(raw:unknown):ListeningPolicy {
  if(!raw || typeof raw!=='object' || Array.isArray(raw))return quiet;
  const p=raw as ListeningPolicy;
  if(!Number.isSafeInteger(p.revision) || p.revision<=0 ||
      typeof p.enabled!=='boolean' || typeof p.history!=='boolean' ||
      ![0,5,15,30].includes(p.interval) ||
      !Number.isSafeInteger(p.pauseUntil) || p.pauseUntil<0)return quiet;
  return Object.freeze({enabled:p.enabled,interval:p.interval,history:p.history,
    pauseUntil:p.pauseUntil,revision:p.revision});
}

export function listeningAuthority(raw:unknown){
  const s=raw as Record<string,unknown>|null;
  const allowed=s?.version===1 && s.masterEnabled===true &&
    Array.isArray(s.enabledFeatureIds) && s.enabledFeatureIds.includes('ai-dj');
  return {allowed,policy:allowed? listeningPolicy(s.listeningDj):quiet};
}
