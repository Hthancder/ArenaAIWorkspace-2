import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {DownloadedTrackMeta,Track} from '../../src/types/music';
import {deviceIndex} from '../../src/services/search/deviceSearch';
import {albumsOf,artistMatches,catalogArtistKey,deviceArtists,recordLink} from '../../src/services/library/deviceArtists';

function copy(id:string,info:Partial<Track>={}):DownloadedTrackMeta {
  return {track:{id,title:'Hai mùa',artist:'Đăng',artistId:'18',source:'itunes',durationSec:101,
    album:'Mưa',albumId:'r',artworkUrl:'https://remote.invalid',streamUrl:'https://stream.invalid',...info},
    localUri:'blob:'+id,downloadedAt:100,sizeBytes:88,qualityLabel:'AAC'};
}
function index(entries:DownloadedTrackMeta[]){
  const downloads=Object.fromEntries(entries.map(m=>[m.track.id,m]));
  const rows=deviceIndex([],downloads,m=>m.track.id!=='gone',()=>undefined);
  return {artists:deviceArtists(rows,downloads,t=>t.id==='hidden'),downloads};
}
test('search folds the spelling but a pin needs the exact catalogue id and source',()=>{
  const {artists}=index([copy('a'),copy('b',{artistId:'81'}),copy('c',{source:'zing'}),
    copy('d',{artistId:undefined}),copy('e',{artistId:undefined,artist:'Dang'})]);
  assert.equal(artists.length,5);
  assert.ok(artists.every(a=>artistMatches(a,'dang')));
  assert.deepEqual(artists.find(a=>a.key===catalogArtistKey('18'))?.works.map(t=>t.id),['a']);
});

test('same title is not a duplicate; unavailable, untrusted and blocked copies never populate a shelf',()=>{
  const {artists}=index([copy('hidden'),copy('gone'),copy('a'),copy('b',{albumId:'live'}),copy('radio',{isLive:true}),
    {...copy('bad'),ambiguousLegacy:true},{...copy('empty'),sizeBytes:0},{...copy('wrong'),localUri:'https://remote.invalid'}]);
  assert.equal(artists.length,1);
  assert.deepEqual(artists[0].works.map(t=>t.id),['a','b']);
  for(const t of artists[0].works){assert.equal(t.savedAlbumAt,100);assert.equal(t.artworkUrl,'');assert.equal(t.streamUrl,undefined);}
});

test('same-album guests stay separate; validated discs sort, missing numbers do not invent an order or a total',()=>{
  const {artists,downloads}=index([copy('b',{albumPosition:{disc:1,number:2,total:5}}),
    copy('a',{albumPosition:{disc:1,number:1,total:5}}),copy('z',{artistId:'82'}),
    copy('x',{albumId:'other'}),copy('c',{albumId:'other'})]);
  const [ordered,uncertain]=albumsOf(artists[0],downloads);
  assert.deepEqual(ordered.tracks.map(t=>t.id),['a','b']);assert.equal(ordered.trackCount,5);
  assert.equal(uncertain.ordered,false);assert.equal(uncertain.trackCount,undefined);
  assert.deepEqual(uncertain.tracks.map(t=>t.id),['x','c']);
  downloads.b.downloadedAt++;
  assert.deepEqual(albumsOf(artists[0],downloads)[0].tracks.map(t=>t.id),['a']);
});
test('a private file never starts a catalogue artist lookup, even after reconnection',()=>{
  const t=copy('lf:a',{source:'local',artistId:undefined,localIdentity:'v1'}).track;
  const rows=deviceIndex([{track:t,path:'group/a',name:'file.m4a',size:100}],{},()=>false,()=>undefined);
  const [artist]=deviceArtists(rows,{},()=>false);
  assert.deepEqual(recordLink(t,'artist',true),{kind:'offline',artistKey:artist.key,name:t.artist});
  assert.equal(artist.works[0].localIdentity,'v1');
  const catalog=copy('itunes-1').track;
  assert.deepEqual(recordLink(catalog,'artist',true),{kind:'artist',name:catalog.artist,id:'18'});
  assert.deepEqual(recordLink(catalog,'album',true),{kind:'album',id:'r'});
  assert.equal(recordLink(catalog,'album',false).kind,'offline');
  assert.equal(recordLink({...catalog,savedAlbumAt:11},'album',true).kind,'offline');
});
