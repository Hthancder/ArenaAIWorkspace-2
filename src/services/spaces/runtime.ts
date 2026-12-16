import AsyncStorage from '@react-native-async-storage/async-storage';
import {useEffect,useSyncExternalStore} from 'react';
import {AppState,Keyboard,Platform} from 'react-native';
import {readBook,legible} from '../ui/signature';
import {appDurable} from '../storage/store';
import {AudioOutput} from '../audio/audioOutput';
import {decode,empty,group,type Book,type Port} from './model';
import {engine,type Result} from './engine';
import {cancelCheck,holdSpace,onRelease,requestCheck,touchEnd} from './gate';

const key='@holysic/spaces_v1',guard=key+'::failure';
type State={book:Book; result:Result; confirmedPort?:Port; supported:boolean; status:'loading'|'ready'|'invalid'|'safe'|'readError'|'changed'; busy:boolean};
const fallback:Result={manual:{id:null},rule:undefined,item:undefined};
let state:State={book:empty,result:fallback,supported:false,status:'loading',busy:false};
const subscribers=new Set<()=>void>();
function update(p:Partial<State>){
  state={...state,...p};
  subscribers.forEach(f=>f());
}
const subscribe=(f:()=>void)=>{subscribers.add(f);return ()=>{subscribers.delete(f)}};
const snapshot=()=>state;
const active=()=>state.result.item;
export const currentSpace=active;
export const confirmedOutput=()=>state.confirmedPort;
export const useSpaces=()=>useSyncExternalStore(subscribe,snapshot,snapshot);
export function useSpaceHold(enabled=true){
  useEffect(()=>enabled?holdSpace():undefined,[enabled]);
}
let applying=false;
const driver=engine(()=>new Date(),result=>{
  const prior=state.result;
  if(result.item!==prior.item)applying=!!result.item;
  if(prior.item===result.item&&prior.manual===result.manual&&prior.rule===result.rule&&
    prior.port===result.port&&prior.next===result.next)return;
  update({result});
},{request:requestCheck,clear:cancelCheck},confirmedPort=>{
  // An output used as evidence of listening must be current even while
  // visual changes are held for scrolling, typing or moving a timeline.
  if(state.confirmedPort!==confirmedPort)update({confirmedPort});
});

