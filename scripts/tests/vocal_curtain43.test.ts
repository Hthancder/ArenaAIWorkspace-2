import test from 'node:test';
import assert from 'node:assert/strict';
import {lyricsFromText} from '../../src/services/lyrics/lyricsService';
import {CLOSE_SECONDS,VOCAL_CURTAIN_SECONDS,closingAt,lyricCurtainDuration,lyricTailTiming} from '../../src/services/playback/ending';
import {resolveLook,snapshotLook} from '../../src/services/playback/playerLook';
import {DEFAULT_PREFERENCES} from '../../src/constants/preferences';
import type {Track} from '../../src/types/music';

const track:Track={id:'exact-a',source:'itunes',title:'Bờ nước',artist:'Ngân Hà',artworkUrl:'',durationSec:44};
const verse='[00:01]Giữa hai mùa\n[00:10]{agent:v1}<00:10>Bóng mây <00:12>trên đồi<00:17.00>\n[00:12.75]{agent:v2}{bg}<00:12.75>Mặt nước còn dịu<00:19.25>\n[00:23]♪';
function sheet(raw=verse, id=track.id) {
  return {...lyricsFromText(raw,track.durationSec)!,trackId:id};
}

test('both lyric surfaces use the longest duet tail and one manual offset',()=>{
  const data=sheet('[offset:400]\n'+verse);
  const result=lyricTailTiming(data,track,-.15,44);
  assert.equal(result?.line,1);
  assert.ok(result&&Math.abs(result.at-19.40)<.001); // 19.25 − embedded .4 − manual .15 + .7
  assert.equal(data.lines[2].isBackground,true);
  assert.equal(data.lines[3].text,'♪');
});

test('an unbounded backing/lead, stale track, plain lyric, radio or live stream cannot close the lyric stage',()=>{
  const unknown=sheet('[00:04]{agent:v1}Câu dở\n[00:07]{agent:v2}<00:07>Câu sau<00:09>\n[00:18]♪');
  const unknownLast=sheet('[00:01]Một con sóng nhỏ\n[00:08]<00:08>Còn ngân');
  for(const data of [unknown,unknownLast,sheet(verse,'other-edition'),{...sheet(),synced:false},null,undefined])
    assert.equal(lyricTailTiming(data,track,0,44),null);
  assert.equal(lyricTailTiming(sheet(),{...track,isLive:true},0,44),null);
  assert.equal(lyricTailTiming(sheet(),{...track,source:'radio'},0,44),null);
});

test('one short tail has only its audio ending; a valid instrumental stage lands before the final cover',()=>{
  assert.equal(lyricTailTiming(sheet(),track,0,22),null);
  assert.ok(closingAt(21.65,22)>.5);
  const out=lyricTailTiming(sheet(),track,0,44);
  assert.ok(out && out.at+VOCAL_CURTAIN_SECONDS<44-CLOSE_SECONDS);
  assert.equal(closingAt(out!.at+VOCAL_CURTAIN_SECONDS,44),0);
  assert.equal(lyricTailTiming(sheet(),track,NaN,44),null);
  assert.equal(lyricTailTiming(sheet(),track,0,Infinity),null);
});

test('curtain persists at its own scope, old defaults and deliberate Off still compose',()=>{
  const old=resolveLook(DEFAULT_PREFERENCES,track);
  assert.equal(old.vocalTail,'reprise');
  const changed=snapshotLook({vocalTail:'curtain'});
  assert.deepEqual(changed,{vocalTail:'curtain'});
  const patch={...DEFAULT_PREFERENCES,playerLooks:{global:{coverEnd:'iris'},'song:exact-a':changed}} as const;
  const resolved=resolveLook(patch,track);
  assert.equal(resolved.vocalTail,'curtain');
  assert.equal(resolved.coverEnd,'iris');
  assert.equal(resolved.sources.vocalTail,'song:exact-a');
  assert.equal(resolveLook(patch,track,undefined,{vocalTail:'off'}).vocalTail,'off');
  assert.equal(resolveLook(patch,{...track,id:'exact-b'}).vocalTail,'reprise');
  assert.equal(resolveLook({...patch,playerLooks:{...patch.playerLooks,global:{ending:false}}},track).ending,false);
});


test('gapless preserves an early coda, blends require room before the actual seam',()=>{
  const data=sheet();
  for(const [block,cf,at,expected] of [
    ['gapless',5,undefined,true],['overlap',23,undefined,false],
    ['overlap',9,undefined,true],['jukebox',0,22,false],['jukebox',0,31,true],
    ['jukebox',0,undefined,false],['live',0,undefined,false],['duration',0,undefined,false],
  ] as const){
    const limit=lyricCurtainDuration(44,block,cf,at);
    assert.equal(!!lyricTailTiming(data,track,0,limit),expected,block);
  }
});
