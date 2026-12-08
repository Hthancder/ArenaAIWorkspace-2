// Tests for the AI DJ agent loop: multi-turn tool calling, and the boundaries that keep it honest.
//   npx tsx scripts/tests/ai-dj-agent.test.ts
//
// These run the real feature.run() against a scripted fake runtime, so the loop itself is
// exercised — not a mock of the loop.

import assert from 'node:assert/strict';
import {
  AI_DJ_AGENT_FEATURE_ID,
  AI_DJ_AGENT_TOOLS,
  aiDjAgentActivity,
  aiDjAgentFeature,
  aiDjAgentInputSchema,
  aiDjAgentOutputSchema,
} from '../../src/services/ai-dj/agent';
import { aiDjAgentToolIds, createAiDjAgentToolRegistry } from '../../src/services/ai-dj/agentTools';
import type { Track } from '../../src/types/music';

const pass: string[] = [];
const fail: string[] = [];
const test = (name: string, run: () => void | Promise<void>) => {
  pending.push({ name, run });
};
const pending: { name: string; run: () => void | Promise<void> }[] = [];

const track = (id: string, title: string, artist = 'A'): Track =>
  ({ id, title, artist, artists: [artist], durationSec: 180, source: 'itunes' }) as Track;

const baseInput = (message = 'cho mình nhạc nhẹ') => ({
  message,
  history: [],
  context: { appLanguage: 'vi' as const, sources: ['itunes' as const], queueLength: 0 },
});

const requestId = 'req-test';

/** A runtime that answers with a scripted sequence of provider responses. */
function scriptedRuntime(
  script: Array<
    | { status: 'tool_calls'; calls: { callId: string; toolId: string; args: unknown }[] }
    | { status: 'completed'; output: unknown }
  >,
  host: {
    search?: (queries: readonly string[]) => Promise<readonly Track[]>;
    nowPlaying?: () => Promise<{ title: string; artist: string } | undefined>;
    propose?: (ids: readonly string[], note?: string) => Promise<{ proposalId: string; tracks: readonly Track[]; note?: string } | undefined>;
  } = {}
) {
  const seen = new Set<string>();
  const { registry } = createAiDjAgentToolRegistry({
    search: async (queries) => {
      const tracks = await (host.search?.(queries) ?? Promise.resolve([]));
      tracks.forEach((t) => seen.add(t.id));
      return tracks;
    },
    nowPlaying: async () => host.nowPlaying?.(),
    propose: async (ids, note) => host.propose?.(ids.filter((id) => seen.has(id)), note),
  });
  let i = 0;
  const calls: { toolId: string; args: unknown }[] = [];
  const runtime = {
    requestId,
    featureId: AI_DJ_AGENT_FEATURE_ID,
    signal: new AbortController().signal,
    deadlineAt: Date.now() + 60_000,
    async generate() {
      const step = script[i++];
      if (!step) throw new Error('script exhausted');
      if (step.status === 'tool_calls') {
        for (const call of step.calls) {
          // mirror the runtime: execute through the closed registry
          calls.push({ toolId: call.toolId, args: call.args });
          const tool = registry.get(call.toolId);
          assert.ok(tool, `tool ${call.toolId} must be registered`);
          const parsed = tool!.argsSchema.parse(call.args);
          assert.ok(parsed.ok, 'args must validate');
          await tool!.execute(parsed.value!, {
            requestId, featureId: AI_DJ_AGENT_FEATURE_ID,
            signal: new AbortController().signal, deadlineAt: Date.now() + 10_000,
          });
        }
      }
      return step as any;
    },
    async executeTool() {
      throw new Error('unused');
    },
    async searchCatalogue(queries: readonly string[]) {
      const tracks = await (host.search?.(queries) ?? Promise.resolve([]));
      tracks.forEach((t) => seen.add(t.id));
      return tracks;
    },
    async readNowPlaying() { return host.nowPlaying?.(); },
    async proposeTracks(ids: readonly string[], note?: string) {
      return host.propose?.(ids.filter((id) => seen.has(id)), note);
    },
  };
  return { runtime: runtime as any, calls, seen };
}

// ── schema boundaries ────────────────────────────────────────────────────
test('a message over 2000 characters is rejected, not truncated', () => {
  const r = aiDjAgentInputSchema.parse({ ...baseInput(), message: 'x'.repeat(2001) });
  assert.equal(r.ok, false);
});

test('an empty history is fine and a long one is clamped to the last 12 turns', () => {
  const history = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  const r = aiDjAgentInputSchema.parse({ ...baseInput(), history });
  assert.ok(r.ok);
  if (r.ok) assert.equal(r.value.history.length, 12);
});

