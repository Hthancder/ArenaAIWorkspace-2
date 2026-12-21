import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track,ResolvedStream} from '../../src/types/music';
import {
  bindScheduleOutput,playScheduledRecording,type ScheduleOutput,
} from '../../src/services/ai-dj/schedulePlayback';
import {
  recordingFor,registerScheduledLibrary,type PlayIssue,
} from '../../src/services/ai-dj/scheduledTrack';

const track:Track={id:'audius-live',source:'audius',title:'Đường về',artist:'An Nhiên',
  album:'Live',artworkUrl:'',durationSec:215};
const stream:ResolvedStream={url:'https://example.invalid/live.wav',source:'audius',
  sourceLabel:'Audius',qualityLabel:'Full',codec:'WAV',diagnostics:[]};
const pick=recordingFor(track,'audius')!;
const localPick=recordingFor(track,'download','original')!;

test('scheduled exact track: retries preparation only, no replay past arm',async(t)=>{
  const scenarios=[
    {fail:'resolve',expect:'started',reads:1,stage:1,publish:1},
    {fail:'stream',expect:'started',reads:2,stage:1,publish:1},
    {fail:'load',expect:'started',reads:2,stage:2,publish:1},
    {fail:'loadTwice',expect:'unavailable',reads:2,stage:2,publish:0},
    {fail:'changedDuringRead',expect:'changed',reads:1,stage:0,publish:0},
    {fail:'revokedOnRace',expect:'changed',reads:1,stage:1,publish:0},
    {fail:'wrongFingerprint',expect:'changed',reads:1,stage:1,publish:0},
    {fail:'newUserPlay',expect:'busy',reads:1,stage:1,publish:0},
    {fail:'offline',expect:'offline',reads:1,stage:1,publish:0},
    {fail:'preview',expect:'unavailable',reads:1,stage:0,publish:0},
    {fail:'otherAppAfterRetry',expect:'otherAudio',reads:2,stage:2,publish:0},
    {fail:'loadLocal',expect:'unavailable',reads:1,stage:1,publish:0},
    {fail:'arm',expect:'unavailable',reads:1,stage:1,publish:0},
    {fail:'audible',expect:'uncertain',reads:1,stage:1,publish:1},
    {fail:'publishException',expect:'uncertain',reads:1,stage:1,publish:1},
  ] as const;
  for(const testCase of scenarios)await t.test(testCase.fail,async()=>{
    const {fail}=testCase;
    const want=fail==='loadLocal'?localPick:pick;
    const stored={...want};let checked=0,reads=0,stages=0,published=0,lease=0,arms=0;
    let authorized=true,exact=true,generation=0,outputIssue:PlayIssue|undefined;
    let cleanups=0;
    const close=registerScheduledLibrary({
      local:async()=>[want],sources:()=>['audius'],search:async()=>[],listen:async()=>{},probe:async()=>'ready',
      resolve:async(approved)=>{
        checked++;
        assert.deepEqual(approved,stored);
        if(checked===1&&fail==='resolve')return 'failed';
        return {
          pick:checked===2&&fail==='wrongFingerprint'?recordingFor({...track,id:'audius-studio',album:'Studio'},'audius')!:approved,
          track,current:()=>exact,
          ...(want.source==='download'?{uri:'blob:mine'}:{}),
        };
      },
    });
    const output:ScheduleOutput={
      guard:()=>({check:()=>outputIssue,attach:()=>outputIssue}),
      state:()=>undefined,
      capture:()=>{const origin=generation;return ()=>generation===origin},
      borrow:()=>{
        assert.equal(lease,0);lease++;
        return ()=>{assert.equal(lease,1);lease--};
      },
      stream:async(source)=>{
        assert.deepEqual(source.pick,stored);reads++;
        if(reads===1&&fail==='changedDuringRead'){exact=false;return;}
        if(reads===1&&fail==='stream')return;
        return fail==='preview'?{...stream,isPreview:true}:stream;
      },
      stage:async(_stream,picked)=>{
        assert.equal(picked.id,track.id);assert.equal(lease,1);stages++;
        if(stages===1){
          if(fail==='revokedOnRace')authorized=false;
          if(fail==='newUserPlay')generation++;
          if(fail==='offline')outputIssue='offline';
          if(['load','loadTwice','loadLocal','revokedOnRace','newUserPlay','offline','wrongFingerprint','otherAppAfterRetry'].includes(fail))
            return 'unavailable';
        }else if(fail==='loadTwice')return 'unavailable';
        else if(fail==='otherAppAfterRetry')outputIssue='otherAudio';
        return {stream,ready:()=>true,dispose(){cleanups++},async arm(){
          arms++;return fail==='arm'?'unavailable':undefined;
        }};
      },
      publish(publishedTrack){assert.equal(publishedTrack.id,track.id);assert.equal(lease,0);published++;
        if(fail==='publishException')throw Error('handoff stopped')
      },
      audible:async()=>fail!=='audible',
    };
    const unmount=bindScheduleOutput(output);
    try{
      assert.equal(await playScheduledRecording(want,async()=>authorized),testCase.expect);
      assert.deepEqual([reads,stages,published,lease],[testCase.reads,testCase.stage,testCase.publish,0]);
      assert(arms<=1);
      assert.equal(cleanups,+(fail==='arm'||fail==='otherAppAfterRetry'));
    }finally{unmount();close()}
  });
});
