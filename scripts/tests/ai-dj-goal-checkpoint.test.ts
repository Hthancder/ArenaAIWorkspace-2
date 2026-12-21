import assert from 'node:assert/strict';
import type {Track} from '../../src/types/music';
import {partialGoalForTurn,partialGoalCurrent} from '../../src/services/ai-dj/partialGoal';
import {encodeDjGoalCheckpoint,decodeDjGoalCheckpoint,restoreDjGoalCheckpoint} from '../../src/services/ai-dj/goalCheckpoint';
import {selectAiDjGoalTracks,aiDjQueueGoal} from '../../src/services/ai-dj/queueGoal';
import {aiDjShareableHistory, normalizeSession} from '../../src/services/ai-dj/sessions';
const A='selected authority https://synthetic.invalid/v1 with receipts fixture-1',owner='s-may-mua';
const request='Soạn cho mình đúng 5 bài jazz, mỗi bài một nghệ sĩ khác nhau để tập trung.',idx=0;
assert.equal(aiDjQueueGoal(request)?.uniqueArtists,true);
assert.equal(aiDjQueueGoal('Find 5 jazz songs, each song by one different artist.')?.uniqueArtists,true);
assert.equal(aiDjQueueGoal('Find 5 songs from 3 different artists.'),undefined);
assert.equal(aiDjQueueGoal('Soạn 5 bài của 3 nghệ sĩ khác nhau.'),undefined);
const sources=['monochrome','itunes','jiosaavn'];
const tracks:Track[]=Array.from({length:3},(_,i)=>({source:'itunes',id:'itunes-'+(510+i),albumId:''+(710+i),
 title:'Test tune '+(i+1),album:'Live study '+(i+1),artist:'Artist '+(i+1),artists:['Artist '+(i+1)],artistId:''+(810+i),
 durationSec:i?180:117,explicit:false,...(i?{}:{durationEstimated:true,isrc:'US-ABC-26-00001'}),
 streamUrl:'https://audio.example/temporary?sig=PRIVATE-MARKER',artworkUrl:'file:///private-artwork-marker',releaseYear:2024,genre:'Jazz'}));
const p={proposalId:'internal-only',tracks,note:'untrusted model prose'};
const ticket=partialGoalForTurn(request,{goalCount:3,goalStatus:'partial',reply:'Private prior narrative',searched:true,
 toolCallCount:2,proposal:p},A,sources,new Set(tracks.map(t=>t.id)),true)!;
assert(ticket);
const c=encodeDjGoalCheckpoint(ticket,owner,idx)!;assert(c);
const bytes=JSON.stringify(c), CP=JSON.parse(bytes);
for(const forbidden of [A,request,'internal-only','untrusted','narrative','PRIVATE','private-artwork','://','streamUrl','proposalId','artworkUrl'])
 assert(!bytes.includes(forbidden),forbidden);
const now={sessionId:owner,requestIndex:idx,request,authority:A,sources:sources.slice().reverse(),blocked:(_t:Track)=>false};
const restored=restoreDjGoalCheckpoint(CP,now)!;assert(restored&&partialGoalCurrent(restored,restored.proposal,A,sources,()=>false));
assert.deepEqual(restored.proposal.tracks.map(t=>[t.id,t.title,t.artist,t.album,t.albumId,t.artistId,t.explicit,t.durationEstimated,t.durationSec]),tracks.map(t=>[t.id,t.title,t.artist,t.album,t.albumId,t.artistId,t.explicit,t.durationEstimated,t.durationSec]));
assert.equal(restored.proposal.tracks[0].isrc,'USABC2600001');assert(restored.proposal.tracks.every(t=>t.artworkUrl===''&&t.streamUrl===undefined));
assert.deepEqual(restored.proposal.tracks.map(t=>t.genre),['Jazz','Jazz','Jazz']);
assert.deepEqual(encodeDjGoalCheckpoint(restored,owner,idx),c);
assert.deepEqual(decodeDjGoalCheckpoint(CP),c);
const longIndex=1_024,longGoal=encodeDjGoalCheckpoint(ticket,owner,longIndex);
assert.ok(longGoal);
const longSession={id:owner,turns:Array.from({length:longIndex+1},(_,i)=>({role:'user',text:i===longIndex?request:'prior turn '+i})),goalCheckpoint:longGoal};
assert.ok(restoreDjGoalCheckpoint(normalizeSession(longSession)?.goalCheckpoint,{...now,requestIndex:longIndex}));
assert.equal(normalizeSession({...longSession,turns:longSession.turns.slice(1)})?.goalCheckpoint,undefined);
assert.equal(normalizeSession({...longSession,turns:[null,...longSession.turns]})?.goalCheckpoint,undefined);
assert.equal(encodeDjGoalCheckpoint(ticket,owner,Number.MAX_SAFE_INTEGER+1),undefined);
assert.deepEqual(restoreDjGoalCheckpoint({...CP,sources:CP.sources.slice().reverse()},now),restored); // provider source ordering alone is immaterial
function nope(x:unknown){assert.equal(x,undefined);}
for(const n of [{sessionId:'s-other'},{requestIndex:idx+2},{request:request+' Maintenant.'},
  {authority:A+' re-grant'},{authority:''},{sources:['itunes']},{sources:[...sources,'zing']},{sources:['itunes','itunes']},
  {blocked:(t:Track)=>t.id==='itunes-511'},{blocked:()=>{throw Error('unreadable');}}])
 nope(restoreDjGoalCheckpoint(CP,{...now,...n}));
