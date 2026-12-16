import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track,ListeningEvent,LyricsData} from '../../src/types/music';
import {HISTORY_CAP} from '../../src/constants/limits';
import {createSongTools,lyricEvidence,listeningPatterns,stillRecorded} from '../../src/services/ai-dj/songEvidence';
import {createAiDjAgentToolRegistry} from '../../src/services/ai-dj/agentTools';
import {prepareAiDjChatContext,aiDjAgentInputSchema} from '../../src/services/ai-dj/agent';
import {aiDjShareableHistory} from '../../src/services/ai-dj/sessions';
import {startTool,finishTool,musicStep,newTurnActivity} from '../../src/components/screens/djTurnActivity';
const now=new Date(2026,11,14,12,30).getTime(),minute=60_000;
const t=(id:string,album:string):Track=>({id,title:'Luna',artist:'Nova',album,source:'itunes',
  durationSec:200,releaseYear:2023,genre:'Jazz',albumPosition:{disc:1,number:2},artworkUrl:'https://secret/art'});
const studio=t('secret.studio','Studio'),live=t('secret.live','Live');
const play=(track:Track,i:number,sec=90):ListeningEvent=>({id:'private-event-'+i,track,playedAt:now-i*minute,playbackKind:'full',listenedSec:sec});
const rows=[play(studio,1),play(live,2),play(live,3)];
const recent={order:'recent' as const,days:7},frequent={order:'frequent' as const,days:7};
const blocked=(track:Track)=>track.artist==='Hidden';

