import test from 'node:test';
import assert from 'node:assert/strict';
import {editRows, editOffset} from '../../src/services/playback/queueRowEdit';

test('each local edit retains the current occurrence across both directions of travel', () => {
  const rows = [10,11,12,13,14,15];
  for (const current of rows.keys()) for (const from of rows.keys()) {
    for (const to of [...rows.keys(), undefined]) {
      const edited = editRows(rows, current, from, to);
      if (to === from || (to === undefined && from === current)) {
        assert.equal(edited, undefined);
        continue;
      }
      assert.ok(edited);
      assert.equal(edited.queue[edited.index], rows[current]);
      assert.equal(edited.queue.length, rows.length - Number(to === undefined));
      if (to !== undefined) assert.equal(edited.queue[to], rows[from]);
      const unaffected = (values:number[]) => values.filter(v => v !== rows[from]);
      assert.deepEqual(unaffected(edited.queue), unaffected(rows));
    }
  }
  assert.deepEqual(rows,[10,11,12,13,14,15]);
});

test('positions, not IDs or object identity, select a repeated copy', () => {
  const repeat = {id:'repeat'};
  const rows = [repeat,{id:'other'},repeat,{id:'c'}];
  assert.equal(editRows(rows,2,0)?.index,1);
  assert.equal(editRows(rows,2,2,0)?.index,0);
  assert.equal(editRows(rows,2,0,3)?.index,1);
  assert.equal(editRows(rows,2,3,2)?.index,3);
  for (const invalid of [-1,4,NaN,Infinity,.1]) {
    assert.equal(editRows(rows,invalid,0),undefined);
    assert.equal(editRows(rows,1,invalid),undefined);
    assert.equal(editRows(rows,1,0,invalid),undefined);
  }
});

test('edits keep a fractional anchor, clamp at the old end and reveal only a moved grip', () => {
  assert.equal(editOffset(967.5,265,21,60,24),967.5);
  assert.equal(editOffset(1019,265,20,60,24),959);
  assert.equal(editOffset(967,265,21,60,24,16),960);
  assert.equal(editOffset(967,265,21,60,24,20),995);
  assert.equal(editOffset(55,265,2,60,24),0);
});
