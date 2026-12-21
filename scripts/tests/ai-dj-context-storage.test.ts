// A numeric edit must not rewrite grants from the Settings view or restore a stale backup.
import assert from 'node:assert/strict';
import { createDurable, BAK, CORRUPT } from '../../src/services/storage/durable';
import { createAiDurableStore } from '../../src/services/ai/contracts/durableAdapter';
import { AiSettingsRepository } from '../../src/services/ai/settings/settingsRepository';
import { DEFAULT_CONTEXT_BUDGET } from '../../src/services/ai-dj/contextPlan';

(async () => {
  const k='@holysic/ai/settings_v1';
  const mem = new Map<string,string>();
  const kv = { getItem:async(k:string)=>mem.get(k)??null, setItem:async(k:string,v:string)=>{mem.set(k,v);}, removeItem:async(k:string)=>{mem.delete(k);} };
  const repo = new AiSettingsRepository(createAiDurableStore(createDurable(kv)), {
    featureIds:new Set(['ai-dj']),providerIds:new Set(['example']),modelsForProvider:()=>new Set<string>(),
  });
  const custom={...DEFAULT_CONTEXT_BUDGET, contextWindowTokens:12500,maxHistoryTurns:0};
  const previous={version:1,masterEnabled:true, enabledFeatureIds:['ai-dj'],remoteDataCategories:['prompt'],consents:[{featureId:'ai-dj'}]};
  // A permission change made while the form was open wins; the edit only patches context.
  const revised={...previous,masterEnabled:false,remoteDataCategories:[],consents:[],unknownForwardCompatibleField:'keep'};
  mem.set(k,JSON.stringify(revised));mem.set(BAK(k),JSON.stringify(previous));
  await repo.setContextBudget(custom);assert.deepEqual(JSON.parse(mem.get(k)!),{...revised,context:custom});
  assert.equal(mem.get(BAK(k)),JSON.stringify(previous));
  mem.set(k,'malformed');await assert.rejects(repo.setContextBudget(custom));
  assert.equal(mem.get(k),'malformed');assert.equal(mem.has(CORRUPT(k)),false);
  mem.delete(k);await repo.setContextBudget(custom);const fresh=JSON.parse(mem.get(k)!);
  assert.equal(fresh.masterEnabled,false);assert.deepEqual(fresh.consents,[]);assert.deepEqual(fresh.context,custom);
  console.log('PASS context-only writes preserve current grants and do not repair stale backups');
})().catch(e=>{console.error(e);process.exitCode=1;});
