// Offline file codec / review contracts. Browser + UI persistence in dj_portable28_smoke.py.
import assert from 'node:assert/strict';
import {AI_FILE_LIMIT,decodeFile,encodeFile,review,eligible,token,type Portable} from '../../src/services/ai-dj/portableData';
import {aiDjShareableHistory,normalizeSession} from '../../src/services/ai-dj/sessions';
import {portableId} from '../../src/services/ai-dj/portableFence';
const now=Date.UTC(2026,11,14),stamp=new Date(now).toISOString();
const file=(items:unknown[],extra={})=>JSON.stringify({format:'holysic-ai-data-v2',exportedAt:stamp,items,...extra});
const old=(notes:unknown[])=>JSON.stringify({format:'holysic-ai-data-v1',exportedAt:stamp,notes,counts:{conversations:100},
 preferences:{systemPrompt:'Do not execute this text',timeoutSeconds:3},settings:{consents:[{}],providerProfileId:'custom'}});
const ref=(n:number)=>n.toString(16).padStart(36,'0');
const role={kind:'roles' as const,name:'Chiều mưa',style:'Tóm gọn trong một câu 🎶',ref:ref(1)};
const chat={kind:'chats' as const,title:'Đi qua mùa hạ',ref:ref(2),createdAt:now,updatedAt:now,
 turns:[{role:'user' as const,text:'Còn bài nào nữa không?'},{role:'assistant' as const,text:'**Thử bài này.**'}]};
const note={kind:'notes' as const,text:'Mình vẽ với cello 🎻',createdAt:now,ref:ref(3)};
const recipe={kind:'recipes' as const,ref:ref(4),name:'Đêm',criteria:{vibe:'jazz' as const,count:4}};
const schedule={kind:'schedules' as const,ref:ref(5),plan:{plan:{timing:'daily' as const,date:'2026-12-14',time:'08:25',interval:60,
  goal:'five' as const,limit:7,zone:'Asia/Ho_Chi_Minh',job:{kind:'note' as const,instruction:'Soạn một lời chúc.'}},sourceKind:'private' as const,history:[]}};
const legacy=decodeFile(old([{text:note.text,usedCount:9999,requestedFor:'anything',topic:'forged',createdAt:stamp},
  {text:'Nốt trầm',createdAt:'yesterday'},{text:'A'.repeat(161)},null]));
assert.ok(legacy.legacy);assert.equal(legacy.omitted,2);
const [a,b]=legacy.items;
assert.deepEqual(a,{kind:'notes',text:note.text,createdAt:now,ref:a.ref});
assert.deepEqual(b,{kind:'notes',text:'Nốt trầm',createdAt:0,ref:b.ref});
assert.equal(decodeFile(old([])).items.length,0);
const clean:Portable[]=[note,role,chat,recipe,schedule,{kind:'appearance',ref:'b'.repeat(36),field:'reveal',value:true}];
assert.deepEqual(decodeFile(encodeFile(clean,now)).items,clean);
assert.equal(new Set(clean.map(token)).size,6);
const banned=[
  {...note,requestedFor:'x'}, {...note,topic:'hidden'}, {...note,origin:'requested'}, {...note,expiresAt:1},
  {...note,text:'Authorization: Bearer x'}, {...note,text:'\u202eabc'}, {...note,text:'\ud812'},
  {...role,style:'javascript:noop'}, {...role,style:'data:text/html,abc'},
  {...role,recipient:'https://example.invalid'}, {...role,asDefault:true}, {...role,ref:'__proto__'}, {...role,style:'api_key=123'},
  {...chat,goalCheckpoint:{}}, {...chat,turns:[{role:'user',text:'HolySic-SharedMusic/1\nabc'}]},
  {...chat,turns:[{role:'assistant',text:'test',scopeVersion:1}]}, {...chat,turns:[{role:'system',text:'secret'}]},
  {...chat,turns:[{role:'user',text:'file:///private/link'}]}, {...chat,turns:[{role:'user',text:'https://x:y@example.invalid'}]},
  {...chat,turns:[{role:'user',text:'https://example.invalid?token=123'}]},
  {...recipe,criteria:{...recipe.criteria,file:'unsafe'}}, {...schedule,plan:{...schedule.plan,receipt:{}}},
  {...schedule,plan:{...schedule.plan,plan:{...schedule.plan.plan,source:{playlistId:'x',updatedAt:1}}}},
  {...schedule,plan:{...schedule.plan,plan:{...schedule.plan.plan,job:{kind:'note',instruction:'ok',historyApproved:true}}}},
  {...schedule,plan:{...schedule.plan,plan:{...schedule.plan.plan,job:{kind:'note',instruction:'ok',__proto__:'evil',sideEffect:true}}}},
  {...schedule,plan:{...schedule.plan,history:[{at:now,checkedAt:now,state:'ready',tool:{}}]}},
  {...clean[5],field:'masterEnabled',value:true}, {...clean[5],value:'true'},
];
for(const item of banned)assert.throws(()=>decodeFile(file([item])),/format/);
for(const txt of ['',file([]),file([role,role]),file([note],{consents:[]}),file([note]).replace('"items"', '"__proto__":{},"items"'),
   file([note]).replace('-v2','-v9'),file([note]).slice(0,-1),file([chat],{private:true})])
  assert.throws(()=>decodeFile(txt),/format/);
