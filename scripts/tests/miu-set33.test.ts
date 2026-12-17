import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {selectSet,plainDirection,parseDirection,reactToSkip,takeKey,songKey,whyThisTake,type SetInput} from '../../src/services/ai-dj/miuSet';

function make(id:number,artist:string,album='Studio',genre='Jazz'):Track{
  return {id:String(id),artist,title:'Bên hiên',album,durationSec:id*42+90,genre,savedAlbumAt:900+id,source:'itunes',artworkUrl:''};
}
const anchor=make(1,'Nâu');
const pool=[make(2,'Nâu'),make(3,'Nâu','Live'),make(4,'Dương','Bình minh','Indie'),
  make(5,'Cỏ','Nối dài','Folk'),make(6,'Ánh'),make(7,'Cỏ','Những ngày mưa','Ambient'),make(8,'Mộc'),make(9,'Mộc')];
const opts:SetInput={anchor,pool:[anchor,...pool, pool[0]],played:[],skipped:[],count:3,previous:[],
  pins:new Map(),likes:new Set([songKey(pool[5])]),direction:plainDirection(),variation:0};

test('home → contrast → return and exact pins, independent of hydration order',()=>{
  const a=selectSet(opts);
  assert.equal(a.tracks[0],pool[0]);
  assert.notEqual(a.tracks[1].artist,anchor.artist);
  assert.equal(a.tracks[2],pool[5]);
  assert.deepEqual(selectSet({...opts,pool:[...pool].reverse()}).tracks,a.tracks);
  assert.equal(whyThisTake(pool[0],anchor,false,opts.direction,true),'Cùng album');
  const pins=new Map([[2,pool[1]]]);
  const edit=selectSet({...opts,pins,played:[pool[0]],count:2,direction:plainDirection('roam')});
  assert.equal(edit.tracks[1].album,'Live');assert.ok(!edit.tracks.includes(pool[0]));
  assert.equal(selectSet({...opts,count:1,pins}).removedPins,1);
  assert.equal(selectSet({...opts,pins,pool:pool.map(t=>({...t,savedAlbumAt:1001}))}).removedPins,1);
});

test('quoted preferences constrain local picks but cannot create tracks or issue writes',()=>{
  const raw={arc:'roam',length:'short',bias:'Dương',avoid:'Jazz'} as const;
  const cue='Nhạc của Dương, đừng xếp Jazz';
  const direction=parseDirection(raw,cue);
  assert.ok(direction);assert.deepEqual(direction,raw);
  const result=selectSet({...opts,direction});
  assert.equal(result.tracks[0],pool[2]);assert.ok(result.tracks.every(t=>t.genre!=='Jazz'));
  for(const value of [null,42,[],{},'play', {...raw,arc:'autoplay'},{...raw,selection:[1]},
    {...raw,avoid:'Nâu'},{...raw,length:'0'},{...raw,bias:'Jazz'},{...raw,bias:'https://host.invalid/'}]){
    assert.equal(parseDirection(value,cue),undefined);
  }
  assert.ok(selectSet({...opts,direction:{...direction,bias:'Too specific'}}).unmatched);
  const conflict=selectSet({...opts,direction,pins:new Map([[0,pool[0]]])});
  assert.equal(conflict.tracks[0],pool[0]);assert.ok(conflict.tracks.slice(1).every(t=>t.genre!=='Jazz'));
});

test('a skip does not reroll other artists, override pins, or promote a failed title',()=>{
  const [first,unplayed,now,other]=pool;
  const context={...opts,played:[first,now],previous:[other,unplayed],count:2,anchor:now,skipped:[first]};
  const changed=reactToSkip(context,first);
  assert.ok(changed);assert.equal(changed[0],other);assert.notEqual(changed[1].artist,first.artist);
  assert.equal(reactToSkip({...context,pins:new Map([[3,unplayed]])},first),undefined);
  assert.equal(reactToSkip({...context,pool:[first,unplayed,now,other]},first),undefined);
  assert.equal(reactToSkip({...context,previous:[other]},first),undefined);
});

test('bounded steering preserves exact non-duplicate occurrences for every anchor depth and hold mask',()=>{
  for(let depth=0;depth<8;depth++)for(let mask=0;mask<1<<(8-depth);mask++)for(const arc of ['orbit','close','roam'] as const){
    const pins=new Map<number,Track>();
    for(let i=depth;i<8;i++)if((mask>>(i-depth))&1)pins.set(i,pool[i]);
    const r=selectSet({...opts,played:pool.slice(0,depth),count:12,pins,variation:1,direction:plainDirection(arc)});
    assert.equal(r.tracks.length,8-depth);
    assert.equal(new Set(r.tracks.map(songKey)).size,r.tracks.length);
    assert.equal(r.removedPins,0);
    for(const [slot,t] of pins)assert.equal(takeKey(r.tracks[slot-depth]),takeKey(t));
    assert.ok(!r.tracks.includes(anchor));
  }
});
