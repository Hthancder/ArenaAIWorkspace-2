// What a real conversation does, through the real orchestrator.
//
// `ai-dj-agent.test.ts` fakes the runtime and calls the tools itself. That proves the agent's own
// logic, not the path the app takes: registry wiring, tool byte ceilings, the call/result contract
// the provider sees, and what happens when a tool fails inside a multi-round turn. This file wires
// the orchestrator exactly as `appRuntime.runAiDjAgentTurn` does — one closed tool registry per run,
// resolved through `tools.get` — and drives a provider that behaves like a model having a
// conversation: search, then propose, then answer.
//
// The scenarios are the ones people reported as "the AI hangs":
//   a. three tool rounds in one turn, then a reply — no stall, no dangling call
//   b. a tool that throws mid-turn — the model is told why and still answers
//   c. a tool call the feature is not allowed to make — refused, run survives
//   d. a proposal naming an ID that was never searched — refused by the tool, with a reason
//   e. the model that never stops calling tools — bounded, and it still answers in words

import assert from 'node:assert/strict';
import type {
  AiProviderAdapter,
  NormalizedGenerationRequest,
  NormalizedGenerationResponse,
  ProviderMessage,
} from '../../src/services/ai/contracts/types';
import { AiOrchestrator, type AiRuntimePolicy } from '../../src/services/ai/runtime/orchestrator';
import { AiFeatureRegistry } from '../../src/services/ai/registry/featureRegistry';
import type { AiToolDefinition } from '../../src/services/ai/contracts/types';
import {
  AI_DJ_AGENT_FEATURE_ID,
  AI_DJ_AGENT_TOOLS,
  aiDjAgentFeature,
} from '../../src/services/ai-dj/agent';
import { createAiDjAgentToolRegistry } from '../../src/services/ai-dj/agentTools';
import type { Track } from '../../src/types/music';

const SEARCH = AI_DJ_AGENT_TOOLS.search;
const PROPOSE = AI_DJ_AGENT_TOOLS.propose;

const track = (id: string, title = `Bài ${id}`): Track => ({
  id,
  title,
  artist: 'Nghệ sĩ',
  artists: ['Nghệ sĩ'],
  durationSec: 200,
} as unknown as Track);

type Step =
  | { kind: 'tools'; calls: Array<{ callId: string; toolId: string; args: unknown }> }
  | { kind: 'answer'; reply: string };

/** A provider that plays a scripted conversation, and records every request it was sent. */
function scriptedProvider(
  script: readonly Step[],
  record: NormalizedGenerationRequest[],
  options: Pick<RunOptions, 'observe'> = {}
): AiProviderAdapter {
  let index = 0;
  return {
    id: 'mock-provider',
    capabilities: async () => ({
      structuredOutput: true, proposedToolCalls: true, abortSignal: true,
      maxInputBytes: 200_000, maxOutputBytes: 16_000, modalities: ['text'],
    }),
    generate: async (request) => {
      record.push(request);
      options.observe?.(request);
      const step = script[index++];
      if (!step) return { status: 'completed', output: { reply: 'hết kịch bản' } };
      if (step.kind === 'tools') return { status: 'tool_calls', calls: step.calls as never };
      return { status: 'completed', output: { reply: step.reply } };
    },
    testConnection: async () => ({ ok: true, checkedAt: Date.now() }),
  } as AiProviderAdapter;
}

const policy: AiRuntimePolicy = {
  resolveConfiguration: async () => ({ masterEnabled: true, featureEnabled: true, providerId: 'mock-provider', modelId: 'model-1' }),
  authorizeFeature: async () => undefined,
  authorizeTransfer: async () => undefined,
};

interface RunOptions {
  readonly script: readonly Step[];
  readonly shortReadMs?: number;
  readonly disclosed?: (track: Track) => void;
  readonly search?: (queries: readonly string[]) => Promise<readonly Track[]>;
  readonly offer?: (tracks: readonly Track[]) => Promise<{ proposalId: string; tracks: readonly Track[] } | undefined>;
  readonly nowPlaying?: () => Promise<{ title: string; artist: string } | undefined>;
  /** Called with every request the provider received; used to assert what the model was offered. */
  readonly observe?: (request: NormalizedGenerationRequest) => void;
}

