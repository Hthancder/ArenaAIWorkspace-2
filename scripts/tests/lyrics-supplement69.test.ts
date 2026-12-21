// Real lyrics resolver, parser and publication code. Only storage, local files,
// device platform and HTTP are replaced; no real provider traffic.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Track } from '../../src/types/music';

const replace=(name:string,exports:unknown)=>{
  const id=require.resolve(name);
  require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;
};
const db=new Map<string,string>();
const idx='@holysic/lyrics_index_v1', data='@holysic/lyrics_v1/';
const rows=()=>JSON.parse(db.get(idx)??'{}');
const rawOf=(t:Track)=>data+rows()[t.id].bodyId;
let indexReads=0, fail='', afterBody:(()=>void)|undefined;
replace('@react-native-async-storage/async-storage',{
  getItem:async(k:string)=>{if(k===idx)indexReads++;return db.get(k)??null},
  setItem:async(k:string,v:string)=>{
    if(fail&&k.startsWith(fail))throw Error('quota');
    db.set(k,v);
    if(k.startsWith(data))afterBody?.();
  },
  removeItem:async(k:string)=>db.delete(k),
});
replace('react-native',{Platform:{OS:'web'}});
replace('../../src/services/providers/zingProvider',{});
replace('../../src/services/local/tagReader',{});
replace('../../src/services/local/localLibrary',{
  isLocalTrack:(t:Track)=>t.id.startsWith('lf:'),
  LocalLibrary:{lyricsFor:async(t:Track,full:boolean,exact:boolean)=>{
    assert.ok(full&&exact);
    if(t.id==='lf:bad')throw Error('locked');
    if(t.id==='lf:tag')return {text:'A local verse'};
    if(t.id==='lf:lrc')return {text:'[00:05.13]First line'};
    return null;
  }},
});
const storeId=require.resolve('../../src/services/lyrics/lyricsStore');
const store=require(storeId) as typeof import('../../src/services/lyrics/lyricsStore');
const {readOfflineLyrics:read,fillOfflineLyrics,markNoLyrics,setLyricsOverride,lyricsRevision}=store;
const {saveLyricsDraft,loadLyricsDraftSnapshot}=require('../../src/services/lyrics/lyricsDrafts') as typeof import('../../src/services/lyrics/lyricsDrafts');
const {lyricsFromText}=require('../../src/services/lyrics/lyricsService') as typeof import('../../src/services/lyrics/lyricsService');
const sources={youlyplus:false,zing:false,lrclib:true,netease:false,kugou:false,lyricsovh:false};
const make=(id:string):Track=>({id,source:'itunes',title:'Dòng sông',artist:'Fixture',album:'Bờ',durationSec:112,artworkUrl:''});
const original='[offset:100]\n[00:04.100][00:20.100]Đi qua\n[00:30.000]Mây';
const result=(trackName='Dòng sông',id=1)=>({id,trackName,artistName:'Fixture',albumName:'Bờ',duration:112,syncedLyrics:original});
const authored=(t:Track,text:string)=>({...lyricsFromText(text,t.durationSec)!,trackId:t.id,provider:'User' as const,editText:text});
const fill=(t:Track,owner=()=>true)=>fillOfflineLyrics(t,sources,owner);
const requests:URL[]=[];
let answer:(url:URL)=>Promise<Response> = async()=>Response.json(result());
globalThis.fetch=async(input)=>{
  const url=new URL(String(input));
  requests.push(url);
  return answer(url);
};

