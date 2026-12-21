import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chatStreamPresentation} from '../../src/services/ai-dj/chatStreamPresentation';
function fixture(){
 let now=0,id=0;const tasks=new Map<number,{at:number;f:()=>void}>();
 const s=chatStreamPresentation(f=>{tasks.set(++id,{f,at:now+75});return id as unknown as ReturnType<typeof setTimeout>;},h=>{tasks.delete(Number(h));});
 const ticks:string[]=[];s.subscribe(()=>ticks.push(s.get()));
 const advance=(ms:number)=>{const end=now+ms;for(;;){const x=[...tasks].find(([_,t])=>t.at<=end);if(!x)break;tasks.delete(x[0]);now=x[1].at;x[1].f();}now=end;};
 return {s,ticks,advance,tasks};
}
test('96 deltas over 960 ms: at most 13 leaf publications, exact envelope bytes',()=>{
 const {s,ticks,advance}=fixture();const parts=Array.from({length:96},(_,i)=>['# Swing\n','𝄞','\\u0111','**điệu**'][i%4]);
 for(const p of parts){s.append(p);advance(10);}advance(75);assert.ok(ticks.length<=13);
 assert.equal(s.get(),parts.join(''));assert.equal(ticks.length,12);
});
test('clear fences retained callbacks even if timer cancellation races, and old round never leaks into next',()=>{
 const {s,tasks,advance}=fixture();s.append('old');const old=[...tasks.values()][0].f;s.clear();s.append('new');old();assert.equal(s.get(),'');advance(75);assert.equal(s.get(),'new');
});
test('hidden/in-panel still accepts fresh bytes for its same authorized turn but publishes nothing; erase while hidden stays erased',()=>{
 const {s,ticks,advance}=fixture();s.append('A');s.show(false);s.append('B');advance(100);assert.deepEqual(ticks,[]);s.show(true);advance(75);assert.equal(s.get(),'AB');
 s.show(false);assert.equal(s.get(),'');s.append('C');s.clear();s.show(true);advance(75);assert.equal(s.get(),'');
});
test('bound is only the presentation envelope, never additional storage or repeated signals at capacity',()=>{
 const {s,ticks,advance}=fixture();s.append('a'.repeat(32767));s.append('bc');advance(80);s.append('late');advance(1000);
 assert.equal(s.get(),'a'.repeat(32767)+'b');assert.equal(ticks.length,1);
});
