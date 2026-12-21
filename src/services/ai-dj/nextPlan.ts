// A proposed order of *occurrences*, never a list of identifiers supplied by a model.
// The entire plan lives only in this turn. A receipt can describe, not execute it.
import type {Track} from '../../types/music';
import type {RuntimeSchema} from '../ai/contracts/types';
import {isPlainRecord} from '../ai/contracts/validation';
import {rankUpcoming} from '../playback/promoteUpcoming';

export type NextOrderArgs={positions:number[]};
export const nextOrderArgs:RuntimeSchema<NextOrderArgs>={
  id:'dj-next-order-args',version:1,
  jsonSchema:{type:'object',additionalProperties:false,required:['positions'],properties:{
    positions:{type:'array',minItems:1,maxItems:8,items:{type:'integer',minimum:1,maximum:4096},
      description:"Upcoming position numbers from dj-read-queue, once each in requested play order, e.g. [3,1]."},
  }},
  parse(value){
    if(isPlainRecord(value)&&Object.keys(value).length===1&&Array.isArray(value.positions)){
      const v=value.positions;
      if(v.length>=1&&v.length<=8&&Array.from(v).every(p=>Number.isSafeInteger(p)&&p>=1&&p<=4096)&&new Set(v).size===v.length)
        return {ok:true,value:{positions:[...v]}};
    }
    return {ok:false,issues:[{path:'positions',code:'invalid_value',message:'Use 1–8 distinct upcoming positions'}]};
  },
};

export type NextPlanResult={status:'preview'|'unchanged'|'variable'|'no_current'|'stale'|'not_seen'};
export const nextOrderResult:RuntimeSchema<NextPlanResult>={
  id:'dj-next-order-result',version:1,
  parse(value){
    if(isPlainRecord(value)&&Object.keys(value).length===1&&typeof value.status==='string'&&
      ['preview','unchanged','variable','no_current','stale','not_seen'].includes(value.status))
      return {ok:true,value:{status:value.status as NextPlanResult['status']}};
    return {ok:false,issues:[{path:'status',code:'invalid_value',message:'Missing queue decision'}]};
  },
};
export function nextOrderMessage(status:NextPlanResult['status'],vi:boolean){
  switch(status){
    case 'preview':return vi?'Miu đã soạn thứ tự phát tiếp. Bài hiện tại vẫn giữ nguyên.':'Here’s the proposed order. The current track stays in place.';
    case 'unchanged':return vi?'Các bài đã ở đúng thứ tự đó. Hàng chờ không đổi.':'Those tracks are already in that order. The queue is unchanged.';
    case 'variable':return vi?'Đang bật trộn hoặc lặp nên thứ tự phát có thể đổi. Hãy tắt chế độ này rồi nhờ Miu xếp lại.':'Shuffle or repeat can change the order. Turn them off before asking Miu to reorder.';
    case 'no_current':return vi?'Chưa có bài hiện tại để xếp tiếp. Miu chưa đổi hàng chờ.':'There’s no current track to follow. The queue is unchanged.';
    case 'stale':return vi?'Hàng chờ đã thay đổi. Hãy xem lại các bài sắp phát trước khi xếp.':'The queue changed. Check what’s next before reordering.';
    default:return vi?'Miu chưa xác định được đúng lượt phát. Bạn có thể nói rõ vị trí hoặc tên bản thu.':'I couldn’t identify that occurrence. Tell me its position or edition.';
  }
}

export type NextWindow={
  readonly queue:Track[];
  readonly index:number;
  readonly token:number;
  readonly epoch:number;
  readonly ordered:boolean;
};
export type NextChoice={position:number;index:number};
export type NextPlan={
  authority:string; window:NextWindow; choices:readonly NextChoice[]; after:Track[];
  stillOwned?:()=>boolean; // The live player's intent epoch; not provider data.
};
export function sameWindow(a:NextWindow,b:NextWindow){
  return a.queue===b.queue&&a.index===b.index&&a.token===b.token&&a.epoch===b.epoch&&a.ordered===b.ordered;
}

// Use the same one-based eligible projection for 'tracks' and 'find'.
// Never return a 9th label or a skipped private row to the model.
export function eligibleNext(w:NextWindow,eligible:(track:Track)=>boolean,limit=8){
  const rows:NextChoice[]=[];
  for(let i=w.index+1;i<Math.min(w.queue.length,w.index+4097)&&rows.length<limit;i++){
    if(w.queue[i]&&eligible(w.queue[i]))rows.push({position:rows.length+1,index:i});
  }
  return rows;
}
export function validNextChoices(plan:NextPlan,eligible:(track:Track)=>boolean){
  const rows=eligibleNext(plan.window,eligible,Math.max(...plan.choices.map(c=>c.position)));
  return plan.choices.every(c=>rows[c.position-1]?.index===c.index);
}
export function createNextRead(){
  let window:NextWindow|undefined;
  const seen=new Map<number,number>();
  let invalid=false;
  return {
    remember(w:NextWindow,rows:readonly NextChoice[]){
      if(!rows.length)return;
      if(!window)window=w;
      if(!sameWindow(window,w)){invalid=true;return;}
      for(const row of rows){
        if(seen.has(row.position)&&seen.get(row.position)!==row.index){invalid=true;return;}
        seen.set(row.position,row.index);
      }
    },
    current(w:NextWindow,eligible:(track:Track)=>boolean){
      if(!window)return true;
      if(invalid||!sameWindow(window,w))return false;
      const rows=eligibleNext(w,eligible,Math.max(...seen.keys()));
      return [...seen].every(([position,index])=>rows[position-1]?.index===index);
    },
    prepare(w:NextWindow,positions:readonly number[],authority:string,eligible:(track:Track)=>boolean):NextPlanResult&{plan?:NextPlan}{
      if(!window||!nextOrderArgs.parse({positions}).ok||positions.some(p=>!seen.has(p)))return {status:'not_seen'};
      if(!this.current(w,eligible))return {status:'stale'};
      if(w.index<0||!w.queue[w.index])return {status:'no_current'};
      if(!w.ordered)return {status:'variable'};
      const choices=positions.map(position=>({position,index:seen.get(position)!}));
      const after=rankUpcoming(w.queue,w.index,choices.map(c=>c.index));
      if(after===w.queue)return {status:'unchanged'};
      return {status:'preview',plan:{authority,window:w,choices,after}};
    },
  };
}
