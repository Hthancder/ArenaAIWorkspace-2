import assert from 'node:assert/strict';
import { AI_DJ_REQUEST_DEADLINE_MS, aiDjFeature, aiDjInputSchema, aiDjIntentSchema } from '../../src/services/ai-dj/intent';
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
      assert.equal(aiDjInputSchema.parse({ ...base, target: 180 }).ok, true);
      assert.equal(aiDjInputSchema.parse({ ...base, target: 181 }).ok, false);
      assert.equal(aiDjInputSchema.parse({ ...base, prompt: `${base.prompt}x` }).ok, false);
      let getterInvoked = false;
      const hostile = Object.defineProperty({}, 'prompt', { enumerable: true, get() { getterInvoked = true; return 'jazz'; } });
      assert.equal(aiDjInputSchema.parse(hostile).ok, false);
      assert.equal(getterInvoked, false);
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
      if (oldArrayOutput.ok) assert.deepEqual(oldArrayOutput.value.searchTerms, ['a', 'b']);
      const providerSchema = aiDjIntentSchema.jsonSchema as any;
      assert.deepEqual(providerSchema.required, Object.keys(providerSchema.properties));
      assert.equal(providerSchema.properties.searchTerms.type, 'string');
      assert.deepEqual(providerSchema.properties.clarificationQuestion.type, ['string', 'null']);
    }],
    ['feature registry accepts the provider-neutral contract and enforces one call/no tools', async () => {
      const registry = new AiFeatureRegistry();
      registry.register(aiDjFeature);
      registry.seal();
      assert.equal(registry.get('ai-dj')?.budget.maxProviderCalls, 1);
      assert.equal(registry.get('ai-dj')?.budget.deadlineMs, AI_DJ_REQUEST_DEADLINE_MS);
      assert.ok(AI_DJ_REQUEST_DEADLINE_MS >= 30_000);
      assert.deepEqual(registry.get('ai-dj')?.allowedToolIds, []);

      const input = aiDjInputSchema.parse({
        prompt: 'indie Viet', target: 'auto', useListeningTaste: true,
        avoidRecentlyPlayed: true, explicitMode: 'default', sources: ['itunes'],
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
      assert.deepEqual(captured?.dataCategories, ['prompt']);
      assert.equal(captured?.tools, undefined);
      assert.equal(JSON.stringify(captured).includes('useListeningTaste'), false);
      assert.equal(JSON.stringify(captured).includes('avoidRecentlyPlayed'), false);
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
