import assert from 'node:assert/strict';
import {test} from 'node:test';
import {deviceIndex,deviceQueryMode,foldDeviceText,searchDeviceIndex} from '../../src/services/search/deviceSearch';
import type {Track,DownloadedTrackMeta} from '../../src/types/music';
const t=(id:string,title:string,extra:Partial<Track>={}):Track=>({id,title,artist:'Đan Trường',durationSec:180,source:'itunes',artworkUrl:'',...extra});
const dl=(track:Track,localUri:string):DownloadedTrackMeta=>({track,localUri,sizeBytes:400,qualityLabel:'AAC',downloadedAt:1});
test('sensitive and pasted modes precede online behaviour while punctuation in a title remains normal',()=>{
 for(const s of ['file:///secret/music','C:\\private\\music','/Users/test/recording','content://doc/abc','blob:https://local/hi','./secret/take','folder/private/song.flac','My recording.mp3','Private Session.aif','Hoa Binh.kar','Custom arrangement.rmi','Private local.caf','My import.SMF','Session.OGA','Private words.lrc','“Private.aif” clip'])assert.equal(deviceQueryMode(s,false),'device');
 for(const s of ['Song 1\nSong 2','https://youtube.com/\r\nSecond','\n#first\nsecond'])assert.equal(deviceQueryMode(s,true),'bulk');
 for(const s of ['hello, goodbye','Babe; I’m Gonna Leave You','AC/DC'])assert.equal(deviceQueryMode(s,false),'normal');
 assert.equal(deviceQueryMode(' #đêm',false),'tag');assert.equal(deviceQueryMode('https://music.example/t',true),'link');
});
test('verified downloads and imports, accent folding and independent versions',()=>{
 const a=t('local1','Đêm mưa',{source:'local'}),sameFile=t('d1','Đêm mưa'),live=t('d2','Đêm mưa (Live)'),other=t('d3','Đêm mưa'),bad=t('d4','Đêm mưa');
 const idx=deviceIndex([{track:a,name:'Rain.flac',size:20,path:'Rain.flac'}],
    {d1:dl(sameFile,'file:rain'),d2:dl(live,'blob:2'),d3:dl(other,'blob:3'),d4:dl(bad,'missing')},m=>m.localUri!=='missing',()=> 'file:rain');
 const search=(q:string,filter='all')=>searchDeviceIndex(idx,q,filter,()=>false).map(x=>x.track.id);
 assert.equal(foldDeviceText('  ĐaN   TrƯỜng '),'dan truong');assert.deepEqual(search('DEM mua'),['local1','d2','d3']);assert.deepEqual(search('dan truong'),search('dem'));
 assert.deepEqual(search('dem','itunes'),['d1','d2','d3']);assert.deepEqual(search('Rain'),['local1']);
 assert.deepEqual(searchDeviceIndex(idx,'dem','all',()=>true),[]);assert.equal(searchDeviceIndex(idx,'dem','all',()=>false,1).length,1);
});
test('dedupe positive identifiers only, neither liked nor listening records enter the index',()=>{
 const a=t('a','Same',{isrc:'USABC1200012'}),b=t('b','Same',{isrc:'US-ABC-12-00012'}),c=t('c','Same');
 const idx=deviceIndex([],{a:dl(a,'blob:1'),b:dl(b,'blob:2'),c:dl(c,'blob:3'),mismatch:dl(t('other','Same'),'blob:4')},()=>true,()=>undefined);
 assert.deepEqual(searchDeviceIndex(idx,'Same','all',()=>false).map(x=>x.track.id),['a','c']);
});

test('Find local editions by exact year and duration without matching partial digits or estimates',()=>{
 const idx=deviceIndex([],{
  d1:dl(t('d1','Đêm mưa',{releaseYear:2012,durationSec:111}),'blob:1'),
  d2:dl(t('d2','Đêm mưa',{releaseYear:2024,durationSec:119}),'blob:2'),
  d3:dl(t('d3','Đêm mưa',{releaseYear:2024,durationSec:119,durationEstimated:true}),'blob:3'),
 },()=>true,()=>undefined);
 const ids=(q:string)=>searchDeviceIndex(idx,q,'all',()=>false).map(x=>x.track.id);
 assert.deepEqual(ids('dem mua 2024 1:59'),['d2']);
 assert.deepEqual(ids('2024'),['d2','d3']);
 assert.deepEqual(ids('1'),[]);
});
