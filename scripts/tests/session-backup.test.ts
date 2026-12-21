import test from 'node:test';
import assert from 'node:assert/strict';
import {entry} from '../../src/services/playback/playerLook';
import {capture,decodeShelf,fresh,replace,type Saved} from '../../src/services/playback/savedSessions';
import {exportSessions,parseSessions,addSessions,roomForSessions} from '../../src/services/playback/sessionBackup';
import type {Track,Playlist} from '../../src/types/music';

const song:Track={source:'itunes',id:'itunes-201',durationSec:270,title:'X',artist:'Y',artworkUrl:'https://secret/',streamUrl:'https://secret/'};
const local:Track={...song,id:'lf:Private/X.wav',source:'local',albumId:'lf:Private',videoId:'private',localIdentity:'owned-123456'};
const f=(s?:Track)=>capture({queue:[entry(song,'P'),entry(s??local,'Q'),entry(song,'Q')],
  index:2,positionSec:157,paused:true,repeat:'ONE',stopAfterQueue:false,shuffle:true},'Bờ sông');
test('F4 never disclose device IDs, paths, album links, grants or audio, even if a device file occurs twice',()=>{
  const original=f();
  const raw=exportSessions([original]);
  assert.doesNotMatch(raw,/Private|private|owned-123456|secret|autoKeep|localIdentity|streamUrl/);
  const [copy]=parseSessions(raw);
  assert.equal(copy.id,original.id);assert.equal(copy.cursor,original.cursor);
  assert.equal(copy.queue[2]._playerRow?.playlist,'Q');
  assert.equal(copy.queue[1]._playerRow?.playlist,undefined);
  assert.equal(copy.queue[1].id,'lf:portable-0');assert.equal(original.queue[1].id,local.id);
  assert.equal(copy.index,2);assert.equal(copy.positionSec,157);assert.equal(copy.repeat,'ONE');
});
test('F4 revalidate playlists by id and exact recording; failed reference never falls through to a same-named playlist',()=>{
  const [imported]=parseSessions(exportSessions([f()]));
  const p={id:'P',tracks:[{...song,id:'itunes-other'}],name:'Same'} as Playlist;
  const q={id:'Q',tracks:[song],name:'Same'} as Playlist;
  const [item]=addSessions(fresh,[imported],[p,q]).items;
  assert.equal(item.queue[0]._playerRow?.playlist,undefined);
  assert.equal(item.queue[2]._playerRow?.playlist,'Q');
  assert.equal(item.queue[1].localIdentity,undefined);
  assert.equal(decodeShelf(JSON.stringify({...fresh,items:[item]})).items.length,1);
});
test('F4 keep originals and automation untouched: restore as manual copies, preserve pins, respect 12 × 300',()=>{
  const source={...f(),automatic:true as const};
  const base=replace(fresh,source);
  const [selected]=parseSessions(exportSessions([source]));
  const restored=addSessions(base,[selected],[]);
  assert.equal(base.items.length,1);assert(restored.items.includes(source));
  const copy=restored.items.find(s=>s!==source)!;
  assert.match(copy.id,/^[a-z0-9]+-[a-z0-9]{1,10}$/);
  assert.notEqual(copy.id,source.id);assert.equal(copy.name,'Bờ sông (2)');
  assert.equal(copy.automatic,undefined);assert.equal(restored.autoKeep,undefined);
  const items:Saved[]=Array.from({length:12},(_,index)=>({...capture({queue:Array.from({length:300},()=>entry(song,'Q')),
    index:100+index,positionSec:157,paused:true,repeat:'ONE',stopAfterQueue:false,shuffle:true},'Tên '+index),pinned:true}));
  const full=addSessions(fresh,parseSessions(exportSessions(items)),[]);
  assert.equal(roomForSessions(full),0);
  assert.equal(full.items.filter(s=>s.pinned&&s.queue.length===300).length,12);
  assert.throws(()=>addSessions(full,[copy],[]),/full/);
});
test('F4 malformed, future, duplicated, credentialed and local-link injections are refused before merge',()=>{
  const raw=exportSessions([f()]);
  const changed=(edit:(x:any)=>void)=>{const x=JSON.parse(raw);edit(x);return JSON.stringify(x)};
  for(const input of ['{',raw.replace('"version":1','"version":1,"version":1'),changed(x=>x.version=2),
      changed(x=>x.items.push(x.items[0])),changed(x=>x.autoKeep=true),changed(x=>x.items[0].cursor='irrelevant'),
      changed(x=>x.items[0].queue[0].streamUrl='https://example.org/'),changed(x=>x.items[0].queue[0].cookie='secret'),
      changed(x=>x.items[0].queue[1].id='lf:x.wav'),changed(x=>x.items[0].queue[1].localIdentity='forged-id'),
      changed(x=>x.items[0].queue[0]._playerRow.playlist='lf:secret/path'),changed(x=>x.items[0].queue[0].title='file:///secret')]){
    assert.throws(()=>parseSessions(input));
  }
});