async function runTurn(options: RunOptions) {
  const record: NormalizedGenerationRequest[] = [];
  const provider = scriptedProvider(options.script, record, options);
  let offered: readonly Track[] | undefined;
  // Same shape as `appRuntime.runAiDjAgentTurn`: a fresh registry per run, and the orchestrator
  // resolves tool IDs through a getter that can see it.
  // What the app actually does: remember the tracks a search returned, then resolve proposed IDs
  // against that set. The registry cannot do this itself — it only knows IDs, not track objects.
  const searched = new Map<string, Track>();
  const { registry } = createAiDjAgentToolRegistry({
    onCatalogueDisclosed: options.disclosed,
    search: async (queries) => {
      const tracks = options.search ? await options.search(queries) : [track('t1'), track('t2')];
      tracks.forEach((item) => searched.set(item.id, item));
      return tracks;
    },
    nowPlaying: async () => (options.nowPlaying ? options.nowPlaying() : { title: 'Đang phát', artist: 'Ai đó' }),
    resolve: (ids) => ids.map((id) => searched.get(id)).filter((item): item is Track => !!item),
    offer: async (tracks) => {
      offered = tracks;
      return options.offer ? options.offer(tracks) : { proposalId: 'p1', tracks };
    },
  });
  const features = new AiFeatureRegistry();
  features.register(aiDjAgentFeature);
  features.seal();
  const orchestrator = new AiOrchestrator({
    features,
    providers: { get: (id) => (id === provider.id ? provider : undefined), supportsModel: () => true },
    tools: { get(id) {
      const tool = registry.get(id) as AiToolDefinition | undefined;
      return tool && id === SEARCH && options.shortReadMs ? { ...tool, timeoutMs: options.shortReadMs } : tool;
    } },
    policy,
    createRequestId: () => 'conv-1',
  });
  const result = await orchestrator.run({
    featureId: AI_DJ_AGENT_FEATURE_ID,
    // `replaceExisting: true` and a signal are what `appRuntime.runAiDjAgentTurn` passes too.
    replaceExisting: true,
    idleTimeoutMs: 30_000,
    // The input contract the app actually sends: `context` is required, and it is what the tools'
    // declared data access is checked against.
    input: {
      message: 'nhạc nhẹ cho buổi tối',
      history: [],
      context: { appLanguage: 'vi', queueLength: 0, sources: ['itunes'] },
    },
  });
  return { result, record, offered };
}