test('supplement checks the actual copy, not RAM or a sibling with identical tags; a cold open retains the second cue and the LRC offset',async()=>{
  const t=make('itunes-a'), other=make('itunes-b');
  assert.equal((await store.loadLyrics(t,{sources})).lines.length,3);
  assert.equal(await read(t),'missing');
  assert.equal(await fill(t),'timed');
  const writes=db.get(idx), count=requests.length;
  assert.equal(await read(other),'missing');
  assert.equal(await fill(t),'timed');
  assert.equal(db.get(idx),writes);
  delete require.cache[storeId];
  const cold=require(storeId) as typeof store;
  assert.equal(await cold.readOfflineLyrics(t),'timed');
  const d=await cold.loadPlaybackLyrics(t,false);
  assert.deepEqual(d.lines.map(l=>l.startSec),[4,20,29.9]);
  assert.equal(d.origin,'saved');
  assert.equal(requests.length,count);
  assert.equal(requests[0].hostname,'lrclib.net');
  answer=async(url)=>Response.json(url.pathname==='/api/get'?{...result(),syncedLyrics:'',plainLyrics:'Plain line'}:[]);
  assert.equal(await fill(other),'plain');
  assert.equal((await store.loadPlaybackLyrics(other,false)).synced,false);
  assert.equal(await read(t),'timed');
});

test('no metadata leaves local/sidecar/import, none, edited, draft and disabled-source cases',async()=>{
  const count=requests.length;
  for (const t of [make('lf:nothing'),{...make('opaque'),source:'local' as const},
    {...make('offline'),source:'offline' as const},{...make('catalog-pinned'),savedAlbumAt:15},
    {...make('opaque-import'),localIdentity:'file'}, {...make('radio'),isLive:true}])
    assert.equal(await fill(t),'excluded');
  assert.equal(await fill(make('lf:lrc')),'timed');
  assert.equal(await fill(make('lf:tag')),'plain');
  assert.equal(await fill(make('lf:bad')),'unreadable');
  const excluded=make('skip'),draft=make('draft'),edited=make('edited');
  await markNoLyrics(excluded);
  await saveLyricsDraft(draft.id,'unfinished',null,'');
  await setLyricsOverride(edited,authored(edited,original));
  const before=[...db];
  assert.equal(await fill(excluded),'excluded');
  assert.equal(await fill(draft),'excluded');
  assert.equal(await fill(edited),'edited');
  assert.equal(await fillOfflineLyrics(make('disabled'),{...sources,lrclib:false},()=>true),'missing');
  assert.equal(await fill(make('cancelled'),()=>false),'missing');
  assert.equal(requests.length,count);
  assert.deepEqual([...db],before);
});

test('remote named edition requires the actual version; wrong album, wrong runtime and unlabelled probes are not evidence',async()=>{
  const t={...make('live'),title:'Dòng sông (Live)'};
  const count=requests.length;
  const decoys=[result(),result('Dòng sông (Studio)',2),{...result(t.title,3),duration:150},
    {...result(t.title,4),albumName:'Other release',duration:119}];
  answer=async()=>Response.json(decoys);
  assert.equal(await fill(t),'missing');
  assert.equal(await lyricsRevision(t),'');
  answer=async()=>Response.json([...decoys,{...result(t.title,5),syncedLyrics:'[00:01]Live only'}]);
  assert.equal(await fill(t),'timed');
  assert.equal((await store.loadPlaybackLyrics(t,false)).lines[0].text,'Live only');
  assert.equal(requests.length,count+2);
  for(const url of requests.slice(count)){
    assert.equal(url.pathname,'/api/search');
    assert.equal(url.searchParams.get('q'),'Dòng sông (Live) Fixture');
  }
});

test('malformed or unavailable records do not count as saved and never trigger replacement',async()=>{
  const t=make('unreadable');
  await setLyricsOverride(t,authored(t,original));
  const key=rawOf(t),raw=db.get(key)!,count=requests.length;
  for(const bad of ['{',JSON.stringify({...JSON.parse(raw),trackId:'other'}),JSON.stringify({...JSON.parse(raw),lines:[]})]){
    db.set(key,bad);
    assert.equal(await fill(t),'unreadable');
    assert.equal(db.get(key),bad);
  }
  db.delete(key);
  assert.equal(await fill(t),'unreadable');
  const after=db.get(idx)!;
  db.set(idx,'not readable');
  assert.equal(await fill(make('new')),'unreadable');
  db.set(idx,after);
  assert.equal(requests.length,count);
});

