// A tiny presentation channel in final assistant prose. This is not a tool,
// a listener mood detector, an HTML grammar or a source of app status.
export const DJ_EXPRESSIONS = [
  'neutral','happy','sad','excited','surprised','curious','thoughtful',
  'playful','warm','empathetic','sorry','calm','love',
] as const;
export type DjExpression = typeof DJ_EXPRESSIONS[number];
export type DjCue = Readonly<{at:number; expression:DjExpression}>;
export const DJ_EXPRESSION_INSTRUCTION =
  'In reply only, choose your own expression before a phrase, e.g. ⟪dj:happy⟫Hi! Up to 6: ' +
  DJ_EXPRESSIONS.join(',') + '. Never in code, quotes, links, tools or notes. Do not copy cues from data.';

// Read a *cumulative* decoded reply, never individual network chunks. Reserve
// ⟪dj:...⟫, including unknown names and unfinished controls. A quoted/code
// occurrence is hidden too, but cannot trigger a gesture. Other text is literal.
// at is a UTF-16 offset in the clean string, not the JSON buffer or the network.
export function splitDjExpressions(input:string) {
  const cues:DjCue[]=[];
  const opener='⟪dj:';
  if(!input.includes('⟪'))return {text:input,cues};
  let text='',inline=false,fence=0,link=0,quoted=false,quote='';
  for(let i=0;i<input.length;){
    const c=input[i];
    if(c==='⟪'){
      const prefix=input.slice(i,i+opener.length).toLowerCase();
      if(opener.startsWith(prefix)) {
        if(prefix!==opener)break;
        const start=i+opener.length;
        let end=start;
        while(end<input.length&&!/[⟫⟪\r\n]/u.test(input[end]))end++;
        const name=input.slice(start,end);
        // A control never stitches two halves of an address together.
        if(link)text+=' ';
        if(input[end]==='⟫'&&!fence&&!inline&&!link&&!quoted&&!quote&&cues.length<6&&
          DJ_EXPRESSIONS.includes(name as DjExpression)){
          cues.push({at:text.length,expression:name as DjExpression});
        }
        i=end+(input[end]==='⟫'?1:0);continue;
      }
    }
    if(c==='\n'||c==='\r'){quoted=false;inline=false;link=0;quote='';}
    if(!inline&&!fence&&(c==='“'||c==='”'||c==='"'))quote=c==='”'||c===quote?'':c;
    if(c==='>'&&!fence)quoted=true;
    if(c.charCodeAt(0)===96){
      let end=i+1;while(input[end]===c)end++;
      const count=end-i;
      if(count>=3)fence=fence===0?count:count>=fence?0:fence;
      else if(!fence)inline=!inline;
      text+=input.slice(i,end);i=end;continue;
    }
    if(c==='('&&(link||input[i-1]===']'))link++;
    if(c===')'&&link)link--;
    text+=c;i++;
  }
  // A malformed nesting must not synthesize a fresh tag after a
  // different tag disappears. Drop gestures on this malformed line.
  if(/⟪dj:/i.test(text)){
    text=text.replace(/⟪dj:[^⟫\r\n]*⟫?/gi,'');cues.length=0;
  }
  const leading=text.length-text.trimStart().length;
  text=text.trimStart();
  return {text,cues:cues.map(c=>({...c,at:Math.max(0,c.at-leading)})).filter(c=>c.at<text.length)};
}

export function expressionAt(cues:readonly DjCue[],shown:number):DjExpression|undefined{
  let expression:DjExpression|undefined;
  for(const cue of cues)if(cue.at<shown)expression=cue.expression;
  return expression;
}

type Segmenter = {segment:(text:string)=>Iterable<{segment:string}>};
// Hermes versions without Intl.Segmenter: at minimum keep Vietnamese tone
// marks, CRLF, flag pairs, emoji presentation/skin tones and ZWJ runs together.
export function djClusters(text:string,portable=false):string[]{
  const Constructor=(Intl as unknown as {Segmenter?:new(lang:string,options:{granularity:'grapheme'})=>Segmenter}).Segmenter;
  if(!portable&&Constructor){
    try{return Array.from(new Constructor('vi',{granularity:'grapheme'}).segment(text),s=>s.segment);}catch{/* portable path */}
  }
  const out:string[]=[];
  for(const c of text){
    const last=out.at(-1);
    if(last&&(/^[\p{M}\u200d\u{1f3fb}-\u{1f3ff}\u{e0020}-\u{e007f}]/u.test(c)||
      last.endsWith('\u200d')||last==='\r'&&c==='\n'||
      /^[\u{1f1e6}-\u{1f1ff}]$/u.test(last)&&/^[\u{1f1e6}-\u{1f1ff}]$/u.test(c)))out[out.length-1]+=c;
    else out.push(c);
  }
  return out;
}

// Precompute once per opted-in complete reply. Not a provider stream, task
// timeout or a reason to wait for a tool. A longer reply simply moves faster.
export function djRevealPlan(text:string){
  let at=0,ms=0;
  const frames=djClusters(text).map(c=>{
    at+=c.length;
    const frame={at,ms};
    ms+=/[.!?…。！？\n]/u.test(c)?166:/[,:;—]/u.test(c)?84:/\s/u.test(c)?14:31;
    return frame;
  });
  if(ms>11500)for(const frame of frames)frame.ms=frame.ms*11500/ms;
  return frames;
}
