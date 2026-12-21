import type {HolySicPreferences} from '../../constants/preferences';

export type VideoFit=HolySicPreferences['mvFullFit'];
export type LandscapeFit=NonNullable<HolySicPreferences['mvLandscapeFit']>;
type FitPrefs=Pick<HolySicPreferences,'mvLandscapeFit'|'mvFullFit'>;

/** One policy for Settings and full-screen playback. An explicit landscape
 * override stays independent; “Follow portrait” is not a snapshot. */
export function resolveVideoFit(prefs:FitPrefs,landscape:boolean):VideoFit{
  const portrait=prefs.mvFullFit==='cover'?'cover':'contain';
  return landscape&&(prefs.mvLandscapeFit==='cover'||prefs.mvLandscapeFit==='contain')
    ?prefs.mvLandscapeFit:portrait;
}
export function flipVideoFit(prefs:FitPrefs,landscape:boolean):Partial<FitPrefs>{
  const next=resolveVideoFit(prefs,landscape)==='contain'?'cover':'contain';
  return landscape?{mvLandscapeFit:next}:{mvFullFit:next};
}

/** Offset values use the same 50 ms grid in both existing entry points. */
export type VideoTimingEdit=number|'reset';
export function editVideoTiming(p:Pick<HolySicPreferences,'mvOffsetAll'|'mvOffsets'>,trackId:string|null,edit:VideoTimingEdit){
  if(edit!=='reset'&&(!Number.isFinite(edit)||Math.abs(edit)>10000))return;
  const value=trackId?p.mvOffsets?.[trackId]??0:p.mvOffsetAll??0;
  const next=edit==='reset'?0:Math.max(-10000,Math.min(10000,Math.round((value+edit)/50)*50));
  if(next===value)return;
  if(!trackId)return {mvOffsetAll:next};
  const map={...p.mvOffsets};
  delete map[trackId];
  if(next)map[trackId]=next;
  const keys=Object.keys(map);
  for(const key of keys.slice(0,Math.max(0,keys.length-300)))delete map[key];
  return {mvOffsets:map};
}
