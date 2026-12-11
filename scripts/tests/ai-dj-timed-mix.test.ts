import test from 'node:test';
import assert from 'node:assert/strict';
import type { Track } from '../../src/types/music';
import {planAiDjTimedMix as plan,aiDjMixTiming} from '../../src/services/ai-dj/timedMix';
const t=(id:string,durationSec:number,other:Partial<Track>={}):Track=>({id,title:id,artist:'Fixture',durationSec,source:'local',artworkUrl:'',...other});
const a=t('a',600),b=t('b',480),c=t('closer',420),alt=t('alt',200);
test('exact 25 min uses a subset and moves the only closing occurrence to the end',()=>{
 const p=plan([c,alt,b,a,c,{...c,id:'dup'}],c,1500,1500)!;
 assert.deepEqual(p.tracks.map(t=>t.id),['b','a','closer']);assert.equal(p.timing.total,1500);
});
test('overlong and undersupplied pools: keep pin, return honest total',()=>{
 assert.deepEqual(plan([a,c],a,60,300)?.tracks,[a]);
 assert.equal(plan([a,c],c,1800,1900)?.timing.known,1020);
});
test('invalid, blocked (excluded from trusted pool), changed or live pin is not replaced',()=>{
 for(const x of [t('missing',12),{...c,title:'changed'},{...c,isLive:true}])assert.equal(plan([a,{...c,isLive:!!x.isLive}],x,60,120),undefined);
 assert.equal(plan([a,c],c,59,60),undefined);assert.equal(plan([a,c],c,120,60),undefined);
});
test('unknown or estimated closer is retained; no guess and no false exact claim',()=>{
 const u=t('missing-time',0),e=t('fallback',180,{durationEstimated:true});
 assert.deepEqual(plan([u,a],u,600,600)?.timing,{total:600,known:600,estimate:0,estimatedCount:0,unknown:1});
 assert.deepEqual(plan([e,a],e,600,780)?.timing,{total:780,known:600,estimate:180,estimatedCount:1,unknown:0});
 assert.deepEqual(aiDjMixTiming([t('bad',Infinity)]).unknown,1);
});
test('pin can be revised; bounds exclude oversized candidate tails',()=>{
 assert.equal(plan([a,c,alt],a,900,1200)?.tracks.slice(-1)[0],a);
 assert.equal(plan(Array.from({length:48},(_,i)=>t('n'+i,60)).concat(c),c,100,200),undefined);
});
