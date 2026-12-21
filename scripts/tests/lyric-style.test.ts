import assert from 'node:assert/strict';
import test from 'node:test';
import type {HolySicPreferences} from '../../src/constants/preferences';
import {lyricType, phraseTiming, phraseMotionDuration, remapLyricTypes, singingVoices, toneOf, validFamily, vocalLayout, voicePair} from '../../src/services/lyrics/lyricStyle';
import {lyricsFromText, parseLrcText} from '../../src/services/lyrics/lyricsService';

test('all six Vietnamese tones survive NFC and NFD', () => {
  const input = ['ma','má','mà','mả','mã','mạ'];
  for (const normalization of ['NFC','NFD'] as const) {
    assert.deepEqual(input.map(x=>toneOf(x.normalize(normalization))),
      ['level','acute','grave','hook','tilde','dot']);
    assert.equal(toneOf('giữa'.normalize(normalization)), 'tilde');
    assert.equal(toneOf('nguyện'.normalize(normalization)), 'dot');
  }
});
test('distinct song IDs get independent fonts, and fall back after a reset', () => {
  const prefs = {lyricsSize:'M',lyricFamily:'serif',lyricPoints:24,
    songLyricTypes:{'song:a':{size:31,family:'file-12345678.ttf'}}} as unknown as HolySicPreferences;
  assert.deepEqual(lyricType(prefs,'a'), {size:31,family:'file-12345678.ttf'});
  assert.deepEqual(lyricType(prefs,'b'), {size:24,family:'serif'});
  assert.deepEqual(lyricType(prefs), lyricType(prefs,'b'));
  assert.deepEqual(lyricType({...prefs,songLyricTypes:{}},'a'), lyricType(prefs));
});
test('old sizes and malformed imports are safe', () => {
  assert.deepEqual(['S','M','L'].map(lyricsSize=>lyricType({lyricsSize} as HolySicPreferences).size),[21,25,30]);
  assert.equal(validFamily('file-../../../path.ttf'),false);
  assert.equal(validFamily('file-01234567.otf'),true);
  assert.equal(validFamily('https://example.org/font.ttf'),false);
  assert.deepEqual(lyricType({lyricPoints:Infinity} as HolySicPreferences),{family:'app',size:25});
  assert.equal(lyricType({lyricPoints:99} as HolySicPreferences).size,42);
  assert.equal(lyricType({lyricPoints:3} as HolySicPreferences).size,16);
});
test('simultaneous vocals and a backing entry retain both leads until the next boundary', () => {
  const lines = lyricsFromText('[00:02]{agent:v2}Trời\n[00:02]{agent:v1}Mây\n[00:03]{bg}Gió\n[00:05]{agent:both}Về',20)!.lines;
  const layout = vocalLayout(lines);
  assert.deepEqual(layout.sides,['right','left','center','center']);
  assert.deepEqual(layout.ends.slice(0,3),[5,5,5]);
  assert.deepEqual(layout.overlaps,[[],[0],[0,1],[]]);
  assert.deepEqual(voicePair(lines,2,[0,1]),{lead:0,partner:1});
});
test('backing voice does not replace the lead in the small player, in either order', () => {
  for (const data of ['[00:01]A\n[00:01]{agent:v2}{bg}B','[00:01]{bg}{agent:v2}B\n[00:01]A']) {
    const {lines} = parseLrcText(data);
    const pair = voicePair(lines,1,vocalLayout(lines).overlaps[1]);
    assert.equal(lines[pair.lead].text,'A');
    assert.equal(lines[vocalLayout(lines).cueLead[0]].text,'A');
    assert.equal(lines[pair.partner!].text,'B');
  }
});
test('held word keeps its own end across another singer, offset and joined syllables', () => {
  const {lines} = lyricsFromText('[offset:100]\n[00:01]{agent:Lan}<00:01>Hel<00:02>lo<00:05>\n[00:03]{agent:Minh}B\n[00:06]C',20)!;
  assert.equal(lines[0].text,'Hello');
  assert.equal(lines[0].words![1].endSec,4.9);
  const layout = vocalLayout(lines);
  assert.equal(layout.ends[0],4.9);
  assert.deepEqual(layout.sides.slice(0,2),['left','right']);
  assert.deepEqual(layout.overlaps,[[],[0],[]]);
});
test('untimed text stays untimed and adjacent solo lines do not overlap', () => {
  assert.equal(lyricsFromText('mưa\ngió',10)?.synced,false);
  const {lines} = parseLrcText('[00:01]a\n[00:03]b');
  assert.deepEqual(vocalLayout(lines).overlaps,[[],[]]);
  assert.deepEqual(vocalLayout(lines).sides,[undefined,undefined]);
});
test('large coincident groups have a bounded working set and retain the foreground', () => {
  const lines = Array.from({length:5000}, (_,i)=>({id:String(i),text:'a',startSec:2,isBackground:i>0}));
  const layout = vocalLayout(lines);
  assert.ok(layout.overlaps.every(group=>group.length<=4));
  assert.equal(voicePair(lines,4999,layout.overlaps[4999]).lead,0);
});

