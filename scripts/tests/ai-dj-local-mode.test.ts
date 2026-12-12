// Ordinary settings writes and stale undo receipts must not revive a listener's local opt-out.
import assert from 'node:assert/strict';
import {createDurable,BAK} from '../../src/services/storage/durable';
import {createAiDurableStore} from '../../src/services/ai/contracts/durableAdapter';
import {AiSettingsRepository,AI_SETTINGS_STORAGE_KEY as K,aiDjLocalMemoryMode} from '../../src/services/ai/settings/settingsRepository';
(async()=>{
 const mem=new Map<string,string>(),kv={getItem:async(k:string)=>mem.get(k)??null,setItem:async(k:string,v:string)=>{mem.set(k,v);},removeItem:async(k:string)=>{mem.delete(k);}};
 const make=()=>new AiSettingsRepository(createAiDurableStore(createDurable(kv)),{featureIds:new Set(['ai-dj-agent']),providerIds:new Set<string>(),modelsForProvider:()=>new Set<string>()});
 const repo=make(),other=make();
 mem.set(K,JSON.stringify({version:1,masterEnabled:true,enabledFeatureIds:['ai-dj-agent'],memory:{inferredPreferences:'review',useLocally:false,shareWithProvider:false},remoteDataCategories:[],consents:[]}));
 // A short-lived previous prototype authorized commands only. It is not an inference grant.
 const raw=JSON.parse(mem.get(K)!);raw.memory.explicitRequests='save';mem.set(K,JSON.stringify(raw));
 let row=await repo.load(true);assert.equal(aiDjLocalMemoryMode(row),'review');
 let commits=0; const write=async()=>++commits;
 assert.equal(await repo.whileMemorySuggestionsAllowed(0,write,'explicit'),undefined);
 assert.equal(await repo.whileMemorySuggestionsAllowed(0,write,'automatic'),undefined);
 row=await repo.setLocalMemoryMode('direct',0);const direct=row.memory.reviewRevision!;
 assert.equal(await other.whileMemorySuggestionsAllowed(direct,write,'automatic'),1);
 const off=await other.setLocalMemoryMode('off',direct);
 assert.equal(await repo.whileMemorySuggestionsAllowed(direct,write,'explicit'),undefined);
 await assert.rejects(repo.setLocalMemoryMode('direct',direct));
 // Generic writes from a stale rendered form cannot restore direct or prior review.
 assert.equal(aiDjLocalMemoryMode(await repo.save(row)),'off');
 assert.equal(aiDjLocalMemoryMode(await repo.load(true)),'off');
 assert.deepEqual(off.consents,[]);assert.deepEqual(off.remoteDataCategories,[]);assert.equal(off.memory.shareWithProvider,false);
 mem.set(BAK(K),JSON.stringify(row));mem.set(K,'unreadable');
 await assert.rejects(repo.whileMemorySuggestionsAllowed(direct,write,'explicit'));
 await assert.rejects(repo.setLocalMemoryMode('direct'));assert.equal(commits,1);
 console.log('PASS review-only migration, explicit direct, cross-view revoke/Undo, stale generic saves and corrupt primary; no transfer grants.');
})().catch(e=>{console.error(e);process.exitCode=1;});
