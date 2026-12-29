import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { discardWordEditDraft } from '../../src/services/lyrics/wordEditDraft';

test('cancelled word edit is removed before a later editor flush can save it', () => {
  const draft = { current: { i: 1, value: 'unsaved replacement' } as { i: number; value: string } | null };
  discardWordEditDraft(draft);
  assert.equal(draft.current, null);

  const source = readFileSync('src/components/player/LyricsWordPane.tsx', 'utf8');
  assert.match(source, /import\s*\{[^}]*discardWordEditDraft[^}]*\}\s*from\s*['"]\.\.\/\.\.\/services\/lyrics\/wordEditDraft['"]/s);
  assert.match(source, /onPress=\{\(\)\s*=>\s*\{\s*discardWordEditDraft\(wordDraft\);\s*setEditing\(null\);\s*\}\}/);
});
