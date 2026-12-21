import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveVideoFit,flipVideoFit,editVideoTiming} from '../../src/services/video/mvFit';
import {liveLyricsEffect,DEFAULT_PREFERENCES} from '../../src/constants/preferences';
import type {DownloadedTrackMeta} from '../../src/types/music';
import {downloadStorageMix,downloadBytes} from '../../src/services/download/downloadLibrary';
import {applyTaps} from '../../src/services/lyrics/tapBatch';
import {parseLrcLine, editWords} from '../../src/services/lyrics/lrcEdit';

test('portrait shortcuts maintain inheritance or an intentional landscape override',()=>{
  const p={...DEFAULT_PREFERENCES,mvFullFit:'contain' as const,mvLandscapeFit:'inherit' as const};
  const cover={...p,...flipVideoFit(p,false)};
  assert.equal(resolveVideoFit(cover,true),'cover');
  assert.equal(cover.mvLandscapeFit,'inherit');
  assert.deepEqual(flipVideoFit(cover,true),{mvLandscapeFit:'contain'});
  assert.equal(resolveVideoFit({...cover,mvLandscapeFit:'contain'},false),'cover');
  assert.deepEqual(flipVideoFit({...p,mvLandscapeFit:'cover'},false),{mvFullFit:'cover'});
});
test('MV offsets accumulate, constrain range, and reset only the exact track',()=>{
  let p={mvOffsetAll:0,mvOffsets:{studio:100,live:-250}} as Pick<typeof DEFAULT_PREFERENCES,'mvOffsetAll'|'mvOffsets'>;
  for(let i=0;i<8;i++)p={...p,...editVideoTiming(p,'live',50)};
  assert.deepEqual(p,{mvOffsetAll:0,mvOffsets:{studio:100,live:150}});
  assert.deepEqual(editVideoTiming(p,'live','reset'),{mvOffsets:{studio:100}});
  assert.equal(editVideoTiming({...p,mvOffsetAll:10000},null,50),undefined);
  assert.equal(editVideoTiming(p,null,NaN),undefined);
});
test('restored effects keep their original IDs and do not become the default',()=>{
  assert.deepEqual(['typewriter','glow','depth','focus','rain'].map(x=>liveLyricsEffect(x)),['typewriter','glow','depth','focus','rain']);
  assert.equal(DEFAULT_PREFERENCES.lyricsEffect,'lift');
  assert.equal(liveLyricsEffect('flip'),'scramble');
  assert.equal(liveLyricsEffect('app'),'app');
});
test('a late hold from a previous pass cannot overwrite the retimed syllable',()=>{
  const original='[00:03.00]hello world\n[00:11.00]second line';
  const result=applyTaps(original,[
    {k:'word',line:0,i:0,t:4},{k:'word',line:0,i:0,t:5},
    {k:'hold',line:0,i:0,t:9,start:4},
    {k:'word',line:0,i:1,t:7},
  ],20);
  const words=editWords(parseLrcLine(result.text.split('\n')[0]));
  assert.equal(words[0].start,5);
  assert.ok(words[0].end===null||words[0].end<=7,result.text);
  assert.equal(words[1].start,7);
  assert.ok(result.text.endsWith('[00:11.00]second line'));
});

test('an actual hold after the start batch still updates the exact syllable',()=>{
  const first=applyTaps('[00:01.00]hello world\n[00:11.00]second line',[{k:'word',line:0,i:0,t:4}],20);
  const next=applyTaps(first.text,[{k:'hold',line:0,i:0,t:6,start:4}],20);
  const firstWord=editWords(parseLrcLine(next.text.split('\n')[0]))[0];
  assert.equal(firstWord.start,4);
  assert.equal(firstWord.end,6);
});

test('download capacity groups saved audio labels without calling the remainder AAC',()=>{
  const row=(qualityLabel:string,sizeBytes:number,other:Partial<DownloadedTrackMeta>={})=>
    ({qualityLabel,sizeBytes,...other} as DownloadedTrackMeta);
  const rows=[
    row('FLAC · 16-bit / 44.1 kHz',4200,{artworkBytes:850,artworkLocalUri:'blob:cover'}),
    row('Opus 160 kbps',1200),
    row('AAC 320 kbps',1000,{artworkBytes:420}),
    row('M4A · Files',1100),
    row('FLAC / AAC',512),
    row('AAC preview',25),
    row('FLAC',NaN),
  ];
  const split=downloadStorageMix(rows);
  assert.deepEqual(split,{lossless:4200,compressed:2200,unlabelled:1637,cover:850});
  assert.equal(Object.values(split).reduce((a,b)=>a+b,0),rows.reduce((n,x)=>n+downloadBytes(x),0));
});
