import test from 'node:test';
import assert from 'node:assert/strict';
import {moveAudioWithSidecar} from '../../src/services/local/pairedFileMove';
function fixture(fail = '') {
  const files = new Map([['old.wav','audio'],['old.LRC','[00:01.23]Lời riêng\r\n']]);
  const calls: string[] = [];
  const backend = {
    exists: (p:string) => files.has(p),
    move(from:string, dir:string, name:string) {
      calls.push(from);
      if (from === fail) throw Error('disk failure');
      const target = dir ? dir+'/'+name : name;
      if (!files.has(from) || files.has(target)) throw Error('invalid move');
      files.set(target, files.get(from)!); files.delete(from);
    },
  };
  return {files,backend,calls};
}
test('rename preserves exact authored sidecar bytes and extension',()=>{
  const {files,backend}=fixture();
  moveAudioWithSidecar(backend,'old.wav','','new.wav','old.LRC');
  assert.deepEqual([...files],[['new.wav','audio'],['new.LRC','[00:01.23]Lời riêng\r\n']]);
});
test('move pairs into folder and preserve full relative paths',()=>{
  const {files,backend}=fixture();
  moveAudioWithSidecar(backend,'old.wav','Album','new.wav','old.LRC');
  assert.equal(files.get('Album/new.LRC'),'[00:01.23]Lời riêng\r\n');
});
test('conflicting lyrics are never overwritten or silently adopted',()=>{
  const {files,backend,calls}=fixture();
  files.set('new.LRC','unrelated');
  const before=[...files];
  assert.throws(()=>moveAudioWithSidecar(backend,'old.wav','','new.wav','old.LRC'),/lyrics_file_exists/);
  assert.deepEqual([...files],before);assert.deepEqual(calls,[]);
});
test('sidecar write failure restores original audio path',()=>{
  const {files,backend}=fixture('old.LRC');
  assert.throws(()=>moveAudioWithSidecar(backend,'old.wav','','new.wav','old.LRC'),/lyrics_file_move_failed/);
  assert.equal(files.get('old.wav'),'audio');
  assert.equal(files.get('old.LRC'),'[00:01.23]Lời riêng\r\n');
  assert.ok(!files.has('new.wav'));
});
test('rollback failure is surfaced explicitly, never reported as success',()=>{
  const {backend}=fixture('old.LRC');
  const move=backend.move;
  backend.move=(from,dir,name)=>{if(from==='new.wav')throw Error('rollback failed');move(from,dir,name);};
  assert.throws(()=>moveAudioWithSidecar(backend,'old.wav','','new.wav','old.LRC'),/file_move_recovery_required/);
});
test('no sidecar and audio collision retain ordinary file behavior',()=>{
  const {files,backend}=fixture();
  moveAudioWithSidecar(backend,'old.wav','','new.wav');
  assert.equal(files.get('old.LRC'),'[00:01.23]Lời riêng\r\n');
  assert.throws(()=>moveAudioWithSidecar(backend,'old.LRC','','new.wav'),/file_exists/);
});
