// No device, network or provider: simulate the exact primitive returned by the
// iOS extension separately from the exported web test of review -> send.
import assert from 'node:assert/strict';
import {musicShareIngress, type IncomingMusicShare} from '../../src/services/ai-dj/musicShareIngress';

const url='holysic://expo-sharing';
const pump=()=>new Promise<void>(r=>setTimeout(r,0));
const text=(value:string)=>({shareType:'text',value});

async function test(){
  let value=[text('Only after a deliberate share')], enabled=true, reads=0, clears=0, checks=0;
  const drafts:(IncomingMusicShare|undefined)[]=[];
  let gate:Promise<boolean>|undefined;
  const inbox=musicShareIngress({
    enabled:async()=>{checks++;return gate??enabled;},
    read:()=>{reads++;return value;}, clear:()=>{clears++;value=[];},
    publish:row=>drafts.push(row),
  });
  inbox.foreground(true);
  for(const signal of [null,'https://example.com','holysic://player','holysic://expo-sharing?text=not-a-share'])inbox.signal(signal);
  await pump();assert.deepEqual([checks,reads,clears,drafts.length],[0,0,0,0]);
  inbox.foreground(false); inbox.signal(url); await pump();
  assert.equal(reads,0);
  inbox.foreground(true);inbox.signal(url);await pump();
  assert.deepEqual([checks,reads,clears,drafts.length],[1,1,1,1]);
  const original=drafts.at(-1)!;
  assert.equal(original.text,'Only after a deliberate share');
  inbox.dismiss(99); assert.equal(drafts.length,1);
  value=[text('Hạ Lam – live\nhttps://private.example/key'),{shareType:'url',value:'https://private.example/key'}];
  inbox.signal(url);await pump();
  assert.equal(drafts.length,1); // Must not overwrite the draft now being edited.
  inbox.dismiss(original.id);
  const next=drafts.at(-1)!;
  assert.equal(next.text,'Hạ Lam – live');assert.equal(next.omitted,true);
  assert.notEqual(next.id,original.id);inbox.dismiss(next.id);
  assert.equal(drafts.at(-1),undefined);
  const count=reads;
  inbox.foreground(true);await pump();assert.equal(reads,count);
  enabled=false; value=[text('Never read when AI is off')];inbox.signal(url);await pump();
  assert.equal(reads,count); assert.equal(value.length,0);assert.equal(drafts.at(-1),undefined);
  enabled=true;inbox.foreground(true);await pump();assert.equal(reads,count);
  value=[text('Old generation')];
  let resolve!:(v:boolean)=>void; gate=new Promise<boolean>(fn=>{resolve=fn;});
  inbox.signal(url);
  inbox.reset(true);resolve(true);await pump();
  assert.equal(reads,count);assert.equal(drafts.at(-1),undefined);
  gate=undefined;
  for (let i=0;i<=5;i++){
    value=[text('track '+i)];inbox.signal(url);await pump();
    assert.equal(drafts.at(-1)?.text,'track 0');
  }
  assert.equal(reads,count+5);
  for(let i=0;i<=5;i++){
    assert.equal(drafts.at(-1)?.text,'track '+i);
    inbox.dismiss(drafts.at(-1)!.id);await pump();
  }
  assert.equal(reads,count+6);assert.equal(drafts.at(-1),undefined);
  value=[text('A'.repeat(4500))]; inbox.signal(url);await pump();
  assert.equal(drafts.at(-1)?.text.length,1600);assert.equal(drafts.at(-1)?.trimmed,true);
  inbox.reset(true);assert.equal(drafts.at(-1),undefined);
  const missing=musicShareIngress({enabled:async()=>true,read:()=>{throw Error('missing app group');},
    clear:()=>{throw Error('not provisioned');},publish:d=>assert.equal(d,undefined)});
  missing.foreground(true);missing.signal(url);await pump();missing.reset(true);
  console.log('PASS: explicit iOS signal, delayed foreground, duplicate, queue, stale dismissal, disabled, reset race, bounded text, no extension');
}
void test();
