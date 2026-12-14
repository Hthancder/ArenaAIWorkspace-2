import assert from 'node:assert/strict';
import test from 'node:test';
import {emptyRhythm,noteChoice,pattern,rhythmMode,rhythmRoute,rhythmStarter,validRhythm,liveMarks,type Rhythm} from '../../src/services/ai-dj/miuRhythm';
import {prepareAiDjChatContext} from '../../src/services/ai-dj/agent';
import {describeChatDisclosure} from '../../src/services/ai-dj/contextDisclosure';
import type {AiSettingsV1} from '../../src/services/ai/settings/settingsRepository';
import type {CustomProviderConfig} from '../../src/services/ai/providers/customOpenAiCompatible';
const t=Date.UTC(2026,10,12,7),day=86400000;
const policy='r28',permit='1'.repeat(64);
const enabled:Rhythm={...emptyRhythm,owner:'a'.repeat(64),revision:'f'.repeat(64),permit};
const twice=noteChoice(noteChoice(enabled,'brief',t),'brief',t+day);
test('no learning by default; a repeated choice on one day is not a persistent preference',()=>{
 assert.equal(noteChoice(emptyRhythm,'brief',t),emptyRhythm);
 const once=noteChoice(enabled,'brief',t);
 assert.equal(noteChoice(once,'brief',t+1),once);
 assert.equal(pattern(once,'voice',t)?.ready,false);
 assert.equal(rhythmMode(once,permit,t),undefined);
 assert.equal(rhythmMode(twice,permit,t+day),'quick');
 assert.equal(rhythmMode(twice,permit,t+32*day),undefined);
 assert.equal(rhythmMode(twice,permit,t),undefined);
 const midnight=new Date(2026,9,19,23,59).getTime();
 assert.equal(pattern(noteChoice(noteChoice(enabled,'depth',midnight),'depth',midnight+120000),'voice',midnight+120000)?.ready,false);
});
test('a contrary correction retires an old hint immediately; no context becomes user text',()=>{
 const change=noteChoice(twice,'depth',t+2*day);
 assert.equal(rhythmMode(change,permit,t+2*day),undefined);
 const later=noteChoice(noteChoice(change,'depth',t+3*day),'depth',t+4*day);
 assert.equal(rhythmMode(later,permit,t+4*day),'guide');
 assert.equal(rhythmMode(later,'2'.repeat(64),t+4*day),undefined);
 const messages=prepareAiDjChatContext({responseMode:rhythmMode(later,permit,t+4*day),history:[],
   context:{appLanguage:'en',sources:[]},message:'A song'}).messages;
 assert.match(String(messages[0].content),/one meaningful distinction/);
 assert.deepEqual(messages.filter(m=>m.role!=='system'),[{role:'user',content:'A song'}]);
 assert.ok(!JSON.stringify(messages).includes(later.owner!)&&!JSON.stringify(messages).includes(permit));
 assert.match(describeChatDisclosure(false,{phase:'answered',notes:0,history:0,format:'guide'}),/detailed format/);
});
test('a DJ recipient, model, protocol, chat permission and grant date are one binding',()=>{
 const settings={masterEnabled:true,enabledFeatureIds:['ai-dj-agent'],remoteDataCategories:['prompt'],
   modelId:'m',providerProfileId:'c',consents:[{providerId:'c',policyVersion:policy,featureId:'ai-dj-agent',categories:['prompt'],grantedAt:t}]} as unknown as AiSettingsV1;
 const config={baseUrl:'https://dj.invalid/v1',apiFormat:'responses',modelId:'m'} as CustomProviderConfig;
 const route=rhythmRoute(settings,config,policy);
 assert.match(route!,/^[a-f0-9]{64}$/);
 for(const value of [
   rhythmRoute({...settings,masterEnabled:false},config,policy),rhythmRoute(settings,config,'r29'),
   rhythmRoute({...settings,consents:[{...settings.consents[0],grantedAt:t+1}]},config,policy),
   rhythmRoute(settings,{...config,apiFormat:'chat_completions'},policy),
   rhythmRoute(settings,{...config,baseUrl:'https://elsewhere.invalid'},policy),
   rhythmRoute({...settings,modelId:'new'},{...config,modelId:'new'},policy)
 ])assert.notEqual(route,value);
});
test('playback and save choices only adapt editable local suggestions; never the response or queue',()=>{
 const some=noteChoice(noteChoice(enabled,'some',t),'some',t+day);
 assert.match(rhythmStarter(some,true,false,t+day)!,/chọn vài bài/);
 assert.equal(rhythmMode(some,permit,t+day),undefined);
 const queue=noteChoice(noteChoice(some,'append',t+day*2),'append',t+day*3);
 assert.match(rhythmStarter(queue,false,true,t+day*3)!,/end of my queue/);
 assert.match(rhythmStarter(queue,false,false,t+day*3)!,/pick from/);
 assert.equal(rhythmStarter({...queue,muted:['play','save']},false,true,t+day*3),undefined);
 assert.equal(liveMarks(queue,t+34*day).length,0);
});
test('closed vocabulary, bounded no-content schema and empty reset reject fabricated choices',()=>{
 assert.equal(validRhythm(twice),true);
 assert.equal(validRhythm({...emptyRhythm,revision:'c'.repeat(64)}),true);
 for(const bad of [{...twice,text:'user'}, {...twice,owner:undefined},{...twice,marks:[twice.marks[0],twice.marks[0]]},
   {...twice,marks:[{...twice.marks[0],origin:'passive'}]}, {...twice,marks:[{...twice.marks[0],choice:'evil'}]},
   {...twice,marks:[{...twice.marks[0],day:'2024-01-01'}]}, {...twice,marks:Array(200).fill(twice.marks[0])}])
   assert.equal(validRhythm(bad),false);
});

