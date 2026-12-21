import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {sceneMotion} from '../../src/services/ui/sceneMotion';
import {canShowEnding,closingAt} from '../../src/services/playback/ending';
test('quick dissolves, soft lifts, still and motion reduction settle immediately',()=>{
  const [still,quick,soft,rich]=(['off','low','medium','high'] as const).map(x=>sceneMotion(x));
  assert.deepEqual(still,{tabMs:0,rise:0,fadeFrom:1,artMs:0,crop:1});
  assert.equal(quick.rise,0);
  assert.equal(quick.crop,1);
  assert.ok(quick.tabMs<soft.tabMs && quick.artMs<soft.artMs);
  assert.ok(soft.rise>0 && soft.crop>1 && rich.rise>soft.rise);
  assert.equal(sceneMotion('high',true),still);
  assert.equal(sceneMotion('medium',true),still);
  assert.equal(sceneMotion('low',true),still);
});
test('a chosen visual close applies to a clean album boundary, not to an actual blend',()=>{
  for(const effect of ['auto','off','iris','fade','ripple'] as const) {
    assert.equal(canShowEnding('gapless',effect),!['auto','off'].includes(effect));
    for(const reason of ['jukebox','overlap','duration','live'] as const)
      assert.equal(canShowEnding(reason,effect),false);
  }
  assert.equal(closingAt(43.2,45),0);
  assert.ok(closingAt(44.7,45)>closingAt(44,45));
  assert.equal(closingAt(0,45),0);
});
