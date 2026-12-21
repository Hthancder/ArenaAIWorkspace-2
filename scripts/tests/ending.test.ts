import test from 'node:test';
import assert from 'node:assert/strict';
import {afterVocals,canFinish,closingAt,closingEffect} from '../../src/services/playback/ending';
import {parseLrcText,tryYouLyPlusLyrics} from '../../src/services/lyrics/lyricsService';
import {resolveLook,snapshotLook} from '../../src/services/playback/playerLook';
import {DEFAULT_PREFERENCES,PLAYER_STYLE_META} from '../../src/constants/preferences';

const lines=parseLrcText('[00:02]{agent:v1}<00:02>A<00:13>\n[00:06]{agent:v2}<00:06>B<00:09>\n[00:16]').lines;
test('duet, instrumental boundary and offset use the longest sounding voice',()=>{
  assert.equal(afterVocals(lines,.5,26),14.2);
  assert.equal(afterVocals(lines,-1,26),12.7);
});
test('a backing note can outlast the lead',()=>{
  const bg={...lines[0],isBackground:true,startSec:8,endSec:14,words:[{text:'a',startSec:9,endSec:17}]};
  assert.equal(afterVocals([...lines,bg],0,30),17.7);
});
test('no second transition in a short tail, no estimated final line or corrupt timings',()=>{
  assert.equal(afterVocals(lines,0,16),null);
  assert.equal(afterVocals([{...lines[0],estimated:true}],0,40),null);
  assert.equal(afterVocals([],0,40),null);
  assert.equal(afterVocals(lines,NaN,40),null);
  assert.equal(afterVocals(parseLrcText('[00:10]Xin chào').lines,0,40),null);
});
test('ignore radio, session placeholder, crossfade, adjacent album and short sounds',()=>{
  assert.equal(canFinish(120,120,false,false,0),true);
  assert.equal(canFinish(120,120,true,false,0),false);
  assert.equal(canFinish(180,0,false,false,0),false);
  assert.equal(canFinish(120,120,false,false,3),false);
  assert.equal(canFinish(120,120,false,true,0),false);
  assert.equal(canFinish(4,4,false,false,0),false);
});
test('closure is bounded and reversible, with no stale values after seek',()=>{
  assert.deepEqual([1,50,98,100,101,0].map(t=>closingAt(t,100)),[0,0,0,1,0,0]);
  assert.ok(closingAt(99.7,100)>closingAt(99.3,100));
});
test('saved override and session override do not change the main motion switch',()=>{
  const p={...DEFAULT_PREFERENCES,playerLooks:{global:{ending:false},'list:a':{ending:true}}};
  assert.equal(resolveLook(p).ending,false);
  assert.equal(resolveLook(p,null,'a').ending,true);
  assert.equal(resolveLook(p,null,'a',snapshotLook({ending:false})).ending,false);
  assert.deepEqual(snapshotLook({ending:'off'} as any),{});
});

import {repriseLine,repriseLength} from '../../src/services/playback/ending';
test('reprise keeps the last lead through a trailing harmony and a rest',()=>{
  const bg={...lines[1],startSec:10,endSec:17,isBackground:true};
  const coda=[lines[0],lines[1],bg,{...bg,text:'♪',isBackground:false}];
  assert.equal(repriseLine(coda),1);
  assert.equal(afterVocals(coda,0,30),17.7);
  assert.equal(repriseLine([bg]),0);
  assert.equal(repriseLine([{...bg,text:' ••• '}]),-1);
  assert.equal(repriseLine([]),-1);
});
test('short instrumental tails leave room for the final shutter',()=>{
  assert.equal(repriseLength(16.5,20),2.35);
  assert.equal(repriseLength(30,31),0);
  assert.equal(repriseLength(8,100),6.5);
});

test('explicit, malformed and unbounded vocal endings are not interchangeable',()=>{
  const time=(raw:string)=>afterVocals(parseLrcText(raw).lines,0,40);
  assert.equal(time('[00:10]<00:10>Held<00:16>'),16.7);
  assert.equal(time('[00:10]Held\n[00:16]♪'),16.7);
  assert.equal(time('[00:10]<00:10>Held'),null);
  assert.equal(time('[00:10]<00:10>Held<00:09>'),null);
  const coda='\n[00:09]{agent:v2}<00:09>Answer<00:12>\n[00:20]♪';
  assert.equal(time('[00:05]{agent:v1}Holding'+coda),null);
  assert.equal(time('[00:05]{agent:v1}<00:05>Holding<00:17.50>'+coda),18.2);
  assert.equal(time('[00:05]{bg}Unbounded'+coda),null);
  assert.equal(afterVocals([{...lines[0],endSec:-1}],0,40),null);
  assert.equal(afterVocals([{...lines[0],endSec:17,words:[
    {text:'held',startSec:5,endSec:19},{text:'last',startSec:16,endSec:17},
  ]}],0,40),19.7);
});

