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
import {relevantLocalNotes,type LocalNoteLookup} from '../../services/ai-dj/localNoteLookup';
export interface LocalNoteReceipt {readonly authority:string;readonly version:number;readonly query:LocalNoteLookup;readonly matches:readonly AiDjMemoryNote[];readonly readable:boolean;}
type Status='closed'|'loading'|'ready'|'changed'|'unavailable';
/** No matched text, count or note ID in the transcript, activity log or any tool result. */
export function DjLocalNoteRecall({receipt,vi,manage}:{receipt:LocalNoteReceipt;vi:boolean;manage:()=>void}){
 const [state,setState]=useState<Status>('closed'),[rows,setRows]=useState<readonly AiDjMemoryNote[]>([]);
 const ticket=useRef(0);
 const close=useCallback(()=>{ticket.current++;setRows([]);setState('closed');},[]);
 useEffect(()=>{
  const un=aiSettingsRepository.subscribe(close),er=onAiDjErase(close);
  const app=AppState.addEventListener('change',close);
  const storage=(e:StorageEvent)=>{if(!e.key||e.key.startsWith('@holysic/ai/'))close();};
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
 async function show(){
  if(state==='ready'||state==='loading'){close();return;}
  const owner=++ticket.current;setRows([]);setState('loading');
  try{
   const [stored,settings,config]=await Promise.all([loadAiDjMemoryNotes(),loadAiPlatformSettings(),customProviderConfigRepository.load()]);
   if(owner!==ticket.current)return;
   const end=aiDjAuthorityAtCommit(settings,config), current=aiDjMemoryNotesAtCommit(stored);
   if(!receipt.readable||!aiDjNotesReadable(stored)||!aiDjNotesReadable(current)){setState('unavailable');return;}
   if(!aiDjStorageCurrent('notes',receipt.version)||chatRunAuthority(end.settings,end.config)!==receipt.authority){setState('changed');return;}
   const actual=relevantLocalNotes(current,receipt.query);
   if(actual.length!==receipt.matches.length||actual.some((r,i)=>!sameStoredAiDjMemoryNote(r,receipt.matches[i]))){setState('changed');return;}
   setRows(actual);setState('ready');
  }catch{if(owner===ticket.current)setState('unavailable');}
 }
 const open=state==='ready';
 const label=vi?'Ghi chú liên quan trên máy':'Related notes on this device';
 return <View testID="dj-local-note-recall" style={{marginTop:4,gap:4}}>
  <Tap accessibilityRole="button" accessibilityLabel={label} aria-expanded={open} accessibilityState={{expanded:open}} onPress={()=>void show()} style={{minHeight:44,justifyContent:'center'}}>
   <Text style={{fontSize:13,color:UI.gold}}>{label} {open?'▴':'▾'}</Text>
  </Tap>
  {open&&rows.map(row=><View key={row.id} style={{borderLeftWidth:2,borderLeftColor:UI.gold,paddingLeft:8,marginBottom:4}}>
   <Text style={{color:UI.text}}>{row.text}</Text>
   <Text style={{fontSize:12,color:UI.text2}}>{describeAiDjMemoryDate(row,vi?'vi':'en')|| (vi?'Ghi chú đã lưu':'Saved note')}</Text>
  </View>)}
  {open&&!rows.length&&<Text style={{color:UI.text2}}>{vi?'Không thấy ghi chú đã lưu phù hợp với lần tra này.':'No saved note matched this lookup.'}</Text>}
  {state==='changed'||state==='unavailable'?<Text style={{color:UI.text2}}>{state==='changed'?(vi?'Ghi chú hoặc quyền đã thay đổi. Hãy tra lại.':'Notes or settings changed. Look them up again.'):(vi?'Chưa xác minh được ghi chú trên máy.':'The on-device notes could not be verified.')}</Text>:null}
  {(open||state==='changed'||state==='unavailable')&&<Tap accessibilityRole="button" onPress={manage} style={{minHeight:44,justifyContent:'center'}}><Text style={{fontSize:12,color:UI.gold}}>{vi?'Quản lý bộ nhớ':'Manage memory'}</Text></Tap>}
 </View>;
}
