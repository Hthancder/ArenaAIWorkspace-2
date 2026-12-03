import assert from 'node:assert/strict';
import {
  CUSTOM_PROVIDER_ID,
  createCustomOpenAiCompatibleAdapter,
  fetchCustomProviderModels,
  normalizeCustomProviderConfig,
  validateCustomEndpoint,
} from '../../src/services/ai/providers/customOpenAiCompatible';
import type { NormalizedGenerationRequest } from '../../src/services/ai/contracts/types';
import { createAiApiKeyStore } from '../../src/services/ai/providers/apiKeyStoreCore';

const config = (overrides: Record<string, unknown> = {}) => ({
  label: 'My endpoint', baseUrl: 'https://ai.example.test/v1', modelId: 'model-a', modelMode: 'manual',
  allowInsecureHttp: false, models: [{ id: 'model-a', label: 'Model A' }], ...overrides,
});
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const request: NormalizedGenerationRequest = {
  schemaId: 'ai-dj-intent', schemaVersion: 1,
  messages: [{ role: 'user', content: 'make a mix' }],
  dataCategories: ['prompt'], maxOutputBytes: 4096,
  responseSchema: { type: 'object', additionalProperties: false },
};

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['API keys are memory-only on web and use SecureStore on native platforms', async () => {
      let persisted = '';
      let nativeCalls = 0;
      const secure = {
        getItemAsync: async () => { nativeCalls++; return persisted || null; },
        setItemAsync: async (_key: string, value: string) => { nativeCalls++; persisted = value; },
        deleteItemAsync: async () => { nativeCalls++; persisted = ''; },
      } as any;
      const web = createAiApiKeyStore('web', secure);
      await web.set('web-secret');
      assert.equal(await web.get(), 'web-secret');
      assert.equal(web.persistentSecurely, false);
      assert.equal(nativeCalls, 0);
      const native = createAiApiKeyStore('ios', secure);
      await native.set('native-secret');
      assert.equal(await native.get(), 'native-secret');
      assert.equal(native.persistentSecurely, true);
      assert.equal(nativeCalls, 2);
      await native.clear();
      assert.equal(await native.get(), undefined);
    }],
    ['custom endpoint validator requires HTTPS unless the user explicitly enables insecure HTTP', async () => {
      assert.equal(validateCustomEndpoint('https://provider.example/v1'), 'https://provider.example/v1');
      assert.equal(validateCustomEndpoint('http://provider.example/v1'), undefined);
      assert.equal(validateCustomEndpoint('http://provider.example/v1', true), 'http://provider.example/v1');
      assert.equal(validateCustomEndpoint('https://user:pass@provider.example/v1'), undefined);
      assert.equal(validateCustomEndpoint('https://provider.example/v1?api_key=secret'), undefined);
      assert.equal(validateCustomEndpoint('https://provider.example/v1/models'), undefined);
      assert.equal(validateCustomEndpoint('not a URL'), undefined);
    }],
    ['model endpoint requests use the configured bearer key and only retain bounded valid model IDs', async () => {
      let requested = '';
      let authorization = '';
      const models = await fetchCustomProviderModels(config(), 'test-secret', {
        fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
          requested = String(url);
          authorization = new Headers(init?.headers).get('authorization') || '';
          return jsonResponse({ data: [
            { id: 'model-a', name: 'Model A' }, { id: 'model-a', name: 'Duplicate' },
            { id: 'org/model-b' }, { id: '../unsafe' }, { id: 123 },
          ] });
        }) as typeof fetch,
      });
      assert.equal(requested, 'https://ai.example.test/v1/models');
      assert.equal(authorization, 'Bearer test-secret');
      assert.deepEqual(models.map((model) => model.id), ['model-a', 'org/model-b']);
    }],
    ['adapter sends only normalized schema and prompt, uses configured model, and parses structured output', async () => {
      let sentUrl = '';
      let sentHeaders = new Headers();
      let sentBody: any;
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config()) },
        { getApiKey: async () => 'private-key' },
        (async (url: RequestInfo | URL, init?: RequestInit) => {
          sentUrl = String(url);
          sentHeaders = new Headers(init?.headers);
          sentBody = JSON.parse(String(init?.body));
          return jsonResponse({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ searchTerms: ['jazz'] }) } }] });
        }) as typeof fetch
      );
      assert.equal(adapter.id, CUSTOM_PROVIDER_ID);
      assert.equal((await adapter.capabilities()).proposedToolCalls, false);
      const response = await adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: Date.now() + 3_000,
        requestId: 'req1', attempt: 1, modelId: 'model-a',
      });
      assert.equal(sentUrl, 'https://ai.example.test/v1/chat/completions');
      assert.equal(sentHeaders.get('authorization'), 'Bearer private-key');
      assert.equal(sentBody.model, 'model-a');
      assert.equal(sentBody.response_format.json_schema.schema.type, 'object');
      assert.equal(JSON.stringify(sentBody).includes('private-key'), false);
      assert.deepEqual(response, { status: 'completed', output: { searchTerms: ['jazz'] } });
    }],
    ['adapter refuses an unregistered model and does not make a network call', async () => {
      let calls = 0;
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config()) },
        { getApiKey: async () => undefined },
        (async () => { calls++; return jsonResponse({}); }) as typeof fetch
      );
      await assert.rejects(adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: Date.now() + 1_000,
        requestId: 'req2', attempt: 1, modelId: 'not-allowed',
      }), (error: any) => error.code === 'unsupported');
      assert.equal(calls, 0);
    }],
    ['provider error bodies and API keys are never returned in adapter errors', async () => {
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config()) },
        { getApiKey: async () => 'never-echo-this' },
        (async () => jsonResponse({ error: { message: 'never-echo-this' } }, 401)) as typeof fetch
      );
      await assert.rejects(adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: Date.now() + 2_000,
        requestId: 'req3', attempt: 1, modelId: 'model-a',
      }), (error: any) => error.code === 'unauthorized' && !String(error.message).includes('never-echo-this'));
    }],
    ['oversized or malformed model lists fail closed', async () => {
      await assert.rejects(fetchCustomProviderModels(config(), undefined, {
        fetchImpl: (async () => jsonResponse({ data: Array.from({ length: 2_001 }, (_, index) => ({ id: `m${index}` })) })) as typeof fetch,
      }), (error: any) => error.code === 'invalid_response');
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
