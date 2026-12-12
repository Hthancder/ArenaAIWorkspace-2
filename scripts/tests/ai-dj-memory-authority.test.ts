import assert from 'node:assert/strict';
import { chatMemoryAction } from '../../src/services/ai-dj/chatMemoryAction';
import { safeDjVisibleStream, reconcileMemoryReply } from '../../src/services/ai-dj/musicMemoryIntent';
import { aiDjCanShareNotes, aiDjFamilyConsent } from '../../src/services/ai-dj/readiness';
import type { AiDataCategory } from '../../src/services/ai/contracts/types';
import type { AiSettingsV1 } from '../../src/services/ai/settings/settingsRepository';
const quote='mình thích nghe nhạc của Vũ khi làm việc';
assert.deepEqual(chatMemoryAction('Hãy nhớ rằng '+quote),{kind:'draft',text:quote});
assert.deepEqual(chatMemoryAction('Remember that I enjoy songs by Tracy Chapman'),{kind:'draft',text:'I enjoy songs by Tracy Chapman'});
assert.equal(chatMemoryAction('Bạn có nhớ mình thích nhạc gì không?'),undefined);
assert.equal(chatMemoryAction('Hãy nhớ rằng '+quote,{online:true}),undefined);
assert.deepEqual(chatMemoryAction('Ghi chú DJ: '+quote,{online:true}),{kind:'draft',text:quote});
assert.deepEqual(chatMemoryAction('DJ nhớ gì về mình?',{online:true}),{kind:'view'});
assert.equal(chatMemoryAction('Đừng lưu sở thích: '+quote),undefined);
assert.equal(safeDjVisibleStream('Already saved it.'),'');
assert.equal(safeDjVisibleStream('A hushed opening.'),'A hushed opening.');
const ctx={memoryTurn:true,attempted:false,standalone:true,hasCard:false};
for(const lie of ['Đã lưu rồi.','Bạn chưa cho quyền.','Mình đã lưu sở thích.','Already saved it.','I do not have permission.']){
 assert.ok(!reconcileMemoryReply(lie,true,ctx).includes(lie),lie);
}
const mix='Bạn chưa cho quyền. Mình gợi ý một bản jazz.';
const mixed=reconcileMemoryReply(mix,true,{...ctx,standalone:false,attempted:true,hasCard:true});
assert.match(mixed,/một bản jazz/);assert.doesNotMatch(mixed,/chưa cho quyền/);
const polite='Mình cũng thích cách phối khí ấy.';
assert.equal(reconcileMemoryReply(polite,true,ctx),polite);
const p='custom-openai-compatible',policy='p';
const receipt=(featureId:string,categories:AiDataCategory[])=>({featureId,categories,providerId:p,grantedAt:1,policyVersion:policy});
const settings:AiSettingsV1={version:1,masterEnabled:true,providerProfileId:p,enabledFeatureIds:['ai-dj','ai-dj-agent','ai-dj-search'],
 localPersonalization:'allowed',network:'any',response:{language:'vi',detail:'balanced',profile:'balanced'},diagnostics:{local:false},
 context:{contextWindowTokens:8000,reserveForOutputTokens:1000,charsPerToken:3,maxHistoryTurns:12},
 remoteDataCategories:['prompt','catalogue_query','catalogue_result'],memory:{useLocally:true,shareWithProvider:true,inferredPreferences:'review'},consents:[
 receipt('ai-dj',['prompt']),receipt('ai-dj-search',['prompt','catalogue_query']),receipt('ai-dj-agent',['prompt','catalogue_result','catalogue_query'])]};
assert.equal(aiDjFamilyConsent(settings,policy),true);
assert.equal(aiDjCanShareNotes(settings,policy,'ai-dj-agent'),false);
const agentOnly={...settings,remoteDataCategories:[...settings.remoteDataCategories,'memory'],consents:settings.consents.map(r=>r.featureId==='ai-dj-agent'?{...r,categories:[...r.categories,'memory']}:r)} as AiSettingsV1;
assert.equal(aiDjCanShareNotes(agentOnly,policy,'ai-dj-agent'),true);
assert.equal(aiDjCanShareNotes(agentOnly,policy,'ai-dj'),false);
assert.equal(aiDjCanShareNotes(agentOnly,'old','ai-dj-agent'),false);
console.log('PASS local intent, reviewed vs remote claims, mixed musical reply, optional vs required recipient grants');
