import test from 'node:test';
import assert from 'node:assert/strict';
import {findThreadMessages} from '../../src/services/ai-dj/chatMessageActions';
import {planChatFork} from '../../src/services/ai-dj/transcriptBranch';
import {normalizeSession,aiDjShareableHistory,type AiDjSessionTurn} from '../../src/services/ai-dj/sessions';

const question=(text:string):AiDjSessionTurn=>({role:'user',text});
const reply=(text:string):AiDjSessionTurn=>({role:'assistant',text,scopeVersion:1});
const session=(turns:AiDjSessionTurn[])=>normalizeSession({id:'original',title:'Future answer',turns,
  createdAt:10,updatedAt:25,revision:'abc'})!;
const source=session([question('Mưa đầu mùa'),reply('Đêm\nnhạc ở Huế'),{...question('Đổi bài'),messageOnly:true},
  {...reply('Đổi ca sĩ'),messageOnly:true},question('Sau này')]);
test('a question fork does not store the draft, expose a later title, or inherit the original ID',()=>{
  const copy=planChatFork(source,2,true)!;
  assert.deepEqual(copy.session.turns,source.turns.slice(0,2));
  assert.equal(copy.draft,'Đổi bài');assert.equal(copy.messageOnly,true);
  assert.equal(copy.session.title,'Nhánh · Mưa đầu mùa');
  assert.notEqual(copy.session.id,source.id);assert.equal(copy.session.revision,undefined);
  assert.equal(source.turns.length,5);
});
test('reply fork includes selected reply but keeps one-message boundaries and old private memory scopes',()=>{
  const memory={...reply('private'),privateScopes:['memory'] as const,privateRecipient:'recipient'};
  const s=session([question('Old note'),memory,...source.turns]);
  const fork=planChatFork(s,5,false)!;
  assert.equal(fork.draft,'');assert.equal(fork.session.turns.length,6);
  assert.deepEqual(fork.session.turns,s.turns.slice(0,6));
  assert.equal(aiDjShareableHistory(fork.session.turns,'recipient').some(x=>['private','Đổi bài','Đổi ca sĩ'].includes(x.content)),false);
});
test('fork rejects bad indices, imported, too large, uncertain or private anchors',()=>{
  for(const t of [{...question('hidden'),fromFile:true},question('w'.repeat(2001)),
    {...question('pending'),delivery:'unconfirmed'}, {...reply('private'),privateScopes:['memory']},
    {...reply('cut'),interrupted:true,interruptedRecipient:'recipient'}] as AiDjSessionTurn[]){
    assert.equal(planChatFork(session([t]),0,true),undefined);
  }
  for(const i of [-1,NaN,2.5,source.turns.length])assert.equal(planChatFork(source,i,true),undefined);
  assert.equal(planChatFork(source,0,true)?.session.turns.length,0);
});
test('thread search scans every page newest first, with speaker and accent filters',async()=>{
  const s=session([...source.turns,...Array.from({length:1024},(_,i)=>question('Tin '+i)),reply('Mưa ĐẦU mùa')]);
  assert.deepEqual((await findThreadMessages(s,'mua dau','all',()=>true)).map(m=>m.index),[1029,0]);
  assert.equal((await findThreadMessages(s,'dem nhac','assistant',()=>true))[0].match,'Đêm nhạc');
  assert.equal((await findThreadMessages(s,'mua','user',()=>true)).length,1);
  assert.equal((await findThreadMessages(s,'tin','all',()=>false)).length,0);
  assert.equal((await findThreadMessages(s,'   ','all',()=>true)).length,0);
});
test('search preserves decomposed Vietnamese marks, skips legacy/private replies',async()=>{
  const word='Đà Nẵng'.normalize('NFD');
  const s=session([reply('🌧️ '+word+'!'),{role:'assistant',text:word},{...reply(word),privateScopes:['library']}]);
  const rows=await findThreadMessages(s,'da nang','all',()=>true);
  assert.equal(rows.length,1);assert.equal(rows[0].match,word);assert.equal(rows[0].after,'!');
});