let original:string|null=null, failures=0, generation=0;
let clearFailure:ReturnType<typeof setTimeout>|undefined;
async function clearMark(revision:number){
  // A success in a stale tab must not clear another revision's failure.
  try{
    const mark=await AsyncStorage.getItem(guard);
    if(mark===revision+'-1'||mark===revision+'-2')await AsyncStorage.removeItem(guard);
  }catch{/* The revision check on the next load also ignores stale marks. */}
}
function accept(book:Book,immediate=false){
  update({book,status:'ready'});
  driver.load(book,immediate);
}
export async function reload(){
  if(state.busy)return;
  const n=++generation;
  update({status:'loading'});
  try{
    const [text,mark]=await Promise.all([AsyncStorage.getItem(key),AsyncStorage.getItem(guard)]);
    if(n!==generation)return;
    original=text;
    let book:Book;
    try{book=decode(text)}catch{stop('invalid');return}
    failures=mark===book.revision+'-2'?2:mark===book.revision+'-1'?1:0;
    if(failures>=2){update({book});stop('safe');return}
    accept(book);
  }catch{if(n===generation)stop('readError')}
}
function stop(status:State['status']){
  driver.load(empty,true);
  update({status,result:fallback});
}
// Avoid sharing a stale snapshot (especially one deleted in a different tab).
export async function currentRevision(book:Book,styles:string) {
  if(state.status!=='ready'||state.busy||state.book!==book)return false;
  const [raw,prefs]=await Promise.all([AsyncStorage.getItem(key),AsyncStorage.getItem('@holysic/preferences_v1')]);
  return state.status==='ready'&&!state.busy&&state.book===book&&raw===original&&
    (!book.items.some(s=>s.visual.signatureId?.startsWith('own-'))||(prefs&&JSON.parse(prefs).signatureStyles===styles));
}
// A linked style is edited in the Signature book. Make the displayed
// impact list a precondition for deleting/updating it, not a stale hint.
export async function withCurrentSpaces(book:Book,change:()=>Promise<boolean>){
  if(state.busy||state.status!=='ready'||state.book!==book)return false;
  update({busy:true});
  try{
    const transact=async()=>{
      if(await AsyncStorage.getItem(key)!==original){stop('changed');return false}
      return change();
    };
    const locks=Platform.OS==='web'&&typeof navigator!=='undefined'?navigator.locks:undefined;
    return locks?.request?await locks.request(key,transact):await transact();
  }catch{return false}finally{update({busy:false})}
}
// One writer, one record for rules + targets + selection. Stale sheets must reopen.
export async function save(book:Book,explicit=false,reset=false){
  if(state.busy||state.book.revision!==book.revision||
    !(state.status==='ready'||state.status==='safe'||(reset&&state.status==='invalid')))return false;
  update({busy:true});
  try{
    const data={...(reset?empty:book),revision:book.revision+1};
    const payload=JSON.stringify(data);
    decode(payload);
    const persist=async()=>{
      if(await AsyncStorage.getItem(key)!==original){stop('changed');return false}
      // A second tab may have removed a personal style while this editor
      // was open. A new link is only valid against a live, legible style.
      const linked=data.items.filter(item=>item.visual.signatureId?.startsWith('own-')&&
        state.book.items.find(prior=>prior.id===item.id)?.visual.signatureId!==item.visual.signatureId);
      if(linked.length){
        const raw=await AsyncStorage.getItem('@holysic/preferences_v1');
        const styles=readBook(raw?JSON.parse(raw).signatureStyles:'');
        if(linked.some(item=>!styles.items.some(s=>s.id===item.visual.signatureId&&legible(s.visual))))return false;
      }
      const wrote=await appDurable.writeChecked(key,data);
      const saved=await AsyncStorage.getItem(key);
      if(!wrote||saved!==payload){
        if(saved!==original)stop('changed');
        return false;
      }
      original=payload;
      clearTimeout(clearFailure);
      if(failures)await clearMark(book.revision);
      failures=0;
      accept(data,explicit);
      return true;
    };
    // Reject the losing stale draft instead of overwriting a change in a
    // second web tab between checking the revision and publishing.
    const locks=Platform.OS==='web'&&typeof navigator!=='undefined'?navigator.locks:undefined;
    return locks?.request?await locks.request(key,persist):await persist();
  }catch{return false}finally{update({busy:false})}
}
export function recoverRender(){
  if(!state.result.item||!applying)return false;
  applying=false;
  clearTimeout(clearFailure);
  const mark=state.book.revision+'-'+Math.min(2,++failures);
  stop('safe');
  void AsyncStorage.setItem(guard,mark).catch(()=>undefined);
  return true;
}
function readPort(){
  const output=AudioOutput.snapshot();
  return group(output.supported,output.route?.outputs);
}
function mount(){
  onRelease(driver.refresh);
  const off=AudioOutput.subscribe(()=>{
    const {supported}=AudioOutput.snapshot();
    if(supported!==state.supported)update({supported});
    driver.route(readPort());
  });
  update({supported:AudioOutput.snapshot().supported});
  driver.foreground(!AppState.currentState||AppState.currentState==='active',readPort());
  let release:(()=>void)|undefined;
  function show(){release??=holdSpace()}
  function hide(){release?.();release=undefined}
  const subs=[
    Keyboard.addListener(Platform.OS==='ios'?'keyboardWillShow':'keyboardDidShow',show),
    Keyboard.addListener('keyboardDidHide',hide),
    AppState.addEventListener('change',s=>{
      driver.foreground(s==='active',readPort());
      if(s!=='active'){touchEnd();hide()}
    }),
  ];
  const clock=AudioOutput.onClockChange(requestCheck);
  const web=Platform.OS==='web'&&typeof window!=='undefined';
  const webEdit=()=>{if(document.activeElement?.matches('input,textarea,[contenteditable="true"]'))show();else hide()};
  // focusout precedes focusin when the keyboard moves from one field
  // to another. Never release a pending theme change in that gap.
  let mounted=true;
  const afterFocus=()=>{void Promise.resolve().then(()=>{if(mounted)webEdit()})};
  if(web){
    window.addEventListener('focus',requestCheck);
    document.addEventListener('focusin',webEdit);
    document.addEventListener('focusout',afterFocus);
  }
  void reload();
  return ()=>{
    generation++;mounted=false;
    driver.foreground(false);
    off();clock?.remove();subs.forEach(s=>s.remove());hide();onRelease();
    if(web){
      window.removeEventListener('focus',requestCheck);
      document.removeEventListener('focusin',webEdit);
      document.removeEventListener('focusout',afterFocus);
    }
  };
}
export function useActiveSpace(ready:boolean){
  const item=useSyncExternalStore(subscribe,active,active);
  useEffect(()=>ready?mount():undefined,[ready]);
  useEffect(()=>{
    if(!item)return;
    // Count errors while committing the first space render, not later unrelated UI failures.
    const frame=requestAnimationFrame(()=>{applying=false});
    if(failures!==1)return ()=>cancelAnimationFrame(frame);
    const revision=state.book.revision;
    clearFailure=setTimeout(()=>{
      failures=0;
      void clearMark(revision);
    },15000);
    return ()=>{cancelAnimationFrame(frame);clearTimeout(clearFailure)};
  },[item]);
  return item;
}
