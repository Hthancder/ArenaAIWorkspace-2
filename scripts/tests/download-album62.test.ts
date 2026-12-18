import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import type {DownloadedTrackMeta,Track} from '../../src/types/music';
import {downloadPlaybackTrack,groupDownloads,visibleDownloadGroups} from '../../src/services/download/downloadGroups';
import {matchingDownload,samePinnedCopy} from '../../src/services/download/downloadRecord';

function copy(id:string,track:Partial<Track>={}):DownloadedTrackMeta {
  return {track:{id,title:'Bài '+id,artist:'An Nhiên',album:'Cánh đồng',
    source:'itunes',artworkUrl:'https://image.invalid/song.jpg',durationSec:120,...track},
    qualityLabel:'WAV',sizeBytes:8123,localUri:'blob:file-'+id,downloadedAt:1_767_700_000_000};
}
const p=(disc:number,number:number)=>({disc,number});
const a=copy('a',{albumId:'8',releaseYear:2024,albumPosition:p(2,1),artistId:'art-a'});
const b=copy('b',{albumId:'8',releaseYear:2024,albumPosition:p(1,2),artistId:'art-a'});
const c=copy('c',{albumId:'7',releaseYear:2012,albumPosition:p(1,1),artistId:'art-a'});
const d=copy('d',{albumId:'8',releaseYear:2024,source:'deezer',albumPosition:p(1,1),artistId:'art-b'});
const unknown=copy('e',{releaseYear:2024,albumPosition:p(1,7)});

test('source and exact release ID partition identical album titles; only a proven set plays in disc order',()=>{
  const group=groupDownloads([a,b,c,d,unknown],'album',true);
  assert.equal(group.length,4);
  const valid=group.find(row=>row.items.includes(a))!;
  assert.deepEqual(valid.items.map(x=>x.track.id),['b','a']);
  const override=groupDownloads([a,b,c,d,unknown],'album',true,false).find(g=>g.items.includes(a))!;
  assert.deepEqual(override.items.map(x=>x.track.id),['a','b']);
  assert.deepEqual(override.play.map(x=>x.track.id),['a','b']);
  assert.equal(override.discOrder,undefined);
  assert.deepEqual(valid.play.map(x=>x.track.id),['b','a']);
  assert.equal(valid.discOrder,true);
  assert.match(valid.detail!,/2024.*Apple Music/);
  assert.match(group.find(row=>row.items.includes(d))!.detail!,/Deezer/);
  assert.match(group.find(row=>row.items.includes(c))!.detail!,/2012/);
  assert.equal(group.at(-1)!.kind,'unknown-album');
});

test('filter keeps exact group key and label while limiting the playback and selection scope',()=>{
  const all=groupDownloads([a,b,c,d,unknown],'album',true);
  const single=visibleDownloadGroups(all,[b]);
  const previous=all.find(g=>g.items.includes(b))!;
  assert.equal(single[0].key,previous.key);
  assert.equal(single[0].detail,previous.detail);
  assert.deepEqual(single[0].items,[b]);
  assert.deepEqual(single[0].play,[b]);
});

test('invalid or conflicting disc data does not claim order; same-name known artists never share a group',()=>{
  const clash=copy('clash',{albumId:'8',albumPosition:p(2,1),artistId:'art-b'});
  const album=groupDownloads([clash,a,b],'album',true)[0];
  assert.equal(album.discOrder,undefined);
  assert.deepEqual(album.play,[clash,a,b]);
  const artists=groupDownloads([a,b,clash],'artist',true);
  assert.equal(artists.length,2);
  assert.notEqual(artists[0].detail,artists[1].detail);
  assert.equal(artists.find(g=>g.items.includes(a))!.items.length,2);
});

test('direct Downloads playback never carries a resolver URL or rebinds to a replaced download',()=>{
  const attached={...a,artworkLocalUri:'blob:saved-jacket',track:{...a.track,streamUrl:'https://audio.invalid/source'}};
  const pinned=downloadPlaybackTrack(attached)!;
  assert.equal(pinned.artworkUrl,'blob:saved-jacket');
  assert.equal(pinned.streamUrl,undefined);
  assert.equal(pinned.savedAlbumAt,attached.downloadedAt);
  assert.ok(samePinnedCopy(pinned,attached));
  assert.equal(matchingDownload(pinned,{a:{...attached,downloadedAt:attached.downloadedAt+1}}),undefined);
  assert.equal(downloadPlaybackTrack({...attached,ambiguousLegacy:true}),undefined);
  assert.equal(downloadPlaybackTrack({...attached,localUri:'https://audio.invalid/remote'}),undefined);
});
