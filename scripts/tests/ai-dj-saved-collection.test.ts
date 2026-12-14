import assert from 'node:assert/strict';
import { findAiDjSavedTracks, aiDjQueryInRequest, aiDjQueryFromRequest } from '../../src/services/ai-dj/savedCollection';
import type { Track } from '../../src/types/music';

function track(id: string, title: string, artist = 'Đăng') {
  return { id, title, artist, source: 'local', durationSec: 80, artworkUrl: 'file:///art', streamUrl: 'file:///audio' } satisfies Track;
}
const wants = 'Trộn vài bài từ playlist “Đêm Mưa” với nhạc Đăng.';
const liked = [track('1', 'Khúc Đêm'), track('2', 'Mưa', 'Khác'), track('3', 'Mưa Đêm'), track('3', 'Mưa Đêm')];
const args = { collection: 'playlist' as const, playlistName: 'Dem mua', query: '' };
const lists = [{id:'trusted-on-device',name:'Đêm Mưa', tracks:liked}, {id:'other',name:'Elsewhere', tracks:[track('x','Other')]}];
const allow = () => false;
let n = 0;
function t(name: string, fn: () => void) { fn(); console.log('✓ ' + name); n++; }
t('matches the exact named playlist and filters blocked, deduplicated tracks in original order', () => {
  const result = findAiDjSavedTracks(args,wants,[],lists,t => t.id === '2');
  assert.deepEqual(result.origin,{collection:'playlist',playlistId:'trusted-on-device'});
  assert.equal(result.status,'ok'); assert.deepEqual(result.tracks.map(t=>t.id),['1','3']);
});
t('a model cannot probe unmentioned names or use a partial user-typed word', () => {
  assert.equal(findAiDjSavedTracks({...args,playlistName:'Elsewhere'},wants,[],lists,allow).status,'name_required');
  assert.equal(findAiDjSavedTracks({...args,playlistName:'Dem'},'Playlist ĐêmMưa',[],lists,allow).status,'name_required');
  assert.equal(findAiDjSavedTracks(args,wants,[],[],allow).status,'not_found');
});
t('ambiguous or oversized playlist scopes return no tracks and never guess', () => {
  assert.deepEqual(findAiDjSavedTracks(args,wants,[],[...lists,{id:'other-id',name:'DEM MUA',tracks:[]}],allow),{status:'ambiguous',tracks:[]});
  assert.deepEqual(findAiDjSavedTracks(args,wants,[],[lists[0],...Array(100).fill(lists[1])],allow),{status:'partial',tracks:[]});
  assert.equal(findAiDjSavedTracks(args,wants,[],[{...lists[0],isSystem:true}],allow).status,'not_found');
});
t('Vietnamese query words match bounded track titles/artists, never private paths', () => {
  const lookup = (query:string) => findAiDjSavedTracks({collection:'liked',playlistName:'',query},wants,liked,[],allow);
  assert.deepEqual(lookup('dem mua dang').tracks.map(t=>t.id),['3']);
  for (const q of ['file', 'audio', '.', 'x'.repeat(161)]) assert.equal(lookup(q).status,'empty');
  assert.equal(findAiDjSavedTracks({collection:'liked',playlistName:'',query:''},wants,liked,[],()=>{throw Error('unavailable');}).status,'empty');
});
t('bounded and explicitly partial at the result or scan limit', () => {
  const a = {collection:'liked' as const,playlistName:'',query:''};
  const many=Array.from({length:1_001},(_,i)=>track(String(i),i===1_000?'hidden':'ordinary'));
  const r=findAiDjSavedTracks(a,wants,many,[],allow);
  assert.equal(r.tracks.length,12); assert.equal(r.status,'partial');
  assert.deepEqual(findAiDjSavedTracks({...a,query:'hidden'},wants,many,[],allow),{status:'partial',tracks:[]});
});
t('external phrase uses the original user-typed spelling, not model-supplied variants', () => {
  assert.equal(aiDjQueryFromRequest('dem mua',wants),'Đêm Mưa');
  assert.equal(aiDjQueryFromRequest('ĐANG','“đa\u0306ng”!'),'đa\u0306ng');
  assert.equal(aiDjQueryFromRequest('lo fi','Find lo   fi music'),'lo   fi');
  assert.equal(aiDjQueryFromRequest('lo fi','Find lo\nfi music'),undefined);
  assert.equal(aiDjQueryFromRequest('mua','muamua → Mưa'),'Mưa');
  for (const q of ['Em','em mua','Mưa remix','!!!','Đêm\u200b Mưa','Đêm-Mưa','Đêm / Mưa']) assert.equal(aiDjQueryInRequest(q,wants),false,q);
  assert.equal(aiDjQueryInRequest('🎶',wants),false);
});
console.log(n+'/'+n+' passed');
