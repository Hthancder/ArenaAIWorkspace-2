// Created on the host. In particular, a Chat turn, transcript or model cannot supply
// a clock, an offset, or the name of the user's time zone.
const two=(n:number)=>String(n).padStart(2,'0');
const weekdays=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'] as const;
export function djClockStamp(time:number,local:boolean,includeZone=true):string|undefined{
  const d=new Date(time);
  if(!Number.isFinite(time)||!Number.isFinite(d.getTime()))return;
  if(!local)return d.toISOString().replace(/\.\d{3}Z$/,'Z')+' '+weekdays[d.getUTCDay()];
  // Use local calendar fields at this instant (including DST), never today's offset
  // applied to a different instant. Some native builds have no Intl tz database.
  const offset=-d.getTimezoneOffset(), minutes=Math.abs(offset);
  if(!Number.isInteger(offset)||minutes>14*60)return;
  const date=[String(d.getFullYear()).padStart(4,'0'),two(d.getMonth()+1),two(d.getDate())].join('-');
  const clock=[d.getHours(),d.getMinutes(),d.getSeconds()].map(two).join(':');
  const utcOffset=(offset<0?'-':'+')+two(Math.floor(minutes/60))+':'+two(minutes%60);
  let zone='';
  if(includeZone)try{
    const name=Intl.DateTimeFormat().resolvedOptions().timeZone;
    if(typeof name==='string'&&name.length<=44&&/^(?:UTC|GMT|[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+){1,2})$/.test(name))zone=' ['+name+']';
  }catch{/* An explicit offset still identifies this instant. */}
  return date+'T'+clock+utcOffset+' '+weekdays[d.getDay()]+zone;
}

export function djClockHeader(local:boolean,askedAt:number,now:number):string{
  const current=djClockStamp(now,local), anchor=djClockStamp(askedAt,local);
  if(!current)return ' Clock unavailable; do not guess the current time.';
  const reference=anchor && anchor.slice(0,10)!==current.slice(0,10)?' Request date: '+anchor.slice(0,10)+'.':'';
  return (local?' Device local time now: ':' Current UTC (local zone not shared; never infer it): ')+current+'.'+reference;
}

export type DjPlayerReading={state:'playing'|'paused'|'buffering';positionSec?:number;durationSec?:number};
export function djPlayerReading(s:{
  isPlaying:boolean;isBuffering:boolean;isLive?:boolean;positionSec:number;
  durationSec:number;trackDurationSec:number;
}):DjPlayerReading{
  const state=s.isBuffering?'buffering':s.isPlaying?'playing':'paused';
  if(s.isLive||s.isBuffering)return {state};
  // HolySic uses 180 as a display placeholder while a duration is unknown. Never
  // describe that as a measured song length or an exact progress fraction.
  const knownLength=Number.isFinite(s.durationSec)&&s.durationSec>0&&s.durationSec<=86400&&
    (s.durationSec!==180||s.trackDurationSec===180);
  const durationSec=knownLength?Math.floor(s.durationSec):undefined;
  const valid=Number.isFinite(s.positionSec)&&s.positionSec>=0&&s.positionSec<=86400&&
    (!knownLength||s.positionSec<=s.durationSec+0.5);
  return {state,...(durationSec?{durationSec}:{}),...(valid?{positionSec:Math.floor(s.positionSec)}:{})};
}
