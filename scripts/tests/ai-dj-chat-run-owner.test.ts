import assert from 'node:assert/strict';
import {chatRunAuthority} from '../../src/services/ai-dj/chatRunOwner';
import type {AiSettingsV1} from '../../src/services/ai/settings/settingsRepository';
const settings:AiSettingsV1={version:1,localPersonalization:'allowed',network:'any',
 response:{language:'vi',detail:'balanced',profile:'balanced'},diagnostics:{local:false},
 context:{contextWindowTokens:8192,reserveForOutputTokens:1024,charsPerToken:4,maxHistoryTurns:12},masterEnabled:true,providerProfileId:'custom-openai-compatible',modelId:'model',enabledFeatureIds:['ai-dj-agent','ai-dj-search'],
 remoteDataCategories:['prompt','catalogue_query'],memory:{useLocally:true,shareWithProvider:true,inferredPreferences:'review'},
 consents:[{featureId:'ai-dj-agent',grantedAt:123,policyVersion:'4',providerId:'custom-openai-compatible',categories:['prompt','catalogue_query']}]};
const config={baseUrl:'https://provider.invalid/v1',modelId:'model',apiFormat:'chat_completions'};
const stamp=chatRunAuthority(settings,config);
for (const changed of [{...settings,masterEnabled:false},{...settings,remoteDataCategories:['prompt']},
 {...settings,consents:[]},{...settings,consents:[{...settings.consents[0],grantedAt:124}]},
 {...settings,memory:{...settings.memory,shareWithProvider:false}}]) assert.notEqual(chatRunAuthority(changed as AiSettingsV1,config),stamp);
for (const configChange of [{...config,baseUrl:'https://other.invalid/v1'},{...config,modelId:'other'},{...config,apiFormat:'responses'}])
 assert.notEqual(chatRunAuthority(settings,configChange),stamp);
assert.equal(chatRunAuthority({...settings,enabledFeatureIds:[...settings.enabledFeatureIds].reverse()},config),stamp);
assert.equal(chatRunAuthority(settings,{...config}),stamp);
console.log('PASS: stable run authority during UI navigation; provider, model, grant epoch and privacy changes invalidate it.');