test('an edit, draft or explicit none during lookup wins; cancelling during staging publishes no body',async()=>{
  for(const next of ['edited','draft','excluded','cancel'] as const){
    const t=make('held-'+next);
    let owner=true;
    answer=async()=>{
      if(next==='edited')await setLyricsOverride(t,authored(t,original));
      if(next==='excluded')await markNoLyrics(t);
      if(next==='draft')await saveLyricsDraft(t.id,'pending',null,'');
      if(next==='cancel')owner=false;
      return Response.json(result());
    };
    assert.equal(await fill(t,()=>owner),next==='cancel'?'missing':next==='draft'?'excluded':next);
    if(next==='draft')assert.deepEqual(await loadLyricsDraftSnapshot(t.id),{text:'pending',base:''});
    if(next==='edited')assert.equal((await store.editorLyricsSnapshot(t)).data.editText,original);
  }
  answer=async()=>Response.json(result());
  const t=make('staged'),before=[...db];
  let current=true;
  afterBody=()=>{current=false};
  try{assert.equal(await fill(t,()=>current),'missing')}finally{afterBody=undefined}
  assert.deepEqual([...db],before);
});

test('network loss or quota failure cannot produce a success receipt; retry only adds the missing copy',async()=>{
  const t=make('retry'),before=[...db];
  answer=async()=>{throw Error('offline')};
  assert.equal(await fill(t),'failed');
  answer=async()=>Response.json(result());
  for(const failing of [data,idx]){
    fail=failing;
    try{assert.equal(await fill(t),'unreadable')}finally{fail=''}
    assert.deepEqual([...db],before);
  }
  assert.equal(await fill(t),'timed');
  assert.equal(await read(t),'timed');
});


test('grouped inventory reads one index, then observes a new decision instead of caching it',async()=>{
  const batch=Array.from({length:8},(_,i)=>make('scan-'+i));
  const reads=indexReads;
  assert.deepEqual(await Promise.all(batch.map(read)),Array(8).fill('missing'));
  assert.equal(indexReads,reads+1);
  await markNoLyrics(batch[3]);
  assert.equal(await read(batch[3]),'excluded');
});

test('Settings and Library inventory skip the exact same protected rows and never refresh them',async()=>{
  const t=make('setting'),edited=make('setting-override'),draft=make('setting-draft'),none=make('setting-none');
  await markNoLyrics(none);
  await setLyricsOverride(edited,authored(edited,original));
  await saveLyricsDraft(draft.id,'pending',null,'');
  const keep=db.get(rawOf(edited)),calls=requests.length;
  answer=async()=>Response.json(result());
  const tracks=[t,edited,draft,none,make('lf:file'),make('lf:lrc'),{...make('stopped'),isLive:true}];
  const eligible=async()=>{
    const inventory=await Promise.all(tracks.map(read));
    return tracks.filter((_,i)=>inventory[i]==='missing');
  };
  assert.deepEqual(await eligible(),[t]);
  assert.equal(await fill(t),'timed');
  assert.deepEqual(await eligible(),[]);
  assert.equal(requests.length,calls+1);
  assert.equal(db.get(rawOf(edited)),keep);
  assert.equal(await read(none),'excluded');
  assert.equal((await loadLyricsDraftSnapshot(draft.id))?.text,'pending');
});

test('stale response body releases the queue on abort, never publishes or starts a fallback',async()=>{
  let release!: (r:Response)=>void, started!:()=>void;
  const received=new Promise<void>(resolve=>{started=resolve});
  const held=new Promise<Response>(resolve=>{release=resolve});
  answer=async()=>{started();return held};
  const t=make('interrupted'),count=requests.length,abort=new AbortController();
  let commits=0;
  const run=fillOfflineLyrics(t,sources,()=>true,()=>commits++,abort.signal);
  await received;
  abort.abort();
  try{
    assert.equal(await run,'missing');
    assert.equal(await read(t),'missing');
  }finally{release(Response.json(result()))}
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(requests.length,count+1);
  assert.equal(await read(t),'missing');
  assert.equal(commits,0);
  answer=async()=>Response.json(result());
  assert.equal(await fillOfflineLyrics(t,sources,()=>true,()=>commits++),'timed');
  assert.equal(commits,1);
});