import {matchEcho} from '../../src/services/ai-dj/miuEcho';
import {publicCopyDigest} from '../../src/services/ai-dj/savedDraftCopy';
import {newChatPlaylistReceipt} from '../../src/services/ai-dj/chatPlaylistReceipt';
import {createSongTools,listeningPatterns} from '../../src/services/ai-dj/songEvidence';
import {startTool,finishTool,newTurnActivity,musicStep} from '../../src/components/screens/djTurnActivity';
import type {AiDjSession} from '../../src/services/ai-dj/sessions';
import type {Track,Playlist,ListeningEvent} from '../../src/types/music';
const track=(n:number):Track=>({id:'track-'+n,title:'Small hours',artist:'River',album:n===1?'Studio':'Live',
  source:'itunes',durationSec:180,artworkUrl:''});
const store=(at:number,tracks:Track[])=>{
  const r={...newChatPlaylistReceipt(tracks.length,at),status:'saved' as const};
  const list={name:'Private title',id:r.id,tracks,trackIds:tracks.map(t=>t.id),createdAt:at,updatedAt:at} as Playlist;
  const receipt={...r,publicCopyV1:publicCopyDigest(r,list.name,tracks)!};
  const chat:AiDjSession={id:'s-'+at,title:'Demo',createdAt:at,updatedAt:at,
    turns:[{role:'assistant',messageOnly:true,text:'Saved playlist receipt',scopeVersion:1,playlistReceipt:receipt}]};
  return {list,receipt,chat};
};
test('edition matching needs two independent unmodified playlist receipts and never compares by title',()=>{
  const a=store(t,[track(1)]),b=store(t+day,[track(1),track(2)]);
  const records=[a.chat,b.chat],lists=[a.list,b.list],shown=[track(1),track(3)];
  const once=noteChoice(enabled,'some',t,a.receipt.publicCopyV1);
  const two=noteChoice(once,'some',t+day,b.receipt.publicCopyV1);
  assert(validRhythm(two));
  assert(!JSON.stringify(two).includes('Private title')&&!JSON.stringify(two).includes('track-1'));
  assert(!matchEcho(once,shown,records,lists,t+day));
  assert.deepEqual(matchEcho(two,shown,records,lists,t+day),{same:[0],rest:[1]});
  for(const changed of [{album:'Live'},{id:'other'},{artist:'Other'},{durationSec:183},{source:'local' as const},{durationEstimated:true}])
    assert(!matchEcho(two,[{...track(1),...changed},track(3)],records,lists,t+day));
  assert(!matchEcho(two,shown,[b.chat],lists,t+day));
  assert(!matchEcho(two,shown,[a.chat,a.chat,b.chat],lists,t+day));
  assert(!matchEcho(two,shown,records,[a.list,{...b.list,name:'Edited'}],t+day));
  assert(!matchEcho(two,shown,records,lists,t+day*30));
  assert(!matchEcho({...two,muted:['save']},shown,records,lists,t+day));
  assert(!matchEcho(noteChoice(two,'whole',t+2*day),shown,records,lists,t+2*day));
});
test('music evidence distinguishes a day on repeat from returned recordings, no legacy/preview promotion or history in traces',async()=>{
  const make=(i:number,days:number,n:number,kind:ListeningEvent['playbackKind']):ListeningEvent=>({
    track:track(n),id:'private-'+i,playedAt:t-days*day-i*1000,listenedSec:65,playbackKind:kind});
  const events=[make(0,0,1,'full'),make(1,0,1,'full'),make(2,1,1,'unknown'),make(3,2,1,'preview'),
    make(4,0,2,'full'),make(5,1,2,'full')];
  const tools=createSongTools({listeningPatterns:async q=>listeningPatterns(q,events,()=>false,t)},'dj-listening-patterns','dj-song-details');
  assert(tools.patterns.description.length<=500);
  const result=await tools.patterns.execute({order:'frequent',days:7},{signal:new AbortController().signal} as any) as any;
  assert.deepEqual(result.songs.map((s:any)=>[s.plays,s.daysSeen]),[[3,1],[2,2]]);
  assert.equal(result.activeDays,2);
  assert(!/private-|track-|proof|2026-11-10/.test(JSON.stringify(result)));
  const name='dj-listening-patterns';
  const log=finishTool(startTool(newTurnActivity(),name),name,false,result);
  const projected=musicStep(log.steps[0]);
  assert.deepEqual(projected?.kind==='window'&&projected.observed,{days:2,returned:1});
  assert(!/days|returned|2026|Small hours/.test(JSON.stringify(log)));
});
