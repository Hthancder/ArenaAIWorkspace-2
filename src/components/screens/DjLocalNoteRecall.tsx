import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,Text,View} from 'react-native';
import {T as UI} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {aiDjStorageCurrent,onAiDjErase} from '../../services/ai-dj/erasure';
import {aiDjMemoryNotesAtCommit,aiDjNotesReadable,loadAiDjMemoryNotes,sameStoredAiDjMemoryNote} from '../../services/ai-dj/memoryStore';
import {describeAiDjMemoryDate,type AiDjMemoryNote} from '../../services/ai-dj/memoryNotes';
import {chatRunAuthority} from '../../services/ai-dj/chatRunOwner';
import {aiDjAuthorityAtCommit,aiSettingsRepository,loadAiPlatformSettings} from '../../services/ai/appRuntime';
import {customProviderConfigRepository} from '../../services/ai/providers/customProviderConfig';
import {getDjMemoryOwner,djMemoryOwnerAtCommit} from '../../services/ai-dj/memoryOwner';
import {rankNoteLookup} from '../../services/ai-dj/noteRecall';
import type {LocalNoteLookup} from '../../services/ai-dj/localNoteLookup';
export interface LocalNoteReceipt {
 readonly authority:string;readonly version:number;readonly query:LocalNoteLookup;
 readonly matches:readonly AiDjMemoryNote[];readonly disclosed:readonly AiDjMemoryNote[];
 readonly recent?:readonly AiDjMemoryNote[];readonly readable:boolean;readonly nearby:boolean;readonly owner?:string;
}
type Status='closed'|'loading'|'ready'|'changed'|'unavailable';
/** The private card never supplies the provider projection, activity log or stored transcript. */
export function DjLocalNoteRecall({receipt,vi,manage}:{receipt:LocalNoteReceipt;vi:boolean;manage:()=>void}){
 const [state,setState]=useState<Status>('closed'),[rows,setRows]=useState<readonly AiDjMemoryNote[]>([]);
 const [expanded,setExpanded]=useState(false);
 const ticket=useRef(0);
 const close=useCallback(()=>{ticket.current++;setRows([]);setState('closed');},[]);
 useEffect(()=>{
  const un=aiSettingsRepository.subscribe(close),er=onAiDjErase(close);
  const app=AppState.addEventListener('change',close);
  const storage=(e:StorageEvent)=>{if(!e.key||e.key.startsWith('@holysic/ai/')||e.key==='@holysic/preferences_v1')close();};
  if(typeof window!=='undefined')window.addEventListener?.('storage',storage);
  return ()=>{ticket.current++;un();er();app.remove();if(typeof window!=='undefined')window.removeEventListener?.('storage',storage);};
 },[receipt,close]);
 // Time limits apply to a note already open on screen as well as to new lookups.
 useEffect(()=>{
   if(state!=='ready')return;
   const until=Math.min(...rows.map(n=>n.expiresAt??Infinity));
   if(!Number.isFinite(until))return;
   let timer:ReturnType<typeof setTimeout>;
   const check=()=>{
     if(until<=Date.now()){ticket.current++;setRows([]);setState('changed');return;}
     timer=setTimeout(check,Math.min(86400000,until-Date.now()+5));
   };
   check();return ()=>clearTimeout(timer);
 },[rows,state]);
 async function show(more=false){
  if(!more&&(state==='ready'||state==='loading')){close();return;}
  const owner=++ticket.current;setRows([]);setState('loading');
  try{
   const [stored,settings,config,listener]=await Promise.all([loadAiDjMemoryNotes(),loadAiPlatformSettings(),
     customProviderConfigRepository.load(),receipt.owner?getDjMemoryOwner():undefined]);
   if(owner!==ticket.current)return;
   const end=aiDjAuthorityAtCommit(settings,config), current=aiDjMemoryNotesAtCommit(stored);
   if(!receipt.readable||!aiDjNotesReadable(stored)||!aiDjNotesReadable(current)){setState('unavailable');return;}
   if(!aiDjStorageCurrent('notes',receipt.version)||chatRunAuthority(end.settings,end.config)!==receipt.authority){setState('changed');return;}
   if(receipt.owner&&djMemoryOwnerAtCommit(listener)!==receipt.owner){setState('changed');return;}
   const matches=rankNoteLookup(current,receipt.query).matches;
   const actual=matches.slice(0,6);
   if(actual.length!==receipt.matches.length||actual.some((r,i)=>!sameStoredAiDjMemoryNote(r,receipt.matches[i]))||
      receipt.disclosed.some(sent=>!current.some(row=>sameStoredAiDjMemoryNote(row,sent)))){
     setState('changed');return;
   }
   if(more&&!actual.length&&receipt.recent){
     const recent=rankNoteLookup(current,{view:'recent',continueTask:false}).matches.slice(0,3);
     if(recent.length!==receipt.recent.length||recent.some((r,i)=>!sameStoredAiDjMemoryNote(r,receipt.recent![i]))){setState('changed');return;}
     setRows(recent);
   }else{
     // A large private notebook must not push the actual evidence out of
     // this receipt. Only reprioritize after the user opens the local card.
     const sent=matches.filter(row=>receipt.disclosed.some(n=>sameStoredAiDjMemoryNote(n,row)));
     setRows([...sent,...actual.filter(n=>!sent.includes(n))].slice(0,Math.max(6,sent.length)));
   }
   setExpanded(more);setState('ready');
  }catch{if(owner===ticket.current)setState('unavailable');}
 }
 const open=state==='ready';
 const label=vi?'Ghi chú liên quan trên máy':'Related notes on this device';
 return <View testID="dj-local-note-recall" style={{marginTop:4,gap:4}}>
  <Tap accessibilityRole="button" accessibilityLabel={label} aria-expanded={open} accessibilityState={{expanded:open}} onPress={()=>void show()} style={{minHeight:44,justifyContent:'center'}}>
   <Text style={{fontSize:13,color:UI.gold}}>{label} {open?'▴':'▾'}</Text>
  </Tap>
  {open&&!receipt.matches.length&&expanded&&<Text style={{fontSize:12,color:UI.text2}}>
    {vi?'Ghi chú gần đây, không phải kết quả trùng khớp':'Recent notes, not matches'}
  </Text>}
  {open&&receipt.nearby&&receipt.matches.length>0&&<Text style={{fontSize:12,color:UI.text2}}>
    {vi?'Gần với điều bạn hỏi, không khớp hoàn toàn':'Related, not an exact match'}
  </Text>}
  {open&&rows.slice(0,expanded?rows.length:3).map(row=><View key={row.id} style={{borderLeftWidth:2,borderLeftColor:UI.gold,paddingLeft:8,marginBottom:4}}>
   <Text style={{color:UI.text}}>{row.text}</Text>
   <Text style={{fontSize:12,color:UI.text2}}>{describeAiDjMemoryDate(row,vi?'vi':'en')|| (vi?'Ghi chú đã lưu':'Saved note')}
    {!receipt.disclosed.some(n=>sameStoredAiDjMemoryNote(n,row))&&(vi?' · Không gửi lần này':' · Not sent this time')}</Text>
  </View>)}
  {open&&!expanded&&rows.length>3&&<Tap accessibilityRole="button" testID="dj-more-local-notes" onPress={()=>void show(true)} style={{minHeight:44,justifyContent:'center'}}>
    <Text style={{fontSize:13,color:UI.gold}}>{vi?'Xem thêm ghi chú':'Show more notes'}</Text>
  </Tap>}
  {open&&!rows.length&&<Text style={{color:UI.text2}}>{vi?'Không thấy ghi chú đã lưu phù hợp với lần tra này.':'No saved note matched this lookup.'}</Text>}
  {open&&!rows.length&&!!receipt.recent?.length&&<Tap accessibilityRole="button" onPress={()=>void show(true)} style={{minHeight:44,justifyContent:'center'}}>
    <Text style={{fontSize:13,color:UI.gold}}>{vi?'Xem ghi chú gần đây':'See recent notes'}</Text>
  </Tap>}
  {state==='changed'||state==='unavailable'?<Text style={{color:UI.text2}}>{state==='changed'?(vi?'Ghi chú hoặc quyền đã thay đổi. Hãy tra lại.':'Notes or settings changed. Look them up again.'):(vi?'Chưa xác minh được ghi chú trên máy.':'The on-device notes could not be verified.')}</Text>:null}
  {(open||state==='changed'||state==='unavailable')&&<Tap accessibilityRole="button" onPress={manage} style={{minHeight:44,justifyContent:'center'}}><Text style={{fontSize:12,color:UI.gold}}>{vi?'Quản lý bộ nhớ':'Manage memory'}</Text></Tap>}
 </View>;
}
