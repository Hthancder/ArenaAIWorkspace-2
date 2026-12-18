import {gainAt,type Edge,type Join} from './phraseJoin';

export type Span={start:number; inFrame:number; outFrame:number; publish:number; frames:number};
export type Timeline={rate:number; frames:number; spans:Span[]};
export function timelineOf(edges:readonly Edge[],joins:readonly Join[]):Timeline {
  if(edges.length<2||edges.length>3||joins.length!==edges.length-1)throw Error('shape');
  const rate=edges[0].rate;
  const spans:Span[]=[];
  let end=0;
  for(let i=0;i<edges.length;i++){
    const prev=joins[i-1],next=joins[i];
    const inFrame=prev?.trimB??0, outFrame=edges[i].frames-(next?.trimA??0);
    const overlap=prev?.overlap??0;
    const start=end-overlap, publish=end;
    if(edges[i].rate!==rate || ![inFrame,outFrame,overlap,start].every(Number.isSafeInteger)
        || inFrame<0 || outFrame>edges[i].frames || start<0 ||
        outFrame-inFrame < overlap + (next?.overlap??0) + .4*rate)throw Error('shape');
    spans.push({inFrame,outFrame,start,publish,frames:edges[i].frames});
    end=start+outFrame-inFrame;
  }
  if(!(end>0&&end<=600*rate))throw Error('size');
  return {rate,frames:end,spans};
}

// One source clock, no two-deck timers. B becomes primary once A's final
// sample has passed. Its clock includes the head already heard in the blend.
export function locateTimeline(t:Timeline,time:number){
  const p=Math.min(t.frames,Math.max(0,time*t.rate));
  let index=t.spans.length-1;
  while(index>0&&p<t.spans[index].publish)index--;
  const s=t.spans[index];
  return {index,time:(s.inFrame+p-s.start)/t.rate,duration:s.frames/t.rate};
}

// Explicit seeks remain in this occurrence. Hardware or browser controls
// never seek directly by positions in the aggregate waveform.
export function timelineSeek(t:Timeline,i:number,seconds:number){
  const s=t.spans[i];
  return Math.max(s.publish,Math.min(s.start+s.outFrame-s.inFrame-1,s.start-s.inFrame+seconds*t.rate))/t.rate;
}

export function timelineGain(t:Timeline, joins:readonly Join[],i:number,frame:number){
  const s=t.spans[i], next=t.spans[i+1], p=joins[i-1], n=joins[i], ramp=.20*t.rate;
  if(p){
    const elapsed=frame-s.start;
    if(elapsed<p.overlap)return gainAt(p.into,elapsed/p.overlap);
    if(elapsed<p.overlap+ramp)
      return 1-(1-p.into[p.into.length-1])*(1-(elapsed-p.overlap)/ramp);
  }
  if(n&&next){
    const elapsed=frame-next.start;
    if(elapsed>=0)return gainAt(n.out,elapsed/n.overlap);
    if(elapsed>=-ramp)return 1-(1-n.out[0])*(1+elapsed/ramp);
  }
  return 1;
}
