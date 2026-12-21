import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {recentPublicLists,sameList,publicAnswerSource,listOrdinal,explicitRank,answerProjection,unsupportedWrite} from '../../src/services/ai-dj/catalogueTurn';
import type {Track} from '../../src/types/music';

const entry=(id:string,edition='Live')=>({
  id,role:'assistant' as const,text:'Hãy tra nhạc jazz',scopeVersion:1 as const,
  catalogueEvidence:{authority:'a',byStep:new Map([[1,[{
    row:{key:'hidden-key',title:'Góc trời',artist:'Tú',edition},
    track:{id:'hidden-id',url:'https://example.invalid/audio'} as unknown as Track
  }]]])},
  trace:{total:1,steps:[{phase:'done',tool:'dj-search-catalogue',count:1,ordinal:1}]}
});

test('position clarification never grants an action or claims a song count, clock, playing queue or saved library',()=>{
  for(const s of ['Lấy bài thứ ba','Nghe bài 3', 'song #3', 'the third track','3rd result'])assert.equal(listOrdinal(s),3);
  for(const s of ['Tìm 3 bài','Bài sau nhé', 'Bài 3:15','Trong hàng chờ: bài 3','third song in my queue','bài số 3 yêu thích'])assert.equal(listOrdinal(s),undefined);
  assert.deepEqual(explicitRank('Bài 3 rồi bài 1, đúng thứ tự nhé'),[3,1]);
  for(const s of ['Bài 3 rồi bài 1','Skip song 3, song 1 in that order','Bài 3 rồi bài 3, đúng thứ tự','Theo thứ tự bài 3 rồi bài 2 lúc 7h'])assert.equal(explicitRank(s),undefined);
});

test('same-name editions stay independent, an intervening private/replaced list fences its predecessor',()=>{
  const a=entry('a'), b=entry('b','Studio');
  const [first,second]=recentPublicLists([a,b],'a');
  assert.equal(first.rows[0].row.edition,'Live');
  assert.equal(second.rows[0].row.edition,'Studio');
  assert.equal(sameList(first,recentPublicLists([entry('a')],'a')[0]),false);
  assert.equal(sameList(first,recentPublicLists([a],'a')[0]),true);
  for(const blocked of [{privateScopes:['library']},{fromFile:true as const},{delivery:'unconfirmed'},{proposal:{}},{catalogueEvidence:{...b.catalogueEvidence,authority:'other'}}]){
    assert.equal(recentPublicLists([a,{...b,...blocked}],'a').length,0);
  }
});

test('a public answer is recoverable only with a complete, visible and trusted search; row keys and transport never leave',()=>{
  const e={...entry('a'),role:'user' as const,delivery:'unconfirmed',taskOutcome:'interrupted'};
  const source=publicAnswerSource(e,'a')!;
  assert.match(answerProjection(source)!,/Góc trời/);
  assert.doesNotMatch(answerProjection(source)!,/hidden|https:|example\.invalid/);
  assert.equal(publicAnswerSource(e,'b'),undefined);
  for(const override of [{privateScopes:['memory']},{taskOutcome:'stopped'},{trace:{...e.trace,total:2}},
    {trace:{total:2,steps:[...e.trace.steps,{phase:'done',tool:'dj-suggest-memory',ordinal:2}]}}]){
    assert.equal(publicAnswerSource({...e,...override},'a'),undefined);
  }
  assert.equal(unsupportedWrite('Đã thêm 3 bài vào hàng chờ.'),true);
  assert.equal(unsupportedWrite('I added tracks to your queue.'),true);
  assert.equal(unsupportedWrite('Mình thấy bản Live hợp hơn.'),false);
});
