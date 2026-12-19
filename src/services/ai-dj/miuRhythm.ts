// Miu's short-lived listening rhythm. This is not a transcript or a taste
// profile. Store a choice category, time and optional local receipt fingerprint; never words, a track,
// a session identifier, tap timing, search text, colours or passive plays.
import {sha256Hex} from '../crypto/sha2';
import type {AiSettingsV1} from '../ai/settings/settingsRepository';
import type {CustomProviderConfig} from '../ai/providers/customOpenAiCompatible';
import {roleRecipient} from './roles';

export const rhythmGroups=['voice','save','play'] as const;
export type RhythmGroup=typeof rhythmGroups[number];
const choices={voice:['brief','depth'],save:['some','whole'],play:['append','start']} as const;
export type RhythmChoice=typeof choices[RhythmGroup][number];
export type RhythmMark={choice:RhythmChoice;at:number;day:string;pick?:string};
export type Rhythm={
  version:1; revision:string;
  // Identifiers are opaque, local-only. A blank revision after a reset has
  // neither an owner nor choices and cannot be reused as an enabled state.
  owner?:string; permit?:string;
  muted:readonly RhythmGroup[]; marks:readonly RhythmMark[];
};
export const emptyRhythm:Rhythm={version:1,revision:'',muted:[],marks:[]};
export const rhythmGroup=(choice:RhythmChoice)=>rhythmGroups.find(g=>
  (choices[g] as readonly string[]).includes(choice))!;
const ttl=30*86400000;
const localDay=(now:number)=>{
  const d=new Date(now);
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
};
const token=(s:unknown)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
export function validRhythm(raw:unknown):raw is Rhythm {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return false;
  const row=raw as Rhythm;
  if(Object.keys(raw).some(k=>!['version','revision','owner','permit','muted','marks'].includes(k))||
    row.version!==1||!token(row.revision)||!Array.isArray(row.muted)||!Array.isArray(row.marks)||row.marks.length>96||
    new Set(row.muted).size!==row.muted.length||!row.muted.every(g=>rhythmGroups.includes(g)))return false;
  if(!token(row.owner))return row.owner===undefined&&row.permit===undefined&&!row.marks.length&&!row.muted.length;
  if(row.permit!==undefined&&!token(row.permit))return false;
  const seen=new Set<string>();
  return row.marks.every((m:RhythmMark)=>{
    if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).some(k=>!['choice','day','at','pick'].includes(k))||
      (m.pick!==undefined&&(m.choice!=='some'||!token(m.pick)))||
      typeof m.day!=='string'||!Number.isSafeInteger(m.at)||m.at<=0||!/^\d{4}-\d\d-\d\d$/.test(m.day)||!rhythmGroup(m.choice)||
      row.muted.includes(rhythmGroup(m.choice)))return false;
    const key=m.day+':'+rhythmGroup(m.choice);
    const diff=m.at-Date.parse(m.day+'T00:00:00Z');
    if(seen.has(key)||!Number.isFinite(diff)||diff < -14*3600000||diff>=36*3600000)return false;
    seen.add(key);return true;
  });
}
export const liveMarks=(row:Rhythm,now=Date.now())=>row.owner?
  row.marks.filter(m=>m.at<=now&&now-m.at<ttl&&!row.muted.includes(rhythmGroup(m.choice))).sort((a,b)=>b.at-a.at):[];

export function noteChoice(row:Rhythm,choice:RhythmChoice,now=Date.now(),receipt?:string):Rhythm{
  const group=rhythmGroup(choice);
  if(!row.owner||!group||row.muted.includes(group)||!Number.isSafeInteger(now)||now<=0)return row;
  const marks=liveMarks(row,now),day=localDay(now);
  const prior=marks.find(m=>m.day===day&&rhythmGroup(m.choice)===group);
  // The receipt is already an opaque SHA-256 of the exact saved public rows, not a playlist ID.
  const pick=choice==='some'&&receipt&&/^v1:[a-f0-9]{64}$/.test(receipt)?receipt.slice(3):undefined;
  if(prior?.choice===choice&&pick===prior.pick)return row;
  return {...row,marks:[{choice,day,at:now,...(pick?{pick}:{})},...marks.filter(m=>m!==prior)].slice(0,96)};
}

export function pattern(row:Rhythm,group:RhythmGroup,now=Date.now()){
  const recent=liveMarks(row,now).filter(m=>rhythmGroup(m.choice)===group);
  const latest=recent[0];
  if(!latest)return;
  // A single counterexample immediately retires the old hint. Two actions
  // straddling midnight in one sitting are still not independent observations.
  const agreement=recent.filter(m=>m.choice===latest.choice);
  const ready=agreement.length*2>recent.length && recent[1]?.choice===latest.choice &&
    latest.at-recent[1].at>=6*3600000;
  return {choice:latest.choice,ready,count:agreement.length,latest:latest.at};
}

export function rhythmRoute(settings:AiSettingsV1,config:CustomProviderConfig|undefined,policy:string){
  const route=roleRecipient(settings,config);
  const grant=settings.consents.find(r=>r.featureId==='ai-dj-agent'&&r.providerId===settings.providerProfileId&&
    r.policyVersion===policy&&r.categories.includes('prompt'));
  return route&&grant&&Number.isSafeInteger(grant.grantedAt)&&grant.grantedAt>0
    ?sha256Hex(JSON.stringify(['rhythm/1',route,grant.grantedAt])):undefined;
}
// Only these existing, fixed response formats can be selected. The marks and
// the reason for choosing a format must never enter a provider request.
export function rhythmMode(row:Rhythm,route:string|undefined,now=Date.now()){
  if(!route||row.permit!==route)return;
  const voice=pattern(row,'voice',now);
  if(!voice?.ready)return;
  return voice.choice==='brief'?'quick' as const:'guide' as const;
}
export function rhythmStarter(row:Rhythm,vi:boolean,hasQueue:boolean,now=Date.now()){
  const pick=[pattern(row,'save',now),pattern(row,'play',now)].filter(p=>p?.ready&&(p.choice!=='append'||hasQueue))
    .sort((a,b)=>b!.latest-a!.latest)[0];
  switch(pick?.choice){
    case 'append':return vi?'Gợi ý ba bài để nối cuối hàng chờ':'Suggest three tracks for the end of my queue';
    case 'start':return vi?'Chọn một bài mở đầu cho hôm nay':'Suggest an opening track for today';
    case 'some':return vi?'Gợi ý năm bài để mình chọn vài bài':'Suggest five tracks for me to pick from';
    case 'whole':return vi?'Soạn một playlist nghe liền mạch':'Draft a playlist that flows from start to finish';
  }
}
