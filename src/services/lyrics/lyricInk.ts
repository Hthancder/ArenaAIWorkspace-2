import { wordSep } from './lyricWords';
import type { LyricWord } from '../../types/music';

type Segmenter = { segment(text:string): Iterable<{ index:number; segment:string }> };
type SegmenterConstructor = new (locale?:string, opts?:{granularity:'grapheme'})=>Segmenter;
let segmenter:Segmenter|null|undefined;

function endsOf(text:string):number[] {
  // Extremely long imported words animate atomically instead of allocating
  // thousands of tiny transitions.
  if(text.length>240)return [text.length];
  if(segmenter===undefined) {
    try {
      const c=(Intl as typeof Intl&{Segmenter?:SegmenterConstructor}).Segmenter;
      segmenter=c?new c(undefined,{granularity:'grapheme'}):null;
    } catch {segmenter=null;}
  }
  if(segmenter)return Array.from(segmenter.segment(text),g=>g.index+g.segment.length);
  // A runtime without Intl still supports ASCII letter animation. Treat a
  // non-ASCII word as one glyph to preserve marks, emoji, and shaped text.
  return /^[\x20-\x7e]*$/.test(text)?Array.from(text,(_,i)=>i+1):[text.length];
}

type Edge={at:number;end:number};
export type InkTimeline={full:string;edges:readonly Edge[];ends:readonly number[];begin:number;finish:number;};

export function makeInkTimeline(words:LyricWord[]):InkTimeline {
  const edges:Edge[]=[],ends:number[]=[];
  let full='',finish=-Infinity;
  const add=(at:number,end:number)=>{
    const last=edges[edges.length-1];
    if(last?.at===at)last.end=end;
    else edges.push({at,end});
  };
  for(let i=0;i<words.length;i+=1){
    const word=words[i],base=full.length,sep=wordSep(words,i),glyphs=endsOf(word.text);
    const start=Number.isFinite(word.startSec)?word.startSec:Math.max(0,finish);
    const span=Number.isFinite(word.endSec)?Math.max(.12,word.endSec-start):.12;
    full+=word.text+sep;
    glyphs.forEach((stop,j)=>{
      ends.push(base+stop);
      add(Math.max(finish,start+Math.max(.0001,span*j/glyphs.length)),base+stop);
    });
    finish=Math.max(finish,start+span);
    // TypeLine in 047c01d only advances the following space when the word
    // is finished. The cursor occupies the exact next glyph, even between words.
    if(sep.length){ends.push(full.length);add(finish,full.length);}
  }
  return {full,edges,ends,begin:edges[0]?.at??Infinity,finish:edges[edges.length-1]?.at??-Infinity};
}

function after(length:number,past:(index:number)=>boolean) {
  let lo=0,hi=length;
  while(lo<hi) {
    const i=(lo+hi)>>>1;
    if(past(i))lo=i+1;else hi=i;
  }
  return lo;
}

export function inkFrame(model:InkTimeline,time:number) {
  const row=after(model.edges.length,i=>model.edges[i].at<=time);
  const shown=row>0?model.edges[row-1].end:0;
  return {shown,next:model.edges[row]?.at??Infinity,cursor:after(model.ends.length,i=>model.ends[i]<=shown)};
}

// look-alike glyphs of about the same width as what they stand in for (the tail barely moves)
const CIPHER_LOWER = 'aceimnorsuvxz';
const CIPHER_UPPER = 'ABCDEGHKMNOPRSUVXZ';
const CIPHER_DIGIT = '0123456789';

/** a stand-in glyph for `c` — the same kind (upper / lower / digit); spaces & marks stay */
export function cipherChar(c: string, seed: number): string {
  const set = /[0-9]/.test(c)
    ? CIPHER_DIGIT
    : c !== c.toLowerCase()
      ? CIPHER_UPPER
      : c !== c.toUpperCase()
        ? CIPHER_LOWER
        : null;
  if (!set) return c;
  const h = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return set.charAt(Math.floor((h - Math.floor(h)) * set.length) % set.length);
}