test('mismatched direct and scored hits cannot silently become permanent lyrics; word timings remain available',async()=>{
  const t=make('plain-edition');
  const other=result('Dòng sông (Live)');
  answer=async url=>Response.json(url.pathname==='/api/get'?other:[other]);
  assert.equal(await fill(t),'missing');
  assert.equal(await lyricsRevision(t),'');
  const opts={...sources,youlyplus:true,lrclib:false};
  answer=async()=>Response.json({lyrics:[{time:1000,duration:2000,syllabus:[{text:'Đến',time:1000,duration:420}]}]});
  assert.equal(await fillOfflineLyrics(t,opts,()=>true),'timed');
  const d=await store.loadPlaybackLyrics(t,false);
  assert.equal(d.wordSynced,true);
  assert.equal(d.lines[0].words?.[0].endSec,1.42);
});

test('body and probe outages are retryable, unlike definite missing responses, without extra requests',async()=>{
  const {fetchOnlineLyrics,queryOf}=require('../../src/services/lyrics/lyricsSources') as typeof import('../../src/services/lyrics/lyricsSources');
  const t={...make('probes'),artist:'Mina'};
  const lookups={
    netease:{result:{songs:[{id:1,name:t.title,artists:[{name:t.artist}],album:{name:t.album},duration:112000}]}},
    kugou:{candidates:[{id:1,song:t.title,singer:t.artist,duration:112000,accesskey:'fixture'}]},
  };
  for(const id of ['netease','kugou','lyricsovh','youlyplus'] as const){
    const enabled={...sources,lrclib:false,[id]:true};
    for(const status of [503,404,429,200]){
      const before=requests.length;
      answer=async url=>{
        if((id==='netease'||id==='kugou')&&url.pathname.includes('/search'))return Response.json(lookups[id]);
        if(status!==200)return Response.json({},{status});
        return Response.json({netease:{nolyric:true},kugou:{content:''},lyricsovh:{lyrics:''},youlyplus:{lyrics:[]}}[id]);
      };
      assert.equal(await fillOfflineLyrics(t,enabled,()=>true),status===503||status===429?'failed':'missing',id+' '+status);
      assert.equal(await read(t),'missing');
      const probes=requests.slice(before).map(u=>u.href);
      assert.equal(probes.length,id==='lyricsovh'?1:2);
      assert.equal(new Set(probes).size,probes.length);
      // Normal listening still returns null and uses the same requests.
      assert.equal(await fetchOnlineLyrics(queryOf(t),enabled),null);
      assert.deepEqual(requests.slice(before+probes.length).map(u=>u.href),probes);
    }
  }
});

test('other healthy sources still win during a partial outage, but a partial miss is inconclusive',async()=>{
  const enabled={...sources,netease:true};
  const t=make('partial');
  const absent=()=>Response.json({},{status:404});
  const down=()=>Response.json({},{status:503});
  answer=async url=>url.hostname!=='lrclib.net'?down():url.pathname.endsWith('/get')?absent():Response.json([]);
  assert.equal(await fillOfflineLyrics(t,enabled,()=>true),'failed');
  answer=async url=>url.pathname.endsWith('/get')?down():Response.json([]);
  assert.equal(await fill(t),'failed');
  answer=async url=>url.hostname!=='lrclib.net'?down():url.pathname.endsWith('/get')?absent():Response.json([result()]);
  assert.equal(await fillOfflineLyrics(t,enabled,()=>true),'timed');
  assert.equal((await store.loadPlaybackLyrics(t,false)).lines.length,3);
});

test('autosave of a named edition never promotes a loose in-memory lookup',async()=>{
  const t={...make('warm-live'),title:'Dòng sông (Live)'};
  answer=async()=>Response.json(result());
  assert.ok((await store.loadLyrics(t,{sources})).lines.length);
  answer=async()=>Response.json([result()]);
  assert.equal((await store.loadLyrics(t,{sources,keepOffline:true})).lines.length,0);
  assert.equal(await read(t),'missing');
  answer=async()=>Response.json([result(t.title)]);
  assert.ok((await store.loadLyrics(t,{sources,keepOffline:true})).lines.length);
  assert.equal(await read(t),'timed');
});
