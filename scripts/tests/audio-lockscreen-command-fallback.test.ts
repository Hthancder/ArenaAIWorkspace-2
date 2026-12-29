import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const source = readFileSync(join(import.meta.dir, '../../src/services/audio/audioEngine.ts'), 'utf8');

test('failed native next/previous registration restores lock-screen seek controls', () => {
  const prefix = 'void sessionCommands.setTrackCommands(true).catch(()=>{';
  const start = source.indexOf(prefix);
  const end = source.indexOf('\n      });', start);
  assert.ok(start >= 0 && end > start, 'native command registration needs an explicit failure recovery path');
  const recover = new Function('sub', source.slice(start + prefix.length, end));
  const sub = { removes: 0, remove() { this.removes++; } };
  const calls: unknown[][] = [];
  const track = { id: 'song', title: 'Song', artist: 'Artist', artworkUrl: '', isLive: false };
  const engine = {
    commandSub: sub as typeof sub | undefined,
    lockTrack: track,
    nativePlayer: { setActiveForLockScreen: (...args: unknown[]) => calls.push(args) },
    lockMetadata: (value: typeof track) => ({ title: value.title, artist: value.artist }),
  };
  recover.call(engine, sub);
  assert.equal(sub.removes, 1);
  assert.equal(engine.commandSub, undefined);
  assert.deepEqual(calls, [[true, { title: 'Song', artist: 'Artist' }, {
    showSeekForward: true,
    showSeekBackward: true,
  }]]);
});