for(const corrupt of [{...CP,version:2},{...CP,rawLog:'verbatim'},{...CP,requestIndex:-1},{...CP,rows:[]},
  {...CP,stamp:'not-a-digest'},{...CP,rows:[CP.rows[0],CP.rows[0]]},
  ...[{title:'https://fixture.invalid/'},{title:'file:///bad'},{artist:'x@example.test'},{streamUrl:'http://example.test'},
      {id:'itunes-001'},{id:'1e10'},{durationSec:-1},{estimated:false},{isrc:'private-label'},
      {title:'X\u202eY'},{genre:'Bearer private'},{albumId:'-01'}].map(patch=>({...CP,rows:[{...CP.rows[0],...patch}]}))])
 nope(decodeDjGoalCheckpoint(corrupt));
for(const changed of [{...CP,rows:CP.rows.slice().reverse()},{...CP,target:9},
   {...CP,rows:CP.rows.map((r:any,i:number)=>i?{...r,title:'Different title'}:r)}])
 nope(restoreDjGoalCheckpoint(changed,now));
const changed=(changes:Partial<Track>)=>({...ticket,proposal:{...p,tracks:[tracks[0],{...tracks[1],...changes},tracks[2]]}});
for(const bad of [changed({source:'local'}),changed({source:'monochrome'}),changed({artists:['Artist 2','Guest']}),
    changed({source:'itunes',id:'file:///private'}),changed({artistId:'private-identifier'}),changed({title:' data:text/html'}),
    changed({artistId:tracks[0].artistId}),{...ticket,proposal:{...p,libraryTrackOrigins:[{trackId:tracks[1].id,collection:'liked' as const}]}}])
 nope(encodeDjGoalCheckpoint(bad,owner,idx));
const fresh=[{...tracks[1],id:'itunes-700',title:'Different song same credited artist'},
  {...tracks[1],id:'itunes-701',artistId:'9001',artist:'New A',artists:['New A'],title:'New A'},
  {...tracks[1],id:'itunes-702',artistId:'9002',artist:'New B',artists:['New B'],title:'New B'}];
assert.deepEqual(selectAiDjGoalTracks(aiDjQueueGoal(request),[...restored.proposal.tracks,...fresh]).map(t=>t.id),
 [...tracks.map(t=>t.id),'itunes-701','itunes-702']);
// The checked metadata isn't inferred from a transcript and is not included by the model projection.
const t={role:'assistant' as const,text:'A short count',scopeVersion:1 as const,goalCheckpoint:c};
const h=JSON.stringify(aiDjShareableHistory([t],'https://synthetic.invalid/v1'));
assert(!h.includes('Test tune')&&!h.includes(c.stamp)&&!h.includes('goalCheckpoint'));
console.log('PASS exact ordered public draft; roundtrip; source/authority/owner/index/rewind/credit checks; no raw data, URLs or prompt replay.');
