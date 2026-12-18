import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newChatPlaylistReceipt,readChatPlaylistReceipt,exactReceiptRow} from '../../src/services/ai-dj/chatPlaylistReceipt';
import {createPlaylistOwner} from '../../src/services/storage/playlistMutations';
import {createSession,normalizeSession,aiDjShareableHistory} from '../../src/services/ai-dj/sessions';
import {canReuseChatText} from '../../src/services/ai-dj/chatMessageActions';
import type {Playlist} from '../../src/types/music';

test('only the exact on-device playlist identity qualifies, regardless of its current title/order',()=>{
 const r=newChatPlaylistReceipt(3,100),real={id:r.id,createdAt:100,name:'renamed'},impostor={...real,id:'other',name:'original'};
 assert.deepEqual(exactReceiptRow(r,[impostor,real]),real);
 assert.equal(exactReceiptRow(r,[impostor,{...real,createdAt:101}]),undefined);
 assert.equal(exactReceiptRow(r,[real,real]),undefined);
 assert.equal(readChatPlaylistReceipt({...r,id:'../pl-junk'}),undefined);
 assert.equal(readChatPlaylistReceipt({...r,count:Infinity}),undefined);
});
test('receipt survives normalization, not remote history, text search or provider-specified metadata',()=>{
 const r=newChatPlaylistReceipt(3,100),local={role:'assistant',text:'Saved playlist receipt',messageOnly:true as const,scopeVersion:1 as const,playlistReceipt:r};
 const check=(turn:unknown)=>normalizeSession({...createSession(),turns:[turn]})!.turns;
 const [accepted]=check(local);
 assert.deepEqual(accepted.playlistReceipt,r);assert.equal(canReuseChatText(accepted),false);assert.deepEqual(aiDjShareableHistory([accepted],undefined),[]);
 for(const bad of [{...local,role:'user'},{...local,text:'model supplied it'},{...local,privateScopes:['library']},
   {...local,privateScopes:['unknown']},{...local,scopeVersion:undefined}])assert.deepEqual(check(bad),[]);
});
test('same-lock readback distinguishes unmodified store, lost acknowledgment, and unreadable state; never inserts twice',async()=>{
 const r=newChatPlaylistReceipt(1),p:Playlist={id:r.id,createdAt:r.createdAt,updatedAt:r.createdAt,name:'x',trackIds:[],tracks:[]};
 for(const kind of ['before','after','unreadable'] as const){
   let db:Playlist[]=[],writes=0,attempted=false,notices=0;
   const owner=createPlaylistOwner(async fn=>fn(),async()=>{if(kind==='unreadable'&&attempted)throw Error();return db;},
     async rows=>{attempted=true;writes++;if(kind!=='before')db=rows;throw Error('no acknowledgement');});
   owner.subscribe(()=>{notices++;});
   const res=await owner.mutateObserved(async old=>[p,...old],rows=>!!exactReceiptRow(r,rows));
   assert.equal(res,kind==='after'?'applied':kind==='before'?'not_applied':'unknown');
   assert.equal(writes,1);assert.equal(notices,kind==='after'?1:0);
 }
});
