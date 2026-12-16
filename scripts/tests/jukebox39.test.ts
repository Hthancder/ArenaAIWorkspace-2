import test from 'node:test';
import assert from 'node:assert/strict';
import {sustainedPitch,planJoin,validEdge,gainAt,renderRange,type Edge} from '../../src/services/audio/phraseJoin';
import {readEdge,renderPcm} from '../../src/services/audio/pairedPcm';

const samples=(offset:number,period=50,level=.73,length=16,rate=8000)=>{
  const pcm=new Float32Array(length*rate);
  for(let k=offset;k<length*100;k+=period){
    const start=Math.round(k*rate/100);
    for(let t=0;t<rate*.05&&start+t<pcm.length;t++)
      pcm[start+t]=level*Math.cos(2*Math.PI*t*90/rate)*Math.exp(-t/(rate*.019));
  }
  return {length:pcm.length,sampleRate:rate,numberOfChannels:1,getChannelData:()=>pcm};
};
const a=samples(41),b=samples(23);
const left=readEdge(a,true),right=readEdge(b,false);
test('edge alignment follows audio phase, not just duration or fixed crossfade',()=>{
  for(const [length,style] of [[.82,'short'],[1.82,'flow'],[3.82,'long']] as const){
    const plan=planJoin(left,right,style)!;
    assert.equal(plan.bpm,120);
    assert.equal(plan.overlap,left.rate*length);
    const {firstB}=renderRange(left,right,plan,true);
    assert.equal((firstB+.23*left.rate-.41*left.rate)%(.50*left.rate),0);
  }
  const late=readEdge(samples(30),false);
  assert.equal(planJoin(left,late,'flow')!.overlap,1.89*left.rate);
});
test('a conflicting tempo, one impulse or a silent tail never authorize a blend',()=>{
  for(const edge of [readEdge(samples(23,62),false),readEdge(samples(23,3000),false),
      readEdge(samples(23,50,.08),false),readEdge(samples(23,50,0),false)]){
    assert.equal(planJoin(left,edge,'flow'),undefined);
  }
  const quiet={...left,rms:left.rms.slice(0,-60).concat(Array(60).fill(0))};
  assert.equal(planJoin(quiet,right,'long'),undefined);
});
test('unbalanced/dense vocals are not forced under one another',()=>{
  const dense=(edge:Edge)=>({...edge,rms:edge.rms.map(x=>.26+x)});
  assert.equal(planJoin(dense(left),dense(right),'flow'),undefined);
});
test('mixed sample rates, nonfinite PCM, malformed bins and oversized pairs rejected before render',()=>{
  assert(!validEdge({...left,peak:[NaN,...left.peak.slice(1)]}));
  assert(!validEdge({...left,rms:[1]}));
  assert(!validEdge({...left,frames:79999}));
  for(const e of [{...right,rate:44100,frames:44100*20},{...right,frames:right.rate*599}])
    assert.equal(planJoin(left,e,'flow'),undefined);
  assert.throws(()=>readEdge(samples(3,50,.75,2),false));
});
test('correlated HOT impulses span different bin widths without a clipped overlap',()=>{
  for(const hz of [8000,22050,44100,48000]){
    const x=samples(41,50,.997,15,hz),y=samples(23,50,.997,15,hz);
    const plan=planJoin(readEdge(x,true),readEdge(y,false),'long')!;
    for(let k=0;k<plan.overlap;k++){
      const u=k/plan.overlap;
      const value=gainAt(plan.out,u)*x.getChannelData()[x.length-plan.overlap+k]+
        gainAt(plan.into,u)*y.getChannelData()[k];
      assert(Math.abs(value)<.99999);
    }
  }
});
test('preview is the exact excerpt of the pair; no trimmed intro/tail with original selected',async()=>{
  const signal=new AbortController().signal;
  for(const j of [undefined,planJoin(left,right,'flow')]){
    const preview=await renderPcm(a,b,left,right,j,false,signal);
    const full=await renderPcm(a,b,left,right,j,true,signal);
    const {start,end}=renderRange(left,right,j,false);
    assert.equal(full.size,44+(a.length+b.length-(j?.overlap??0))*4);
    assert.deepEqual(new Uint8Array(await full.slice(44+4*start,44+4*end).arrayBuffer()),
      new Uint8Array(await preview.slice(44).arrayBuffer()));
  }
});
test('cancellation does not publish half a file',async()=>{
  const job=new AbortController();job.abort();
  await assert.rejects(renderPcm(a,b,left,right,planJoin(left,right,'flow'),true,job.signal),/cancel/);
});

test('two clearly pitched sustained notes a semitone apart do not blend, unknown is not a guessed key',()=>{
  const tone=(hz:number)=>sustainedPitch(Array.from({length:4096},(_,i)=>.3*Math.sin(i*2*Math.PI*hz/2048)));
  assert.equal(tone(440),9);
  assert.equal(tone(466.16),10);
  assert.equal(tone(0),undefined);
  const a={...left,sustained:tone(440)};
  assert.equal(planJoin(a,{...right,sustained:tone(466.16)},'flow'),undefined);
  assert.equal(planJoin(a,{...right,sustained:tone(311.13)},'flow'),undefined);
  assert(planJoin(a,{...right,sustained:tone(659.25)},'flow'));
});
