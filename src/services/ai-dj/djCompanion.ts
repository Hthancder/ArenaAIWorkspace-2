import {djRevealPlan,expressionAt,type DjCue,type DjExpression} from './djExpression';

// An app event controls the gesture. Only an allowed model cue can set
// expression. In particular a tool cannot give itself a successful receipt.
export type DjAction='idle'|'listening'|'preparing'|'waiting'|'permission'|'checking'|'fitting'|
  'search'|'read'|'mix'|'cue'|'note'|'schedule'|'tool'|'speaking'|
  'complete'|'review'|'stopped'|'interrupted'|'failed'|'recover';
export function djToolAction(tool?:string):DjAction{
  switch(tool){
    case 'dj-search-catalogue': case 'dj-find-saved-tracks': case 'dj-web-search':return 'search';
    case 'dj-fit-selection':return 'fitting';
    case 'dj-listening-patterns':case 'dj-compare-recordings': case 'dj-inspect-selection':return 'checking';
    case 'dj-recall-personal-notes': case 'dj-recall-listening-day':
    case 'dj-song-details':case 'dj-read-queue': case 'dj-web-read': case 'dj-last-proposal':return 'read';
    case 'dj-propose-queue':case 'dj-plan-next':return 'mix';
    case 'dj-plan-player':case 'dj-now-playing':return 'cue';
    case 'dj-propose-role':case 'dj-suggest-memory':return 'note';
    case 'dj-propose-schedule':case 'dj-propose-schedule-edit':return 'schedule';
    default:return 'tool';
  }
}

// A visual beat, not audio or sentiment analysis. Use only the very end of
// the *displayed* text; don't store text or inspect the next word. Matching
// decomposed and composed vowels gives Vietnamese vowels the same shape.
export type DjBeat={at:number;shape:'round'|'wide'|'short'|'pause'};
export function djBeat(text:string,shown=text.length):DjBeat{
  let at=Math.min(text.length,Math.max(0,shown));
  // Some stream adapters return words *with* trailing blanks. Ignore that
  // padding without restarting a beat for whitespace-only deltas.
  const bound=Math.max(0,at-8);
  while(at>bound&&/[ \t]/.test(text[at-1]))at--;
  const tail=text.slice(Math.max(0,at-12),at).normalize('NFD').replace(/\p{M}/gu,'');
  const shape=/[ou]$/i.test(tail)?'round':/[aeiy]$/i.test(tail)?'wide':
    /[\p{Letter}\p{Number}]$/u.test(tail)?'short':'pause';
  return {at,shape};
}
export type DjVoice={start:number;last:number;shape:DjBeat['shape']};
// Don't restart the mouth on each fast token. A pause closes the mouth, and
// a long gap in the network stream ends the beat even if the mic stays up.
export function djVoice(previous:DjVoice|undefined,beat:DjBeat|undefined,now:number):DjVoice|undefined{
  if(!beat||!beat.at||beat.shape==='pause')return undefined;
  const start=previous&&now-previous.last<220?previous.start:now;
  return {start,last:now,shape:beat.shape};
}
export function djArticulation(voice:DjVoice|undefined,now:number){
  if(!voice||now<voice.start||now-voice.last>=270)return {jaw:0,round:0};
  const age=now-voice.start;
  const release=Math.max(0,now-voice.last-90)/180;
  const power=Math.min(1,age/60)*(1-release*release);
  const jaw=power*(.25+.75*Math.abs(Math.sin(age/62)))*(voice.shape==='short'?.65:1);
  return {jaw,round:power*(voice.shape==='round'?.33:voice.shape==='wide'?-.14:0)};
}

type Frame={id:string;shown?:number;expression?:DjExpression;beat?:DjBeat};
type Timer=ReturnType<typeof setTimeout>;
// One disposable presentation per sheet. It never owns the request, the
// actual reply or a transcript copy, only numerical playheads and cues.
export function createDjPerformance(clock=()=>performance.now(),
  schedule=(f:()=>void,ms:number)=>setTimeout(f,ms),cancel=(handle:Timer)=>clearTimeout(handle)){
  const listeners=new Set<()=>void>();
  let state:Frame|undefined,handle:Timer|undefined,generation=0,enabled=false,reveal=false;
  let skip:(()=>void)|undefined;
  const publish=(frame?:Frame)=>{
    if(!frame&&!state)return;
    state=frame; listeners.forEach(listener=>listener());
  };
  const stop=()=>{
    generation++;
    if(handle!==undefined)cancel(handle);
    handle=undefined;skip=undefined;
  };
  const clear=()=>{stop();publish();};
  return {
    subscribe:(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};},
    get:()=>state,
    clear,
    show:(active:boolean,progressive:boolean)=>{
      enabled=active;
      reveal=progressive;
      if(!active)clear();else if(!progressive)skip?.();
    },
    skip:()=>skip?.(),
    finish(id:string,text:string,cues:readonly DjCue[],alreadyShown:boolean){
      if(!enabled||!id||!text)return;
      stop();
      const ticket=generation;
      const done=()=>{
        if(ticket!==generation)return;
        stop();
        const finalTicket=generation;
        publish({id,expression:expressionAt(cues,text.length)});
        // A nod after a completed answer, not a forever-stale facial expression.
        if(finalTicket===generation)handle=schedule(()=>{if(finalTicket===generation)clear();},1850);
      };
      if(!reveal||alreadyShown){done();return;}
      const frames=djRevealPlan(text);
      const start=clock();
      let index=0;
      const tick=()=>{
        if(ticket!==generation)return;
        const elapsed=clock()-start;
        while(index+1<frames.length&&frames[index+1].ms<=elapsed)index++;
        if(index>=frames.length-1){done();return;}
        const shown=frames[index].at;
        publish({id,shown,expression:expressionAt(cues,shown),beat:djBeat(text,shown)});
        if(ticket===generation)handle=schedule(tick,Math.max(40,frames[index+1].ms-elapsed));
      };
      skip=done;
      tick();
    },
  };
}
export type DjPerformance=ReturnType<typeof createDjPerformance>;
