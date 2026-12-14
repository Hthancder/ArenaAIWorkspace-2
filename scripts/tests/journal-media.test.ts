import assert from 'node:assert/strict';
import test from 'node:test';
import {encode,decode} from 'jpeg-js';
import {fromByteArray,toByteArray} from 'base64-js';
import {createJournal,JournalConflict,JOURNAL_PREFIX,parseJournal} from '../../src/services/library/journal';
import {photoKey,photoVault,PICTURES,type PictureKV} from '../../src/services/library/journalAssets';
import {cleanJpeg,JPEG_MAX} from '../../src/services/library/journalJpeg';
import {buildArchive,parseArchive,prepareCard,renderCard,restoreValue,reviewDay} from '../../src/services/library/journalArchive';
import {listeningCalendar} from '../../src/services/library/listeningCalendar';

const day='2024-02-29',time=()=>+new Date(2026,11,13,10);
function fixture(){
  const rows=new Map<string,string>();
  const flags={writes:0,fail:false,missingAfterWrite:false,missing:false,dropCleanup:false};
  const kv:PictureKV={
    getItem:async k=>{
      if(flags.missing&&k.startsWith(JOURNAL_PREFIX))throw Error('unavailable');
      return rows.get(k)??null;
    },
    setItem:async(k,v)=>{
      if(k.startsWith(JOURNAL_PREFIX)){
        if(flags.fail)throw Error('full');
        if(flags.missingAfterWrite)flags.missing=true;
      }
      rows.set(k,v);flags.writes++;
    },
    getAllKeys:async()=>[...rows.keys()],
    removeItem:async k=>{if(flags.dropCleanup)throw Error('interrupted');rows.delete(k);},
  };
  const vault=photoVault(kv),open=()=>createJournal(kv,undefined,time,vault);
  const files=()=>[...rows.keys()].filter(k=>k.startsWith(PICTURES));
  const recover=async()=>{
    const store=open();
    for(const date of await vault.pendingDays())await store.collect(date);
    return store.read(day);
  };
  return {rows,flags,store:open(),vault,files,recover};
}

const original=encode({width:4,height:3,data:new Uint8Array(4*4*3).fill(242),comments:['PRIVATE_COMMENT']});
const safe=cleanJpeg(fromByteArray(original.data)).jpeg;
const photo={jpeg:safe,thumb:safe};
const save=(id:string,text='entry')=>({type:'save' as const,value:{text,mood:null,photos:[id]},assets:new Map([[id,photo]])});
test('E3: GPS/EXIF, comments and trailing packets never pass the portable JPEG gate',()=>{
  const privateText='Exif\0\0HS_EXIF_21.0285N_105.8542E';
  const extra=[255,225,0,privateText.length+2,...Buffer.from(privateText)];
  const raw=Uint8Array.from([255,216,...extra,...original.data.subarray(2)]);
  const normal=cleanJpeg(fromByteArray(raw));
  const pixels=decode(toByteArray(normal.jpeg),{useTArray:true});
  assert.equal(pixels.width,4);assert.equal(pixels.height,3);
  assert.equal(normal.jpeg,safe);
  const bytes=Buffer.from(normal.jpeg,'base64');
  assert.ok(!bytes.includes('Exif')&&!bytes.includes('HS_EXIF')&&!bytes.includes('PRIVATE_COMMENT'));
  assert.throws(()=>cleanJpeg(fromByteArray(Uint8Array.from([...bytes,1]))));
  assert.throws(()=>cleanJpeg(normal.jpeg,3));
  assert.throws(()=>cleanJpeg('/9j/'+'A'.repeat(JPEG_MAX*4/3)));
  assert.throws(()=>cleanJpeg('file:///private.jpg'));
  assert.throws(()=>cleanJpeg('https://example.test/'));
});

