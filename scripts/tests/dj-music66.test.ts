import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track,LyricsData} from '../../src/types/music';
import {createQueueScope,findUpcomingOccurrences,queueArgs,type DjQueueLookup,type DjQueuePage} from '../../src/services/ai-dj/queueLookup';
import {checkCue,cueArgs,destination,lyricCues,type PlayerSnapshot} from '../../src/services/ai-dj/playerPlan';
import {startTool,finishTool,newTurnActivity,liveQueueLookup} from '../../src/components/screens/djTurnActivity';

const name='Cánh đồng', request='Tìm Cánh đồng trong hàng chờ. Đưa bản Live 2024 lên tiếp.';
const song=(album:string,title=name):Track=>({id:'private',title,artist:'Gió',album,durationSec:180,artworkUrl:'',source:'itunes'});
const gap=(n:number)=>song('', 'Khác '+n);
const queue=[song('Hiện tại'),...['Studio','Acoustic','Remix','Live 2024','Demo','Live 2023'].flatMap((album,i)=>[gap(i),song(album)]),gap(9)];
const read=(rows:Track[]=queue,index=0)=>async(page:DjQueuePage)=>findUpcomingOccurrences(name,request,rows,index,()=>true,false,undefined,page);

test('Only app-issued cursors continue the exact original search, without guessing a position or admitting an old cursor',async()=>{
  const scope=createQueueScope(),next={afterPosition:6};
  const noRead=async():Promise<DjQueueLookup>=>assert.fail('Invalid cursor reached queue');
  assert.deepEqual(await scope.find(name,next,noRead),{status:'cursor_required'});
  const first=await scope.find(name,{},read());
  assert('matches' in first);
  assert.equal(first.matchCount,6);assert.equal(first.nextAfterPosition,6);
  assert.deepEqual(first.matches.map(m=>m.position),[2,4,6]);
  for(const [query,params] of [['Cánh',next],[name,{...next,edition:'Live 2024'}],[name,{...next,includeNext:false}],[name,{afterPosition:4}]] as const)
    assert.deepEqual(await scope.find(query,params,noRead),{status:'cursor_required'});
  const second=await scope.find(name,next,read());
  assert('matches' in second);
  assert.deepEqual(second.matches.map(m=>[m.position,m.track.album,m.next]),[[8,'Live 2024',null],[10,'Demo',null]]);
  assert.equal(second.matchCount,6);assert.equal(second.limited,true);assert.equal(second.nextAfterPosition,undefined);
  assert.deepEqual(await scope.find(name,next,noRead),{status:'cursor_required'});
  assert.deepEqual(await scope.find(name,{},noRead),{status:'scope_limit'});
  assert.equal(scope.prefix(),0);
  const step=finishTool(startTool(newTurnActivity(),'dj-read-queue'),'dj-read-queue',false,{tracks:[],lookup:second}).steps[0];
  assert.deepEqual(liveQueueLookup(step),{status:'ok',count:6});
  assert(!/position|Live|Demo|count|title|album|private/i.test(JSON.stringify(step)));
});

test('Queue disclosure counts positions across modes, not repeated names; adjacent neighbours spend one slot only',async()=>{
  const scope=createQueueScope(),items=[gap(0),...Array(12).fill(song('Studio'))];
  const seen=new Set<number>();
  let afterPosition:number|undefined;
  for(const expected of [[1,2,3],[4,5,6],[7,8]]){
    const result:DjQueueLookup=await scope.find(name,{afterPosition},read(items));
    assert('matches' in result);
    assert.deepEqual(result.matches.map(x=>x.position),expected);
    for(const row of result.matches){
      seen.add(row.position);
      if(row.next)seen.add(row.position+1);
    }
    assert(seen.size<=8);
    afterPosition=result.nextAfterPosition;
  }
  assert.equal(seen.size,8);
  assert.equal(afterPosition,undefined);
  assert.equal(scope.prefix(),8);
  const mixed=createQueueScope();
  await mixed.find(name,{},read([...Array(10).fill(gap(1)),song('Studio'),gap(2),song('Live 2024'),gap(3)]));
  assert.equal(mixed.prefix(),4);
  mixed.rememberPrefix(4);
  assert.deepEqual(await mixed.find(name,{},read()),{status:'scope_limit'});
});