test('both explicit and style-driven endings work independently on each surface',()=>{
  const legacy: Record<string,string>={
    CINEMATIC:'iris',GALLERY:'sleeve',LIQUID:'ripple',FLAGSHIP:'settle',POSTER:'settle',TYPOGRAPHY:'lyric-dim',
  };
  for(const {id} of PLAYER_STYLE_META){
    assert.equal(closingEffect('auto',id),legacy[id]||'off');
    assert.equal(closingEffect('auto',id,true),'lyric-dim');
    for(const choice of ['off','iris','ripple','fade'] as const){
      assert.equal(closingEffect(choice,id),choice);
      assert.equal(closingEffect(choice,id,true),choice);
    }
  }
});

test('scope overrides are per phase; old switches, presets and deliberate Off survive',()=>{
  const item={id:'one',title:'One',artist:'A',artworkUrl:'',durationSec:50,albumId:'z',source:'itunes' as const};
  const prefs={...DEFAULT_PREFERENCES,playerLooks:{
    global:{motion:true,ending:false,vocalTail:'reprise',coverEnd:'iris'},
    'album:itunes:z':{vocalTail:'line',coverEnd:'fade'},'list:p':{coverEnd:'off'},
    'song:one':{vocalTail:'off'},
  } as const};
  const legacy=resolveLook({...DEFAULT_PREFERENCES,playerLooks:{global:{ending:false}}},item);
  assert.deepEqual([legacy.ending,legacy.vocalTail,legacy.coverEnd],[false,'reprise','auto']);
  const scoped=resolveLook(prefs,item,'p');
  assert.deepEqual([scoped.ending,scoped.vocalTail,scoped.coverEnd],[false,'off','off']);
  assert.deepEqual([scoped.sources.ending,scoped.sources.vocalTail,scoped.sources.coverEnd],['global','song:one','list:p']);
  const session=resolveLook(prefs,item,'p',{ending:true,coverEnd:'auto'});
  assert.deepEqual([session.vocalTail,session.coverEnd,session.ending,session.sources.coverEnd],['off','auto',true,'session']);
  assert.equal(snapshotLook(session).vocalTail,'off');
  assert.equal(snapshotLook(session).coverEnd,'auto');
  const broken={ending:1,vocalTail:'legacy',coverEnd:'auto-ish'} as any;
  assert.deepEqual(snapshotLook(broken),{});
  assert.deepEqual(resolveLook(prefs,item,'p',broken),scoped);
  const reset=resolveLook({...prefs,playerLooks:{...prefs.playerLooks,'song:one':{}}},item);
  assert.deepEqual([reset.vocalTail,reset.coverEnd,reset.sources.vocalTail],['line','fade','album:itunes:z']);
});

test('offline legacy display-only durations do not become a guessed ending',()=>{
  const old={...parseLrcText('[00:10]Held').lines[0]};
  delete old.endEstimated;
  assert.equal(afterVocals([old],0,40),null);
  assert.equal(afterVocals([{...old,id:'ylp-0',endSec:14}],0,40),null);
  assert.equal(afterVocals([{...old,id:'manual'}],0,40),16.7);
});
test('provider display fallbacks are not a measured vocal endpoint',async()=>{
  const fetch=globalThis.fetch;
  try {
    for(const [item,expected] of [
      [{time:10000,text:'Held'},null],
      [{time:10000,text:'Held',duration:4000},14.7],
      [{time:10000,text:'Held',duration:4000,syllabus:[{text:'Held',time:11000}]},null],
      [{time:10000,text:'Held',duration:4000,syllabus:[{text:'Held',time:11000,duration:6000}]},17.7],
    ] as const){
      globalThis.fetch=async()=>new Response(JSON.stringify({lyrics:[item]}));
      const result=await tryYouLyPlusLyrics('A','B',40);
      assert.ok(result?.lines.length);
      assert.equal(afterVocals(result.lines,0,40),expected);
    }
  } finally {
    globalThis.fetch=fetch;
  }
});

import {lyricsFromText} from '../../src/services/lyrics/lyricsService';
import {copyTiming,lyricsToLrc} from '../../src/services/lyrics/lyricWords';
import {batchWordTiming} from '../../src/services/lyrics/lrcEdit';
import {markVocalEnd} from '../../src/services/lyrics/vocalMarker';