test('E3: interrupt before and after the link commit; app reopens with exactly old or new data',async()=>{
  const {flags,store,recover,files,vault,rows}=fixture();
  rows.set('picker:original','unchanged');
  const first=photoKey(day),second=photoKey(day),next=photoKey(day);
  const initial=(await store.change(await store.read(day),save(first)))!;
  const draft=(await store.change(initial,{...save(second,'draft'),type:'draft'}))!;
  flags.fail=true;flags.dropCleanup=true;
  await assert.rejects(store.change(draft,save(next,'latest')));
  assert.equal(files().length,6); // new picture staged; note not committed
  flags.fail=false;flags.dropCleanup=false;
  assert.deepEqual(await recover(),draft);
  assert.equal(files().length,4);
  assert.equal(await vault.read(first),safe);assert.equal(await vault.read(second),safe);
  flags.missingAfterWrite=true;
  await assert.rejects(store.change(draft,save(next,'latest')));
  assert.equal(files().length,6); // link committed but readback and deletion interrupted
  flags.missing=false;flags.missingAfterWrite=false;
  const resumed=await recover();
  assert.equal(resumed.saved?.text,'latest');assert.equal(resumed.draft,null);
  assert.equal(files().length,2);assert.equal(await vault.read(next),safe);
  await store.change(resumed,{type:'delete'});
  assert.equal(files().length,0);assert.equal(rows.get('picker:original'),'unchanged');
  await assert.rejects(store.change(draft,{...save(second,'old'),type:'draft'}),JournalConflict);
  assert.equal((await recover()).saved,null);assert.equal(files().length,0);
});

test('E3: orphan collection is day-local; a damaged attachment cannot discard edits or another day',async()=>{
  const {store,rows,files,recover,vault}=fixture();
  const a=photoKey(day),other='2024-02-28',b=photoKey(other);
  const page=(await store.change(await store.read(day),save(a)))!;
  const neighbor=(await store.change(await store.read(other),save(b)))!;
  rows.delete(PICTURES+a+':0');
  await assert.rejects(vault.read(a));
  const repaired=await store.change(page,{type:'save',value:{...page.saved!,text:'new words'}});
  assert.equal(repaired?.saved?.text,'new words');
  await store.change(repaired!,{type:'delete'});
  assert.equal((await recover()).saved,null);assert.equal(files().length,2);
  assert.deepEqual(await store.read(other),neighbor);assert.equal(await vault.read(b),safe);
  await assert.rejects(store.change(await store.read(day),save(b)));
  await assert.rejects(store.change(await store.read(day),save('../original.jpg')));
  const orphan=photoKey(day);
  const removed=await store.read(day);
  await vault.stage(removed,{...removed,saved:{...page.saved!,photos:[orphan]}},new Map([[orphan,photo]]));
  rows.delete(PICTURES+orphan);
  assert.deepEqual(await vault.pendingDays(),[day]);
  const tombstone=rows.get(JOURNAL_PREFIX+day)!;
  rows.set(JOURNAL_PREFIX+day,'invalid');
  await assert.rejects(recover());assert.equal(files().length,3);
  rows.set(JOURNAL_PREFIX+day,tombstone);
  await recover();assert.equal(files().length,2);assert.deepEqual(await vault.pendingDays(),[]);
});

test('E3: separate archive excludes private keys, drafts and playback; full matching repeat is a no-op',async()=>{
  const {store,vault}=fixture(),id=photoKey(day);
  const saved=(await store.change(await store.read(day),save(id,'HS_PRIVATE_E5')))!;
  const draft=(await store.change(saved,{...save(photoKey(day),'HS_DRAFT_E5'),type:'draft'}))!;
  const simple=await buildArchive([draft],vault.read,false);
  assert.equal(simple.photos,0);assert.ok(!simple.data.includes('HS_DRAFT')&&!simple.data.includes(id));
  const copy=await buildArchive([draft],vault.read,true);
  assert.equal(copy.photos,1);
  const row=parseArchive(copy.data).pages[0];
  assert.deepEqual(row,{day,text:'HS_PRIVATE_E5',mood:null,photos:[safe]});
  const same=await reviewDay(row,draft,vault.read,async()=>photo);
  assert.equal(same.duplicate,true);assert.equal(restoreValue(same),undefined);
  const edited=await reviewDay({...row,text:'A memory',mood:'bright'},draft,vault.read,async()=>photo);
  assert.equal(edited.choice,'keep');assert.equal(restoreValue(edited),undefined);
  assert.deepEqual(edited.combined,{text:'HS_PRIVATE_E5\n\nA memory',mood:'bright',photos:[id]});
  const result=await store.change(draft,restoreValue({...edited,choice:'merge'})!);
  assert.deepEqual(result?.draft,draft.draft);assert.notEqual(result?.saved?.version,draft.draft!.base);
  await assert.rejects(store.change(draft,restoreValue({...edited,choice:'replace'})!),JournalConflict);
  const tombstone=await store.change(result!,{type:'delete'});
  const review=await reviewDay(row,tombstone!,vault.read,async()=>photo);
  assert.equal(review.choice,'keep');assert.equal(restoreValue(review),undefined);
  const accepted=await store.change(tombstone!,restoreValue({...review,choice:'replace'})!);
  assert.equal(accepted?.saved?.text,'HS_PRIVATE_E5');
  assert.notEqual(accepted?.saved?.photos[0],id);
});

