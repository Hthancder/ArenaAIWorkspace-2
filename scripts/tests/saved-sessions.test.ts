import test from 'node:test';
import assert from 'node:assert/strict';
import {archive,liveRow,canSave,capture,decodeShelf,fresh,inspect,replace,restored,type Capture} from '../../src/services/playback/savedSessions';
import {entry,origin,resolveLook,unpackRow} from '../../src/services/playback/playerLook';
import {DEFAULT_PREFERENCES} from '../../src/constants/preferences';
const x={title:'X',artist:'Y',id:'x',source:'itunes' as const,artworkUrl:'https://user:pass@example.org/art',durationSec:240};
const a:Capture={queue:[entry(x,'P'),entry({...x,id:'y'}),entry(x,'Q'),entry({...x,id:'z'})],index:2,
  positionSec:157,repeat:'ONE',shuffle:true,paused:false,stopAfterQueue:true,look:{motion:false}};
const shelf=(item= capture(a,'A'))=>decodeShelf(JSON.stringify(replace(fresh,item)));
test('F1 same recording from two playlists keeps the second origin, index and time',()=>{
  const s=shelf().items[0],rows=restored(s);
  assert.equal(s.cursor,origin(a.queue[2])?.key);
  assert.equal(new Set(rows.map(t=>origin(t)?.key)).size,4);
  assert.equal(s.index,2);
  assert.equal(s.positionSec,157);
  assert.equal(s.shuffle,true);assert.equal(s.repeat,'ONE');assert.equal(s.look?.motion,false);
  const p={...DEFAULT_PREFERENCES,playerLooks:{'list:Q':{style:'POSTER' as const}}};
  assert.equal(resolveLook(p,rows[s.index],origin(rows[s.index])?.playlist).style,'POSTER');
});
test('F1 legacy rows without metadata receive distinct keys and repeated saves retain ID',()=>{
 const b=capture({...a,queue:Array(4).fill(x).map(t=>unpackRow(t))},'A');
 const c=capture({...a,queue:restored(b)},'Renamed',b);
 assert.equal(c.id,b.id);assert.equal(c.cursor,b.cursor);
 assert.notEqual(b.queue[0]._playerRow?.key,b.cursor);
 assert.equal(replace(shelf(b),c).items.length,1);
 assert.equal(replace(shelf(b),capture(a,'A')).items.length,2);
});
test('F4 windows require explicit review, retain cursor and do not mutate existing queue',()=>{
 for(const [n,index,start,local] of [[301,299,1,298],[1000,600,550,50],[300,299,0,299]]){
  const queue=Array.from({length:n},()=>entry(x));
  assert.equal(inspect(queue,index).start,start);
  const s=capture({...a,queue,index},'test');
  assert.equal(s.index,local);assert.equal(s.queue.length,300);
  assert.equal(s.cursor,origin(queue[index])?.key);assert.equal(queue.length,n);
 }
});
test('F4 ephemeral sources blocked, radio has no seek or stored stream, unsupported before cursor counted',()=>{
 const synth={...x,source:'synth' as const};
 assert.throws(()=>capture({...a,queue:[x,x,synth]},'X'));
 const queue=[synth,x,{...x,source:'radio' as const,id:'radio-01234567-89ab-cdef-0123-456789abcdef',
  streamUrl:'https://radio.invalid/?token=secret',headers:{Cookie:'private'}}];
 assert.equal(inspect(queue,2).omitted,1);
 const saved=shelf(capture({...a,queue},'Radio')).items[0];
 assert.equal(saved.positionSec,0);assert.equal(saved.index,1);
 assert.doesNotMatch(JSON.stringify(saved),/secret|pass|Cookie|streamUrl/);
 assert.equal(canSave({...x,id:'blob:https://example.org'}),false);
 assert.equal(canSave({...x,id:'lf:../other',source:'local'}),false);
});
test('future revision, cursor disagreement, duplicate row and unknown fields are protected',()=>{
 const s=capture(a,'Test');
 for(const bad of [{...s,index:0},{...s,cursor:'foreign'},{...s,queue:[s.queue[0],s.queue[0],...s.queue.slice(2)]},
    {...s,extra:'unknown'},{...s,positionSec:-1}]){
    assert.throws(()=>decodeShelf(JSON.stringify(replace(fresh,bad))));
 }
 assert.throws(()=>decodeShelf(JSON.stringify({...fresh,version:2})));
});
test('12 manual slots, pin survives replacement and no silent eviction',()=>{
 let b=fresh;
 for(let i=0;i<12;i++)b=replace(b,capture(a,'item'));
 assert.throws(()=>replace(b,capture(a,'overflow')));
 const pin={...b.items[8],pinned:true};
 b=replace(b,pin);
 assert.equal(b.items[0],pin);
 assert.equal(capture(a,'renamed',pin).pinned,true);
 assert.equal(b.items.length,12);
});
test('readback checked, concurrent writes rejected, missing writes never acknowledged',async()=>{
 let disk:string|null=null,fail=true;
 const db=archive(async()=>disk,async v=>{if(!fail)disk=JSON.stringify(v);return true});
 const b=await db.load();
 await assert.rejects(db.update(b,shelf()),/disk/);
 fail=false;
 const press=db.update(b,shelf());
 await assert.rejects(db.update(b,shelf()),/busy/);
 const next=await press;
 await assert.rejects(db.update(b,shelf()),/stale/);
 disk='{"version":10}';
 await assert.rejects(db.update(next,fresh),/stale/);
 await assert.rejects(db.load(),/protected/);
 assert.equal(disk,'{"version":10}');
});
test('F4 live station rebinds to exact favorite only, preserving row identity',()=>{
 const station={...x,source:'radio' as const,id:'radio-01234567-89ab-cdef-0123-456789abcdef',isLive:true,streamUrl:'https://example.org/live'};
 const s=capture({...a,queue:[entry(station,'P')],index:0},'Radio');
 const [t]=restored(s);
 assert.equal(t.streamUrl,undefined);
 assert.equal(liveRow(t,[{...station,id:'wrong'}]),undefined);
 assert.equal(liveRow(t,[{...station,streamUrl:'file:///tmp/example'}]),undefined);
 const found=liveRow(t,[station]);
 assert.equal(found?.streamUrl,station.streamUrl);
 assert.equal(origin(found!)?.key,s.cursor);
});
test('field order is immaterial, foreign metadata stays protected',()=>{
 const s=capture(a,'Test');
 const reordered=Object.fromEntries(Object.entries(s).reverse());
 assert.equal(decodeShelf(JSON.stringify({...fresh,items:[reordered]})).items[0].name,'Test');
 assert.throws(()=>decodeShelf(JSON.stringify({...fresh,other:true})));
 assert.throws(()=>decodeShelf(JSON.stringify({...fresh,items:[{...s,queue:s.queue.map(t=>({...t,album:{token:'private'}}))}]})));
});

