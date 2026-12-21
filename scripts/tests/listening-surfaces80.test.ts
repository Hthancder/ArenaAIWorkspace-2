import test from 'node:test';
import assert from 'node:assert/strict';
import type {AlbumSummary,Track} from '../../src/types/music';
import {failedSearchLanes,settleSearch} from '../../src/services/search/resultSnapshot';
import {recordingTagsConflict} from '../../src/services/playback/recordingIdentity';

const song:Track={id:'itunes-demo',title:'Nhạc mùa này',artist:'An Vũ',artworkUrl:'',durationSec:42,
  source:'itunes',albumId:'release-2024',isrc:'VNA012400001'};
const album:AlbumSummary={id:'album-verified',title:'Mưa mùa hạ',artist:song.artist,artworkUrl:''};

test('same-scope retry asks the failing catalogue lane and does not invalidate healthy rows',()=>{
  const saved=settleSearch(null,'A','1',{status:'partial',sources:{itunes:'succeeded','itunes-albums':'failed'},
    tracks:[song],albums:[]});
  assert.deepEqual(failedSearchLanes(saved,'A'),['itunes-albums']);
  assert.deepEqual(failedSearchLanes(saved,'B'),[]);
  const missed=settleSearch(saved,'A','2',{status:'unavailable',sources:{'itunes-albums':'failed'},
    tracks:[],albums:[]},['itunes-albums']);
  assert.equal(missed.status,'partial');
  assert.equal(missed.tracks,saved.tracks);
  assert.equal(missed.retained,true);
  const recovered=settleSearch(missed,'A','3',{status:'ok',sources:{'itunes-albums':'succeeded'},
    tracks:[],albums:[album]},['itunes-albums']);
  assert.equal(recovered.status,'ok');
  assert.deepEqual(recovered.tracks,[song]);
  assert.deepEqual(recovered.albums,[album]);
  assert.equal(recovered.recovered,true);
  assert.equal(recovered.albumsAfterSongs,true);
  assert.deepEqual(failedSearchLanes(recovered,'A'),[]);
});

test('two credible releases from a recovered lane cannot remove the healthy alias under a finger',()=>{
  const ordinary:Track={...song,id:'independent-001',source:'audius',isrc:undefined};
  const editions:Track[]=[
    {...song,id:'itunes-101',albumId:'2024',isrc:undefined},
    {...song,id:'itunes-102',albumId:'2012',isrc:undefined},
  ];
  const report=settleSearch(null,'A','1',{status:'partial',sources:{audius:'succeeded',itunes:'failed'},
    tracks:[ordinary],albums:[]});
  const recovered=settleSearch(report,'A','2',{status:'ok',sources:{itunes:'succeeded'},tracks:editions,albums:[]},
    ['itunes'],true);
  assert.deepEqual(recovered.tracks,[ordinary,...editions]);
});

test('different scope cannot inherit a catalogue snapshot or its failed lanes',()=>{
  const a=settleSearch(null,'private-original','1',{status:'partial',sources:{itunes:'succeeded','itunes-albums':'failed'},
    tracks:[song],albums:[album]});
  const b=settleSearch(a,'other-audience','2',{status:'unavailable',sources:{'itunes-albums':'failed'},
    tracks:[],albums:[]},['itunes-albums']);
  assert.deepEqual(b.tracks,[]);assert.deepEqual(b.albums,[]);
  assert.deepEqual(b.sources,{'itunes-albums':'failed'});
});

test('a successful empty lane clears its trouble state; it does not clear the other source',()=>{
  const prior=settleSearch(null,'A','1',{status:'partial',sources:{itunes:'succeeded','itunes-albums':'failed'},
    tracks:[song],albums:[]});
  const done=settleSearch(prior,'A','2',{status:'ok',sources:{'itunes-albums':'succeeded'},tracks:[],albums:[]},
    ['itunes-albums']);
  assert.equal(done.status,'ok');
  assert.deepEqual(done.tracks,[song]);assert.deepEqual(done.albums,[]);
  assert.equal(done.retained,false);
});

test('metadata enrichment is not a new take, but a conflicting release or generation is',()=>{
  assert.equal(recordingTagsConflict(song,{...song,albumId:undefined,title:'Tên có dấu'}),false);
  assert.equal(recordingTagsConflict(song,{...song,albumId:'release-2012'}),true);
  assert.equal(recordingTagsConflict(song,{...song,isrc:'VNA011200001'}),true);
  assert.equal(recordingTagsConflict(song,{...song,savedAlbumAt:45}),false);
  assert.equal(recordingTagsConflict({...song,savedAlbumAt:12},{...song,savedAlbumAt:45}),true);
});