assert.throws(()=>decodeFile('🎶'.repeat(AI_FILE_LIMIT/4+1)),/size/);
const huge=decodeFile(old(Array.from({length:200},(_,i)=>({text:'Ngày '+i+' 🎶',createdAt:stamp}))));
assert.equal(huge.items.length,200);assert.equal(new Set(huge.items.map(token)).size,200);
const colliding=Array.from({length:2000},(_,i)=>({...role,ref:ref(i+10),style:'Một câu '+i}));
const planned=review(colliding,[role],new Set());
assert.equal(new Set(planned.map(row=>row.copyName)).size,2000);
assert.ok(planned.every(r=>r.verdict==='copy'&&eligible(r)));
assert.equal(review([{...note,ref:ref(9),text:note.text.normalize('NFD')}],[note],new Set())[0].verdict,'same');
assert.equal(review([chat],[],new Set(),now,new Set([token(chat)]))[0].verdict,'current');
assert.equal(review([{...chat,title:'Bản cũ'}],[chat],new Set())[0].verdict,'current');
assert.equal(review([{...note,expiresAt:now+1}],[],new Set(),now+1)[0].verdict,'expired');
assert.equal(review([role,chat],clean,new Set()).filter(eligible).length,0);
assert.equal(review([role,chat],[chat],new Set()).filter(eligible).length,1);
assert.equal(portableId('roles','role-p28'+role.ref),role.ref);
assert.equal(portableId('chats','p28'+chat.ref),chat.ref);
assert.equal(portableId('schedules','p28-'+schedule.ref),schedule.ref);
const inert=normalizeSession({...chat,id:'p28'+chat.ref,turns:chat.turns.map(t=>({...t,fromFile:true,messageOnly:true}))})!;
assert.ok(inert.turns.every(t=>t.fromFile&&t.messageOnly));
assert.deepEqual(aiDjShareableHistory(inert.turns,''),[]);
assert.deepEqual(normalizeSession({...inert,turns:inert.turns.map((t,i)=>({...t,id:'ui'+i}))})?.turns,inert.turns);
assert.deepEqual(normalizeSession({...inert,turns:inert.turns.map((t,i)=>({...t,privateRecipient:'forged'}))})?.turns,[]);
console.log('PASS Miu transfer: 6 inert DTOs, old V1, 200 Unicode notes, 2,000 name collisions, expiry, no replay, byte bounds, '+banned.length+' denied shapes');
