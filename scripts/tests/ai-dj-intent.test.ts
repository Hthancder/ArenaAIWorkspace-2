import assert from 'node:assert/strict';
import { AI_DJ_MAX_REQUEST_DEADLINE_MS, AI_DJ_REQUEST_DEADLINE_MS, aiDjFeature, aiDjInputSchema, aiDjIntentSchema } from '../../src/services/ai-dj/intent';
import { AI_DJ_SEARCH_FEATURE_ID, aiDjCatalogSearchTool, aiDjSearchFeature, createAiDjCatalogSearchSessionId, hasActiveAiDjCatalogSearchSession, registerAiDjCatalogSearchSession } from '../../src/services/ai-dj/searchTool';
import { AiFeatureRegistry } from '../../src/services/ai/registry/featureRegistry';
import type { AiFeatureRuntime, AiGenerationRequest } from '../../src/services/ai/contracts/types';

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['AI DJ input validates prompt length and refuses accessor payloads without evaluating them', async () => {
      const base = {
        prompt: 'x'.repeat(500), target: 'auto', useListeningTaste: false,
        avoidRecentlyPlayed: false, explicitMode: 'default', sources: ['itunes'],
      };
      assert.equal(aiDjInputSchema.parse(base).ok, true);
      assert.equal(aiDjInputSchema.parse({ ...base, systemPrompt: 'a'.repeat(4_000) }).ok, true);
      assert.equal(aiDjInputSchema.parse({ ...base, systemPrompt: 'a'.repeat(4_001) }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, temperature: 1.1 }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, personalContext: { appLanguage: 'vi', localTime: 'Thứ tư, 19:30', tasteProfile: {
        windowDays: 90, playCount: 4, topArtists: ['Nghệ sĩ A'], topGenres: ['Indie'], favoriteTracks: [], recentlyPlayed: [], likedTracks: [],
      } } }).ok, true);
      assert.equal(aiDjInputSchema.parse({ ...base, personalContext: { appLanguage: 'vi', tasteProfile: { windowDays: 90, playCount: 0, topArtists: [], topGenres: [], favoriteTracks: [], recentlyPlayed: [], likedTracks: [], streamUrl: 'https://private' } } }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, target: 180 }).ok, true);
      assert.equal(aiDjInputSchema.parse({ ...base, target: 181 }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, prompt: `${base.prompt}x` }).ok, false);
      let getterInvoked = false;
      const hostile = Object.defineProperty({}, 'prompt', { enumerable: true, get() { getterInvoked = true; return 'jazz'; } });
      assert.equal(aiDjInputSchema.parse(hostile).ok, false);
      assert.equal(getterInvoked, false);
    }],
    ['memory notes are bounded, trimmed, and declared as a data category when sent', async () => {
      const base = {
        prompt: 'jazz cho buổi tối', target: 'auto', useListeningTaste: false,
        avoidRecentlyPlayed: false, explicitMode: 'default', sources: ['itunes'],
      };
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: ['  thích bossa  ', 'không thích nhạc buồn'] }).ok, true);
      const parsed = aiDjInputSchema.parse({ ...base, memoryNotes: ['  thích bossa  '] });
      assert.equal(parsed.ok, true);
      if (parsed.ok) assert.deepEqual(parsed.value.memoryNotes, ['thích bossa']);
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: Array.from({ length: 21 }, (_, i) => `note ${i}`) }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: Array.from({ length: 20 }, (_, i) => `note ${i}`) }).ok, true);
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: ['   '] }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: ['x'.repeat(161)] }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: ['ok', ''] }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, memoryNotes: 'không phải mảng' }).ok, false);

      let captured: readonly unknown[] = [];
      const runtime = {
        generate: async (request: AiGenerationRequest) => {
          captured = request.messages;
          return {
            status: 'completed' as const,
            output: {
              summary: 'jazz', searchTerms: ['jazz'], proposedExclusions: [], uncertainties: [],
              needsClarification: false, clarificationQuestion: null,
            },
          };
        },
      } as unknown as AiFeatureRuntime;
      await aiDjFeature.run({ ...base, memoryNotes: ['  thích bossa  '] } as never, runtime);
      const text = captured.map((message) => (message as { content: string }).content).join('\n');
      assert.ok(text.includes('savedTasteNotes') && text.includes('thích bossa'));
      assert.equal(text.includes('  thích bossa  '), false);
    }],
    ['intent parser accepts simple model output and normalizes it to bounded app-owned fields', async () => {
      const valid = {
        summary: 'Nhạc indie Việt', searchTerms: ['indie Viet', 'Vietnam indie'],
        proposedExclusions: ['Artist X'], uncertainties: [], needsClarification: true,
        clarificationQuestion: 'Bạn muốn loại trừ nghệ sĩ nào?',
      };
      assert.equal(aiDjIntentSchema.parse(valid).ok, true);
      const extraFields = aiDjIntentSchema.parse({ ...valid, inventedTracks: [{ id: 'fake' }] });
      assert.equal(extraFields.ok, true);
      if (extraFields.ok) assert.equal('inventedTracks' in extraFields.value, false);
      const noQuestion = aiDjIntentSchema.parse({ ...valid, needsClarification: true, clarificationQuestion: null });
      assert.equal(noQuestion.ok, true);
      if (noQuestion.ok) assert.equal(noQuestion.value.needsClarification, false);
      const shortModel = aiDjIntentSchema.parse({ summary: 'Vietnam indie rock', searchTerms: 'Vietnamese indie rock', needsClarification: false });
      assert.equal(shortModel.ok, true);
      if (shortModel.ok) {
        assert.deepEqual(shortModel.value.searchTerms, ['Vietnamese indie rock']);
        assert.deepEqual(shortModel.value.proposedExclusions, []);
        assert.deepEqual(shortModel.value.uncertainties, []);
      }
      const oldArrayOutput = aiDjIntentSchema.parse({ ...valid, searchTerms: ['a', 'b', 'c'] });
      assert.equal(oldArrayOutput.ok, true);
      if (oldArrayOutput.ok) assert.deepEqual(oldArrayOutput.value.searchTerms, ['a', 'b', 'c']);
      const providerSchema = aiDjIntentSchema.jsonSchema as any;
      assert.deepEqual(providerSchema.required, Object.keys(providerSchema.properties));
      assert.equal(providerSchema.properties.searchTerms.type, 'array');
      assert.equal(providerSchema.properties.searchTerms.maxItems, 4);
      assert.deepEqual(providerSchema.properties.clarificationQuestion.type, ['string', 'null']);
    }],
    ['feature registry accepts the provider-neutral contract and enforces one call/no tools', async () => {
      const registry = new AiFeatureRegistry();
      registry.register(aiDjFeature);
      registry.register(aiDjSearchFeature);
      registry.seal();
      assert.equal(registry.get('ai-dj')?.budget.maxProviderCalls, 1);
      assert.equal(registry.get(AI_DJ_SEARCH_FEATURE_ID)?.budget.maxToolCalls, 1);
      assert.deepEqual(registry.get(AI_DJ_SEARCH_FEATURE_ID)?.allowedToolIds, ['search-ai-dj-catalog']);
      assert.equal(registry.get('ai-dj')?.budget.deadlineMs, AI_DJ_MAX_REQUEST_DEADLINE_MS);
      assert.ok(AI_DJ_REQUEST_DEADLINE_MS >= 30_000);
      assert.deepEqual(registry.get('ai-dj')?.allowedToolIds, []);

      const input = aiDjInputSchema.parse({
        prompt: 'indie Viet', personalContext: { appLanguage: 'vi', localTime: '19:30', tasteProfile: {
          windowDays: 90, playCount: 3, topArtists: ['Nghệ sĩ A'], topGenres: ['Indie'], favoriteTracks: [], recentlyPlayed: [], likedTracks: [],
        } }, target: 'auto', useListeningTaste: true,
        avoidRecentlyPlayed: true, explicitMode: 'default', sources: ['itunes'], systemPrompt: 'Prefer broad artist-based queries.', temperature: 0.6,
      });
      assert.equal(input.ok, true);
      if (!input.ok) return;
      let callCount = 0;
      let captured: AiGenerationRequest | undefined;
      const runtime = {
        requestId: 'intent-test', featureId: 'ai-dj', signal: new AbortController().signal,
        deadlineAt: Date.now() + 6_000,
        generate: async (request: AiGenerationRequest) => {
          callCount++;
          captured = request;
          return { status: 'completed' as const, output: {
            summary: 'Indie Việt', searchTerms: ['indie Viet'], proposedExclusions: [],
            uncertainties: [], needsClarification: false,
          } };
        },
        executeTool: async () => { throw new Error('feature must not invoke tools'); },
      } as unknown as AiFeatureRuntime;
      const result = await aiDjFeature.run(input.value, runtime);
      assert.equal(callCount, 1);
      assert.equal(result.searchTerms[0], 'indie Viet');
      assert.deepEqual(captured?.dataCategories, ['prompt', 'local_preference', 'listening_history']);
      assert.match(captured?.messages[2]?.content || '', /Nghệ sĩ A/);
      assert.match(captured?.messages[2]?.content || '', /19:30/);
      assert.equal(JSON.stringify(captured).includes('streamUrl'), false);
      assert.equal(captured?.tools, undefined);
      assert.equal(captured?.messages[0]?.content, 'Prefer broad artist-based queries.');
      assert.match(captured?.messages[1]?.content || '', /Return the exact structured response/);
      assert.equal(captured?.temperature, 0.6);
      assert.equal(JSON.stringify(captured).includes('useListeningTaste'), false);
      assert.equal(JSON.stringify(captured).includes('avoidRecentlyPlayed'), false);
    }],
    ['catalogue tool session enforces the exact confirmed terms/sources and is one-shot', async () => {
      const sessionId = createAiDjCatalogSearchSessionId();
      const fakeResult = {
        candidates: [{ track: { id: 'real-track' }, matches: [] }],
        sources: [{ sourceId: 'itunes', status: 'success', resultCount: 1, latencyMs: 1 }],
        cancelled: false, timedOut: false,
      } as any;
      const session = registerAiDjCatalogSearchSession(
        { sessionId, queries: ['confirmed artist'], sources: ['itunes'] },
        async () => fakeResult
      );
      assert.equal(hasActiveAiDjCatalogSearchSession(), true);
      const context = { requestId: 'tool-test', featureId: AI_DJ_SEARCH_FEATURE_ID, signal: new AbortController().signal, deadlineAt: Date.now() + 1_000 } as any;
      await assert.rejects(
        aiDjCatalogSearchTool.execute({ sessionId, queries: ['invented query'], sources: ['itunes'] }, context),
        (error: any) => error.code === 'policy_rejected'
      );
      const summary = await aiDjCatalogSearchTool.execute({ sessionId, queries: ['confirmed artist'], sources: ['itunes'] }, context);
      assert.deepEqual(summary, { candidateCount: 1, sourceCount: 1, cancelled: false, timedOut: false });
      assert.equal(session.getResult(), fakeResult);
      await assert.rejects(
        aiDjCatalogSearchTool.execute({ sessionId, queries: ['confirmed artist'], sources: ['itunes'] }, context),
        (error: any) => error.code === 'policy_rejected'
      );
      session.dispose();
      assert.equal(hasActiveAiDjCatalogSearchSession(), false);
    }],
    ['search feature dispatches exactly the registered required tool, not model-authored actions', async () => {
      let dispatched = 0;
      const input = {
        sessionId: createAiDjCatalogSearchSessionId(), queries: ['artist title'], sources: ['itunes' as const],
      };
      const runtime = {
        requestId: 'tool-flow', featureId: AI_DJ_SEARCH_FEATURE_ID, signal: new AbortController().signal,
        deadlineAt: Date.now() + 5_000,
        generate: async (request: AiGenerationRequest) => {
          assert.deepEqual(request.tools, ['search-ai-dj-catalog']);
          assert.equal(request.toolChoice, 'required');
          return { status: 'tool_calls' as const, calls: [{ callId: 'call-1', toolId: 'search-ai-dj-catalog', args: input }] };
        },
        executeTool: async (toolId: string, args: unknown) => {
          dispatched++;
          assert.equal(toolId, 'search-ai-dj-catalog');
          assert.deepEqual(args, input);
          return { candidateCount: 1, sourceCount: 1, cancelled: false, timedOut: false };
        },
      } as unknown as AiFeatureRuntime;
      const result = await aiDjSearchFeature.run(input, runtime);
      assert.deepEqual(result, { completed: true });
      assert.equal(dispatched, 1);
    }],
    ['model-authored track fields are discarded; only normalized intent leaves the feature', async () => {
      const input = {
        prompt: 'lofi', target: 'auto' as const, useListeningTaste: false,
        avoidRecentlyPlayed: false, explicitMode: 'default' as const, sources: ['itunes' as const],
      };
      const runtime = {
        requestId: 'extra-output',
        generate: async () => ({ status: 'completed' as const, output: {
          summary: 'lofi', searchTerms: 'lofi', proposedExclusions: [], uncertainties: [],
          needsClarification: false, tracks: [{ id: 'fabricated-track' }],
        } }),
      } as unknown as AiFeatureRuntime;
      const result = await aiDjFeature.run(input, runtime);
      assert.deepEqual(result.searchTerms, ['lofi']);
      assert.equal('tracks' in result, false);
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
