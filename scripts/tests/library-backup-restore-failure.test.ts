import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const context = readFileSync('src/context/HolySicContext.tsx', 'utf8');
const settings = readFileSync('src/components/merge/MergedSettings.tsx', 'utf8');

test('restore waits for playlist persistence before applying and dismissing the preview', () => {
  const applyStart = context.indexOf('const applyLibraryBackup = useCallback(');
  const applyEnd = context.indexOf('\n  const importLocalFiles', applyStart);
  assert.ok(applyStart >= 0 && applyEnd > applyStart, 'restore callback should be present');
  const apply = context.slice(applyStart, applyEnd);

  assert.match(apply, /const playlistSaved\s*=\s*await commitPlaylistChange\(/,
    'restore must await the checked playlist write');
  assert.match(apply, /if\s*\(!playlistSaved\)\s*return false/,
    'a failed playlist write must not report restore success');
  assert.match(apply, /return true/,
    'restore success should be explicit after persistence');
  assert.ok(apply.indexOf('if (!playlistSaved) return false') < apply.indexOf('setLikedTracks(merged.likedTracks)'),
    'other library state must not be applied when playlist persistence fails');

  assert.match(settings, /const applied\s*=\s*await applyLibraryBackup\(pending\.backup,\s*mode,\s*withSettings\)/,
    'the UI must wait for the restore result');
  assert.match(settings, /if\s*\(applied\)\s*setPending\(null\)/,
    'the preview must remain available when persistence fails');
  assert.match(settings, /setErr\(vi \? 'Không lưu được playlist; bản xem trước vẫn được giữ\.'/,
    'the listener must receive a visible restore failure');
  assert.match(settings, /\{err && <Text[^>]*>\{err\}<\/Text>\}/,
    'the restore failure message must be rendered');
});
