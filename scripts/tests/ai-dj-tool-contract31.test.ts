import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {toolIssue} from '../../src/services/ai/contracts/toolAdvice';
import {localToolArguments,strictToolParameters} from '../../src/services/ai/providers/toolWire';
import {createAiDjAgentToolRegistry} from '../../src/services/ai-dj/agentTools';
import {aiDjAgentFeature,AI_DJ_AGENT_TOOLS as T,djSearchArgsSchema,djSavedArgsSchema} from '../../src/services/ai-dj/agent';
import {catalogueMatches} from '../../src/services/ai-dj/catalogueLens';
import {mixInvitation,previewLine,previewParts,scheduleCaption} from '../../src/services/ai-dj/toolPreview';

const song=(id:string,durationSec:number,props:Partial<Track>={})=>({
 id,source:'itunes',title:'Đom đóm',artists:['Sơn'],artist:'Sơn',album:'Phòng thu',durationSec,...props
}) as Track;
const rows=[song('one',124),song('two',143),song('three',142,{durationEstimated:true}),
 song('four',149,{isLive:true}),song('five',150,{artist:'Son',artists:['Son']}),song('six',137,{album:'Live'})];
const ids=(rows:readonly Track[])=>rows.map(x=>x.id);
function scenario(){
 const network:string[][]=[];
 const {registry}=createAiDjAgentToolRegistry({
   search:async queries=>{
     network.push([...queries]);
     return {tracks:rows,status:'ok' as const,querySlots:new Map(rows.map((s,i)=>[s,[i%2+1]]))};
   },
   nowPlaying:async()=>undefined,resolve:requested=>requested.flatMap(id=>rows.filter(t=>t.id===id)),
   offer:async list=>({proposalId:'proposed',tracks:list}),
 });
 const tools=registry.listIds().map(id=>({id,inputSchema:registry.get(id)!.argsSchema.jsonSchema!}));
 const parse=(id:string,raw:any)=>{
   const calls=[{callId:'voice',toolId:id,args:raw}];
   const back=localToolArguments({status:'tool_calls',calls} as any,{tools} as any);
   assert(back.status==='tool_calls');
   return registry.get(id)!.argsSchema.parse(back.calls[0].args);
 };
 return {registry,network,tools,parse};
}
test('strict projection makes actual optional slots nullable, never weakens controls',()=>{
 const {tools,parse}=scenario();
 assert.equal(tools.length,21);
 for(const {id,inputSchema} of tools){
   const before=JSON.stringify(inputSchema),out=strictToolParameters(id,inputSchema);
   const props=out.properties as Record<string,unknown>;
   assert.deepEqual([...(out.required as string[])].sort(),Object.keys(props).sort());
   assert.equal(JSON.stringify(inputSchema),before);
 }
 const good:[string,any][]=[
  [T.search,{queries:['jazz'],maxSeconds:null,order:null,limit:null}],
  [T.propose,{trackIds:['t1'],playlistName:null,note:null}],
  [T.library,{collection:'liked',query:null,album:null,order:null,minSeconds:null}],
  [T.queue,{view:'duration',query:null}],[T.previous,{view:'tracks',positions:null}],
  [T.patterns,{days:7,order:'recent',endDaysAgo:null,week:null,artist:null}],
  [T.planPlayer,{action:'seek',amount:74,reply:null}],
  [T.details,{id:'h1',lyrics:null}],[T.planNext,{positions:[2,1],reply:null}],
 ];
 good.forEach(([id,v])=>{
   assert(parse(id,v).ok,id);
   assert(!parse(id,{...v,remoteAction:null}).ok,id);
 });
 assert(!parse(T.propose,{trackIds:null}).ok);
 assert(!parse(T.library,{collection:'playlist',playlistName:null}).ok);
 assert(!parse(T.remember,{action:'save_requested',quote:'x',requestEvidence:null,continueTask:false}).ok);
 assert(!parse(T.planNext,{positions:[1],reply:{confirmed:true}}).ok);
});
test('diagnostics limited to published names; no model keys, free-form values or secrets',()=>{
 const schema=djSearchArgsSchema.jsonSchema!;
 assert.deepEqual(toolIssue(schema,{queries:['x'],secretKey:'private'}),{code:'unknown_field',fields:[]});
 assert.deepEqual(toolIssue(schema,{query:'personal text'}),{code:'missing',fields:['queries']});
 assert.deepEqual(toolIssue(schema,{queries:['x'],limit:25}),{code:'invalid',fields:['limit']});
 assert.deepEqual(toolIssue(schema,{queries:['x','y','z','w']}),{code:'invalid',fields:['queries']});
 assert.deepEqual(toolIssue(schema,{queries:['x'],order:'delete'}),{code:'invalid',fields:['order']});
 assert.equal(toolIssue(schema,{queries:['x']}),undefined);
});
test('catalogue lens preserves accents, edition, query references, real durations and stable input order',()=>{
 const original=ids(rows);
 const filtered=catalogueMatches(rows,{queries:['nhạc'],artist:'Sơn',album:'phòng thu',
    minSeconds:124,maxSeconds:143,order:'longest'});
 assert.equal(filtered.missingDuration,true);
 assert.deepEqual(ids(filtered.tracks),['two','one']);
 assert.equal(filtered.tracks[0],rows[1]);assert.deepEqual(ids(rows),original);
 assert(!djSearchArgsSchema.parse({queries:['piano'],minSeconds:131,maxSeconds:130}).ok);
 assert(!djSearchArgsSchema.parse({queries:['piano'],album:'https://dj.invalid'}).ok);
 assert(!djSavedArgsSchema.parse({collection:'liked',playlistName:'private'}).ok);
 assert.deepEqual(djSavedArgsSchema.parse({collection:'liked'}),{ok:true,value:{collection:'liked',query:'',playlistName:''}});
});
test('second lens is local, query-only network, same handles and original query slots',async()=>{
 const {registry,network}=scenario();
 const tool=registry.get(T.search)!;
 const call=(args:any)=>tool.execute(args,{signal:new AbortController().signal} as any) as any;
 const queries=['first','second'];
 const first=await call({queries});
 const refined=await call({queries,artist:'Sơn',album:'Phòng thu',order:'longest',limit:1});
 assert.deepEqual(network,[queries]);
 assert.equal(refined.status,'partial');assert.equal(refined.tracks.length,1);
 assert.equal(refined.tracks[0].id,first.tracks[1].id);
 assert.deepEqual(refined.tracks[0].querySlots,[2]);
 const none=await call({queries,album:'Bản khác'});
 assert.equal(none.status,'empty');assert.equal(none.tracks.length,0);assert.equal(network.length,1);
});
test('presentation never enters app arguments and is not an execution receipt',()=>{
 const {parse}=scenario();
 const line='Anh xem mốc này đã hợp chưa?';
 const op={timing:'once',delayMinutes:30,kind:'note',evidence:'Sau 30 phút nhắc anh tập đàn',reply:line};
 const actual=parse(T.newSchedule,op);assert(actual.ok);assert(!('reply' in (actual.value as any)));
 assert.equal(scheduleCaption(actual.value as any,true),'Sau 30 phút · 1 lần');
 assert.equal(previewParts(op).reply,line);
 assert.equal(previewLine('Mình đã lưu và bật lịch rồi.'),undefined);
 assert.equal(previewLine('I scheduled this on your phone.'),undefined);
 assert.equal(mixInvitation('Anh thử nghe phần guitar trước nhé.',2),'Anh thử nghe phần guitar trước nhé.');
 assert.equal(mixInvitation('Mời anh nghe 5 bài.',2),undefined);
 assert.equal(previewLine('⟪dj:happy⟫'),undefined);
});
test('conflicting standalone calls cannot race a personal write, and every ID gets an answer',async()=>{
 const message='Sau 30 phút nhắc anh chơi cello';
 const seen:any[]=[];
 let writes=0;
 const runtime={signal:new AbortController().signal,requestId:'r31',
   generate:async(req:any)=>{
     seen.push(req);
     return seen.length===1?{status:'tool_calls',calls:[
       {callId:'s',toolId:T.newSchedule,args:{evidence:message,kind:'note',timing:'once',delayMinutes:30}},
       {callId:'n',toolId:T.remember,args:{action:'save_requested',quote:'A',requestEvidence:'B',continueTask:false}}
     ]}:{status:'completed',output:{reply:'Muốn hẹn hay chỉ ghi chú?',searched:false,toolCallCount:0}};
   },executeTool:async()=>{writes++;throw Error('must never dispatch');},reportBlockedTool:()=>undefined};
 await aiDjAgentFeature.run({message,history:[],context:{appLanguage:'vi',sources:['itunes'],allowSuggestion:true,scheduleEditMode:'offer'}} as any,runtime as any);
 assert.equal(writes,0);assert.equal(seen.length,2);
 assert.deepEqual(seen[1].messages.filter((x:any)=>x.role==='tool').map((x:any)=>x.toolCallId),['s','n']);
 assert(!seen[1].tools?.includes(T.newSchedule));
});
test('unavailable app service is not advertised or faked as a zero-row success',async()=>{
 let wire:any;
 await aiDjAgentFeature.run({message:'Cho xem album',history:[],context:{appLanguage:'vi',sources:[],shareLibrary:true}} as any,
 {signal:new AbortController().signal,requestId:'availability',hasTool:(id:string)=>id!==T.library,
 generate:async(req:any)=>{wire=req;return {status:'completed',output:{reply:'Bạn muốn nghe album nào?',searched:false,toolCallCount:0}}}} as any);
 assert(!wire.tools?.includes(T.library));
});
