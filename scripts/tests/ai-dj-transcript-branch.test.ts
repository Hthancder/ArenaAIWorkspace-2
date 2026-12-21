import assert from 'node:assert/strict';
import { listSessions, normalizeSession, type AiDjSession } from '../../src/services/ai-dj/sessions';
import { planAiDjRewind } from '../../src/services/ai-dj/transcriptBranch';
const e=(id:string,role:'user'|'assistant',text:string)=>({id,role,text});
const entries=[e('0','user','keep me'),{...e('1','assistant','scoped'),scopeVersion:1 as const,privateScopes:['library'] as const,
 privateRecipient:'https://example.test'},e('2','user','old A'),{...e('3','assistant','derived'),proposal:{trackIds:['secret']}},e('4','user','B')];
const original:AiDjSession={id:'session',title:'old A',createdAt:2,updatedAt:5,turns:entries};
const other:AiDjSession={...original,id:'other',title:'untouched',turns:[]};
const base={stored:[original,other],entries,originalId:'session',anchorId:'2',vi:false,now:7};
let count=0;function test(n:string,fn:()=>void){fn();count++;console.log('✓ '+n)}
test('inclusive deletion in the same session; no fork, draft, cards, summary, title or archived future',()=>{
 const r=planAiDjRewind(base);assert.ok(r.ok);assert.equal(r.removed,3);assert.equal(r.sessions.length,2);
 assert.equal(r.session.id,original.id);assert.equal(r.sessions[1],other);assert.equal(r.session.createdAt,2);
 assert.equal(r.session.title,'keep me');assert.deepEqual(r.session.turns.map(t=>t.text),['keep me','scoped']);
 for(const needle of ['old A','"B"','derived','proposal','secret','branchDraft','branchSourceId'])assert.ok(!JSON.stringify(r.session).includes(needle));
});
test('rewind of first turn persists an intentionally empty session, with no stale auto-title',()=>{
 const r=planAiDjRewind({...base,anchorId:'0'});assert.ok(r.ok);assert.deepEqual(r.session.turns,[]);
 assert.equal(r.session.title,'New conversation');assert.equal(listSessions(r.sessions)[0].id,'session');
 assert.equal(normalizeSession(JSON.parse(JSON.stringify(r.session)))?.rewound,true);
});
test('refuse deleted, changed, stale, or assistant target; cannot revive another writer’s transcript',()=>{
 for(const input of [{...base,stored:[]},{...base,anchorId:'3'},{...base,anchorId:'gone'},
 {...base,stored:[{...original,turns:[...entries,e('9','user','changed')]}]}])assert.equal(planAiDjRewind(input).ok,false);
});
test('new provenance remains and unknown old assistant turns never gain a scope marker',()=>{
 const raw=[...entries];raw[1]=e('1','assistant','legacy');const r=planAiDjRewind({...base,entries:raw,stored:[{...original,turns:raw}]});
 assert.ok(r.ok);assert.equal(r.session.turns[1].scopeVersion,undefined);
 const k=planAiDjRewind(base);assert.ok(k.ok);assert.equal(k.session.turns[1].scopeVersion,1);assert.deepEqual(k.session.turns[1].privateScopes,['library']);
});
test('absolute rewind after both legacy limits preserves every preceding turn without restoring a discarded suffix',()=>{
 const longer=Array.from({length:384},(_,i)=>e(String(i),i%2?'assistant':'user','message '+i));
 const session=normalizeSession({...original,localMessageCap:100,turns:longer})!;
 assert.equal(session.turns.length,384);assert.equal(normalizeSession({...session,localMessageCap:undefined})!.turns.length,384);
 const result=planAiDjRewind({...base,entries:longer,stored:[session],anchorId:'170'});assert.ok(result.ok);
 assert.equal(result.session.turns.length,170);assert.deepEqual(result.session.turns.map(x=>x.text),longer.slice(0,170).map(x=>x.text));
 assert.equal(planAiDjRewind({...base,entries:longer,stored:[{...session,turns:longer.slice(-40)}],anchorId:'80'}).ok,false);
 assert.equal(planAiDjRewind({...base,entries:longer,stored:[result.session],anchorId:'180'}).ok,false);
});
console.log(count+'/'+count+' passed');
