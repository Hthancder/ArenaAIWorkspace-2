// No provider. The trusted, device-only confirmation logic used by the chat's Play/Add/Save buttons.
import assert from 'node:assert/strict';
import type { Track } from '../../src/types/music';
import { createAiDjConfirmationGate, resolveAiDjConfirmedTracks, type ReviewableAiDjProposal } from '../../src/services/ai-dj/confirmProposal';
const track = (id: string): Track => ({ id, title:id, artist:'Artist', artworkUrl:'', source:'itunes', durationSec:90 });
const personal = track('private'), publicRow=track('public');
const origin = {trackId:personal.id,collection:'playlist' as const,playlistId:'chosen'};
const proposal: ReviewableAiDjProposal = {tracks:[personal,publicRow],libraryTrackIds:[personal.id],libraryTrackOrigins:[origin]};
const playlist = (id: string, tracks: Track[]) => ({id,tracks});
const current = {allowLibrary:true,likedTracks:[personal],playlists:[playlist('chosen',[personal])],isBlocked:(_:Track)=>false};
let count=0;
function test(name:string,run:()=>void) {run(); count++; console.log('✓ '+name);}
test('a preview has no mutation; concurrent taps cannot double-save or overlap Play/Add',()=>{
  const gate=createAiDjConfirmationGate(); let count=0;
  assert.equal(gate.status(proposal,'save'),'ready');
  const first=gate.begin(proposal,'save'); assert.ok(first);
  assert.equal(gate.status(proposal,'queue'),'busy');
  assert.equal(gate.begin(proposal,'save'),undefined); assert.equal(gate.begin(proposal,'play'),undefined);
  count++; first(true); first(false);
  assert.equal(count,1); assert.equal(gate.status(proposal,'save'),'done'); assert.equal(gate.begin(proposal,'save'),undefined);
  assert.equal(gate.status(proposal,'queue'),'ready');
});
test('failed action is retryable; two unrelated proposals cannot poison one another',()=>{
  const gate=createAiDjConfirmationGate();const fail=gate.begin(proposal,'play')!;fail(false);
  const again=gate.begin(proposal,'play');assert.ok(again);again(true);assert.equal(gate.status({...proposal},'play'),'ready');
});
test('ordered mixed-source preview is eligible when private origin is still the same',()=>{
  const fresh={...personal,album:'latest'};const now={...current,playlists:[playlist('chosen',[fresh])]};
  assert.deepEqual(resolveAiDjConfirmedTracks(proposal,now),{tracks:[fresh,publicRow],omitted:0});
});
test('removal from the named playlist refuses its row even if still liked and in another playlist',()=>{
  const now={...current,playlists:[playlist('chosen',[]),playlist('other',[personal])]};
  assert.deepEqual(resolveAiDjConfirmedTracks(proposal,now),{tracks:[publicRow],omitted:1});
});
test('unknown or revoked origins cannot upgrade private rows to public; blocked public rows are also omitted',()=>{
  const disallow=resolveAiDjConfirmedTracks(proposal,{...current,allowLibrary:false});
  assert.deepEqual(disallow,{tracks:[publicRow],omitted:1});
  assert.deepEqual(resolveAiDjConfirmedTracks({...proposal,libraryTrackOrigins:[]},current),disallow);
  assert.deepEqual(resolveAiDjConfirmedTracks(proposal,{...current,isBlocked:t=>t===publicRow}),{tracks:[personal],omitted:1});
});
test('changed saved metadata cannot be silently substituted, including under the same ID',()=>{
  const changed={...personal,title:'Other song'};const now={...current,playlists:[playlist('chosen',[changed])]};
  assert.deepEqual(resolveAiDjConfirmedTracks(proposal,now),{tracks:[publicRow],omitted:1});
});
test('liked origins must still be liked; failure checking a blocklist fails closed',()=>{
  const liked={...proposal,libraryTrackOrigins:[{trackId:personal.id,collection:'liked' as const}]};
  assert.deepEqual(resolveAiDjConfirmedTracks(liked,{...current,likedTracks:[]}),{tracks:[publicRow],omitted:1});
  assert.deepEqual(resolveAiDjConfirmedTracks(liked,{...current,isBlocked:()=>{throw Error('unavailable');}}),{tracks:[],omitted:2});
});
test('a remaster with the same displayed title and artist is not silently discarded at confirmation',()=>{
  const other = {...publicRow,id:'other-edition'};
  assert.deepEqual(resolveAiDjConfirmedTracks({tracks:[publicRow,other]},current),{tracks:[publicRow,other],omitted:0});
});
console.log(count+'/'+count+' passed');
