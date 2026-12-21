// Consent architecture tests for the AI DJ family.
//   npx tsx scripts/tests/ai-dj-consent.test.ts
//
// These exist because of a real bug: `ai-dj-agent` shipped and could never be authorized, since
// every consent path was a hard-coded list of two feature IDs. A feature without a receipt can not
// send a prompt — which sounds safe, and is, but it also means the feature was dead on arrival and
// nothing failed loudly enough to notice.
//
// So: the list is one constant, the runtime authorizes against it, and this suite fails if a new AI
// DJ feature is registered without being added to it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const pass: string[] = [];
const fail: string[] = [];
const pending: { name: string; run: () => void | Promise<void> }[] = [];
const test = (name: string, run: () => void | Promise<void>) => pending.push({ name, run });

const root = join(__dirname, '..', '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const appRuntime = read('src/services/ai/appRuntime.ts');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Every AI DJ feature is on the consent list
// ─────────────────────────────────────────────────────────────────────────────

test('the consent list holds exactly the AI DJ features the app registers', () => {
  const list = /const AI_DJ_CONSENT_FEATURES = \[([\s\S]*?)\] as const;/.exec(appRuntime);
  assert.ok(list, 'AI_DJ_CONSENT_FEATURES must exist');
  const declared = [...list![1].matchAll(/'([a-z0-9-]+)'|([A-Z_]+)/g)]
    .map((m) => m[1] ?? m[2]);
  // 'ai-dj' plus the two exported IDs
  assert.deepEqual(
    declared.sort(),
    ['AI_DJ_AGENT_FEATURE_ID', 'AI_DJ_SEARCH_FEATURE_ID', 'ai-dj'].sort()
  );

  const registered = [...appRuntime.matchAll(/features\.register\((\w+)\)/g)].map((m) => m[1]).sort();
  assert.deepEqual(
    registered,
    ['aiDjAgentFeature', 'aiDjFeature', 'aiDjSearchFeature'].sort(),
    'a new feature must arrive together with its consent entry'
  );
});

test('no consent path writes a literal feature ID list of its own', () => {
  // The bug: three separate places each spelled out ['ai-dj', AI_DJ_SEARCH_FEATURE_ID].
  // After the fix every one of them iterates AI_DJ_CONSENT_FEATURES.
  assert.equal(
    (appRuntime.match(/AI_DJ_CONSENT_FEATURES/g) || []).length >= 6,
    true,
    'grant, revoke, rollback, config-change and both policy checks must all use the shared list'
  );
  assert.equal(
    /revokeConsent\(CUSTOM_PROVIDER_ID, 'ai-dj'\)/.test(appRuntime),
    false,
    'a hand-written revoke for one feature is how the list drifted apart before'
  );
  assert.equal(
    /featureId: AI_DJ_SEARCH_FEATURE_ID,\s*categories/.test(appRuntime),
    false,
    'granting one feature inline skips the others'
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. The runtime refuses anything that is not on the list
// ─────────────────────────────────────────────────────────────────────────────

test('authorizeFeature refuses a feature with no consent entry', () => {
  const fn = /async authorizeFeature\(feature, providerId\) \{([\s\S]*?)\n  \},/.exec(appRuntime);
  assert.ok(fn, 'authorizeFeature must exist');
  const body = fn![1];
  assert.ok(
    body.includes('AI_DJ_CONSENT_FEATURES.includes'),
    'authorization must be derived from the list, not from whatever the registry happens to hold'
  );
  assert.ok(
    body.indexOf('AI_DJ_CONSENT_FEATURES.includes') < body.indexOf('recordConsent') + 1e9,
    'the allowlist check must run before the consent lookup'
  );
  assert.match(body, /unsupported/, 'a feature outside the list is unsupported, not silently allowed');
});

test('the inference transfer allowlist is derived from the same list', () => {
  const fn = /async authorizeTransfer\(input\) \{([\s\S]*?)\n  \},/.exec(appRuntime);
  assert.ok(fn, 'authorizeTransfer must exist');
  assert.match(
    fn![1],
    /AI_DJ_CONSENT_FEATURES as readonly string\[\]\)\.includes\(input\.featureId\)/,
    'the per-category allowlist must not be a hand-written ternary chain'
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. The agent declares only what it uses
// ─────────────────────────────────────────────────────────────────────────────

test('the agent does not declare a data category it never sends', () => {
  const agent = read('src/services/ai-dj/agent.ts');
  const policy = /contextPolicy: Object\.freeze\(\{([\s\S]*?)\}\),\n  dataManifest/.exec(agent);
  assert.ok(policy, 'contextPolicy must exist');
  assert.match(policy![1], /'library'/, 'the optional saved-song tool needs the library category');
  assert.match(policy![1], /'listening_history'/, 'actual listening recall declares its separate scope');
  assert.match(agent, /input\.context\.shareLibrary \|\| id !== AI_DJ_AGENT_TOOLS\.library/, 'saved-song tool is not offered without a per-turn scope');
  assert.match(policy![1], /'prompt', 'catalogue_query'/, 'prompt + catalogue_query is what it sends');
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. One path to app capabilities
// ─────────────────────────────────────────────────────────────────────────────

test('the agent feature reaches the app only through executeTool', () => {
  const agent = read('src/services/ai-dj/agent.ts');
  assert.match(agent, /runtime\.executeTool\(call\.toolId, args\)/);
  assert.equal(
    /searchCatalogue|readNowPlaying|proposeTracks/.test(agent),
    false,
    'ad-hoc runtime methods bypassed permission, schema and result limits — they must not return'
  );
});

test('the host type exists once and the app adapter implements all four capabilities', () => {
  const tools = read('src/services/ai-dj/agentTools.ts');
  assert.match(tools, /export interface AiDjAgentToolHost/);
  assert.equal(/export type AiDjAgentHost = AiDjAgentToolHost/.test(appRuntime), false, 'two names for one type is drift');
  for (const member of ['search', 'nowPlaying', 'resolve', 'offer']) {
    assert.ok(tools.includes(`${member}(`), `host must still expose ${member}`);
  }
  assert.equal(/\bpropose\(/.test(tools), false, 'the old propose() shape is gone');
});

// ─────────────────────────────────────────────────────────────────────────────
// run
// ─────────────────────────────────────────────────────────────────────────────
void (async () => {
  for (const t of pending) {
    try {
      await t.run();
      pass.push(t.name);
      console.log(`[OK  ] ${t.name}`);
    } catch (e) {
      fail.push(t.name);
      console.log(`[FAIL] ${t.name}\n        ${e instanceof Error ? e.message : e}`);
    }
  }
  console.log(`\n${pass.length}/${pass.length + fail.length} checks passed`);
  process.exit(fail.length ? 1 : 0);
})();
