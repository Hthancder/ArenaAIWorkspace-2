import assert from 'node:assert/strict';
import {startPreview,swapPreview,undoPreview,reconcilePreview,previewAlternates} from '../../src/services/ai-dj/previewSubstitution';
import type {Track} from '../../src/types/music';
const row=(id:string,title=id):Track=>({id,title,artist:'same artist',artworkUrl:'',source:'itunes',durationSec:90});
const [A,B,C,D,E,F]=Array.from('ABCDEF',id=>row(id));const allowed=()=>true;let cases=0;
const test=(name:string,f:()=>void)=>{f();cases++;console.log('✓ '+name)};
test('replace third occurrence [A,B,B,C] by verified D and undo only that slot, once',()=>{
 const p=startPreview('p',[A,B,B,C]);const slot=p.slots[2];
 const edit=swapPreview(p,slot.key,slot,D,[D],allowed)!;assert.deepEqual(edit.board.slots.map(x=>x.track),[A,B,D,C]);
 const restored=undoPreview(edit.board,edit.inverse,allowed)!;assert.deepEqual(restored.slots.map(x=>x.track),[A,B,B,C]);
 assert.equal(undoPreview(restored,edit.inverse,allowed),undefined);assert.equal(swapPreview(edit.board,slot.key,slot,D,[D],allowed),undefined);
});
test('unrelated manual edit and insert/remove preserve their slot values after scoped inverse',()=>{
 const p=startPreview('p',[A,B,C]);const x=swapPreview(p,p.slots[1].key,p.slots[1],D,[D],allowed)!;
 const y=swapPreview(x.board,x.board.slots[0].key,x.board.slots[0],E,[E],allowed)!;
 const latest=reconcilePreview(y.board,[F,E,D]);const inverse=undoPreview(latest,x.inverse,allowed)!;
 assert.deepEqual(inverse.slots.map(s=>s.track),[F,E,B]);assert.deepEqual(undoPreview(inverse,y.inverse,allowed)?.slots.map(s=>s.track),[F,A,B]);
});
test('external duplicate ambiguity, overwritten slot, ABA, expired owner, removed or blocked originals refuse',()=>{
 const p=startPreview('p',[A,B,C]),x=swapPreview(p,p.slots[1].key,p.slots[1],D,[D],allowed)!;
 const slot=x.board.slots[1],y=swapPreview(x.board,slot.key,slot,E,[E],allowed)!;
 for(const state of [y.board,reconcilePreview(x.board,[A,D,D,C]),reconcilePreview(reconcilePreview(x.board,[A,C]),[A,D,C]),
  startPreview('new',[A,D,C])])assert.equal(undoPreview(state,x.inverse,allowed),undefined);
 assert.equal(undoPreview(x.board,x.inverse,t=>t!==B),undefined);
});
test('ignore forged record, blocked replacement, private collision and duplicate IDs, retain honest titlesakes',()=>{
 const p=startPreview('p',[A,B,C]),s=p.slots[1];assert.equal(swapPreview(p,s.key,s,{...D},[D],allowed),undefined);
 assert.equal(swapPreview(p,s.key,s,D,[D],t=>t!==D),undefined);
 const sameTitle=row('X','D');assert.deepEqual(previewAlternates([A,D,{...D},E,F,sameTitle],p,['F'],t=>t===E),[D,sameTitle]);
});
console.log(cases+'/'+cases+' passed');
