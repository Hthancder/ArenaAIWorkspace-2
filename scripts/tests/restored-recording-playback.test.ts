// Negative control: the ordinary player has a title-search branch. A recovered ID must never go there.
import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
const calls:string[]=[];
const replace=(path:string,exports:unknown)=>{const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;};
for(const name of ['itunes','jiosaavn','monochrome','innertube','soundcloud','bandcamp','zing','invidious'])
  replace('../../src/services/providers/'+name+'Provider',new Proxy({},{get:(_,k)=>typeof k==='string'&&!k.startsWith('__')?()=>{calls.push(name+':'+k);throw Error('unexpected title search');}:undefined}));
replace('../../src/services/providers/sourceMemory',{SourceMemory:{get:()=>{calls.push('generic source history');return undefined;}}});
replace('../../src/services/audio/streamFileCache',{StreamFileCache:{needsLocalFile:()=>false}});
replace('../../src/data/curatedCatalog',{getOrCreateSynthWavUri:()=> 'file:///fixture.wav'});
const {createStreamCandidateQueue}=require('../../src/services/providers/streamResolver') as typeof import('../../src/services/providers/streamResolver');
const t={id:'itunes-461',source:'itunes',title:'Milestone',artist:'J. Song',artistId:'45',album:'Evening (Live)',albumId:'21',durationSec:184,artworkUrl:'',exactAppleRecording:true,streamUrl:'https://bad.invalid/unreviewed.m4a'} as Track;
const prefs={language:'vi',bitPerfect:false,preferInstantStart:true,allowPreviewFallback:true,rememberSources:true,moduleOrder:['itunes','monochrome'],enabledModules:{itunes:true,monochrome:true}} as any;
const preview='https://audio-ssl.itunes.apple.com/fixture/play.m4a';
const row={trackId:461,wrapperType:'track',kind:'song',collectionName:t.album,collectionId:21,artistId:45,trackName:t.title,artistName:t.artist,trackTimeMillis:184000,previewUrl:preview};
test('after restoration, play looks up numeric ID only and will not substitute the studio edition, legacy download, cached stream or another CDN',async()=>{
 const orig=global.fetch;
 let rows:any[]=[];const requests:string[]=[];
 global.fetch=async(url,init)=>{requests.push(String(url));assert.equal(init?.credentials,'omit');assert.equal(init?.redirect,'error');return new Response(JSON.stringify({results:rows}));};
 try{
  const open=(p=prefs,offline=false,tr=t)=>createStreamCandidateQueue(tr,p,[],'file:///legacy-cache.m4a',offline);
  for(const q of [open(prefs,true),open({...prefs,allowPreviewFallback:false}),open({...prefs,enabledModules:{itunes:false}}),open(prefs,false,{...t,id:'lf:local-audio'}),open(prefs,false,{...t,id:'itunes-NaN'})]){
    assert.equal(await q.next(),null);assert.ok(q.diagnostics.some(d=>d.ok===false));
  }
  assert.deepEqual(requests,[]);assert.deepEqual(calls,[]);
  for(const altered of [[],[{...row,trackId:462}],[{...row,collectionId:92}],[{...row,artistId:8}],[{...row,trackName:'Milestone (Studio)'}],[{...row,kind:'music-video'}],[row,row],[{...row,previewUrl:'https://evil.invalid/a.m4a'}]]){
    rows=altered;const q=open();assert.equal(await q.next(),null);assert.ok(q.diagnostics.some(d=>d.ok===false));
  }
  rows=[{...row,trackId:462,previewUrl:'https://audio-ssl.itunes.apple.com/wrong.m4a'},row];
  const q=open();const r=await q.next();assert.equal(r?.url,preview);assert.equal(r?.isPreview,true);assert.equal(await q.next(),null);
  assert.equal(requests.length,9);assert.deepEqual([...new Set(requests)],['https://itunes.apple.com/lookup?id=461&entity=song&country=VN']);assert.deepEqual(calls,[]);
 }finally{global.fetch=orig;}
});
