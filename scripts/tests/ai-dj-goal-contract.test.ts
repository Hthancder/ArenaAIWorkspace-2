import assert from 'node:assert/strict';
import type { Track } from '../../src/types/music';
import { aiDjQueueGoal as goal, verifiedPrimaryArtist as verified, selectAiDjGoalTracks as select } from '../../src/services/ai-dj/queueGoal';
import { asksOnlyForProposalDuration,measureProposal,proposalTimingReply } from '../../src/services/ai-dj/proposalTiming';
import { searchAiDjCatalog } from '../../src/services/ai-dj/catalogSearch';
import { djSearchArgsSchema as search, djProposeArgsSchema as propose, djSavedArgsSchema as saved, djMemoryQuoteSchema as memory } from '../../src/services/ai-dj/agent';
const row=(i:number,artistId:string|undefined,artist:string,title='Tune '+i):Track=>({id:'itunes-'+i,artistId,artist,artists:[artist],title,artworkUrl:'',source:'itunes',durationSec:150});
const a=row(71,'51','Echo','Same'),alias=row(72,'51','Eko'),b=row(73,'52','Echo','Same'),c=row(74,'53','Other'),none=row(75,undefined,'Maybe'),two=row(76,'54','A & B');
const g=goal('Tìm đúng 3 bài jazz của 3 nghệ sĩ khác nhau');assert.ok(g?.exact && g.uniqueArtists);
assert.deepEqual(goal('Find exactly 3 jazz songs by 3 different artists'),g);
assert.deepEqual(goal('Tìm 3 bài của 3 nghệ sĩ'),g);
assert.deepEqual(goal('Find 3 tracks from 3 artists'),g);
for(const prompt of ['Cho mình đúng 3 bài của 3 nghệ sĩ khác nhau, night jazz hoặc nu jazz.',
  'Tìm 3 bài jazz, mỗi bài một nghệ sĩ','Cho tôi ba bài jazz của ba nghệ sĩ','Give me 3 jazz songs by 3 different artists',
  'Can I have three jazz songs, one track per artist?', 'I’d like three jazz songs, each track by a different artist.'])assert.deepEqual(goal(prompt),g,prompt);
for(const prompt of ["Don’t give me 3 jazz songs by 3 different artists.","I don't want 3 songs by 3 artists.",
  'Đừng cho mình 3 bài của 3 nghệ sĩ.','Mình không muốn ba bài của ba nghệ sĩ.',
  'Explain how to find three songs by three artists.','Cho mình biết lịch sử của ba bài này.'])assert.equal(goal(prompt),undefined,prompt);
for(const [q,n] of [
  ['Cho mình mười ba bài của mười ba nghệ sĩ khác nhau',13], ['Tìm mười hai bài jazz của mười hai nghệ sĩ',12],
  ['Cho tôi hai mươi mốt bài của hai mươi mốt nghệ sĩ khác nhau',21], ['Find twenty-three jazz songs by twenty-three different artists',23],
  ['Give me twenty three jazz songs by twenty three artists',23], ['Cho mình mười lăm bài của mười lăm nghệ sĩ',15],
  ['Find thirteen songs by thirteen different artists',13]
] as const){const result=goal(q);assert.equal(result?.target,n,q);assert.ok(result?.uniqueArtists,q);}
for(const q of ['Find 2 or 3 songs','Give me two or three songs','Tìm hai đến ba bài', 'Cho mình hai hoặc ba bài',
  'Find one hundred and three songs','Tìm một trăm mười ba bài','Give me two–three songs'])assert.equal(goal(q),undefined,q);
assert.equal(goal('Soạn cho mình 5 bài jazz.')?.target,5);
assert.equal(goal('Bạn soạn playlist 5 bài jazz giúp mình')?.target,5);
assert.equal(goal('Soạn lời cho 5 bài jazz.'),undefined);
assert.equal(goal('Đừng soạn 5 bài jazz.'),undefined);
assert.ok(!goal('Tell me about three different artists'));
assert.ok(!goal('Find 3 songs, not necessarily different artists')?.uniqueArtists);
assert.ok(!goal('Find 3 songs by 2 different artists')?.uniqueArtists);
assert.ok(!goal('Find up to 3 songs')?.exact);
assert.ok(!goal('Tìm ba bài, mỗi bài một phút')?.uniqueArtists);
assert.deepEqual(select(g,[a,alias,none,two,b,b,c]).map(x=>x.id),[a.id,b.id,c.id]);
assert.deepEqual(select(g,[a,alias,none,two,b]).map(x=>x.id),[a.id,b.id]);
assert.deepEqual(select(goal('Find 2 songs'),[a,alias,b]).map(x=>x.id),[a.id,alias.id]);
assert.equal(select(goal('Find jazz songs'),[a,b,c]).length,3);
assert.equal(verified({...c,source:'local'}),undefined);
assert.equal(verified({...c,artists:['Other','Guest']}),undefined);
assert.equal(verified({...c,artistId:'https://secret.test/'}),undefined);
assert.equal(select(g,[{...a,isrc:'US-AA1-01-11111'},{...b,isrc:'USAA10111111'},c]).length,2);
for(const x of [{queries:['jazz',7]},{queries:['x','y','z','w']},{queries:['jazz'],endpoint:'https://invalid'},{queries:['x\ny']}])assert.ok(!search.parse(x).ok);
for(const x of [{trackIds:['t1',false]},{trackIds:['t1'],save:true},{trackIds:['t1'],note:8},{trackIds:Array(41).fill('t1')}])assert.ok(!propose.parse(x).ok);
assert.ok(!saved.parse({collection:'playlist',playlistName:' ',query:''}).ok);
assert.ok(!memory.parse({quote:' '.repeat(161)+'x'}).ok);
assert.ok(asksOnlyForProposalDuration('Danh sách vừa gợi ý dài bao lâu?'));
assert.ok(asksOnlyForProposalDuration('How long is this mix?'));
assert.ok(!asksOnlyForProposalDuration('How long is this mix and find five other tracks?'));
assert.equal(measureProposal([]),undefined);
assert.equal(measureProposal(Array(41).fill(a)),undefined);
const measured=measureProposal(Array(30).fill(a));
assert.equal(measured?.known,4500);assert.equal(measured?.count,30);assert.match(proposalTimingReply(measured,false),/75:00/);
const guess=measureProposal([a,{...b,durationEstimated:true}]);assert.match(proposalTimingReply(guess,true),/Khoảng 5:00/);
const mystery=measureProposal([a,{...b,durationSec:0}, {...c,durationSec:Infinity}]);assert.match(proposalTimingReply(mystery,false),/Total unknown.*2:30 confirmed.*2 track/);
async function main(){
 const catalog=await searchAiDjCatalog({queries:['jazz'],allowedSources:['itunes'],searchers:{itunes:async()=>[a,b,b]}});
 assert.deepEqual(catalog.candidates.map(x=>x.track.id),[a.id,b.id]);
 console.log('PASS verified primary artist, homonyms/aliases/ISRC, goals and closed tool schemas');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
