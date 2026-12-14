import {PLAYER_STYLE_META, type HolySicPreferences as Prefs, type PlayerStyle} from '../../constants/preferences';
import {coverStyles,type CoverStyle} from '../home/homeFeature';
import {legible,linkedStyle,signaturePatch,visualOf,type Visual as StyleSnapshot} from '../ui/signature';
import {families, newEffects} from '../lyrics/lyricStyle';

export const ports=['Speaker','Headphones','BluetoothA2DPOutput','AirPlay','USBAudio'] as const;
export type Port=typeof ports[number];
export const symbols=['sunny','moon','headset','leaf','book','cafe','planet','heart'] as const;
export const tones=['ivory','oled','rose','forest'] as const;
export const effects=['minimal','lift',...newEffects] as const;
export type Visual={
  homeCover?:CoverStyle; preferAlbum?:true;
  tone?:typeof tones[number]; signatureId?:string; signatureSnapshot?:StyleSnapshot; playerStyle?:PlayerStyle; quiet?:boolean;
  lyricFamily?:typeof families[number][0]; lyricPoints?:number; lyricsEffect?:typeof effects[number];
};
export type Space={id:string; name:string; symbol:typeof symbols[number]; visual:Visual; stopAfterQueue?:true; offerSleep?:true};
export type Rule={id:string; target:string; days:number[]; start:number; end:number; all:boolean; port?:Port; enabled:boolean};
export type Selection={id:string|null; until?:number};
export type Book={version:1; revision:number; items:Space[]; rules:Rule[]; shortcut:boolean; manual:Selection|null};
export const empty:Book={version:1,revision:0,items:[],rules:[],shortcut:false,manual:{id:null}};
export const uid=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,10);
export const clock=(m:number)=>[Math.floor(m/60),m%60].map(x=>String(x).padStart(2,'0')).join(':');
export const minute=(d:Date)=>60*d.getHours()+d.getMinutes();
export function parseClock(s:string){
  const parts=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s.trim());
  return parts ? Number(parts[1])*60+Number(parts[2]) : -1;
}
export function group(supported:boolean,outputs?:readonly {type:string}[]):Port|undefined{
  const first=outputs?.[0]?.type as Port;
  return supported && ports.includes(first) && outputs?.every(o=>o?.type===first)?first:undefined;
}
const isObj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validId=(v:unknown)=>typeof v==='string'&&/^[\w-]{1,64}$/.test(v);
const validInt=(v:number,max:number)=>Number.isInteger(v)&&v>=0&&v<max;
export function validRule(r:Rule){
  return !!r&&validId(r.id)&&validId(r.target)&&typeof r.enabled==='boolean'&&typeof r.all==='boolean'
    &&Array.isArray(r.days)&&r.days.length>0&&r.days.length<=7&&r.days.every(d=>validInt(d,7))
    &&new Set(r.days).size===r.days.length&&validInt(r.start,1440)&&validInt(r.end,1440)
    &&(r.all||r.start!==r.end)&&(r.port===undefined||ports.includes(r.port));
}
// Imported looks are detached, not linked to an arbitrary same-named style on another device.
// Only visual data can travel. A Space cannot opt into haptics or motion.
export function snapshot(input:unknown):StyleSnapshot{
  const {transition,vibration,...visual}=visualOf(input);
  if(!legible(visual))throw Error('contrast');
  return visual;
}
// Never spread persisted data into preferences. Only these fields can affect a view.
export function allowed(v:Visual):Visual{
  const out:Visual={};
  if(v.homeCover&&coverStyles.includes(v.homeCover))out.homeCover=v.homeCover;
  if(v.preferAlbum===true)out.preferAlbum=true;
  if(v.tone&&tones.includes(v.tone))out.tone=v.tone;
  else if(validId(v.signatureId))out.signatureId=v.signatureId;
  else if(v.signatureSnapshot){
    try{out.signatureSnapshot=snapshot(v.signatureSnapshot)}catch{/* Use the base style for this field. */}
  }
  if(PLAYER_STYLE_META.some(s=>s.id===v.playerStyle))out.playerStyle=v.playerStyle;
  if(typeof v.quiet==='boolean')out.quiet=v.quiet;
  if(families.some(([f])=>f===v.lyricFamily))out.lyricFamily=v.lyricFamily;
  if(v.lyricPoints&&validInt(v.lyricPoints,43)&&v.lyricPoints>=16)out.lyricPoints=v.lyricPoints;
  if(v.lyricsEffect&&effects.includes(v.lyricsEffect))out.lyricsEffect=v.lyricsEffect;
  return out;
}
export function decode(raw:string|null):Book{
  if(raw===null)return empty;
  const b:Book=JSON.parse(raw);
  const fail=():never=>{throw Error('Invalid spaces record')};
  if(!b||b.version!==1||!validInt(b.revision,Number.MAX_SAFE_INTEGER)||typeof b.shortcut!=='boolean'
     ||!Array.isArray(b.items)||!Array.isArray(b.rules)||b.items.length>64||b.rules.length>64)return fail();
  const ids=new Set<string>(), rules=new Set<string>();
  for(const s of b.items){
    if(!s||!validId(s.id)||ids.has(s.id)||typeof s.name!=='string'||!s.name.trim()||s.name.length>32||
      (s.stopAfterQueue!==undefined&&s.stopAfterQueue!==true)||(s.offerSleep!==undefined&&s.offerSleep!==true)||!symbols.includes(s.symbol)||!isObj(s.visual))return fail();
    ids.add(s.id);
  }
  for(const r of b.rules){
    if(!validRule(r)||rules.has(r.id)||!ids.has(r.target))return fail();
    rules.add(r.id);
  }
  const m=b.manual;
  if(m!==null&&(!m||(m.id!==null&&!ids.has(m.id))||
    (m.until!==undefined&&!validInt(m.until,8640000000000000))))return fail();
  return b;
}
// Captured once on a new explicit queue. A space can never opt the user into autoplay.
export function queuePolicy(space?:Space){
  return space?.stopAfterQueue===true;
}
export function remove(b:Book,id:string):Book{
  const items=b.items.filter(i=>i.id!==id);
  return {...b,items,shortcut:!!items.length&&b.shortcut,rules:b.rules.filter(r=>r.target!==id),
    manual:b.manual?.id===id||!items.length?{id:null}:b.manual};
}
export function overlay(base:Prefs,space?:Space){
  const v=allowed(space?.visual??{});
  const patch:Partial<Prefs>={};
  if(v.signatureId||v.signatureSnapshot){
    const visual=v.signatureId?linkedStyle(base.signatureStyles,v.signatureId):v.signatureSnapshot;
    if(visual){
      // A Space never elevates motion, vibration or playback permissions.
      const {vibration,transition,...view}=visual;
      Object.assign(patch,signaturePatch(view,base));
    }
  }
  if(v.tone){
    const [accentColor,musicBase]={
      ivory:['#AB662E','#E7D8C0'],oled:['#A78BFA','#000000'],rose:['#E26D8E','#351525'],forest:['#62D9AB','#102E25']
    }[v.tone];
    // Explicit Space colours override the personal palette without changing its saved snapshot.
    if(base.signatureVisual)patch.signatureVisual='';
    patch.themeMode=v.tone==='ivory'?'light':'dark';
    patch.pureBlack=v.tone==='oled';
    patch.appBackdrop=patch.pureBlack?'plain':'ambient';
    patch.accentColor=accentColor;
    patch.musicBase=musicBase;
  }
  if(v.playerStyle){
    patch.playerStyle=v.playerStyle;
    // Keep existing row origins and per-field precedence in resolveLook.
    patch.playerLooks={...base.playerLooks,global:{...base.playerLooks?.global,style:v.playerStyle}};
  }
  if(v.quiet){patch.motionFx='off';patch.ambientBreathing=false;patch.ambientSpill=false;}
  if(v.lyricFamily)patch.lyricFamily=v.lyricFamily;
  if(v.lyricPoints)patch.lyricPoints=v.lyricPoints;
  if(v.lyricsEffect&&!base.hiddenLyricEffects?.includes(v.lyricsEffect))patch.lyricsEffect=v.lyricsEffect;
  const prefs=Object.keys(patch).length?{...base,...patch}:base;
  function source(key:keyof Prefs){return Object.prototype.hasOwnProperty.call(patch,key)?space?.id:'global'}
  return {prefs,source,quiet:v.quiet===true};
}
function inWindow(r:Rule,day:number,m:number){
  if(r.all)return r.days.includes(day);
  if(r.start<r.end)return r.days.includes(day)&&m>=r.start&&m<r.end;
  return (m>=r.start&&r.days.includes(day))||(m<r.end&&r.days.includes((day+6)%7));
}
export function matches(rules:Rule[],day:number,m:number,port?:Port){
  return rules.filter(r=>r.enabled&&(!r.port||r.port===port)&&inWindow(r,day,m));
}
export function decide(b:Book,d:Date,port?:Port){
  if(!Number.isFinite(d.getTime()))return {manual:{id:null} as Selection,rule:undefined,item:undefined};
  const manual=b.manual&&(b.manual.until===undefined||b.manual.until>d.getTime())?b.manual:null;
  const rule=manual?undefined:matches(b.rules,d.getDay(),minute(d),port)[0];
  const item=b.items.find(s=>s.id===(manual?manual.id:rule?.target));
  return {manual,rule,item};
}
// Compare ranges against the union of every higher rule, including the unknown output case.
export function conflicts(rules:Rule[]){
  const week=7*1440, covered=new Uint8Array(week);
  return rules.map(r=>{
    if(!validRule(r)||!r.enabled)return '';
    const mask=r.port?1<<ports.indexOf(r.port):63;
    let any=false,full=true;
    for(const day of r.days){
      const start=day*1440+(r.all?0:r.start);
      const duration=r.all?1440:(r.end-r.start+1440)%1440;
      for(let i=start;i<start+duration;i++){
        const k=i%week;
        if(covered[k]&mask)any=true;
        if((covered[k]&mask)!==mask)full=false;
        covered[k]|=mask;
      }
    }
    return full?'shadowed':any?'overlap':'';
  });
}
// Local calendar boundaries, including repeated/nonexistent wall times. Wake at an offset
// change itself too, since a skipped start may already be in effect on the other side.
export function nextBoundary(b:Book,now:Date):number|undefined{
  const t=now.getTime();
  if(!Number.isFinite(t)||b.manual&&b.manual.until===undefined)return;
  if(b.manual?.until&&b.manual.until>t)return b.manual.until;
  const active=b.rules.filter(r=>r.enabled);
  if(!active.length)return;
  const day=(n:number,m=0)=>new Date(now.getFullYear(),now.getMonth(),now.getDate()+n,0,m);
  let next=Infinity;
  for(let n=-1;n<=7;n++){
    const date=day(n),offset=date.getTimezoneOffset(),delta=day(n+1).getTimezoneOffset()-offset;
    if(delta&&day(n+1).getTime()>t){
      let lo=date.getTime(),hi=day(n+1).getTime();
      while(hi-lo>1){
        const mid=Math.floor((lo+hi)/2);
        if(new Date(mid).getTimezoneOffset()===offset)lo=mid;else hi=mid;
      }
      if(hi>t)next=Math.min(next,hi);
    }
    for(const r of active){
      for(const start of [true,false]){
        const overnight=r.all||r.start>r.end;
        if(!r.days.includes((date.getDay()+(!start&&overnight?6:7))%7))continue;
        const m=r.all?0:start?r.start:r.end;
        const at=day(n,m);
        if(minute(at)!==m)continue;
        if(at.getTime()>t)next=Math.min(next,at.getTime());
        if(delta>0){
          const repeated=new Date(at.getTime()+delta*60000);
          if(minute(repeated)===m&&repeated.getTime()>t)next=Math.min(next,repeated.getTime());
        }
      }
    }
  }
  return Number.isFinite(next)?next:undefined;
}