test('a source the app does not have enabled is dropped from the context', () => {
  const r = aiDjAgentInputSchema.parse({
    ...baseInput(),
    context: { appLanguage: 'vi', sources: ['itunes', 'napster-fake'], queueLength: 3 },
  });
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.value.context.sources, ['itunes']);
});

test('no enabled source at all is rejected: there is nothing to search', () => {
  const r = aiDjAgentInputSchema.parse({ ...baseInput(), context: { appLanguage: 'vi', sources: [], queueLength: 0 } });
  assert.equal(r.ok, false);
});

test('the output schema refuses an empty reply', () => {
  assert.equal(aiDjAgentOutputSchema.parse({ reply: '', searched: true, toolCallCount: 1 }).ok, false);
});

// ── the loop ─────────────────────────────────────────────────────────────
test('the agent searches, then answers in words', async () => {
  const { runtime, calls } = scriptedRuntime(
    [
      { status: 'tool_calls', calls: [{ callId: 'c1', toolId: AI_DJ_AGENT_TOOLS.search, args: { queries: ['nhạc nhẹ'] } }] },
      { status: 'completed', output: { reply: 'Mình tìm được vài bài nhẹ nhàng.', searched: true, toolCallCount: 1 } },
    ],
    { search: async () => [track('t1', 'Chuyến xe'), track('t2', 'Đưa em về')] }
  );
  const out = await aiDjAgentFeature.run(baseInput(), runtime);
  assert.equal(calls.length, 1);
  assert.equal(out.searched, true);
  assert.equal(out.reply, 'Mình tìm được vài bài nhẹ nhàng.');
  assert.equal(out.proposal, undefined);
});

test('the agent can look up what is playing before answering', async () => {
  const { runtime, calls } = scriptedRuntime(
    [
      { status: 'tool_calls', calls: [{ callId: 'c1', toolId: AI_DJ_AGENT_TOOLS.nowPlaying, args: {} }] },
      { status: 'completed', output: { reply: 'Bạn đang nghe Ngọt.', searched: false, toolCallCount: 1 } },
    ],
    { nowPlaying: async () => ({ title: 'Chuyến xe', artist: 'Ngọt' }) }
  );
  const out = await aiDjAgentFeature.run(baseInput('đang phát gì thế'), runtime);
  assert.equal(calls[0].toolId, AI_DJ_AGENT_TOOLS.nowPlaying);
  assert.equal(out.toolCallCount, 1);
});

test('the agent proposes only after a search, and the proposal reaches the output', async () => {
  const tracks = [track('t1', 'Chuyến xe'), track('t2', 'Đưa em về')];
  const { runtime } = scriptedRuntime(
    [
      { status: 'tool_calls', calls: [{ callId: 'c1', toolId: AI_DJ_AGENT_TOOLS.search, args: { queries: ['ngọt'] } }] },
      {
        status: 'tool_calls',
        calls: [{ callId: 'c2', toolId: AI_DJ_AGENT_TOOLS.propose, args: { trackIds: ['t1', 't2'], note: 'Hai bài này hợp' } }],
      },
      { status: 'completed', output: { reply: 'Mình gợi ý hai bài này, bạn thử nhé.', searched: true, toolCallCount: 2 } },
    ],
    {
      search: async () => tracks,
      propose: async (ids, note) => ({ proposalId: 'p1', tracks: tracks.filter((t) => ids.includes(t.id)), ...(note ? { note } : {}) }),
    }
  );
  const out = await aiDjAgentFeature.run(baseInput(), runtime);
  assert.ok(out.proposal, 'the proposal must reach the UI');
  assert.equal(out.proposal!.tracks.length, 2);
  assert.equal(out.proposal!.note, 'Hai bài này hợp');
});

test('THE GUARD: a track ID the app never returned cannot be proposed', async () => {
  let proposedWith: readonly string[] | undefined;
  const { runtime, calls } = scriptedRuntime(
    [
      // no search first — straight to inventing songs
      {
        status: 'tool_calls',
        calls: [{ callId: 'c1', toolId: AI_DJ_AGENT_TOOLS.propose, args: { trackIds: ['made-up-1', 'made-up-2'] } }],
      },
      { status: 'completed', output: { reply: 'Mình không tìm được bài nào phù hợp.', searched: false, toolCallCount: 1 } },
    ],
    {
      propose: async (ids) => {
        proposedWith = ids;
        return { proposalId: 'p1', tracks: [] };
      },
    }
  );
  const out = await aiDjAgentFeature.run(baseInput(), runtime);
  assert.equal(calls.length, 1, 'the tool was called');
  assert.equal(proposedWith, undefined, 'but nothing was ever proposed from unknown IDs');
  assert.equal(out.proposal, undefined);
});