test('simultaneous lines move as a single cue and retain their own end times', () => {
  const {lines} = parseLrcText('[00:01]a\n[00:03]{agent:v1}<00:03>b<00:05>\n[00:03]{agent:v2}c\n[00:06]d');
  const layout = vocalLayout(lines);
  assert.deepEqual(layout.cues,[0,1,1,2]);
  assert.deepEqual(layout.cueStarts,[1,3,6]);
  assert.deepEqual(layout.cueLead,[0,1,3]);
  assert.deepEqual(layout.ends.slice(1,3),[5,6]);
});

test('song typography follows in-app moves even when the old names are reused', () => {
  const a = {family:'serif' as const,size:24};
  const b = {family:'mono' as const,size:19};
  const original = {'song:lf:a':a,'song:lf:b':b};
  const moved = remapLyricTypes(original,{'lf:b':{id:'lf:c'},'lf:a':{id:'lf:b'}});
  assert.deepEqual(moved,{'song:lf:b':a,'song:lf:c':b});
  assert.equal(remapLyricTypes(original,{'lf:a':{id:'lf:a'}}), original);
});

test('a short response fades before the longer lead and returns on rewind', () => {
  const {lines} = parseLrcText('[00:01]{agent:v1}<00:01>A<00:07>\n[00:02]{agent:v2}<00:02>B<00:04>\n[00:08]C');
  const layout = vocalLayout(lines);
  assert.deepEqual(singingVoices(layout,1,4),[0]);
  assert.deepEqual(singingVoices(layout,1,3),[0,1]);
  assert.deepEqual(singingVoices(layout,1,7),[]);
});

import { copyTiming } from '../../src/services/lyrics/lyricWords';
test('copy preserves effective word timing across different player delays', () => {
  const line='[00:03.000]<00:03.000>Gió <00:03.500>qua<00:04.000>';
  const raw='[offset:+100]\r\n'+line;
  assert.equal(copyTiming(raw,80,80),raw);
  assert.equal(copyTiming(line,80,0),'[offset:-80]\n'+line);
  const copy=copyTiming(raw,300,-100);
  assert.equal(copy,'[offset:-300]\r\n'+line);
  const word=(text:string)=>lyricsFromText(text,10)!.lines[0].words![1].startSec;
  assert.equal(Math.round(word(copy)*1000)-100,Math.round(word(raw)*1000)+300);
});


test('phrase pacing uses the time to the next distinct cue at the actual playback rate', () => {
  assert.equal(phraseMotionDuration(2,2.1,1),0);
  assert.equal(phraseMotionDuration(2,2.22,2),0);
  assert.equal(phraseMotionDuration(2,2.6,1),396);
  assert.equal(phraseMotionDuration(2,2.6,2),198);
  assert.equal(phraseMotionDuration(2,8,1),500);
  assert.equal(phraseMotionDuration(2,undefined,1),460);
});

test('a timed phrase meets the first syllable without replaying a late seek', () => {
  assert.equal(Math.round(phraseTiming(5,4.85,1,500)!.delay),80);
  assert.equal(phraseTiming(5,5.1,1,500)?.delay,0);
  assert.ok((phraseTiming(5,5.25,1,500)?.phase??0)>.2);
  assert.equal(phraseTiming(5,5.8,1,500),null);
  assert.equal(phraseTiming(5,4.6,1,500),null);
  assert.equal(phraseTiming(5,5.1,1,100),null);
});
