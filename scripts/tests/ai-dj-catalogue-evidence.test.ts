import assert from 'node:assert/strict';
import {searchAiDjCatalog} from '../../src/services/ai-dj/catalogSearch';
import {makeSharedMusicMessage} from '../../src/services/ai-dj/sharedMusic';
import {sharedSearchGroups,chooseSharedRecording,captureCatalogueResult,captureCatalogueComparison,eligibleCatalogueResult,retainCatalogueResults,editionKey} from '../../src/services/ai-dj/catalogueEvidence';
import {createSession,normalizeSession,aiDjShareableHistory} from '../../src/services/ai-dj/sessions';
import type {Track} from '../../src/types/music';
async function run(){
  const studio:Track={id:'itunes-201',title:'River',artist:'Clouds',album:'Studio tapes',artistId:'91',artworkUrl:'',source:'itunes',durationSec:183};
  const live:Track={...studio,id:'itunes-235',album:'Live in Da Lat'};
  const other:Track={...studio,id:'itunes-67',title:'Sky'};
  const opts={queries:['one','two'],allowedSources:['itunes'],searchers:{itunes:async(q:string)=>q==='one'?[studio,live,other]:[other,studio]}};
  assert.deepEqual((await searchAiDjCatalog(opts)).candidates.map(c=>c.track),[studio,other]);
  const exact=(await searchAiDjCatalog({...opts,exactEditions:true})).candidates;
  assert.deepEqual(exact.map(c=>c.track),[studio,other,live]);assert.deepEqual(exact.map(c=>c.matches.length),[2,2,1]);
  const crowded = await searchAiDjCatalog({...opts,exactEditions:true,maxCandidates:3,queries:['one','two','three'],
    searchers:{itunes:async(q:string)=>Array.from({length:10},(_,i)=>({...studio,id:q+i}))}});
  assert.deepEqual(crowded.candidates.map(c=>c.track.id),['one0','two0','three0']);
  const sharedText=makeSharedMusicMessage('River\nSky')!;
  const legacy=normalizeSession({...createSession(),title:sharedText.replace(/\s+/g,' '),
    turns:[{role:'user',text:sharedText,messageOnly:true,scopeVersion:1}]});
  assert.equal(legacy?.title,'Gửi cho DJ');
  const handle=new Map([['t1',studio],['t2',live],['t3',other]]);
  const result=(ids:string[],status='ok')=>({status,tracks:ids.map(id=>({id,title:handle.get(id)!.title,artist:'Clouds'}))});
  const a=captureCatalogueResult(result(['t1','t2','t3']),handle)!;
  const b=captureCatalogueResult(result(['t3','t1'],'partial'),handle)!;
  assert.deepEqual(a.map(i=>i.row.edition),['Studio tapes','Live in Da Lat','Studio tapes']);
  assert.deepEqual(b.map(i=>i.row.key),[editionKey(other),editionKey(studio)]);
  assert.deepEqual(a.map(x=>x.row.key===editionKey(studio)),[true,false,false]);
  assert.deepEqual(a.map(x=>x.row.key===editionKey(live)),[false,true,false]);
  assert.ok(eligibleCatalogueResult(a,['itunes'],()=>false));
  const ev={authority:'A',byStep:new Map([[1,a],[2,b]])};
  const slots=captureCatalogueResult({status:'ok',tracks:result(['t1','t2','t3']).tracks.map((row,i)=>({
    ...row,querySlots:i===2?[2]:[1]}))},handle)!;
  const groups=sharedSearchGroups({...ev,byStep:new Map([[1,slots],[2,[]]]),
    phrases:new Map([[1,['River','Sky']],[2,['Unknown']],[3,['Removed']]])},new Set([2]));
  assert.deepEqual(groups.map(g=>[g.phrase,g.items.length,g.partial]),[['River',2,false],['Sky',1,false],['Unknown',0,true]]);
  assert.deepEqual(chooseSharedRecording([other],groups[0],studio),[other,studio]);
  assert.deepEqual(chooseSharedRecording([studio,other],groups[0],live),[live,other]);
  assert.equal(chooseSharedRecording([studio,studio],groups[0],live),undefined);
  assert.equal(chooseSharedRecording([live],groups[0],live),undefined);
  assert.equal(chooseSharedRecording([],groups[0],{...live}),undefined);
  assert.equal(chooseSharedRecording([],groups[1],live),undefined);
  assert.equal(chooseSharedRecording(Array(40).fill(other),groups[0],live),undefined);
  const redacted=retainCatalogueResults(ev,['itunes'],t=>t.id===live.id)!;
  assert.deepEqual([...redacted.byStep.keys()],[2]);
  assert.equal(retainCatalogueResults(redacted,['itunes'],()=>false),redacted); // Re-allow does not resurrect step 1.
  assert.equal(retainCatalogueResults(ev,[],()=>false),undefined);
  assert.ok(!eligibleCatalogueResult(a,['itunes'],t=>t.id===live.id));
  assert.ok(!eligibleCatalogueResult(a,[],()=>false));assert.ok(!eligibleCatalogueResult(a,['itunes'],()=>{throw Error();}));
  assert.equal(captureCatalogueResult({...result(['t1']),status:'unavailable'},handle),undefined);
  assert.equal(captureCatalogueResult(result(['t1','t1']),handle),undefined);
  assert.equal(captureCatalogueResult(result(['t1']),new Map()),undefined);
  assert.equal(captureCatalogueResult({status:'ok',tracks:[{id:'t1',title:'Wrong',artist:'Clouds'}]},handle),undefined);
  const raw={role:'assistant',scopeVersion:1,text:'Ready.',trace:{total:1,steps:[{phase:'done',tool:'dj-search-catalogue',ordinal:1,count:3}]},
    catalogueEvidence:{authority:'secret-title',byStep:{1:a}},pickerCandidates:[studio],proposal:{tracks:[studio]}};
  const s=normalizeSession({...createSession(),turns:[raw]})!;
  assert.ok(!JSON.stringify(s).includes('Studio tapes'));assert.ok(!JSON.stringify(s).includes('secret-title'));
  assert.deepEqual(aiDjShareableHistory(s.turns,undefined),[{role:'assistant',content:'Ready.'}]);
  const comparisonResult={status:'checked',left:'t2',right:'t1',relationship:'unverified',leftSeconds:183,rightSeconds:183};
  const comparison=captureCatalogueComparison(comparisonResult,handle,ev.byStep)!;
  assert.deepEqual(comparison.rows.map(x=>x.track.id),[live.id,studio.id]);
  assert.equal(captureCatalogueComparison({...comparisonResult,right:'unknown'},handle,ev.byStep),undefined);
  assert.equal(captureCatalogueComparison({...comparisonResult,relationship:'same_recording'},handle,ev.byStep),undefined);
  assert.equal(captureCatalogueComparison(comparisonResult,handle,new Map([[2,b]])),undefined);
  const withComparison={...ev,comparison};
  const revoked=retainCatalogueResults(withComparison,['itunes'],t=>t.id===live.id)!;
  assert.equal(revoked.comparison,undefined);
  assert.equal(retainCatalogueResults(revoked,['itunes'],()=>false),revoked);
  console.log('PASS exact playable editions, overlap/order, scope and disk/wire isolation');
}
void run().catch(e=>{console.error(e);process.exit(1);});