test('E3: conflict previews never truncate, match by complete bytes, omit broken images only after review',async()=>{
  const {store,vault}=fixture(),id=photoKey(day);
  const saved=(await store.change(await store.read(day),save(id,'x'.repeat(2000))))!;
  const incoming={day,text:'different',mood:null,photos:[safe,'broken']};
  const result=await reviewDay(incoming,saved,vault.read,async input=>{cleanJpeg(input);return photo;});
  assert.equal(result.missing,1);assert.equal(result.choice,'keep');
  assert.deepEqual(result.incoming.photos,[id]);assert.equal(result.combined,undefined);
  assert.throws(()=>restoreValue({...result,choice:'merge'}));
  const packageFor=(row:object,n=1)=>JSON.stringify({format:'HolySic.Journal',schema:1,pages:Array(n).fill(row)});
  for(const invalid of [{day:'2024-02-30'},{day:'2999-01-01'},{mood:'guess'},{draft:{}},{photos:Array(5).fill('')},{text:'🎹'.repeat(2001)}]){
    assert.throws(()=>parseArchive(packageFor({...incoming,...invalid})));
  }
  assert.throws(()=>parseArchive(packageFor(incoming,2)));
  assert.throws(()=>parseArchive('{}'));
  const noImage=parseJournal(day,null);
  const blank=await reviewDay({...incoming,text:'',photos:['bad']},noImage,vault.read,async()=>{throw Error('bad');});
  assert.throws(()=>restoreValue({...blank,choice:'replace'}));
});

test('E3: HTML export contains only explicitly selected data, safely escaped, even after malicious tag text',async()=>{
  const {store,vault}=fixture(),id=photoKey(day);
  const page=await store.change(await store.read(day),save(id,'HS_PRIVATE_E5 <script>run()</script>'));
  const calendar=listeningCalendar([{id:'x',playedAt:+new Date(2024,1,29,9),listenedSec:42,
    track:{id:'x',source:'local',durationSec:90,title:'<img src=x>',artist:'Trúc',artworkUrl:'private-cover'}}],()=>false,time());
  const fields={listening:true,note:false,mood:false,pictures:false};
  const one=renderCard(await prepareCard(day,page!.saved,calendar,fields,true,async()=>{throw Error('no image reads');}));
  assert.ok(one.includes('&lt;img src=x&gt;'));
  assert.ok(!one.includes('HS_PRIVATE_E5')&&!one.includes('private-cover')&&!one.includes(safe));
  const two=renderCard(await prepareCard(day,page!.saved,calendar,{...fields,note:true,pictures:true},true,vault.read));
  assert.ok(two.includes('HS_PRIVATE_E5')&&two.includes(safe)&&!two.includes('<script>'));
  assert.ok(!two.includes(id));
});

test('E3: independent fields merge across one committed version; overlapping or deleted entries do not',async()=>{
  const {store}=fixture();
  const first=await store.change(await store.read(day),{type:'save',value:{text:'one',mood:null}});
  const next=await store.change(first!,{type:'save',value:{text:'two',mood:null}});
  await assert.rejects(store.change(first!,{type:'save',value:{text:'clash',mood:null}}),JournalConflict);
  const merged=await store.change(first!,{type:'draft',value:{text:'one',mood:'focused'}});
  assert.equal(merged!.draft?.mood,'focused');assert.equal(merged!.draft?.text,'two');
  assert.equal(merged!.draft?.base,next!.saved?.version);
  await store.change(merged!,{type:'delete'});
  await assert.rejects(store.change(merged!,{type:'draft',value:{text:'resurrect',mood:'focused'}}),JournalConflict);
});
