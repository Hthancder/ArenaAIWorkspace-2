import assert from 'node:assert/strict';
import {searchAiDjCatalog} from '../../src/services/ai-dj/catalogSearch';
import {captureCatalogueResult,eligibleCatalogueResult,retainCatalogueResults,editionKey} from '../../src/services/ai-dj/catalogueEvidence';
import {createSession,normalizeSession,aiDjShareableHistory} from '../../src/services/ai-dj/sessions';
import type {Track} from '../../src/types/music';
async function run(){
  const studio:Track={id:'itunes-201',title:'River',artist:'Clouds',album:'Studio tapes',artistId:'91',artworkUrl:'',source:'itunes',durationSec:183};
  const live:Track={...studio,id:'itunes-235',album:'Live in Da Lat'};
  const other:Track={...studio,id:'itunes-67',title:'Sky'};
  const opts={queries:['one','two'],allowedSources:['itunes'],searchers:{itunes:async(q:string)=>q==='one'?[studio,live,other]:[other,studio]}};
  assert.deepEqual((await searchAiDjCatalog(opts)).candidates.map(c=>c.track),[studio,other]);
  const exact=(await searchAiDjCatalog({...opts,exactEditions:true})).candidates;
  assert.deepEqual(exact.map(c=>c.track),[studio,live,other]);assert.deepEqual(exact.map(c=>c.matches.length),[2,1,2]);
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
  console.log('PASS exact playable editions, overlap/order, scope and disk/wire isolation');
}
void run().catch(e=>{console.error(e);process.exit(1);});
