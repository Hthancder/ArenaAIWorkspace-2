import test from 'node:test';
import assert from 'node:assert/strict';
import {buildFilters,playWindow} from '../../src/services/library/playlistView';
import {occurrenceForPlayback,collectionCursor} from '../../src/services/library/listeningQueue';
import {canListen,orderLikes} from '../../src/services/library/likedListening';
import type {ListeningEvent,Track} from '../../src/types/music';

const t=(id:string,artist='A'):Track=>({id,title:'Đường về',artist,source:'itunes',artworkUrl:'',durationSec:120});
const a=t('a'),b=t('b','B'),c=t('c'),d=t('d','D');
const day=86400000,now=day*20000;
const history=(track:Track,age:number,playbackKind:'full'|'preview'='full',listenedSec=30):ListeningEvent=>({
  id:'event',track,playedAt:now-age,listenedSec,playbackKind,
});

test('A listening lens distinguishes two editions without treating a preview, skip or future clock as a listen',()=>{
  const edition={...b,isrc:'remaster'};
  const pick=buildFilters([a,b,c,d],[history(a,day*30),history(b,day,'preview'),history(c,-1),
    history(c,day,'full',5),history(d,day*30+1),history(edition,day)],song=>song!==b,now);
  assert.equal(pick(b,'liked'),true);
  assert.equal(pick(edition,'liked'),false);
  assert.equal(pick(edition,'fresh'),false);
  assert.deepEqual([a,b,c,d].filter(track=>pick(track,'fresh')),[b,c,d]);
  assert.deepEqual([a,b,c,d].filter(track=>pick(track,'fresh')&&pick(track,'local')),[c,d]);
});

test('An absent first recording must never redirect a tap; repeated appearances remain individually selectable',()=>{
  const list=[a,c,b,d,c,b],window=playWindow(list,s=>s!==a&&s!==d,false);
  assert.deepEqual(window.positions,[-1,0,1,-1,2,3]);
  assert.deepEqual(window.playable,[c,b,c,b]);
  const selected=occurrenceForPlayback(window.playable,window.positions[4]);
  assert.equal(selected.list.indexOf(selected.track),2);
  assert.equal(collectionCursor(window.playable,selected.list,2),2);
  assert.equal(collectionCursor(window.playable,selected.list.slice(1),1),-1);
  assert.deepEqual(list,[a,c,b,d,c,b]);
  assert.equal(playWindow(list,()=>true,true).playable,list);
  assert.equal(playWindow(list,()=>false,true).playable.length,0);
});

test('Filters use the same availability as actual queue construction; a replacement download cannot resurrect a saved edition',()=>{
  const source={...a,savedAlbumAt:100};
  const copies={a:{track:a,localUri:'file:///audio.mp3',sizeBytes:9,downloadedAt:101,qualityLabel:'MP3'}};
  const allowed=canListen(copies,[],()=>false);
  const mixed=[source,c,a,b];
  const pick=buildFilters([],[],allowed,now);
  assert.deepEqual(mixed.filter(t=>pick(t,'local')),[a]);
  assert.deepEqual(playWindow(mixed,allowed,false).playable,[a]);
  assert.deepEqual(playWindow(mixed,allowed,true).playable,[c,a,b]);
  assert.deepEqual(orderLikes(mixed,[],'variety'),[source,b,c,a]);
});