test('copy from an offline parsed source never promotes the 450 ms last-word placeholder',()=>{
  for (const [line,expected] of [
    ['[01:20.00]<01:20.00>Chờ <01:21.00>anh',null],
    ['[01:20.00]<01:20.00>Chờ <01:21.00>anh<01:23.00>',84],
    ['[01:20.00]<01:20.00>Chờ <01:21.00>anh<01:19.00>',null],
    ['[01:20.00]{agent:Lan}{bg}<01:20.00>Chờ <01:21.00>anh\n[01:22.00]{agent:Duy}<01:22.00>Tôi<01:23.00>',null],
    ['[01:20.00]{agent:Lan}{bg}<01:20.00>Chờ <01:21.00>anh<01:22.00>\n[01:22.00]{agent:Duy}<01:22.00>Tôi<01:23.00>',84],
  ] as const) {
    const source=lyricsFromText(line,120)!;
    const copy=copyTiming(lyricsToLrc(source),300,-100);
    const target=lyricsFromText(copy,120)!;
    assert.equal(afterVocals(source.lines,.3,120),expected);
    const t=afterVocals(target.lines,-.1,120);
    if(expected===null) assert.equal(t,null,copy);
    else assert.ok(t!==null&&Math.abs(t-expected)<.001,copy);
    assert.equal(target.lines[0].agent,source.lines[0].agent);
    assert.equal(target.lines[0].isBackground,source.lines[0].isBackground);
    assert.equal(lyricsToLrc({...source,editText:line}),line);
  }
  const legacy=lyricsFromText('[00:10]<00:10>Hát <00:11>nữa',40)!;
  delete legacy.lines[0].endEstimated;
  assert.equal(afterVocals(lyricsFromText(lyricsToLrc(legacy),40)!.lines,0,40),null);
});
test('word estimates do not write a vocal end or overwrite an authored one',()=>{
  const old='[00:02]Ca sĩ\n[00:10]Hát lại';
  const estimated=batchWordTiming(old,40,'estimate');
  assert.equal(estimated.count,2);
  assert.equal(afterVocals(lyricsFromText(estimated.text,40)!.lines,0,40),null);
  const hand='[00:02]Ca sĩ\n[00:10]<00:10>Hát <00:11>lại<00:16.58>';
  const preserved=batchWordTiming(hand,40,'estimate');
  assert.ok(preserved.text.endsWith('<00:16.58>'));
  assert.ok(Math.abs(afterVocals(lyricsFromText(preserved.text,40)!.lines,0,40)!-17.28)<.001);
});
test('mark the actual vocal boundary, accounting for file offset and player delay once',()=>{
  const text='[ar:Test]\r\n[offset:500]\r\n[00:03]Lá rơi\r\n[00:10]Còn ngân';
  for(const delay of [.3,-.475]){
    const out=markVocalEnd(text,16,delay,40)!;
    assert.equal(out,text+'\r\n[00:'+(delay===.3?'16.20':'16.975')+']♪');
    assert.ok(Math.abs(afterVocals(lyricsFromText(out,40)!.lines,delay,40)!-16.7)<.001);
    assert.equal(markVocalEnd(out,18,delay,40),null,'do not duplicate');
  }
  for(const time of [2,9.8,NaN,Infinity,40,41])assert.equal(markVocalEnd(text,time,.3,40),null);
  assert.equal(markVocalEnd(text+'\nHết',16,.3,40),null);
  assert.equal(markVocalEnd('[00:10]<00:10>Hát<00:18>',16,0,40),null);
  assert.equal(markVocalEnd('[00:10]{agent:An}A\n[00:11]{agent:Lê}B',16,0,40),null,'unbounded harmony');
  assert.equal(markVocalEnd('[00:10]<00:10>Hát <00:18>nữa',16,0,40),null);
});

test('a measured phrase without per-word times survives a provider-to-editor copy',()=>{
  const data=lyricsFromText('[00:10]Hát nữa',40)!;
  Object.assign(data.lines[0],{id:'ylp-0',endSec:14.285,endEstimated:false});
  const copy=lyricsFromText(lyricsToLrc(data),40)!;
  assert.equal(copy.wordSynced,false);
  assert.equal(copy.lines[0].text,'Hát nữa');
  assert.equal(afterVocals(copy.lines,0,40),14.285+.7);
  data.lines[0].endEstimated=true;
  assert.equal(afterVocals(lyricsFromText(lyricsToLrc(data),40)!.lines,0,40),null);
});

test('trimming a copied verse cannot promote an earlier display-only word end',()=>{
  for(const end of ['', '<00:03.25>']){
    const text='[00:02]<00:02>Xin <00:03>chào'+end+'\n[00:03.25]Tôi';
    const exported=lyricsToLrc(lyricsFromText(text,40)!);
    const cut=lyricsFromText(exported.split('\n')[0],40)!;
    assert.equal(afterVocals(cut.lines,0,40),end ? 3.25+.7 : null);
  }
});
