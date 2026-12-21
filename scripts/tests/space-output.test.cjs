const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const {engine}=require('../../src/services/spaces/engine'),{empty}=require('../../src/services/spaces/model');
const {makeGate}=require('../../src/services/spaces/gate');
test('G3/G6 old iOS without volume APIs: no stale route from resume failure or a late sample-rate callback',async t=>{
  const events={};let finish,mode='Headphones';
  const native={
    getRoute(){if(!mode)throw Error('interrupted');return {outputs:[{type:mode}]}},
    addListener(k,f){events[k]=f},
    setPreferredSampleRate:()=>new Promise(done=>{finish=done}),
    resetPreferredSampleRate:async()=>native.getRoute(),
  };
  const orig=Module._load;let AudioOutput,off;
  try{
    Module._load=function(id,p,...args){
      if(p?.filename.endsWith('/audio/audioOutput.ts')){
        if(id==='react-native')return {AppState:{addEventListener(k,f){events[k]=f}},Platform:{OS:'ios'}};
        if(id.endsWith('/holysic-audio-session'))return {HolySicAudioSessionModule:native};
      }
      return orig.call(this,id,p,...args);
    };
    AudioOutput=require('../../src/services/audio/audioOutput').AudioOutput;
    off=AudioOutput.subscribe(()=>{});
  }finally{Module._load=orig}
  t.mock.timers.enable({apis:['setTimeout']});
  assert.equal(AudioOutput.snapshot().route.outputs[0].type,mode);
  const rate=AudioOutput.matchSampleRate(44100);
  const stale=AudioOutput.snapshot().route;
  mode='';events.change('active');
  assert.equal(AudioOutput.snapshot().route,null);
  mode='Speaker';events.onRouteChange(native.getRoute());
  finish(stale);await rate;
  assert.equal(AudioOutput.snapshot().route.outputs[0].type,'Speaker');
  t.mock.timers.tick(710);
  assert.equal(AudioOutput.snapshot().route.outputs[0].type,'Speaker');
  const first=AudioOutput.matchSampleRate(48000),late=finish;
  const second=AudioOutput.matchSampleRate(96000);
  finish(native.getRoute());await second;
  late(stale);await first;
  assert.equal(AudioOutput.snapshot().requestedRate,96000);
  assert.equal(AudioOutput.snapshot().route.outputs[0].type,'Speaker');
  const outstanding=AudioOutput.matchSampleRate(88200);
  await AudioOutput.reset();
  finish(stale);await outstanding;
  assert.equal(AudioOutput.snapshot().requestedRate,0);
  assert.equal(AudioOutput.snapshot().route.outputs[0].type,'Speaker');
  off();
});
test('G3/C3 fresh evidence independently of visual locks, cleared instantly on loss or background',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let port,seen=[];
  const gate=makeGate(()=>driver.refresh());
  const driver=engine(()=>new Date(2026,11,14,8),x=>seen.push(x.port),gate,x=>{port=x});
  driver.foreground(true,'Headphones');driver.load({...empty,manual:null});
  t.mock.timers.tick(1999);assert.equal(port,undefined);t.mock.timers.tick(1);assert.equal(port,'Headphones');
  const release=gate.hold();
  driver.route('Speaker');assert.equal(port,undefined);
  t.mock.timers.tick(500);driver.route('Headphones');t.mock.timers.tick(1999);assert.equal(port,undefined);
  t.mock.timers.tick(1);assert.equal(port,'Headphones');
  driver.route('Speaker');t.mock.timers.tick(2000);assert.equal(port,'Speaker');
  assert.deepEqual(seen,['Headphones']);
  driver.foreground(false);assert.equal(port,undefined);
  driver.foreground(true,'Headphones');release();t.mock.timers.tick(1999);
  assert.equal(port,undefined);assert.deepEqual(seen,['Headphones']);
  t.mock.timers.tick(1);assert.equal(port,'Headphones');
  assert.deepEqual(seen,['Headphones','Headphones']);
});
