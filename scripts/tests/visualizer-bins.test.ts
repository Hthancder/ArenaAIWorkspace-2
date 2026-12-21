// Only the native boundary is stubbed. Drive the engine's real spectrum paths.
import test from 'node:test';
import assert from 'node:assert/strict';
const stub = (name: string, exports: unknown) => {
  const path = require.resolve(name);
  require.cache[path] = { id:path, filename:path, loaded:true, exports } as NodeModule;
};
stub('react-native', { Platform:{OS:'web'}, AppState:{currentState:'active',addEventListener:()=>({remove(){}})} });
stub('expo-audio', {});
stub('../../modules/holysic-dsp', {HolySicDSP:null});
stub('../../modules/holysic-audio-session', {HolySicAudioSessionModule:null});
const engine = require('../../src/services/audio/audioEngine').audioEngine;
const heard: number[][] = [];
engine.emitSpectrum = (bands: number[]) => heard.push(bands);

test('WebAudio reuses only its input bins and invalidates on rate, size and unsubscribe', () => {
  const reads = new Set<Float32Array>();
  engine.webAudio = engine.analyserEl = {paused:false};
  let floor = -27;
  for (const [sr,n] of [[44100,2048],[48000,2048],[48000,1024],[44100,2048]]) {
    const before = reads.size;
    engine.audioCtx = {sampleRate:sr};
    engine.analyser = {fftSize:n, frequencyBinCount:n/2, getFloatFrequencyData(bins:Float32Array) {
      assert.equal(bins.length,n/2);
      reads.add(bins);
      bins.fill(floor);
    }};
    floor = -27;
    engine.pollWebAnalyser();
    const first = heard.at(-1)!;
    const earlier = first.slice();
    assert.ok(first.some(v=>v>0));
    floor = -Infinity;
    engine.pollWebAnalyser();
    assert.deepEqual(first,earlier);
    assert.deepEqual(heard.at(-1),new Array(32).fill(0));
    assert.equal(reads.size,before+1);
  }
  engine.updateSampling();
  assert.equal(engine.spectrumPlan,undefined);
});

test('JS PCM fallback: warm FFT agrees with cold, no stereo leakage into the next silent frame', () => {
  const run = (sr:number, n:number, stereo:boolean, silence=false) => {
    engine.sampleRate = sr;
    engine.lastSpectrumAt = 0;
    engine.srSince = 0;
    const channels = Array.from({length:stereo?2:1},(_,j)=>({
      frames: Array.from({length:n+7},(_,i)=>silence ? 0 : .45*Math.sin((i-j)*Math.PI/19))
    }));
    engine.onPcmSample(channels);
    return heard.at(-1)!;
  };
  let last;
  for (const [sr,n] of [[22050,256],[32000,512],[44100,1024],[48000,1024],[88200,2048],[96000,4096],[44100,256]]) {
    run(sr,n,true);
    const pcm = engine.spectrumPlan.pcm;
    assert.notEqual(pcm,last);
    assert.deepEqual(run(sr,n,false,true),new Array(32).fill(0));
    const warm = run(sr,n,false);
    assert.equal(engine.spectrumPlan.pcm,pcm);
    engine.updateSampling();
    assert.deepEqual(run(sr,n,false),warm);
    assert.ok(warm.some(v=>v>0));
    last = engine.spectrumPlan.pcm;
  }
});