test('recordings stay distinct; recency and frequency answer different questions',()=>{
  const a=listeningPatterns(recent,rows,blocked,now);
  const b=listeningPatterns(frequent,rows,blocked,now);
  assert.deepEqual(a.rows.map(r=>r.track.album),['Studio','Live']);
  assert.deepEqual(b.rows.map(r=>r.track.album),['Live','Studio']);
  assert.deepEqual(b.artists,[{artist:'Nova',plays:3}]);assert.equal(b.recordings,2);
  assert.equal(b.start,'2026-12-08');assert.equal(b.end,'2026-12-14');
  const sameId=rows.map((e,i)=>({...e,track:{...e.track,id:'reused',localIdentity:String(i),source:'local' as const}}));
  assert.equal(listeningPatterns(frequent,sameId,blocked,now).recordings,3);
});
test('deduplicate play updates; never infer a skip or a favourite from a short start, preview or legacy record',()=>{
  const events=[...rows,{...rows[0],listenedSec:95},play(studio,4,2),
    {...play(studio,5,45),playbackKind:'preview' as const},play({...studio,artist:'Hidden'},6),
    play({...studio,isLive:true},7),play(studio,-1),play(studio,60*24*8),
    {...play(studio,8),playbackKind:undefined}];
  const result=listeningPatterns(recent,events,blocked,now);
  assert.equal(result.plays,4);assert.equal(result.rows[0].unknown,1);assert.equal(result.rows[0].seconds,185);
  assert.equal(listeningPatterns(frequent,[],blocked,now).plays,0);
  assert.equal(listeningPatterns(frequent,[...Array.from({length:HISTORY_CAP},(_,i)=>play(live,i+1,3)),play(studio,1)],blocked,now).plays,0);
});
test('retain recorded start-day across time zone changes, even if current wall date differs',()=>{
  const e={...play(studio,1),playedAt:Date.UTC(2026,11,13,17,30),startDay:'2026-12-14',utcOffsetMinutes:420};
  const r=listeningPatterns(recent,[e],blocked,Date.UTC(2026,11,14,12));
  assert.equal(r.rows[0].lastDay,'2026-12-14');
});
test('continuing playback is not revocation, but erasing, replacing or withdrawing old rows is',()=>{
  const proof=(events:ListeningEvent[])=>listeningPatterns(frequent,events,blocked,now).proof;
  assert(stillRecorded(proof(rows),proof([...rows,{...rows[0],listenedSec:110},play(live,6)])));
  assert(!stillRecorded(proof(rows),proof(rows.slice(1))));
  assert(!stillRecorded(proof(rows),proof(rows.map(e=>({...e,listenedSec:e.listenedSec-1})))));
  assert(!stillRecorded(proof(rows),proof(rows.map(e=>({...e,track:{...e.track,album:'Other'}})))));
});
test('one bounded catalogue witness, never a user edit, local generation, foreign edition or text hidden behind a URL',()=>{
  const body:LyricsData={trackId:live.id,provider:'LRCLib',synced:true,wordSynced:true,
    lines:[{id:'line-1',startSec:0,text:'Một hai ba bốn năm sáu bảy tám chín mười'},{id:'line-2',startSec:3,text:'hidden'}]};
  const read=(data:LyricsData)=>lyricEvidence(live,'saved','LRCLib',data);
  assert.deepEqual(read(body),{status:'saved',timing:'words',lineCount:2,excerpt:'Một hai ba bốn năm sáu bảy tám'});
  assert.equal(read({...body,editText:'hidden'}).status,'private');
  assert.equal(read({...body,trackId:studio.id}).status,'unavailable');
  assert.equal(lyricEvidence(live,'override','LRCLib',body).status,'private');
  assert.equal(lyricEvidence(live,'saved','User',body).status,'private');
  assert.equal(lyricEvidence({...live,localIdentity:'local'},'saved','LRCLib',body).status,'private');
  assert(!JSON.stringify(read({...body,lines:[{id:'line-1',startSec:0,text:'file:///secret'}]})).includes('secret'));
  assert.equal(lyricEvidence(live,undefined,undefined).status,'not_saved');
});
test('strict closed schemas and short-lived handles; h IDs cannot build a queue',async()=>{
  const host={listeningPatterns:async()=>listeningPatterns(frequent,rows,blocked,now),
    recordingLyrics:async()=>({status:'saved' as const,timing:'lines' as const,lineCount:3,excerpt:'Một hai',unexpected:'private'})};
  const {patterns,details}=createSongTools(host,'dj-listening-patterns','dj-song-details');
  for(const k of [{...recent,days:0},{...recent,days:91},{...recent,days:1.5},{...recent,filter:'hidden'}])assert(!patterns.argsSchema.parse(k).ok);
  for(const id of ['t0','h0','secret','live','h30/path'])assert(!details.argsSchema.parse({id,lyrics:true}).ok);
  assert(!details.resultSchema.parse({status:'ok',track:live}).ok);
  const ctx={signal:new AbortController().signal} as any;
  const load=(id:string)=>details.execute({id,lyrics:true},ctx);
  assert.deepEqual(await load('h1'),{status:'unavailable'});
  const r=await patterns.execute(frequent,ctx);
  assert(patterns.resultSchema.parse(r).ok);
  const item=await load('h1');assert(details.resultSchema.parse(item).ok);
  assert(!/secret|private|artwork|playedAt|proof/.test(JSON.stringify([r,item])));
  assert.deepEqual(await load('t1'),{status:'unavailable'});
  const {registry,seenTrackIds}=createAiDjAgentToolRegistry({...host,offer:async()=>undefined,nowPlaying:async()=>undefined,resolve:()=>[],search:async()=>[]});
  await registry.get('dj-listening-patterns')!.execute(recent,ctx);
  assert.equal(seenTrackIds.size,0);
  const proposal=await registry.get('dj-propose-queue')!.execute({trackIds:['h1']},ctx) as {accepted:boolean};
  assert.equal(proposal.accepted,false);
});
test('no assistant replay, no private context in a public revision, no accidental grant in legacy traffic',()=>{
  const r={role:'assistant' as const,text:'lyrics-secret',scopeVersion:1 as const,privateScopes:['music_details' as const],privateRecipient:'endpoint'};
  assert.deepEqual(aiDjShareableHistory([r],'endpoint'),[]);
  const input={context:{appLanguage:'vi' as const,sources:[],shareMusic:true},message:'Music',history:[]};
  assert(!aiDjAgentInputSchema.parse({...input,context:{...input.context,publicRevision:true}}).ok);
  const plan=prepareAiDjChatContext({...input,history:[{role:'user',content:'previous'},{role:r.role,content:r.text,privateScopes:r.privateScopes}]});
  assert(!JSON.stringify(plan.messages).includes('lyrics-secret'));
  assert(!JSON.stringify(prepareAiDjChatContext({...input,context:{...input.context,messageOnly:true}}).messages).includes('dj-listening-patterns'));
});
test('step projection is ephemeral; no transcript row contains counts, labels or lyric text',()=>{
  const id='dj-song-details',l=finishTool(startTool(newTurnActivity(),id),id,false,{status:'ok',origin:'liked',title:'private',lyrics:{status:'saved',excerpt:'private'}});
  assert.deepEqual(musicStep(l.steps[0]),{kind:'recording',source:'liked',lyrics:'excerpt'});
  assert.equal(musicStep(JSON.parse(JSON.stringify(l.steps[0]))),undefined);
  assert(!JSON.stringify(l).includes('private'));
});

test('a long music result sheds unrelated schemas, never the result, active question or grants',async()=>{
  const {aiDjAgentFeature}=require('../../src/services/ai-dj/agent');
  const message='Which recording did I listen to the most?';
  const evidence={status:'ok',songs:[{id:'h1',title:'Real label'}]};
  const requests:any[]=[];
  const runtime={
    requestId:'r23-budget',signal:new AbortController().signal,
    declaredToolChars:(tools:string[])=>tools.includes('dj-song-details')&&tools.includes('dj-now-playing')?30000:tools.length*400,
    async generate(request:any){
      requests.push(request);
      return requests.length===1
        ?{status:'tool_calls',calls:[{toolId:'dj-listening-patterns',callId:'c1',args:recent}]}
        :{status:'completed',output:{reply:'Done.',searched:false,toolCallCount:1}};
    },
    async executeTool(){return evidence;},
  };
  const out=await aiDjAgentFeature.run({message,history:[],context:{appLanguage:'en',sources:[],shareMusic:true,sharePlayback:true}},runtime);
  assert.equal(out.reply,'Done.');assert.equal(requests.length,2);
  assert.deepEqual(requests[1].tools.sort(),['dj-listening-patterns','dj-song-details']);
  assert(requests[1].messages.some((m:any)=>m.role==='user'&&m.content===message));
  assert.deepEqual(JSON.parse(requests[1].messages.at(-1).content).result,evidence);
  assert(requests[1].dataCategories.includes('music_details'));
});
