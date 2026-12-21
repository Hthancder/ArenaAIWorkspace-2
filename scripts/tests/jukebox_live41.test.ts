import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineOf,locateTimeline,timelineSeek} from '../../src/services/audio/jukeboxTimeline';
import {readEdge,renderTimeline,renderPcm} from '../../src/services/audio/pairedPcm';
import {planJoin} from '../../src/services/audio/phraseJoin';

function synth(offset:number,rate=22050,duration=15){
  const p=new Float32Array(duration*rate);
  for(let k=offset;k<duration;k+=.5){
    const start=Math.round(k*rate);
    for(let j=0;j<rate*.06&&start+j<p.length;j++)
      p[start+j]=.83*Math.cos(2*Math.PI*79*j/rate)*Math.exp(-j/(rate*.022));
  }
  return {length:p.length,sampleRate:rate,numberOfChannels:1,getChannelData:()=>p};
}
function plan(){
  const a=synth(.41),b=synth(.23),c=synth(.32);
  const j=planJoin(readEdge(a,true),readEdge(b,false),'flow')!;
  const k=planJoin(readEdge(b,true),readEdge(c,false),'flow')!;
  const edges=[readEdge(a,true),readEdge(b,true),readEdge(c,false)];
  return {media:[a,b,c],joins:[j,k],edges,t:timelineOf(edges,[j,k])};
}
test('one real clock publishes A → B → C, preserves original positions/durations and clamps seeks to occurrence',()=>{
  const {t}=plan(),rate=t.rate;
  assert.equal(locateTimeline(t,0).index,0);
  for(let i=1;i<t.spans.length;i++){
    const s=t.spans[i];
    assert.equal(locateTimeline(t,(s.publish-1)/rate).index,i-1);
    assert.deepEqual(locateTimeline(t,s.publish/rate),{
      index:i,time:(s.inFrame+s.publish-s.start)/rate,duration:15});
    assert.equal(locateTimeline(t,timelineSeek(t,i,0)).index,i);
    assert.equal(locateTimeline(t,timelineSeek(t,i,99)).index,i);
  }
});
test('assembled real PCM has both original approved transition renders, with no clipping',async()=>{
  const {media,joins,edges,t}=plan();
  const stop=new AbortController().signal;
  const actual=await renderTimeline(media,t,joins,stop);
  assert.equal(actual.size,44+4*t.frames);
  for(const [i,join] of joins.entries()){
    const pair=await renderPcm(media[i],media[i+1],edges[i],edges[i+1],join,true,stop);
    const src=t.spans[i].outFrame-join.overlap;
    const out=t.spans[i+1].start;
    const len=join.overlap*4;
    const normalized=async(x:Blob)=>new Uint8Array(await x.arrayBuffer());
    assert.deepEqual(await normalized(actual.slice(44+4*out,44+4*out+len)),
      await normalized(pair.slice(44+4*src,44+4*src+len)));
  }
  const pcm=new Int16Array(await actual.slice(44).arrayBuffer());
  let max=0;
  for(const v of pcm)max=Math.max(max,Math.abs(v));
  assert(max<32767);
});
test('reject overlapping three-deck spans, wrong rate, no output from cancelled pre-render',async()=>{
  const {media,joins,edges,t}=plan();
  assert.throws(()=>timelineOf(edges,[joins[0]]),/shape/);
  assert.throws(()=>timelineOf([edges[0],{...edges[1],frames:joins[0].overlap}],joins.slice(0,1)),/shape/);
  assert.throws(()=>timelineOf([edges[0],{...edges[1],rate:44100}],joins.slice(0,1)),/shape/);
  const cancel=new AbortController();cancel.abort();
  await assert.rejects(renderTimeline(media,t,joins,cancel.signal),/cancel/);
});