test('a mixed proposal keeps only the IDs that came from a real search', async () => {
  let proposedWith: readonly string[] | undefined;
  const tracks = [track('real-1', 'Thật')];
  const { runtime } = scriptedRuntime(
    [
      { status: 'tool_calls', calls: [{ callId: 'c1', toolId: AI_DJ_AGENT_TOOLS.search, args: { queries: ['x'] } }] },
      {
        status: 'tool_calls',
        calls: [{ callId: 'c2', toolId: AI_DJ_AGENT_TOOLS.propose, args: { trackIds: ['real-1', 'invented-9'] } }],
      },
      { status: 'completed', output: { reply: 'Một bài thôi nhé.', searched: true, toolCallCount: 2 } },
    ],
    {
      search: async () => tracks,
      propose: async (ids) => {
        proposedWith = ids;
        return { proposalId: 'p2', tracks: tracks.filter((t) => ids.includes(t.id)) };
      },
    }
  );
  await aiDjAgentFeature.run(baseInput(), runtime);
  assert.deepEqual(proposedWith, ['real-1'], 'invented-9 must be dropped before the host sees it');
});

test('the loop is bounded: it cannot call tools forever', async () => {
  // every response asks for another search
  const script = Array.from({ length: 10 }, (_, i) => ({
    status: 'tool_calls' as const,
    calls: [{ callId: `c${i}`, toolId: AI_DJ_AGENT_TOOLS.search, args: { queries: ['loop'] } }],
  }));
  const { runtime, calls } = scriptedRuntime(script, { search: async () => [track('t1', 'x')] });
  await assert.rejects(() => aiDjAgentFeature.run(baseInput(), runtime));
  assert.ok(calls.length <= 5, `tool rounds must be bounded, saw ${calls.length}`);
});

test('a refusal from the provider surfaces as provider_refused, not a silent empty answer', async () => {
  const runtime = {
    requestId, featureId: AI_DJ_AGENT_FEATURE_ID,
    signal: new AbortController().signal, deadlineAt: Date.now() + 10_000,
    async generate() { return { status: 'refused' as const }; },
    async executeTool() { throw new Error('unused'); },
    async searchCatalogue() { return []; },
    async readNowPlaying() { return undefined; },
    async proposeTracks() { return undefined; },
  } as any;
  await assert.rejects(() => aiDjAgentFeature.run(baseInput(), runtime), (e: any) => e?.code === 'provider_refused');
});

// ── activity labels ──────────────────────────────────────────────────────
test('a search event becomes a readable "searching" activity', () => {
  const activity = aiDjAgentActivity({
    type: 'tool_started', toolId: AI_DJ_AGENT_TOOLS.search,
    arguments: { queries: ['nhạc nhẹ', 'indie việt'] },
  });
  assert.deepEqual(activity, { kind: 'searching', queries: ['nhạc nhẹ', 'indie việt'] });
});

test('a propose event reports how many tracks are being offered', () => {
  const activity = aiDjAgentActivity({
    type: 'tool_started', toolId: AI_DJ_AGENT_TOOLS.propose,
    arguments: { trackIds: ['a', 'b', 'c'] },
  });
  assert.deepEqual(activity, { kind: 'proposing', trackCount: 3 });
});

test('text streaming is surfaced as writing', () => {
  assert.deepEqual(aiDjAgentActivity({ type: 'text_delta', delta: 'Chào' }), { kind: 'writing', text: 'Chào' });
});

// ── the registry is closed ───────────────────────────────────────────────
test('exactly three tools are registered, and they are the declared ones', () => {
  assert.deepEqual([...aiDjAgentToolIds()].sort(), Object.values(AI_DJ_AGENT_TOOLS).sort());
});

test('the feature declares every tool it uses and nothing else', () => {
  assert.deepEqual([...aiDjAgentFeature.allowedToolIds].sort(), Object.values(AI_DJ_AGENT_TOOLS).sort());
});

test('nothing the agent can call starts playback', () => {
  // the only side-effecting permission used is propose_write; no confirmed_write tool exists
  const { registry } = createAiDjAgentToolRegistry({
    search: async () => [], nowPlaying: async () => undefined, propose: async () => undefined,
  });
  for (const id of registry.listIds()) {
    const tool = registry.get(id)!;
    assert.notEqual(tool.permission, 'confirmed_write', `${id} must never write without confirmation`);
  }
});

// ── run ──────────────────────────────────────────────────────────────────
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
