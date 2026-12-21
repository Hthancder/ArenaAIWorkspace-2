import { test } from 'node:test';
import assert from 'node:assert/strict';
import { influence, musicDefaults, musicPalette, readable, readMusicSettings } from '../../src/theme/musicColors';
import type { ArtworkPalette } from '../../src/constants/theme';
import { mix, luminance } from '../../src/theme/colorMath';

const base: ArtworkPalette = {
  accent:'#E9C98B', seed:'#ABABAB', surface:'#222222', container:'#333333',
  onContainer:'#FFFFFF', onAccent:'#000000', glow:'#FFFFFF44',
  gradient:['#352828','#302020','#060609'],appleMesh:['#352828','#302020','#202020','#07070B']
};
const cover = {...base,accent:'#99DDFF',surface:'#163045',seed:'#00AAFF'};
test('new install blends, existing preferences retain their appearance',()=>{
  assert.deepEqual(readMusicSettings({}),musicDefaults);
  assert.equal(readMusicSettings({accentColor:'dynamic'}).musicColorMode,'legacy');
  assert.deepEqual(readMusicSettings({...musicDefaults,musicBase:'#FFF',musicInfluence:NaN}),musicDefaults);
  assert.equal(readMusicSettings({musicInfluence:120}).musicInfluence,100);
});
test('blend uses independent foreground and background proportions',()=>{
  const p=musicPalette(musicDefaults,base,cover);
  assert.equal(p.accent,mix(base.accent,cover.accent,.35));
  assert.equal(p.surface,mix(base.surface,cover.surface,.15));
});
test('theme and zero custom need no sample, even if an old one is available',()=>{
  for (const musicColorMode of ['theme','custom'] as const) {
    const s={...musicDefaults,musicColorMode,musicInfluence:0};
    assert.equal(influence(s),0);
    assert.deepEqual(musicPalette(s,base,cover),musicPalette(s,base));
  }
});
test('full custom follows art, missing cover restores fallback',()=>{
  const s={...musicDefaults,musicColorMode:'art' as const};
  assert.deepEqual(musicPalette(s,base,cover),musicPalette({...s,musicColorMode:'custom',musicInfluence:100},base,cover));
  assert.equal(musicPalette(s,base,null).accent,base.accent);
});
test('light and dark button labels exceed 4.5:1 even for extreme colours',()=>{
  for (const light of [true,false]) for (const accent of ['#000000','#FFFFFF','#FFFF00','#0000FF','#777777']) {
    const p=readable({...base,accent},light);
    const [lo,hi]=[luminance(p.accent),luminance(p.onAccent)].sort((a,b)=>a-b);
    assert.ok((hi+.05)/(lo+.05)>=4.5);
  }
});