const contentOf = (message: ProviderMessage) => (typeof message.content === 'string' ? message.content : '');

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['search → propose → answer in one turn: every call is answered, nothing dangles', async () => {
      const { result, record, offered } = await runTurn({
        script: [
          { kind: 'tools', calls: [{ callId: 'c1', toolId: SEARCH, args: { queries: ['nhạc nhẹ'] } }] },
          { kind: 'tools', calls: [{ callId: 'c2', toolId: PROPOSE, args: { trackIds: ['t1', 't2'], note: 'hai bài nhẹ' } }] },
          { kind: 'answer', reply: 'Mình gợi ý hai bài này, nghe thử nhé.' },
        ],
      });
      assert.equal((result.value as { reply: string }).reply, 'Mình gợi ý hai bài này, nghe thử nhé.');
      assert.equal((result.value as { toolCallCount: number }).toolCallCount, 2);
      assert.equal((result.value as { searched: boolean }).searched, true);
      assert.deepEqual(offered?.map((t) => t.id), ['t1', 't2']);
      // The tool ran and built exactly one proposal from the remembered tracks. The `proposal`
      // field itself is attached by `withAiDjAgentProposal` in `appRuntime`, not by the feature, so
      // it is not asserted here — asserting it would test the wrong layer and pass by accident.
      assert.equal(offered?.length, 2);

      // The provider saw a well-formed conversation: every tool result is preceded by the assistant
      // call that produced it, and every callId issued was answered exactly once.
      for (const request of record) {
        const issued: string[] = [];
        const answered: string[] = [];
        let seenAssistantFor: string[] = [];
        for (const message of request.messages) {
          if (message.role === 'assistant' && message.toolCalls?.length) {
            seenAssistantFor = message.toolCalls.map((call) => call.callId);
            issued.push(...seenAssistantFor);
          }
          if (message.role === 'tool') {
            assert.ok(message.toolCallId, 'a tool result without toolCallId is rejected by real providers');
            assert.ok(seenAssistantFor.includes(message.toolCallId!), `tool result ${message.toolCallId} has no preceding assistant call`);
            answered.push(message.toolCallId!);
          }
        }
        assert.deepEqual([...answered].sort(), [...issued].sort(), 'every issued call is answered once');
      }
      assert.ok(record.length >= 3, 'the model was asked at least three times');
    }],

    ['a tool that throws is answered with a reason, and the turn still ends in words', async () => {
      const { result, record } = await runTurn({
        search: async () => { throw new Error('catalogue offline'); },
        script: [
          { kind: 'tools', calls: [{ callId: 'c1', toolId: SEARCH, args: { queries: ['jazz'] } }] },
          { kind: 'answer', reply: 'Catalogue đang lỗi, mình chưa tìm được bài nào.' },
        ],
      });
      assert.equal((result.value as { reply: string }).reply, 'Catalogue đang lỗi, mình chưa tìm được bài nào.');
      const toolMessages = record[record.length - 1].messages.filter((message) => message.role === 'tool');
      assert.equal(toolMessages.length, 1);
      const payload = JSON.parse(contentOf(toolMessages[0]));
      assert.equal(payload.tool, SEARCH);
      assert.equal(typeof payload.error, 'string', 'the model is told what went wrong, not just "failed"');
      assert.ok(!('result' in payload));
    }],

    ['a stalled catalogue read reports a failed step, never discloses late results, and does not kill the next round', async () => {
      let release!: (rows: Track[]) => void;
      const rows = new Promise<Track[]>(resolve => { release=resolve; });
      const disclosed: string[] = [];
      let searches=0;
      const { result, record, offered } = await runTurn({
        shortReadMs: 30,
        search: async () => { ++searches; return rows; },
        disclosed: t => disclosed.push(t.id),
        script: [
          { kind: 'tools', calls: [{ callId: 'slow', toolId: SEARCH, args: { queries: ['nhạc nhẹ'] } }] },
          { kind: 'tools', calls: [{ callId: 'repeat', toolId: SEARCH, args: { queries: ['nhạc nhẹ'] } }] },
          { kind: 'answer', reply: 'Nguồn nhạc chưa phản hồi.' },
        ],
      });
      release([track('late')]);
      await new Promise(resolve=>setTimeout(resolve,0));
      assert.equal(searches, 1);
      assert.deepEqual(disclosed, []);
      assert.equal(offered, undefined);
      assert.match(record[1].messages.find(m=>m.toolCallId==='slow')?.content as string,/did not answer in time/);
      assert.equal((result.value as {reply:string}).reply,'Nguồn nhạc chưa phản hồi.');
    }],
    ['a call the feature may not make never reaches a tool, and the run fails loudly', async () => {
      // Two layers, and they are not the same test. A *response* naming a disallowed tool is a
      // request-shape violation: the orchestrator refuses to even send the replay, so the run ends
      // with `policy_rejected` rather than a tool result. A response naming an *allowed* tool with
      // bad arguments is refused by `executeTool` and answered as a tool error (previous case).
      // Asserting the wrong layer here was how an earlier version of this file passed for the
      // wrong reason: the provider never got the chance to misbehave.
      await assert.rejects(
        runTurn({
          script: [
            { kind: 'tools', calls: [{ callId: 'c1', toolId: 'delete-everything', args: {} }] },
            { kind: 'answer', reply: 'không tới được đây' },
          ],
        }),
        (error: { code?: string }) => error.code === 'policy_rejected'
      );
    }],

    ['a call whose arguments cannot be parsed is answered as a tool error, not left dangling', async () => {
      // What the runtime accepts as a *replay* and what the tool's own schema accepts are layered:
      // a non-array `queries` gets through the message shape check, then fails the tool schema inside
      // `executeTool`. Either way the model gets an answer and the turn continues — that is the
      // property under test, not which layer caught it.
      let searches = 0;
      const { result, record } = await runTurn({
        search: async () => { searches++; return [track('t1')]; },
        script: [
          { kind: 'tools', calls: [{ callId: 'c1', toolId: SEARCH, args: { queries: 'một xâu, không phải mảng' } }] },
          { kind: 'answer', reply: 'Mình cần danh sách từ khoá.' },
        ],
      });
      assert.equal(searches, 0, 'the catalogue was never touched');
      assert.equal((result.value as { reply: string }).reply, 'Mình cần danh sách từ khoá.');
      const toolMessage = record[record.length - 1].messages.filter((message) => message.role === 'tool')[0];
      assert.ok(toolMessage, 'the call was answered rather than left dangling');
      assert.equal(typeof JSON.parse(contentOf(toolMessage)).error, 'string');
    }],

    ['a proposal naming an ID that was never searched is refused with a reason the model can act on', async () => {
      const { result, record, offered } = await runTurn({
        script: [
          { kind: 'tools', calls: [{ callId: 'c1', toolId: PROPOSE, args: { trackIds: ['made-up-1'] } }] },
          { kind: 'answer', reply: 'Mình cần tìm trước đã.' },
        ],
      });
      assert.equal(offered, undefined, 'nothing was offered to the person');
      assert.equal((result.value as { proposal?: unknown }).proposal, undefined);
      const payload = JSON.parse(contentOf(record[record.length - 1].messages.filter((m) => m.role === 'tool')[0]));
      assert.equal(payload.result.accepted, false);
      assert.match(String(payload.result.reason), /search first/i);
    }],

    ['tool rounds are capped: tools are withdrawn, and the model is made to answer', async () => {
      // The cap is the design, so the test is about what happens *at* the cap: after the allowed
      // tool rounds the agent asks for an answer with no tools on the table at all. A model that
      // keeps emitting tool calls when none were offered would be malformed, not stubborn.
      const endless: Step = { kind: 'tools', calls: [{ callId: 'loop', toolId: SEARCH, args: { queries: ['nữa'] } }] };
      const calls: Array<{ offered: boolean }> = [];
      const { result } = await runTurn({
        search: async () => [track('t1')],
        script: [endless, endless, endless, endless, { kind: 'answer', reply: 'Thôi, mình trả lời luôn.' }],
        observe: (request) => calls.push({ offered: !!request.tools?.length }),
      });
      assert.equal((result.value as { reply: string }).reply, 'Thôi, mình trả lời luôn.');
      assert.equal(calls.length, 5, 'five provider calls: four tool rounds and the forced answer');
      assert.equal(calls[calls.length - 1].offered, false, 'the last call has no tools, so answering is the only option');
      assert.ok((result.value as { toolCallCount: number }).toolCallCount <= 8);
    }],

    ['a provider that returns tool calls when none were offered is refused, not executed', async () => {
      // Structural guard: the reply-or-call contract is checked against the tools that were
      // actually declared for that request, not against the feature's allowlist in the abstract.
      await assert.rejects(
        runTurn({
          script: [
            { kind: 'tools', calls: [{ callId: 'c1', toolId: SEARCH, args: { queries: ['a'] } }] },
            { kind: 'tools', calls: [{ callId: 'c2', toolId: SEARCH, args: { queries: ['b'] } }] },
            { kind: 'tools', calls: [{ callId: 'c3', toolId: SEARCH, args: { queries: ['c'] } }] },
            { kind: 'tools', calls: [{ callId: 'c4', toolId: SEARCH, args: { queries: ['d'] } }] },
            // The forced-answer round, where the model has no tools at all, misbehaves anyway.
            { kind: 'tools', calls: [{ callId: 'c5', toolId: SEARCH, args: { queries: ['e'] } }] },
          ],
        }),
        (error: { code?: string }) => error.code === 'policy_rejected'
      );
    }],
    ['the agent asks for its answer one round before the runtime would refuse a call', async () => {
      // `maxProviderCalls` is 5. The loop used to allow four tool rounds plus a fifth call for the
      // answer, which the runtime refused as `policy_rejected` — so a busy turn ended in "blocked by
      // the data policy" instead of words. The arithmetic is now derived from the budget.
      const endless: Step = { kind: 'tools', calls: [{ callId: 'loop', toolId: SEARCH, args: { queries: ['nữa'] } }] };
      const offered: boolean[] = [];
      const { result } = await runTurn({
        search: async () => [track('t1')],
        // Four tool rounds, then the answer the agent has to ask for because the budget is spent.
        script: [endless, endless, endless, endless, { kind: 'answer', reply: 'Xong, mình trả lời bằng lời.' }],
        observe: (request) => offered.push(!!request.tools?.length),
      });
      assert.equal(offered.length, 5, 'ordinary chat stays at five calls; only a verified queue goal may use two extra');
      assert.ok(offered.length <= aiDjAgentFeature.budget.maxProviderCalls);
      assert.equal(offered[offered.length - 1], false, 'the last call asks for prose');
      assert.equal((result.value as { reply: string }).reply, 'Xong, mình trả lời bằng lời.');
    }],
  ];

  let failed = 0;
  for (const [name, run] of tests) {
    try { await run(); console.log(`✓ ${name}`); }
    catch (error) { failed++; console.error(`✗ ${name}`, error); }
  }
  console.log(`${tests.length - failed}/${tests.length} passed`);
  if (failed) process.exitCode = 1;
}

void main();
