import assert from 'node:assert/strict';
import test from 'node:test';
import {checkRange,inputDay,journalMatches,prepareJournalGrant} from '../../src/services/ai-dj/journalGrant';
import {parseJournal,type JournalPage} from '../../src/services/library/journal';
import {listeningCalendar} from '../../src/services/library/listeningCalendar';
import type {ListeningEvent} from '../../src/types/music';

const day='2026-12-12',first='2026-12-11',now=+new Date(2026,11,13,9),at=+new Date(2026,11,12,7);
const page=(d=day):JournalPage=>parseJournal(d,JSON.stringify({schema:1,day:d,version:2,
  saved:{text:'HS_PRIVATE_E5 · Trời mưa',version:1,mood:'calm',photos:[d+'~t~hsprivatephoto'],updatedAt:at},
  draft:{text:'HS_DRAFT_E5',mood:'blue',version:2,base:1,photos:[],updatedAt:at+1}}));
const plays=(id='private-event')=>{
  const event:ListeningEvent={id,playedAt:at,listenedSec:120,track:{id:'private-track',title:'Khúc mưa',artist:'Artist',durationSec:240,source:'local',artworkUrl:''}};
  return listeningCalendar([event],()=>false,now);
};
const statsOnly={stats:true,note:false},noteOnly={stats:false,note:true},none={stats:false,note:false};

test('E5: dates require a real ordered calendar window; search looks only at saved bodies and the local range',()=>{
  assert.equal(inputDay(' 2/3/2026 '),'2026-03-02');
  assert.equal(inputDay('2024-02-29'),'2024-02-29');
  for(const [from,through] of [['2025-02-29',day],[day,first],[day,'2026-12-13'],['',day]])assert.throws(()=>checkRange(from,through,day));
  const notes=[page(),page(first),page('2026-12-10')];
  const result=journalMatches(first,day,day,'troi mua',notes,plays());
  assert.equal(JSON.stringify(result.refs),JSON.stringify([{day},{day:first}]));
  assert.deepEqual(journalMatches(first,day,day,'HS_DRAFT_E5',notes,plays()).refs,[]);
  assert.deepEqual(journalMatches(first,first,day,'Khúc',notes,plays()).refs,[]);
  assert.deepEqual(journalMatches(first,day,day,'Khúc',notes,undefined).refs,[]);
  assert.deepEqual(journalMatches(first,day,day,'Khúc',notes,plays()).refs,[{day}]);
});

test('E5: reference identity is per draft and single-use. Reject cloned, crossed, duplicate and stale handles',()=>{
  const start=()=>journalMatches(first,day,day,'',[page(),page(first)],plays());
  const a=start(),b=start();
  assert.throws(()=>a.choose([b.refs[0]],page));
  assert.throws(()=>a.choose([{day}],page));
  assert.throws(()=>a.choose([a.refs[0],a.refs[0]],page));
  assert.throws(()=>b.choose(b.refs,day=>({...page(day),version:3}),plays()));
  const c=start();
  assert.throws(()=>c.choose(c.refs,page,plays('different-event')));
  assert.deepEqual(a.choose(a.refs,page,plays()),[page(),page(first)]);
  assert.throws(()=>a.choose(a.refs,page,plays()));
});

test('E5: no secrets in aggregate payload, no hidden widening, one POST per fresh preview',()=>{
  const preview=prepareJournalGrant([page()],true,plays());
  const fields=[{...statsOnly}];
  const once=preview.approve('  Lời gợi ý?  ',fields);
  fields[0].note=true;
  assert.deepEqual(JSON.parse(once.payload),{question:'Lời gợi ý?',days:[{day,summary:['1 bài · 1 lượt','2 phút','Nghe lâu nhất: Khúc mưa · Artist']}]});
  assert.equal(once.notes,false);assert.equal(once.listening,true);
  once.consume([page()],plays());
  assert.throws(()=>once.consume([page()],plays()));
  assert.throws(()=>preview.approve('retry',[noteOnly]));
  const pending=prepareJournalGrant([page(),page(first)],true,plays());
  const note=pending.approve('Ask',[none,noteOnly]);
  assert.deepEqual(JSON.parse(note.payload),{question:'Ask',days:[{day:first,note:'HS_PRIVATE_E5 · Trời mưa'}]});
  assert.equal(note.listening,false);
  pending.retire();assert.throws(()=>note.consume([page(),page(first)],plays()));
  const noStats=prepareJournalGrant([page()],true);
  assert.throws(()=>noStats.approve('Ask',[statsOnly]));
  assert.throws(()=>noStats.approve('Ask',[none]));
});

test('E5: expiry is permanent on deletion/recreation, changed saved text, draft, history, source or day',()=>{
  for(const [fresh,calendar] of [
    [{...page(),saved:null},plays()],[{...page(),version:4},plays()],
    [{...page(),draft:null},plays()],[{...page(),saved:{...page().saved!,text:'another'}},plays()],
    [page(first),plays()],[page(),plays('recreated')],[page(),undefined],
  ] as const){
    const preview=prepareJournalGrant([page()],true,plays());
    const ticket=preview.approve('Ask',[noteOnly]);
    assert.throws(()=>ticket.consume([fresh],calendar));
    assert.throws(()=>preview.assertFresh([page()],plays()));
  }
});
