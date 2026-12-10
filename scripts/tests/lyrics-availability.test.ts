import assert from 'node:assert/strict';
import test from 'node:test';
import {lyricsAvailability as explain} from '../../src/components/player/lyricsAvailability';
const imported={live:false,disabled:false,device:true,online:true};
test('on-device absence never implies an online search or retry when connectivity returns',()=>{
 for(const online of [false,true]){
  assert.match(explain({...imported,online},false),/aren’t sent/);
  assert.match(explain({...imported,online},true,true),/Trên máy/);
 }
});
test('saved disabled status, ordinary offline and unknown online result are distinct',()=>{
 assert.match(explain({...imported,disabled:true},false,true),/saved choice/);
 assert.match(explain({...imported,device:false,online:false},false),/offline/);
 assert.equal(explain({...imported,device:false},false),'No lyrics loaded for this song.');
 assert.match(explain({...imported,device:false},true),/chưa tải/);
});
