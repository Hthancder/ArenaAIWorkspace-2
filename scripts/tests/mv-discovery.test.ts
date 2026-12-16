import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
import type {YouTubeVideoHit} from '../../src/services/providers/innertubeProvider';
import {discoverVideos, matchTitle, mergeVideos, scoreVideo, suitable, videoQueries} from '../../src/services/video/mvDiscovery';

const song={source:'itunes',id:'itunes-a',title:'Đường về nhà',artist:'Hà Đông',durationSec:182} as Track;
const official:YouTubeVideoHit={videoId:'hs59match01',title:'Ha Dong - Duong ve nha (Official MV)',
  channel:'Ha Dong',thumbnail:'',durationSec:188};
const cover={...official,videoId:'hs59cover01',title:official.title+' (cover)',views:100_000_000};

test('a cold auto miss and the chooser use all three wordings, through result 15',async()=>{
  const calls:string[]=[],queries=videoQueries(song);
  const search=async(q:string,limit:number)=>{
    calls.push(q);
    assert.equal(limit,15);
    return q===queries[2]?[...Array(14).fill(cover),official].slice(0,limit):[cover];
  };
  const auto=await discoverVideos(song,undefined,search,true);
  assert.deepEqual(calls,queries);
  assert.equal(auto[0].hit.videoId,official.videoId);
  assert.ok(suitable(auto[0]));
  assert.ok(!suitable(auto[1]));
  assert.deepEqual(await discoverVideos(song,undefined,search),auto);
});

test('discovery does not fan out on a confident match or overwrite typed requests',async()=>{
  const calls:string[]=[];
  const search=async(q:string)=>{calls.push(q);return [official,official]};
  assert.equal((await discoverVideos(song,undefined,search,true)).length,1);
  assert.deepEqual(calls,[videoQueries(song)[0]]);
  await discoverVideos(song,'  D V N  ',search);
  assert.deepEqual(calls,[videoQueries(song)[0],'D V N']);
});

test('the MV chooser keeps manual alternatives without treating proximity, views or an official badge as proof',()=>{
  const others=[cover,...['Live','Acoustic','Remix','karaoke','Official Lyrics','Instrumental','Nightcore']
    .map(tag=>({...official,title:official.title+' ('+tag+')'})),
    {...official,title:'Đường về nhà • Official MV',channel:'Hà khác'},
    {...official,title:'Đường về nhà',channel:'Nhạc tuyển'},
    {...official,title:'Hà Đông | Về Nhà',channel:'Đường'},
    {...official,title:'Hà Đông - Đường về nhà (Official Audio)'},
    {...official,durationSec:55}];
  for(const hit of others)assert.ok(scoreVideo(song,hit)<.6,hit.title);
  const live={...song,title:song.title+' (Live)'};
  assert.ok(scoreVideo(live,official)<.6);
  assert.ok(scoreVideo(live,{...official,title:official.title+' LIVE'})>=.6);
  assert.equal(mergeVideos(song,[[{...official,videoId:'invalid'}]]).length,0);
});

test('a failed provider does not erase a match from the other query or get labelled no video',async()=>{
  const list=await discoverVideos(song,undefined,async q=>{
    if(q.endsWith(' MV'))return [official];
    throw Error('timeout');
  },true);
  assert.ok(suitable(list[0]));
  assert.equal(matchTitle('unknown',true),'Chưa xác định được MV');
  assert.notEqual(matchTitle('choice',true),matchTitle('declined',true));
  assert.notEqual(matchTitle('private',false),matchTitle('unknown',false));
});
