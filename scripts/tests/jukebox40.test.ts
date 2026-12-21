import test from 'node:test';
import assert from 'node:assert/strict';
import {planJoin,quietPadding,renderRange,type Edge} from '../../src/services/audio/phraseJoin';
import {readEdge,renderPcm} from '../../src/services/audio/pairedPcm';
import {pairVocalCue} from '../../src/services/audio/pairVocalCue';
import type {LyricsData,LyricLine} from '../../src/types/music';

const stereo=(buffer:Float32Array,rate=22050)=>({length:buffer.length,sampleRate:rate,numberOfChannels:1,getChannelData:()=>buffer});
function stems(phase:number,bpm:number,padStart=0,padEnd=0){
  const rate=22050,length=18+padStart+padEnd;
  const samples=new Float32Array(Math.round(length*rate));
  for(let time=phase;time<18;time+=60/bpm)
    for(let j=0;j<rate*.07;j++){
      const t=j/rate; const at=Math.round((time+padStart)*rate)+j;
      if(at>=Math.round((18+padStart)*rate))break;
      samples[at]=.72*Math.cos(2*Math.PI*t*50)*Math.exp(-t*49);
    }
  return stereo(samples,rate);
}

test('quiet padding is not a normal musical rest, tail fade, noise floor or silent track',()=>{
  const peaks=Array(1200).fill(.3);
  assert.equal(quietPadding([...Array(114).fill(0),...peaks.slice(114)],false),0);
  assert.equal(quietPadding([...Array(150).fill(.00009),...peaks.slice(150)],false),146);
  assert.equal(quietPadding([...peaks.slice(150),...Array(150).fill(.00011)],true),0);
  assert.equal(quietPadding([...peaks.slice(310),...Array(310).fill(0)],true),-1);
});

test('sample-exact preview and full match after safe padding removal at 94/108/134 BPM',async()=>{
  for(const bpm of [94,108,134]){
    const a=stems(.29,bpm,0,1.8),b=stems(.08,bpm,1.46,0),rate=a.sampleRate;
    const ea=readEdge(a,true),eb=readEdge(b,false);
    const join=planJoin(ea,eb,'flow')!;
    assert.equal(join.bpm,bpm);
    assert(join.trimA>=1.76*rate && join.trimA<2.5*rate);
    assert(join.trimB>1.4*rate && join.trimB<1.55*rate);
    const {start,end}=renderRange(ea,eb,join,false);
    const stop=new AbortController().signal;
    const short=await renderPcm(a,b,ea,eb,join,false,stop);
    const whole=await renderPcm(a,b,ea,eb,join,true,stop);
    assert.equal(whole.size,44+4*(a.length+b.length-join.trimA-join.trimB-join.overlap));
    assert.deepEqual(new Uint8Array(await whole.slice(44+4*start,44+4*end).arrayBuffer()),
      new Uint8Array(await short.slice(44).arrayBuffer()));
    const original=await renderPcm(a,b,ea,eb,undefined,true,stop);
    assert.equal(original.size,44+4*(a.length+b.length));
  }
});

test('similar average beat does not hide a displaced pickup in the live 2.1s transition',()=>{
  const make=(times:number[]):Edge=>({frames:18*8000,rate:8000,stamp:'',
    rms:Array.from({length:1200},(_,i)=>times.includes(i)?.32:times.includes(i-1)?.13:.015),
    peak:Array.from({length:1200},(_,i)=>times.includes(i)?.75:.04)});
  const a=make(Array.from({length:24},(_,i)=>10+50*i));
  const steady=Array.from({length:24},(_,i)=>23+i*50);
  assert(planJoin(a,make(steady),'flow'));
  assert.equal(planJoin(a,make([17,70,...steady.slice(2)]),'flow'),undefined);
});

const cue=(lines:LyricLine[])=>({trackId:'exact',provider:'User',synced:true,wordSynced:false,lines}) as LyricsData;
test('known local offsets include voice at zero and a trailing backing voice; estimated is not evidence',()=>{
  const a=cue([{id:'1',text:'line',startSec:.1,endSec:1.3},{id:'bg',text:'voice',startSec:11.1,endSec:14.6,isBackground:true}]);
  assert.equal(pairVocalCue(a,-.2,16,false),0);
  assert.equal(pairVocalCue(a,.3,16,true),14.9);
  assert.equal(pairVocalCue(a,1.9,16,true),16);
  assert.equal(pairVocalCue(cue([{id:'1',text:'line',startSec:1.3,estimated:true}]),0,16,false),undefined);
});
test('choose a shorter transition when the long overlap would mask a known vocal cue',()=>{
  const a=readEdge(stems(.29,120),true);
  const b=readEdge(stems(.08,120),false);
  assert(planJoin(a,b,'flow'));
  const voiced={...b,voice:1.75};
  assert(planJoin(a,voiced,'short'));
  assert.equal(planJoin(a,voiced,'flow'),undefined);
  assert.equal(planJoin({...a,voice:17.91},b,'short'),undefined);
});
