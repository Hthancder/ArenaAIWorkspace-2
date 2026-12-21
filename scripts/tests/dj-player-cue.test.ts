import test from 'node:test';
import assert from 'node:assert/strict';
import {checkCue,cueArgs,cueResult,destination,lyricCues,type PlayerSnapshot} from '../../src/services/ai-dj/playerPlan';
const paused:PlayerSnapshot={stamp:'same',timer:'off',title:'Studio',artist:'A',reading:{state:'paused',positionSec:45,durationSec:125}};
test('A cue has units, not authority',()=>{
 for(const [action,min,max] of [['seek',0,86399],['back',1,86399],['forward',1,86399],['sleep',1,1439],['cancel_sleep',0,0],['end_of_track',0,0]] as const){
  for(const amount of [min,max]){
   assert(cueArgs.parse({action,amount}).ok); assert(!cueArgs.parse({action,amount,apply:true}).ok);
  }
  for(const amount of [min-1,max+1,NaN,null,'5',3.5])assert(!cueArgs.parse({action,amount}).ok);
 }
 assert(!cueResult.parse({status:'applied'}).ok);
});
test('A relative cue is resolved at tap, not at proposal; do not clamp to the wrong moment',()=>{
 const forward={action:'forward',amount:20} as const;
 assert.equal(checkCue(forward,paused,paused),'preview');
 assert.equal(destination(forward,58),78);
 assert.equal(destination({action:'back',amount:11},34),23);
 assert.equal(destination({action:'seek',amount:0},34),0);
 assert.equal(checkCue(forward,paused,{...paused,reading:{...paused.reading,positionSec:105}}),'range');
 assert.equal(checkCue({action:'back',amount:46},paused,paused),'range');
 assert.equal(checkCue({action:'seek',amount:125},paused,paused),'range');
 assert.equal(checkCue(forward,paused,{...paused,reading:{state:'playing'}}),'unavailable');
 assert.equal(checkCue(forward,paused,{...paused,stamp:'other'}),'changed');
});
test('A changed timer or live/unknown duration does not silently become an end cue',()=>{
 const cancel={action:'cancel_sleep',amount:0} as const;
 assert.equal(checkCue(cancel,paused,paused),'unchanged');
 assert.equal(checkCue(cancel,paused,{...paused,timer:'end'}),'changed');
 assert.equal(checkCue({action:'end_of_track',amount:0},paused,{...paused,reading:{state:'playing'}}),'unavailable');
 assert.equal(checkCue({action:'sleep',amount:2},paused,undefined),'changed');
});
test('Lyrics are resolved locally, for this recording and its measured lines only',()=>{
 const query={action:'lyric',amount:0,phrase:'tua may luot qua'};
 assert(cueArgs.parse(query).ok);
 for(const bad of [{amount:1},{phrase:'...'},{phrase:''},{phrase:'x'.repeat(141)},{action:'seek'},{index:1}]){
  assert(!cueArgs.parse({...query,...bad}).ok);
 }
 const lyrics={trackId:'studio',synced:true,lines:[
  {text:'Tựa mây',startSec:10},{text:'lướt qua đây',startSec:11},
  {text:'Tựa mây lướt qua',startSec:23,estimated:true},
  {text:'Tựa mây lướt qua',startSec:28},
 ]} as Parameters<typeof lyricCues>[0];
 assert.equal(lyricCues(lyrics,'live',1.5,33,query.phrase),undefined);
 assert.deepEqual(lyricCues(lyrics,'studio',1.5,33,query.phrase),[11.5,29.5]);
 assert.deepEqual(lyricCues(lyrics,'studio',1.5,16,query.phrase),[11.5]);
 assert.deepEqual(lyricCues(lyrics,'studio',1.5,33,'unrelated'),[]);
});
