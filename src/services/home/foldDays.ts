import {HOME_BLOCKS,type HomeBlockId,type HomeLayout} from './homeLayout';

// Rolling local calendar, not elapsed hours (including DST). Only a 28-bit
// set of days per block, plus the remaining open/dismissal cooldown.
type Days={day:number;bits:number;wait:number};
type Action='seen'|'open'|'keep';
const mask=2**28-1;
export function civilDay(now:Date){
  return Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())/86400000;
}
export function foldDays(day:number,row?:Days,action?:Action):Days|undefined{
  const old=row??{day,bits:0,wait:0};
  if(!Number.isSafeInteger(day)||!Number.isSafeInteger(old.day)||old.day>day||
    !Number.isInteger(old.bits)||old.bits<0||old.bits>mask||
    !Number.isInteger(old.wait)||old.wait<0||old.wait>30)return;
  const gap=day-old.day;
  const bits=gap>=28?0:(old.bits<<gap)&mask;
  return {day,bits:action==='seen'?bits|1:bits,
    wait:Math.max(0,old.wait-gap,action==='open'?28:action==='keep'?30:0)};
}
export function suggestFold(row?:Days){
  if(!row||row.wait)return false;
  let n=0;
  for(let x=row.bits;x;x&=x-1)n++;
  return n>=10;
}

// Deliberately local, outside preference sync, durable backups and exports.
const prefix='@holysic/home_fold_v1::';
const key=(id:HomeBlockId)=>prefix+id;
const prefs='@holysic/preferences_v1';
export function canMeasure(){
  return typeof document!=='undefined' && typeof IntersectionObserver!=='undefined' &&
    typeof IntersectionObserverEntry!=='undefined' && 'isVisible' in IntersectionObserverEntry.prototype &&
    'trackVisibility' in IntersectionObserver.prototype;
}
function read(id:HomeBlockId,action?:Action){
  const days=foldDays(civilDay(new Date()),JSON.parse(localStorage.getItem(key(id))??'null'),action);
  if(action && days)localStorage.setItem(key(id),JSON.stringify(days));
  return days;
}
export function markBlock(id:HomeBlockId,action:Action){
  try{
    // Other tabs can revoke consent even if this tab hasn't rerendered yet.
    const live=JSON.parse(localStorage.getItem(prefs)??'null')?.homeLayout;
    return canMeasure() && live?.habits===true && !live.hidden.includes(id) &&
      !live.folded.includes(id) && !!read(id,action);
  }catch{return false}
}
export function foldHint(layout:HomeLayout){
  if(!layout.habits||!canMeasure())return;
  try{
    if(JSON.parse(localStorage.getItem(prefs)??'null')?.homeLayout?.habits!==true)return;
    for(const id of layout.order){
      if(layout.hidden.includes(id)||layout.folded.includes(id))continue;
      if(suggestFold(read(id)))return HOME_BLOCKS.find(b=>b.id===id);
    }
  }catch{/* Never infer a suggestion from an unavailable or invalid store. */}
}
export function clearFoldDays(){
  if(typeof document==='undefined')return;
  try{for(const b of HOME_BLOCKS)localStorage.removeItem(key(b.id))}catch{}
}