test('Without neighbours all six desired matches fit into two reads; no unsolicited titles',async()=>{
  const scope=createQueueScope();
  const first=await scope.find(name,{includeNext:false},read());
  assert('matches' in first);
  assert.equal(first.nextAfterPosition,6);
  const second=await scope.find(name,{includeNext:false,afterPosition:6},read());
  assert('matches' in second);
  assert.equal(second.nextAfterPosition,undefined);
  assert.equal(second.limited,undefined);
  assert.deepEqual(second.matches.map(m=>m.position),[8,10,12]);
  assert(!JSON.stringify([first,second]).includes('Khác'));
  assert.equal(scope.prefix(),4);
});

test('Edition and subject must be grounded in current words; artist, radio, path and blocked row are not album evidence',()=>{
  const rows=[{...song('Studio'),artist:'Live 2024'}, {...song('Radio'),isLive:true},song('file:///Live 2024'),song('Live 2024'),song('Live 2024'),song('',name+' (Live 2024)')];
  const find=(edition:string)=>findUpcomingOccurrences('canh dong',request,rows,-1,t=>t!==rows[3],false,undefined,{edition,includeNext:false});
  const exact=find('Live 2024');assert('matches' in exact);
  assert.deepEqual(exact.matches.map(m=>m.position),[4,5]);
  assert(!JSON.stringify(exact).includes('private'));
  assert.deepEqual(find('Studio'),{status:'query_required'});
  assert.deepEqual(find('202'),{status:'query_required'});
  assert(!queueArgs.parse({view:'find',query:name,disclosed:[2]}).ok);
  assert(!queueArgs.parse({view:'tracks',edition:'Live 2024'}).ok);
  for(const bad of [-1,4096,1.5,Infinity,'6'])assert(!queueArgs.parse({view:'find',query:name,afterPosition:bad}).ok);
  for(const bad of ['false',1,[],null])assert(!queueArgs.parse({view:'find',query:name,includeNext:bad}).ok);
  assert(queueArgs.parse({view:'find',query:name,afterPosition:0,edition:'Live 2024',includeNext:false}).ok);
  assert(queueArgs.parse({view:'duration',query:''}).ok);
});

test('from_end is not a relative skip, sleep command or an invitation to clamp',()=>{
  const source:PlayerSnapshot={stamp:'s',timer:'off',title:name,artist:'Gió',reading:{state:'playing',durationSec:180,positionSec:49}};
  const cue={action:'from_end',amount:30} as const;
  assert(cueArgs.parse(cue).ok);
  assert.equal(checkCue(cue,source,source),'preview');
  assert.equal(destination(cue,49,180),150);
  assert.equal(destination(cue,172,180),150);
  assert.equal(checkCue({...cue,amount:181},source,source),'range');
  assert.equal(checkCue(cue,source,{...source,stamp:'other'}),'changed');
  assert.equal(checkCue(cue,source,{...source,reading:{...source.reading,durationSec:181}}),'unavailable');
  for(const bad of [{amount:0},{amount:-1},{amount:'1'},{occurrence:2},{phrase:'mây'}])
    assert(!cueArgs.parse({...cue,...bad}).ok);
});

test('Lyric occurrence binds a distinct synced moment to this recording, never estimated syllables or another edition',()=>{
  const cue={action:'lyric',phrase:'mây về',amount:0};
  const lines=[6.5,6.5,21.5,38.5,75.5,100.5,110.5,126.5].map((startSec,i)=>({id:String(i),text:'Mây về trên đồi',startSec}));
  const lyrics={trackId:'Live',synced:true,wordSynced:false,provider:'User',lines} as LyricsData;
  const at=(occurrence:number,track='Live')=>lyricCues(lyrics,track,1.5,180,cue.phrase,occurrence);
  assert.deepEqual(at(1),[8]);assert.deepEqual(at(2),[23]);assert.deepEqual(at(-1),[128]);
  assert.deepEqual(at(7),[128]);assert.deepEqual(at(8),[]);assert.equal(at(1,'Studio'),undefined);
  lines[3]={...lines[3],...{estimated:true}};
  assert.deepEqual(at(3),[]);
  assert.deepEqual(at(0),[8,23,77,102,112,128]);
  for(const n of [-1,0,1,7,4096])assert(cueArgs.parse({...cue,occurrence:n}).ok);
  for(const n of [-2,1.1,4097,true,[1],'1'])assert(!cueArgs.parse({...cue,occurrence:n}).ok);
});
