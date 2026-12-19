import assert from 'node:assert/strict';
import test from 'node:test';
import {queueDragEdge} from '../../src/services/playback/queueDragEdge81';
import {coverRoomGradient} from '../../src/services/artwork/playerRoom';

test('edge scroll advances only at the edges, reverses, and clamps to list bounds',()=>{
  const low=queueDragEdge(358,360,405,3400,16);
  assert(low>405 && low<423);
  assert(queueDragEdge(4,360,low,3400,16)<low);
  assert.equal(queueDragEdge(180,360,low,3400,16),low);
  assert.equal(queueDragEdge(-20,360,2,3400,16),0);
  assert.equal(queueDragEdge(380,360,3038,3400,16),3040);
  assert.equal(queueDragEdge(380,360,0,350,16),0);
  assert.equal(queueDragEdge(0,0,1,350,16),1);
});

test('room follows the actual ragged cover colors with a dark legible anchor',()=>{
  const red=coverRoomGradient({primary:'#aa3927',secondary:'#b7692f',corners:['#d45237','#701011','#222222','#aa382c']});
  const blue=coverRoomGradient({primary:'#2763a8',secondary:'#2f69b7',corners:['#3359d4','#114a80','#252525','#204aab']});
  assert.notDeepEqual(red,blue);
  assert(parseInt(red[0].slice(1,3),16)>parseInt(red[0].slice(5,7),16));
  assert(parseInt(blue[0].slice(5,7),16)>parseInt(blue[0].slice(1,3),16));
  const bright=coverRoomGradient({primary:'#ffffff',secondary:'#eeeeee',corners:['#ffffff']});
  assert(parseInt(bright[0].slice(1,3),16)<120);
});
