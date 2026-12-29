const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('src/components/settings/AiPrivacySettings.tsx', 'utf8');
const revoke = source.match(/const revokeConsent = async \(\) => \{[\s\S]*?\n  \};/);

assert.ok(revoke, 'the settings screen must contain the consent revoke action');
assert.match(
  revoke[0],
  /setMemorySharing\(false\)/,
  'revoking AI consent must immediately clear the memory-sharing switch shown by the screen',
);
console.log('PASS: revoking consent clears the in-memory memory-sharing state');