import {advanceSaved,keepOutgoing,pinSaved,type Shelf} from '../../src/services/playback/savedSessions';
test('Automatic retention requires both switches, never truncates or skips rows',()=>{
 const b={...fresh,autoKeep:true};
 assert.throws(()=>keepOutgoing(fresh,a,undefined,true),/disabled/);
 assert.throws(()=>keepOutgoing(b,a,undefined,false),/disabled/);
 for(const queue of [Array(301).fill(x),[x,x,x,{...x,id:'https://secret'}]])
   assert.throws(()=>keepOutgoing(b,{...a,queue},undefined,true),/review/);
});
test('Three rotating slots protect 12 manual items and the transfer destination',()=>{
 let b:Shelf={...fresh,autoKeep:true};
 for(let i=0;i<12;i++)b=replace(b,capture(a,'manual'));
 const ids=b.items.map(s=>s.id);
 for(let i=1;i<=3;i++){
   const {item,next}=keepOutgoing(b,a,undefined,true);
   item.updated=i;
   b=next;
 }
 const first=b.items.find(x=>x.updated===1)!;
 const after=keepOutgoing(b,a,undefined,true,first.id).next;
 assert.ok(after.items.includes(first));
 assert.ok(!after.items.some(x=>x.updated===2));
 assert.deepEqual(after.items.filter(x=>!x.automatic).map(x=>x.id),ids);
 assert.equal(decodeShelf(JSON.stringify(after)).items.length,15);
 assert.throws(()=>pinSaved(after,first),/full/);
 const pinned=pinSaved(after,first,after.items.find(x=>x.id===ids[0]));
 assert.ok(pinned.items[0].pinned&&!pinned.items[0].automatic);
 assert.equal(pinned.items[0].id,first.id);
 assert.equal(decodeShelf(JSON.stringify(pinned)).items.length,14);
});
test('Linked clock follows the exact occurrence, never recreates or mutates another copy',()=>{
 const b=shelf(),s=b.items[0];
 const c={...a,index:0,positionSec:22};
 assert.equal(advanceSaved(b,s.id,c,false),b);
 assert.equal(advanceSaved(fresh,s.id,c,true),fresh);
 assert.equal(advanceSaved(b,s.id,{...c,queue:[entry(x)]},true),b);
 const item=advanceSaved(b,s.id,c,true).items[0];
 assert.equal(item.cursor,origin(a.queue[0])!.key);
 assert.equal(item.positionSec,22);
 assert.equal(item.queue,s.queue);
 assert.equal(s.index,2);
});
test('Refreshing an auto slot reuses its identity, pinning makes it permanent',()=>{
 const b={...fresh,autoKeep:true};
 const {next,item}=keepOutgoing(b,a,undefined,true);
 const updated=keepOutgoing(next,{...a,index:1},item.id,true);
 assert.equal(updated.item.id,item.id);
 assert.equal(updated.next.items.length,1);
 assert.equal(updated.item.automatic,true);
 assert.throws(()=>decodeShelf(JSON.stringify({...next,items:[{...item,pinned:true}]})),/protected/);
 assert.throws(()=>decodeShelf(JSON.stringify({...next,autoKeep:1})),/protected/);
 const pinned=pinSaved(updated.next,updated.item);
 assert.equal(pinned.items[0].automatic,undefined);
});
test('Auto retention never overwrites a manual list after live rows change',()=>{
 const b={...shelf(),autoKeep:true},manual=b.items[0];
 const result=keepOutgoing(b,{...a,queue:a.queue.slice(1)},manual.id,true);
 assert.ok(result.item.automatic);
 assert.ok(result.next.items.includes(manual));
 assert.equal(manual.queue.length,4);
});

