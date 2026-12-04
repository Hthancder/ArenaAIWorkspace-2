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
const monotonicNow = () => globalThis.performance?.now?.() ?? Date.now();
const request: NormalizedGenerationRequest = {
  schemaId: 'ai-dj-intent', schemaVersion: 1,
  messages: [{ role: 'user', content: 'make a mix' }],
  dataCategories: ['prompt'], temperature: 0.6, maxOutputBytes: 4096,
  responseSchema: { type: 'object', additionalProperties: false },
};

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['API keys and custom header secrets stay in secure native storage and memory-only on web', async () => {
      const persisted = new Map<string, string>();
      let nativeCalls = 0;
      const secure = {
        isAvailableAsync: async () => true,
        getItemAsync: async (key: string) => { assert.match(key, /^[A-Za-z0-9._-]+$/); nativeCalls++; return persisted.get(key) || null; },
        setItemAsync: async (key: string, value: string) => { assert.match(key, /^[A-Za-z0-9._-]+$/); nativeCalls++; persisted.set(key, value); },
        deleteItemAsync: async (key: string) => { assert.match(key, /^[A-Za-z0-9._-]+$/); nativeCalls++; persisted.delete(key); },
      } as any;
      const web = createAiApiKeyStore('web', secure);
      await web.set('web-secret');
      await web.setCustomHeaders([{ name: 'x-api-key', value: 'web-header-secret' }]);
      assert.equal(await web.get(), 'web-secret');
      assert.deepEqual(await web.getCustomHeaders(), [{ name: 'x-api-key', value: 'web-header-secret' }]);
      assert.equal(web.persistentSecurely, false);
      assert.equal(nativeCalls, 0);
      const native = createAiApiKeyStore('ios', secure);
      await native.set('native-secret');
      await native.setCustomHeaders([{ name: 'x-api-key', value: 'native-header-secret' }]);
      assert.equal(await native.get(), 'native-secret');
      assert.deepEqual(await native.getCustomHeaders(), [{ name: 'x-api-key', value: 'native-header-secret' }]);
      assert.equal(native.persistentSecurely, true);
      assert.equal(nativeCalls, 4);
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
      let tenantHeader = '';
      const models = await fetchCustomProviderModels(config({ customHeaderNames: ['x-tenant'] }), 'test-secret', {
        fetchImpl: (async (url: RequestInfo | URL, init?: RequestInit) => {
          requested = String(url);
          authorization = new Headers(init?.headers).get('authorization') || '';
          tenantHeader = new Headers(init?.headers).get('x-tenant') || '';
          return jsonResponse({ data: [
            { id: 'model-a', name: 'Model A' }, { id: 'model-a', name: 'Duplicate' },
            { id: 'org/model-b' }, { id: '../unsafe' }, { id: 123 },
          ] });
        }) as typeof fetch,
      }, [{ name: 'x-tenant', value: 'tenant-42' }]);
      assert.equal(requested, 'https://ai.example.test/v1/models');
      assert.equal(authorization, 'Bearer test-secret');
      assert.equal(tenantHeader, 'tenant-42');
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
      assert.equal((await adapter.capabilities()).proposedToolCalls, true);
      const response = await adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 3_000,
        requestId: 'req1', attempt: 1, modelId: 'model-a',
      });
      assert.equal(sentUrl, 'https://ai.example.test/v1/chat/completions');
      assert.equal(sentHeaders.get('authorization'), 'Bearer private-key');
      assert.equal(sentBody.model, 'model-a');
      assert.equal(sentBody.temperature, 0.6);
      assert.equal(sentBody.response_format.json_schema.schema.type, 'object');
      assert.equal(JSON.stringify(sentBody).includes('private-key'), false);
      assert.deepEqual(response, { status: 'completed', output: { searchTerms: ['jazz'] } });
    }],
    ['Responses API uses /responses, structured output, and configured custom header secrets', async () => {
      let sentUrl = '';
      let sentHeaders = new Headers();
      let sentBody: any;
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config({ apiFormat: 'responses', customHeaderNames: ['x-project-key'] })) },
        { getApiKey: async () => undefined, getCustomHeaders: async () => [
          { name: 'x-project-key', value: 'secret-project' },
          { name: 'x-not-configured', value: 'must-not-send' },
        ] },
        (async (url: RequestInfo | URL, init?: RequestInit) => {
          sentUrl = String(url);
          sentHeaders = new Headers(init?.headers);
          sentBody = JSON.parse(String(init?.body));
          return jsonResponse({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ searchTerms: ['ambient'] }) }] }] });
        }) as typeof fetch
      );
      const response = await adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 3_000,
        requestId: 'responses-1', attempt: 1, modelId: 'model-a',
      });
      assert.equal(sentUrl, 'https://ai.example.test/v1/responses');
      assert.equal(sentHeaders.get('x-project-key'), 'secret-project');
      assert.equal(sentHeaders.has('x-not-configured'), false);
      assert.equal(sentBody.text.format.type, 'json_schema');
      assert.equal(sentBody.model, 'model-a');
      assert.equal(sentBody.temperature, 0.6);
      assert.equal(JSON.stringify(sentBody).includes('secret-project'), false);
      assert.deepEqual(response, { status: 'completed', output: { searchTerms: ['ambient'] } });
    }],
    ['Chat Completions maps app-owned tools to strict function calls and normalizes the model proposal', async () => {
      let sentBody: any;
      const toolRequest: NormalizedGenerationRequest = {
        ...request,
        tools: [{ id: 'search-ai-dj-catalog', description: 'Search confirmed catalogue terms', inputSchema: {
          type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' } },
        } }],
        toolChoice: 'required',
      };
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config()) },
        { getApiKey: async () => undefined },
        (async (_url: RequestInfo | URL, init?: RequestInit) => {
          sentBody = JSON.parse(String(init?.body));
          return jsonResponse({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{
            id: 'call-1', type: 'function', function: { name: 'search-ai-dj-catalog', arguments: '{"query":"jazz"}' },
          }] } }] });
        }) as typeof fetch
      );
      const response = await adapter.generate(toolRequest, {
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 3_000,
        requestId: 'tool-chat-1', attempt: 1, modelId: 'model-a',
      });
      assert.equal(sentBody.tool_choice, 'required');
      assert.equal(sentBody.parallel_tool_calls, false);
      assert.equal('response_format' in sentBody, false);
      assert.equal(sentBody.tools[0].function.strict, true);
      assert.deepEqual(response, { status: 'tool_calls', calls: [{ callId: 'call-1', toolId: 'search-ai-dj-catalog', args: { query: 'jazz' } }] });
    }],
    ['Responses API maps app-owned tools and normalizes function_call output', async () => {
      let sentBody: any;
      const toolRequest: NormalizedGenerationRequest = {
        ...request,
        tools: [{ id: 'search-ai-dj-catalog', description: 'Search confirmed catalogue terms', inputSchema: {
          type: 'object', additionalProperties: false, required: ['query'], properties: { query: { type: 'string' } },
        } }],
        toolChoice: 'required',
      };
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config({ apiFormat: 'responses' })) },
        { getApiKey: async () => undefined },
        (async (_url: RequestInfo | URL, init?: RequestInit) => {
          sentBody = JSON.parse(String(init?.body));
          return jsonResponse({ status: 'completed', output: [{
            type: 'function_call', call_id: 'call-r1', name: 'search-ai-dj-catalog', arguments: '{"query":"ambient"}',
          }] });
        }) as typeof fetch
      );
      const response = await adapter.generate(toolRequest, {
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 3_000,
        requestId: 'tool-responses-1', attempt: 1, modelId: 'model-a',
      });
      assert.equal(sentBody.tool_choice, 'required');
      assert.equal(sentBody.parallel_tool_calls, false);
      assert.equal('text' in sentBody, false);
      assert.equal(sentBody.tools[0].strict, true);
      assert.deepEqual(response, { status: 'tool_calls', calls: [{ callId: 'call-r1', toolId: 'search-ai-dj-catalog', args: { query: 'ambient' } }] });
    }],
    ['provider config defaults old saved endpoints to Chat Completions and rejects unsafe headers', async () => {
      const old = normalizeCustomProviderConfig(config({ apiFormat: undefined, customHeaderNames: undefined }));
      assert.equal(old?.apiFormat, 'chat_completions');
      assert.deepEqual(old?.customHeaderNames, []);
      assert.equal(normalizeCustomProviderConfig(config({ customHeaderNames: ['Content-Length'] })), undefined);
      assert.equal(normalizeCustomProviderConfig(config({ customHeaderNames: ['x-a', 'X-A'] })), undefined);
      assert.equal(normalizeCustomProviderConfig(config({ apiFormat: 'legacy-completions' })), undefined);
      assert.equal(validateCustomEndpoint('https://provider.example/v1/responses'), undefined);
    }],
    ['secure storage failures are safely classified without echoing native error text', async () => {
      const broken = createAiApiKeyStore('ios', {
        isAvailableAsync: async () => true,
        getItemAsync: async () => null,
        setItemAsync: async () => { throw Object.assign(new Error('secret-bearing-native-detail'), { code: 'E_KEYCHAIN_DENIED' }); },
        deleteItemAsync: async () => undefined,
      });
      await assert.rejects(broken.set('key'), (error: any) => error.code === 'secure_storage_unavailable' && !error.message.includes('secret-bearing'));
    }],
    ['adapter refuses an unregistered model and does not make a network call', async () => {
      let calls = 0;
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config()) },
        { getApiKey: async () => undefined },
        (async () => { calls++; return jsonResponse({}); }) as typeof fetch
      );
      await assert.rejects(adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 1_000,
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
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 2_000,
        requestId: 'req3', attempt: 1, modelId: 'model-a',
      }), (error: any) => error.code === 'unauthorized' && !String(error.message).includes('never-echo-this'));
    }],
    ['HTTP 400 rejection is classified with safe status metadata and never exposes provider body text', async () => {
      const adapter = createCustomOpenAiCompatibleAdapter(
        { load: async () => normalizeCustomProviderConfig(config()) },
        { getApiKey: async () => 'private-key' },
        (async () => jsonResponse({ error: { message: 'private provider diagnostic' } }, 400)) as typeof fetch
      );
      await assert.rejects(adapter.generate(request, {
        signal: new AbortController().signal, deadlineAt: monotonicNow() + 2_000,
        requestId: 'req-http-400', attempt: 1, modelId: 'model-a',
      }), (error: any) => error.code === 'provider_request_rejected' && error.providerStatus === 400 &&
        !String(error.message).includes('private provider diagnostic') && !String(error.message).includes('private-key'));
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
