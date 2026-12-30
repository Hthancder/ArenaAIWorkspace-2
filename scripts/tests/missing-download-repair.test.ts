import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';

const source = readFileSync(new URL('../../src/services/download/downloadFiles.ts', import.meta.url), 'utf8');

test('a missing native download is published to the repair list', () => {
  assert.ok(source.includes('if(!f.exists){damaged?.(m);return;}'));
  assert.ok(source.includes('if(!f.size){damaged?.(m);return;}'));
});