import {resumeOwner,relinkLocal,remapShelf} from '../../src/services/playback/savedSessions';
test('Cold boot uses explicit owner only, including identical named copies',()=>{
 const s=capture(a,'A'),copy=capture(a,'A'),b=replace(replace(fresh,s),copy);
 const rows=restored(s);
 assert.equal(resumeOwner(b,s.id,rows,2,s.cursor),s.id);
 assert.equal(resumeOwner(b,copy.id,rows,2,s.cursor),copy.id);
 assert.equal(resumeOwner(b,undefined,rows,2,s.cursor),undefined);
 assert.equal(resumeOwner(replace(fresh,copy),s.id,rows,2,s.cursor),undefined);
 assert.equal(resumeOwner(b,s.id,rows,0,s.cursor),undefined);
 assert.equal(resumeOwner(b,s.id,rows.slice(0,3),2,s.cursor),undefined);
});
test('Different song, provider, playlist or row key invalidates a stale owner',()=>{
 const b=shelf(),s=b.items[0];
 for(const diff of [{id:'another'},{source:'local' as const}]){
   const rows=restored(s);
   rows[0]={...rows[0],...diff};
   assert.equal(resumeOwner(b,s.id,rows,2,s.cursor),undefined);
 }
 const rows=restored(s);
 rows[0]=entry(x,'P');
 assert.equal(resumeOwner(b,s.id,rows,2,s.cursor),undefined);
 rows[0]=unpackRow({...s.queue[0],_playerRow:{...s.queue[0]._playerRow!,playlist:'Q'}});
 assert.equal(resumeOwner(b,s.id,rows,2,s.cursor),undefined);
});
const song={...x,source:'local' as const,id:'lf:Old/a.wav'};
const moved={...song,id:'lf:New/a.wav',streamUrl:'file:///private/a.wav',title:'New'};
const localSlot=()=>capture({...a,queue:[entry(song,'A'),entry(x),entry(song,'B')]},'local');
test('Manual recovery changes exactly one occurrence, without saving private URIs',()=>{
 const s=localSlot();
 const next=relinkLocal(s,new Map([[song.id,moved]]),2);
 assert.equal(next.queue[0],s.queue[0]);
 assert.equal(next.queue[2].id,moved.id);
 assert.deepEqual(next.queue[2]._playerRow,s.queue[2]._playerRow);
 assert.equal(next.cursor,s.cursor); assert.equal(next.positionSec,s.positionSec);
 assert.equal(s.queue[2].id,song.id);
 assert.doesNotMatch(JSON.stringify(next),/file:|https:|streamUrl/);
 assert.equal(shelf(next).items[0].cursor,s.cursor);
});
test('Confirmed moves update all duplicate occurrences in a single shelf version',()=>{
 const s=localSlot(),b=replace(replace(fresh,s),{...localSlot(),automatic:true});
 const result=remapShelf(b,new Map([[song.id,moved]]));
 assert.equal(result.items.length,2);
 for(const [i,it] of result.items.entries()){
   assert.deepEqual(it.queue.map(t=>t.id),[moved.id,x.id,moved.id]);
   assert.equal(it.cursor,b.items[i].cursor);
   assert.equal(it.automatic,b.items[i].automatic);
 }
 assert.equal(remapShelf(result,new Map([[song.id,moved]])),result);
 assert.equal(decodeShelf(JSON.stringify(result)).items.length,2);
});
test('No network substitute, traversal or live stream for missing local media',()=>{
 const s=localSlot();
 for(const invalid of [x,{...song,id:'lf:../n'},{...song,isLive:true}]){
   assert.throws(()=>relinkLocal(s,new Map([[song.id,invalid]]),2),/unavailable/);
 }
});
