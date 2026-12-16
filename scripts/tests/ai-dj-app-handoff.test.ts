// Exercise the entry point used by the chat screen. Only the device storage, keychain and
// transport are fixtures: appRuntime, provider adapter, policy, schemas, registry, and tools are real.
import assert from 'node:assert/strict';
import type { Track } from '../../src/types/music';
import type { AiDjAgentInputV1 } from '../../src/services/ai-dj/agent';
import type { AiDjAgentToolHost } from '../../src/services/ai-dj/agentTools';
import { prepareAiDjChatContext, fitAiDjProviderRound, AI_DJ_AGENT_TOOLS as T } from '../../src/services/ai-dj/agent';
import { aiDjShareableHistory, reusableAiDjCard, normalizeSession, adoptLegacyConversation } from '../../src/services/ai-dj/sessions';
import { DEFAULT_CONTEXT_BUDGET } from '../../src/services/ai-dj/contextPlan';
import { createMemoryNote, selectMemoryNotes } from '../../src/services/ai-dj/memoryNotes';

const store = new Map<string, unknown>();
let failWrites = false;
function standIn(path: string, exports: unknown) {
  const id = require.resolve(path);
  require.cache[id] = { id, filename: id, loaded: true, exports } as NodeModule;
}
// The recipe workspace uses raw checked, non-backed-up local storage for per-stage CAS.
const mixKv=new Map<string,string>();
const archive='@holysic/ai/ai_dj_sessions_v1';
standIn('@react-native-async-storage/async-storage',{getItem:async(k:string)=>k===archive?(store.has(k)?JSON.stringify(store.get(k)):null):mixKv.get(k)??null,
  setItem:async(k:string,v:string)=>{mixKv.set(k,v);},removeItem:async(k:string)=>{mixKv.delete(k);}});
standIn('../../src/services/storage/store', { appDurable: {
  async read(key: string, options: { fallback: unknown; validate(v: unknown): boolean }) {
    const v = store.get(key);
    return store.has(key) && options.validate(v)
      ? { value: structuredClone(v), source: 'stored' } : { value: options.fallback, source: 'empty' };
  },
  async writeChecked(key: string, value: unknown) { if (failWrites) return false; store.set(key, structuredClone(value)); return true; },
  async removeChecked(key: string) { store.delete(key); return true; },
  async remove(key: string) { store.delete(key); },
} });
let savedKey: string | undefined;
let savedHeaders: { name: string; value: string }[] = [];
standIn('../../src/services/ai/providers/secureApiKeyStore', { aiApiKeyStore: {
  get: async () => savedKey, getCustomHeaders: async () => savedHeaders,
  clear: async () => { savedKey = undefined; },
  setCustomHeaders: async (v: typeof savedHeaders) => { savedHeaders = v; },
} });
let expectedBase = 'https://dj.invalid/v1', expectedRoute = 'chat/completions';
let lastHeaders = new Headers();
type Body = { temperature?:number; max_tokens?: number; max_output_tokens?: number; messages: { role: string; content: string | null; tool_call_id?: string }[]; tools?: { function: { name: string } }[] };
const bodies: Body[] = [];
let script: ((body: Body) => unknown)[] = [];
const answer = () => ({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ reply: 'Here is the set.', searched: false, toolCallCount: 0 }) } }] });
const call = (name: string, args: unknown) => () => ({ choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ id: 'call-' + bodies.length, type: 'function', function: { name, arguments: JSON.stringify(args) } }] } }] });
globalThis.fetch = async (url, init) => {
  assert.equal(init?.redirect, 'error');
  lastHeaders = new Headers(init?.headers);
  if (String(url).endsWith('/models')) {
    assert.equal(String(url), expectedBase + '/models');
    return Response.json({ data: [{ id: 'manual-model' }] });
  }
  assert.equal(String(url), expectedBase + '/' + expectedRoute);
  const body = JSON.parse(String(init?.body)) as Body;
  bodies.push(body);
  const next = script.shift();
  assert.ok(next, 'no additional provider calls');
  const packet=await next(body);
  if(packet instanceof Response)return packet;
  return new Response(JSON.stringify(packet), { headers: { 'Content-Type': 'application/json' } });
};
require('../../src/services/net/aiAvailability').publishAiConnection(true);
const app: typeof import('../../src/services/ai/appRuntime') = require('../../src/services/ai/appRuntime');
const tracks = Array.from({ length: 30 }, (_, i) => ({
  id: 'file:///private/track-' + i, title: 'Track ' + i, artist: 'Artist', artists: ['Artist'], durationSec: 123,
  artworkUrl: 'https://private.invalid/art', streamUrl: 'https://private.invalid/audio',
})) as Track[];
let hostCalls: string[] = [];
const host: AiDjAgentToolHost = {
  async search() { hostCalls.push('search'); return tracks; },
  async nowPlaying() { hostCalls.push('now'); return { title: 'Private current track', artist: 'Private artist' }; },
  upcoming() { hostCalls.push('queue'); return tracks; },
  previousProposal() { hostCalls.push('previous'); return [tracks[7], tracks[3]]; },
  resolve(ids) { return ids.flatMap((id) => tracks.filter((track) => track.id === id)); },
  async offer(rows) { hostCalls.push('offer'); return { proposalId: 'proposal', tracks: rows }; },
};
const base: AiDjAgentInputV1 = { message: 'Find music', history: [], context: { appLanguage: 'en', sources: ['itunes'] } };
const run = (input: AiDjAgentInputV1 = base, h = host) => app.runAiDjAgentTurn(input, h);
const reset = (...steps: typeof script) => { script = steps; hostCalls = []; bodies.length = 0; };
const setup = () => app.saveAiDjProviderConfig({
  label: 'Offline test', baseUrl: 'https://dj.invalid/v1', modelMode: 'manual', apiFormat: 'chat_completions',
  modelId: 'manual-model', models: [], customHeaderNames: [], allowInsecureHttp: false,
});
const lastTool = (body: Body) => JSON.parse(body.messages.filter((m) => m.role === 'tool').at(-1)!.content!);
let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) { await fn(); ++passed; console.log('✓ ' + name); }

// Extended workflow: the mock endpoint chooses the next tool from the *actual* results
// on the wire. The host is local and never implements a write, only preview construction.
async function exerciseSavedMusicWorkflow() {
  async function readDeniedOrPlainReply(turn: ReturnType<typeof run>) {
    try { assert.equal((await turn).value.proposal, undefined, 'no action card on an unauthorized read'); }
    catch (error) {
      // Refusal before transport or a safe text-only tool denial are both valid. Do not hide a
      // schema, adapter or assertion error just because this is a privacy-negative test.
      assert.ok(['consent_required', 'policy_rejected', 'cancelled'].includes((error as { code?: string })?.code ?? ''),
        error instanceof Error ? error.message : 'unexpected refusal');
    }
  }
  const libraryArgs = { collection: 'liked' as const, query: '', playlistName: '' };
  const privateRow = { ...tracks[0], id: 'file:///personal/device/never-send-this',
    title: 'Family Session No. 7', artist: 'Mira', artists: ['Mira'], streamUrl: 'https://other-private.invalid/stream' };
  const context = { ...base.context, shareLibrary: true, sharePlayback: true };
  const request = { ...base, message: 'Make a preview with one liked track and night jazz from the catalogue.', context };
  const queries: string[][] = [];
  const localHost: AiDjAgentToolHost = {
    ...host,
    async search(q) { hostCalls.push('search'); queries.push([...q]); return [tracks[1]]; },
    async savedTracks() { hostCalls.push('saved'); return { status: 'ok', tracks: [privateRow], origin: { collection: 'liked' } }; },
    resolve: (ids) => ids.flatMap(id => [privateRow, tracks[1]].filter(t => t.id === id)),
    async offer(rows, note) { hostCalls.push('offer'); return { proposalId: 'mixed-preview', tracks: rows, note }; },
  };
  await test('scoped mixed fit preserves the saved origin after one premature answer and never exposes private IDs',async()=>{
    await app.grantAiDjPromptConsent({shareLibrary:true});
    const selection={trackIds:['t1','t2'],count:2,minSeconds:246,maxSeconds:246,distinctArtists:false,pins:[{id:'t1',position:2}]};
    reset(body=>{
      assert(!body.tools?.some(t=>t.function.name===T.fit));return call(T.library,libraryArgs)();
    },body=>{
      assert(body.tools?.some(t=>t.function.name===T.fit));
      return call(T.search,{queries:['night jazz']})();
    },call(T.fit,selection),body=>{
      assert.deepEqual(lastTool(body).result,{status:'matched',trackIds:['t2','t1'],positions:[2],seconds:246,distinctArtists:false});
      return answer();
    },body=>{
      assert.match(body.messages.at(-1)?.content??'',/exact matched/);
      return call(T.propose,{trackIds:['t2','t1'],note:''})();
    },answer);
    const out=await run({...request,message:'Prepare two songs in 4:06. Try night jazz; close with a favourite.'},localHost);
    assert.deepEqual(hostCalls,['saved','search','offer']);
    assert.deepEqual(out.value.proposal?.tracks.map(t=>t.id),[tracks[1].id,privateRow.id]);
    assert.deepEqual(out.value.proposal?.libraryTrackOrigins,[{trackId:privateRow.id,collection:'liked'}]);
    assert.match(out.value.reply,/4:06/);assert(out.value.privateScopes?.includes('library'));
    assert(!/file:|private[.]invalid|never-send-this/.test(JSON.stringify(bodies)));
    queries.length=0;
    await app.grantAiDjPromptConsent();
  });
  await test('private scope revoked after fitting: no next transfer, accepted preview or automatic action',async()=>{
    await app.grantAiDjPromptConsent({shareLibrary:true});
    const selection={trackIds:['t1'],count:1,minSeconds:123,maxSeconds:123,distinctArtists:false,pins:[]};
    let checked=false;
    const bound={...localHost,resolve(ids:readonly string[]){checked=true;return localHost.resolve(ids);}};
    reset(call(T.library,libraryArgs),call(T.fit,selection),answer);
    let revoked=false;
    await assert.rejects(app.runAiDjAgentTurn({...request,message:'A single favourite around two minutes.'},bound,undefined,{
      assertCurrent:async()=>{if(checked&&!revoked){revoked=true;await app.revokeAiDjPromptConsent();}},
    }));
    assert(revoked);assert.equal(bodies.length,2);assert.deepEqual(hostCalls,['saved']);
    await app.grantAiDjPromptConsent();
  });
  await test('the actual default tool list omits saved music; a forged scope cannot read a track or disclose it', async () => {
    await app.grantAiDjPromptConsent();
    reset(body => { assert.ok(!body.tools?.some(t => t.function.name === T.library)); return answer(); });
    await run(base, localHost);
    reset(call(T.library, libraryArgs), answer);
    // Both an upfront consent refusal and a denied call followed by a text answer are safe.
    await readDeniedOrPlainReply(run({ ...request, context: { ...context, sharePlayback: false } }, localHost));
    assert.ok(!hostCalls.includes('saved')); assert.ok(!JSON.stringify(bodies).includes(privateRow.title));
  });
  await test('player → opted-in saved lookup → user-written catalogue phrase → mixed validated preview, within five provider calls', async () => {
    await app.grantAiDjPromptConsent({ shareLibrary: true, sharePlayback: true });
    let savedHandle = '', publicHandle = ''; queries.length = 0;
    reset(body => { assert.ok(body.tools?.some(t => t.function.name === T.library)); return call(T.nowPlaying, {})(); },
      body => { assert.ok(JSON.stringify(lastTool(body)).includes('Private current track')); return call(T.library, libraryArgs)(); },
      body => {
        const rows = lastTool(body).result.tracks; assert.equal(rows.length, 1);
        assert.equal(rows[0].title, privateRow.title); savedHandle = rows[0].id;
        assert.ok(savedHandle && savedHandle !== privateRow.id); return call(T.search, { queries: ['night jazz'] })();
      }, body => {
        const rows = lastTool(body).result.tracks; assert.equal(rows.length, 1);
        assert.equal(rows[0].title, tracks[1].title); publicHandle = rows[0].id; assert.notEqual(publicHandle, savedHandle);
        return call(T.propose, { trackIds: [publicHandle, savedHandle, savedHandle, 'never-disclosed'], note: 'Mixed preview' })();
      }, body => { assert.equal(lastTool(body).result.accepted, true); return answer(); });
    const out = await run(request, localHost);
    assert.equal(bodies.length, 5); assert.equal(out.value.toolCallCount, 4);
    assert.deepEqual(hostCalls, ['now', 'saved', 'search', 'offer']); assert.deepEqual(queries, [['night jazz']]);
    assert.deepEqual(out.value.proposal?.tracks.map(t => t.id), [tracks[1].id, privateRow.id]);
    assert.deepEqual(out.value.proposal?.libraryTrackIds, [privateRow.id]);
    assert.equal(out.value.goalStatus, 'ready'); assert.equal(out.value.goalCount, 2);
    assert.ok(!/file:\/\/\/|private\.invalid|other-private\.invalid|never-send-this/.test(JSON.stringify(bodies)));
  });
  await test('private saved results are not a grant to send their titles to a separate catalogue', async () => {
    await app.grantAiDjPromptConsent({ shareLibrary: true });
    queries.length = 0;
    reset(call(T.library, libraryArgs), body => {
      assert.equal(lastTool(body).result.tracks[0].title, privateRow.title);
      return call(T.search, { queries: [privateRow.title] })();
    }, () => call(T.search, { queries: ['night jazz'] })(), answer);
    await run({ ...request, message: 'Tell me about night jazz.', context: { ...context, sharePlayback: false } }, localHost);
    assert.deepEqual(queries, [['night jazz']]); assert.ok(!hostCalls.includes('offer'));
  });
  await test('revoking only saved-music consent while reading leaves chat usable but prevents disclosure of the row', async () => {
    await app.grantAiDjPromptConsent({ shareLibrary: true });
    reset(call(T.library, libraryArgs), answer);
    await readDeniedOrPlainReply(run({ ...request, context: { ...context, sharePlayback: false } }, {
      ...localHost, async savedTracks() {
        hostCalls.push('saved'); await app.grantAiDjPromptConsent(); return { status: 'ok', tracks: [privateRow], origin: { collection: 'liked' } };
      },
    }));
    assert.deepEqual(hostCalls, ['saved']); assert.ok(!JSON.stringify(bodies).includes(privateRow.title));
    reset(answer); assert.equal((await run(base, host)).value.reply, 'Here is the set.');
  });
  await test('a saved note may reach the chosen endpoint, but its text never becomes an unrequested catalogue query', async () => {
    await app.setAiDjMemorySharing(true); queries.length = 0;
    try {
      reset(call(T.search, { queries: ['Unreleased Session Seven'] }), answer);
      await run({ ...base, message: 'What do my notes mean?', memory: 'Unreleased Session Seven' }, localHost);
      assert.ok(JSON.stringify(bodies[0]).includes('Unreleased Session Seven')); assert.deepEqual(queries, []);
    } finally { await app.setAiDjMemorySharing(false); }
  });
  await test('empty catalogue → repeated term → distinct fallback → eligible preview, without repeating the network query', async () => {
    await app.grantAiDjPromptConsent(); queries.length = 0;
    reset(call(T.search, { queries: ['jazz'] }), body => {
      assert.deepEqual(lastTool(body).result.tracks, []); return call(T.search, { queries: ['jazz'] })();
    }, () => call(T.search, { queries: ['piano'] })(), body => {
      const result = lastTool(body).result.tracks; assert.equal(result.length, 1); return call(T.propose, { trackIds: [result[0].id], note: 'Fallback preview' })();
    }, answer);
    const out = await run({ ...base, message: 'Find jazz or piano.' }, { ...localHost,
      async search(q) { queries.push([...q]); return q.includes('piano') ? [tracks[1]] : []; },
    });
    assert.deepEqual(queries, [['jazz'], ['piano']]); assert.equal(bodies.length, 5);
    assert.deepEqual(out.value.proposal?.tracks.map(t => t.id), [tracks[1].id]);
  });
  await test('an unsatisfied playlist goal stops within budget after no-progress searches, without claiming a write', async () => {
    await app.grantAiDjPromptConsent();
    queries.length = 0;
    const falseCompletion = 'I saved your finished playlist.';
    const stubborn = (body: Body) => bodies.length !== 2 && body.tools?.some(t => t.function.name === T.search)
      ? call(T.search, { queries: ['jazz'] })()
      : { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ reply: falseCompletion, searched: true, toolCallCount: 4 }) } }] };
    reset(...Array.from({ length: 12 }, () => stubborn));
    const out = await run({ ...base, message: 'Make a playlist of jazz tracks.' }, { ...localHost,
      async search(q) { queries.push([...q]); return { tracks: [], status: 'empty' }; },
    });
    assert.deepEqual(queries, [['jazz']], 'do not repeat a successful empty network transfer');
    assert.ok(bodies.length >= 3 && bodies.length <= 7, 'a non-progressing model is neither accepted immediately nor retried forever');
    assert.ok(!hostCalls.includes('offer')); assert.equal(out.value.proposal, undefined);
    assert.equal(out.value.goalStatus, 'stalled'); assert.equal(out.value.goalCount, 0);
    assert.ok(out.value.reply.trim() && !out.value.reply.includes(falseCompletion), 'report that the playlist is not ready; never claim a write');
  });
  await test('an explicit three-song goal returns one verified preview as partial, not three fabricated rows', async () => {
    reset(call(T.search, { queries: ['jazz'] }), body => {
      const [row] = lastTool(body).result.tracks;
      return call(T.propose, { trackIds: [row.id, 'fabricated', row.id], note: 'Only one found' })();
    }, ...Array.from({ length: 5 }, () => answer));
    const out = await run({ ...base, message: 'Make a playlist of 3 songs about jazz.' },
      { ...localHost, search: async () => [tracks[1]] });
    assert.ok(bodies.length > 3 && bodies.length <= 7, 'the harness attempted more work before returning a partial');
    assert.equal(out.value.goalStatus, 'partial'); assert.equal(out.value.goalCount, 1);
    assert.deepEqual(out.value.proposal?.tracks.map(t => t.id), [tracks[1].id]);
    assert.match(out.value.reply, /1 of 3/);
  });
  await test('an outage is not mislabeled as an empty catalogue; partial results stay usable', async () => {
    await app.grantAiDjPromptConsent();
    reset(call(T.search, { queries: ['jazz'] }), body => {
      const data = lastTool(body).result; assert.equal(data.status, 'unavailable'); assert.deepEqual(data.tracks, []);
      return call(T.search, { queries: ['piano'] })();
    }, body => {
      const data = lastTool(body).result; assert.equal(data.status, 'partial'); assert.equal(data.tracks.length, 1);
      return answer();
    });
    await run(base, { ...host, async search(q) {
      return q.includes('jazz') ? { tracks: [], status: 'unavailable' } : { tracks: [tracks[1]], status: 'partial' };
    } });
  });
  await test('duration-only lookup reads the eligible card, not the model; private recipient must still be authorized',async()=>{
    reset();
    const prior={...host,previousProposal:()=>[{...tracks[0],durationSec:120},{...tracks[1],durationSec:180,durationEstimated:true}]};
    const input={...base,message:'How long is this mix?',context:{...base.context,hasPreviousProposal:true}};
    const ok=await run(input,prior);
    assert.match(ok.value.reply,/About 5:00.*estimated/);assert.equal(bodies.length,0);assert.equal(ok.value.proposal,undefined);
    let accessed=0;
    const denied={...prior,previousProposal:()=>{accessed++;return tracks},previousLibraryOrigins:()=>[{trackId:tracks[0].id,collection:'liked' as const}],previousLibraryRecipient:()=>expectedBase};
    const noRead=await run({...input,context:{...input.context,hasPreviousLibrary:true,shareLibrary:false}},denied);
    assert.equal(accessed,0);assert.match(noRead.value.reply,/no eligible proposal/);assert.equal(bodies.length,0);
  });
  await test('mixed proposal recall preserves private provenance and cannot become public after revocation', async () => {
    const previousHost: AiDjAgentToolHost = { ...localHost,
      previousProposal() { hostCalls.push('previous'); return [tracks[1], privateRow]; },
      previousLibraryOrigins() { return [{ trackId: privateRow.id, collection: 'liked' }]; },
      previousLibraryRecipient: () => 'https://dj.invalid/v1',
    };
    const next = { ...base, message: 'Keep the second one', context: {
      ...base.context, hasPreviousProposal: true, hasPreviousLibrary: true, shareLibrary: true,
    } };
    await app.grantAiDjPromptConsent({ shareLibrary: true });
    reset(call(T.previous, {}), body => {
      const rows = lastTool(body).result.tracks;
      assert.deepEqual(rows.map((r: {title:string}) => r.title), [tracks[1].title, privateRow.title]);
      return call(T.propose, { trackIds: [rows[1].id], note: 'Selected only' })();
    }, answer);
    const out = await run(next, previousHost);
    assert.deepEqual(out.value.proposal?.libraryTrackIds, [privateRow.id]); assert.ok(out.value.privateScopes?.includes('library'));
    reset(call(T.previous, {}), answer);
    await readDeniedOrPlainReply(run(next, { ...previousHost, previousLibraryRecipient: () => 'https://previous-recipient.invalid/v1' }));
    assert.ok(!hostCalls.includes('previous')); assert.ok(!JSON.stringify(bodies).includes(privateRow.title));

    await app.grantAiDjPromptConsent();
    reset(call(T.previous, {}), answer);
    await readDeniedOrPlainReply(run({ ...next, context: { ...next.context, shareLibrary: false } }, previousHost));
    assert.ok(!hostCalls.includes('previous')); assert.ok(!JSON.stringify(bodies).includes(privateRow.title));
    // The caller's boolean is not authority: the app knows the previous card contains a saved row.
    reset(call(T.previous, {}), answer);
    await readDeniedOrPlainReply(run({ ...next, context: { ...next.context, hasPreviousLibrary: false, shareLibrary: false } }, previousHost));
    assert.ok(!hostCalls.includes('previous')); assert.ok(!JSON.stringify(bodies).includes(privateRow.title));
  });
  await test('a private historical assistant reply cannot go back to inference under prompt-only consent', async () => {
    await app.grantAiDjPromptConsent();
    reset(answer);
    await readDeniedOrPlainReply(run({ ...base, history: [{ role: 'user', content: 'What was in my likes?' },
      { role: 'assistant', content: privateRow.title, privateScopes: ['library'] }] }, localHost));
    assert.ok(!JSON.stringify(bodies).includes(privateRow.title));
  });

}

async function main() {
  await setup(); await app.setAiDjEnabled(true);
  await test('a manually entered model survives empty model discovery; no receipt means no request', async () => {
    assert.equal((await app.loadAiPlatformSettings()).modelId, 'manual-model');
    reset(); await assert.rejects(run(), (e: any) => e.code === 'consent_required'); assert.equal(bodies.length, 0);
  });
  await app.grantAiDjPromptConsent();
  await test('local clock is separately authorized; truthful player state never discloses unrelated fields', async()=>{
    const request={...base,context:{...base.context,shareLocalTime:true,sharePlayback:true}};
    const h:AiDjAgentToolHost={...host,async nowPlaying(){
      return {title:'Little moon',artist:'Ocean',state:'paused',positionSec:32,durationSec:205,
        streamUrl:'PRIVATE_URL',artworkUrl:'PRIVATE_ART'};
    }};
    reset(answer);await run(request,h);
    assert.match(JSON.stringify(bodies),/Current UTC/);
    assert.doesNotMatch(JSON.stringify(bodies),/Device local time now/);
    const settings=await app.grantAiDjPromptConsent({shareLocalTime:true,sharePlayback:true});
    reset(call(T.nowPlaying,{}),answer);
    await run(request,h);
    assert.equal(bodies.length,2);
    for(const body of bodies)assert.match(JSON.stringify(body),/Device local time now/);
    assert.deepEqual(lastTool(bodies[1]).result,{title:'Little moon',artist:'Ocean',state:'paused',positionSec:32,durationSec:205,remainingSec:173});
    assert.doesNotMatch(JSON.stringify(bodies),/PRIVATE_URL|PRIVATE_ART/);
    await app.aiSettingsRepository.save({...settings,consents:settings.consents.map(r=>r.featureId!=='ai-dj-agent'?r:
      {...r,categories:r.categories.filter(c=>c!=='local_preference'&&c!=='playback_status')})});
    reset(call(T.nowPlaying,{}),answer);await run(request,h);
    assert.deepEqual(lastTool(bodies[1]).result,{title:'Little moon',artist:'Ocean'});
    assert.doesNotMatch(JSON.stringify(bodies),/Device local time now/);
    await app.grantAiDjPromptConsent();
  });
  await test('one-turn memory refusal removes the actual remote tool and its positive instructions, without changing Auto or future turns',async()=>{
    await app.aiSettingsRepository.setLocalMemoryMode('direct');
    try {
      const refused='Đừng lưu nhé. Mình thích jazz';
      const payload=(quote:string)=>({action:'remember_stated',quote,continueTask:false,subject:'listener',horizon:'durable',category:'listening_preference'});
      const prepare=(message:string):AiDjAgentInputV1=>({...base,message,context:{...base.context,allowSuggestion:true}});
      let proposals=0;
      const bound:AiDjAgentToolHost={...host,suggestMemory(){++proposals;}};
      const advertised=(body:Body)=>body.tools?.some(t=>t.function.name===T.remember)??false;
      reset(body=>{assert.equal(advertised(body),false);assert.ok(body.messages.some(m=>m.role==='system'&&m.content?.includes('Local memory actions are unavailable for this turn')));
        assert.ok(!body.messages.some(m=>m.role==='system'&&m.content?.includes('choose dj-suggest-memory(action=remember_stated')));
        return call(T.remember,payload(refused))();},answer);
      try{await run(prepare(refused),bound);}catch(error){assert.equal((error as {code?:string}).code,'policy_rejected');}
      assert.ok(bodies.length>=1);assert.equal(proposals,0);
      const ordinary='Mình thích jazz';
      reset(body=>{assert.equal(advertised(body),true);return answer();});
      await run(prepare(ordinary),bound);assert.equal(proposals,0,'a preference without a real tool call never does anything');
      reset(body=>{assert.equal(advertised(body),true);return call(T.remember,payload(ordinary))();});
      await run(prepare(ordinary),bound);assert.equal(proposals,1);
    } finally {await app.aiSettingsRepository.setLocalMemoryMode('off');}
  });
  await test('a fresh music read at the ordinary boundary can finish a seven-hop task, with one draft and no extra query',async()=>{
    await app.grantAiDjPromptConsent({sharePlayback:true,shareLocalTime:true});
    const input={...base,message:'Compare jazz, check credits, and show a draft',context:{...base.context,sharePlayback:true,shareLocalTime:true}};
    reset(call(T.nowPlaying,{}),call(T.queue,{view:'tracks',query:''}),call(T.search,{queries:['jazz']}),
      call(T.compare,{left:'t1',right:'t2'}),body=>{
        assert.ok(body.tools?.some(t=>t.function.name===T.inspect));
        return call(T.inspect,{trackIds:['t1','t2']})();
      },body=>{
        assert.equal(lastTool(body).result.status,'checked');
        assert.ok(body.tools?.some(t=>t.function.name===T.propose));
        return call(T.propose,{trackIds:['t2','t1'],note:''})();
      },body=>{
        assert.equal(lastTool(body).result.accepted,true);
        assert.ok(!body.tools?.length);return answer();
      });
    const r=await run(input);
    assert.equal(bodies.length,7);
    assert.equal(r.value.toolCallCount,6);
    assert.deepEqual(hostCalls,['now','queue','search','offer']);
    assert.deepEqual(r.value.proposal?.tracks.map(t=>t.title),['Track 1','Track 0']);
    await app.grantAiDjPromptConsent();
  });
  await test('compare becomes available only after public discovery and returns evidence without a playback write', async()=>{
    reset((body)=>{
      assert.ok(!body.tools?.some(tool=>tool.function.name===T.compare));
      return call(T.search,{queries:['jazz']})();
    },(body)=>{
      assert.ok(body.tools?.some(tool=>tool.function.name===T.compare));
      return call(T.compare,{left:'t1',right:'t2'})();
    },(body)=>{
      assert.deepEqual(lastTool(body).result,{status:'checked',left:'t1',right:'t2',
        relationship:'unverified',leftSeconds:123,rightSeconds:123});
      return answer();
    });
    await run({...base,message:'Which of these jazz editions is the original?'});
    assert.deepEqual(hostCalls,['search']);
    assert.equal(bodies.length,3);
  });
  await test('DJ inspects a selection, replaces an uncertain credit, and offers only the revised list',async()=>{
    const pool = tracks.slice(0,4).map((t,i)=>({...t,source:'itunes' as const,id:'itunes-'+(100+i),
      artistId:['17','17','', '24'][i],durationEstimated:i===1,durationSec:[200,125,0,180][i]}));
    const reviewed:string[][]=[];
    const localHost:AiDjAgentToolHost={...host,search:async()=>pool,resolve:ids=>pool.filter(t=>ids.includes(t.id)),
      offer:async rows=>{reviewed.push(rows.map(t=>t.id));return {proposalId:'fresh',tracks:rows};}};
    reset(body=>{
      assert.ok(!body.tools?.some(tool=>tool.function.name===T.inspect));
      return call(T.search,{queries:['jazz']})();
    },body=>{
      assert.ok(body.tools?.some(tool=>tool.function.name===T.inspect));
      return call(T.inspect,{trackIds:['t1','t2','t3']})();
    },body=>{
      const evidence=lastTool(body).result;
      assert.deepEqual(evidence,{status:'checked',timing:{count:3,known:200,estimate:125,estimatedCount:1,unknown:1},
        repeatedArtist:['t2'],unverifiedArtist:['t3']});
      assert.deepEqual(reviewed,[]);
      return call(T.propose,{trackIds:['t1','t4'],note:''})();
    },answer);
    await run({...base,message:'Find 2 jazz songs from different artists'},localHost);
    assert.deepEqual(reviewed,[['itunes-100','itunes-103']]);
    reset(call(T.search,{queries:['jazz']}),call(T.inspect,{trackIds:['t1','t99']}),body=>{
      assert.deepEqual(lastTool(body).result,{status:'unavailable'});
      return answer();
    });
    await run({...base,message:'Jazz suggestions'},localHost);
    assert.equal(reviewed.length,1);
  });
  await test('one-message boundary removes older inputs and private tools on every round, including a hostile provider call',async()=>{
    const input:AiDjAgentInputV1={...base,message:'Find night jazz',history:[{role:'user',content:'UNRELATED_COLD_HISTORY'}],
      memory:'UNRELATED_COLD_NOTE',context:{...base.context,messageOnly:true,shareLibrary:true,sharePlayback:true,
        shareRecall:true,hasPreviousProposal:true,hasPreviousLibrary:true,shareHistoryMemory:true,allowSuggestion:true}};
    const searched:string[]=[];
    const isolatedHost={...host,previousLibraryOrigins(){throw Error('no access to prior card');},
      search:async(q:readonly string[])=>{searched.push(...q);return tracks;}};
    reset(call(T.queue,{}));await assert.rejects(run(input,isolatedHost),(e:any)=>e.code==='policy_rejected');
    assert.deepEqual(hostCalls,[]);assert.equal(bodies.length,1);
    reset(call(T.search,{queries:['unapproved other song']}),call(T.search,{queries:['night jazz']}),answer);
    const result=await run(input,isolatedHost);assert.equal(result.value.searched,true);assert.deepEqual(hostCalls,[]);
    assert.deepEqual(searched,['night jazz']);
    for(const b of bodies){for(const marker of ['UNRELATED_COLD_HISTORY','UNRELATED_COLD_NOTE','Private current track']) assert.ok(!JSON.stringify(b).includes(marker));
      assert.deepEqual(b.tools?.map(t=>t.function.name).sort(),[T.search,T.propose].sort());}
    const local=normalizeSession({id:'demo',turns:[{role:'user',text:'This one is public for later'},
      {role:'user',text:'Keep inside this exchange',messageOnly:true},{role:'assistant',text:'one-time answer',messageOnly:true,scopeVersion:1}]})!;
    assert.equal(local.turns.length,3);assert.deepEqual(aiDjShareableHistory(local.turns,expectedBase).map(x=>x.content),['This one is public for later']);
  });
  await test('previous recommendation requires verifiable origin even when its recordings are public', () => {
    const card = {role:'assistant', text:'mix', scopeVersion:1} as const;
    const publicRows = {authorized:false, hasOrigins:false, recipient:expectedBase};
    const owned = {...publicRows, authorized:true, hasOrigins:true, originRecipient:expectedBase};
    assert.equal(reusableAiDjCard(card,publicRows),true);
    for (const scope of ['memory','playback_context','listening_history'] as const) {
      assert.equal(reusableAiDjCard({...card,privateScopes:[scope],privateRecipient:expectedBase},publicRows),false);
      assert.equal(reusableAiDjCard({...card,privateScopes:['library',scope],privateRecipient:expectedBase},owned),false);
    }
    const saved = {...card,privateScopes:['library'] as const,privateRecipient:expectedBase};
    assert.equal(reusableAiDjCard(saved,owned),true);
    for (const options of [publicRows,{...owned,authorized:false},{...owned,recipient:'other'},{...owned,originRecipient:'other'}]) {
      assert.equal(reusableAiDjCard(saved,options),false);
    }
    assert.equal(reusableAiDjCard({...card,scopeVersion:undefined},publicRows),false);
    assert.equal(reusableAiDjCard({...card,messageOnly:true},publicRows),false);
  });
  await test('an interrupted reply survives normalization and follows only the same route and history budget', () => {
    const text = 'A visible, incomplete reply';
    const local = normalizeSession({id:'drop',turns:[
      {role:'user',text:'Original question'},
      {role:'assistant',text,scopeVersion:1,interrupted:true,interruptedRecipient:'route-one'},
      {role:'assistant',text:'Scoped to one message',scopeVersion:1,messageOnly:true,interrupted:true,interruptedRecipient:'route-one'},
    ]})!;
    assert.equal(local.turns[1].interrupted,true);
    const same = aiDjShareableHistory(local.turns,expectedBase,'route-one');
    assert.deepEqual(same.map(turn=>turn.content),['Original question','[Interrupted reply; incomplete and unverified]\n'+text]);
    assert.deepEqual(aiDjShareableHistory(local.turns,expectedBase,'other-route').map(turn=>turn.content),['Original question']);
    assert.equal(prepareAiDjChatContext({...base,history:same,
      contextBudget:{...DEFAULT_CONTEXT_BUDGET,maxHistoryTurns:0}}).history.length,0);
  });
  await test('HTTP 502 after handoff stays distinct from a dropped POST and is never silently replayed',async()=>{
    reset(()=>new Response('private upstream detail',{status:502}),answer);
    await assert.rejects(app.runAiDjAgentTurn(base,host,undefined,{
      assertCurrent:async()=>undefined,onStreamEvent:()=>{},
    }),(e:any)=>e.code==='provider_error' && e.providerStatus===502 && !JSON.stringify(e).includes('private upstream'));
    assert.equal(bodies.length,1);
    assert.deepEqual(hostCalls,[]);
  });
  await test('a chat transport handoff without a reply is not retried and its unresolved question stays out of context', async()=>{
    const events:string[]=[];
    reset(()=>{throw new TypeError('Transport lost');},answer);
    await assert.rejects(app.runAiDjAgentTurn(base,host,undefined,{
      assertCurrent:async()=>undefined,onStreamEvent:event=>events.push(event.type),
    }),(error:any)=>error.code==='transport_error' && error.providerStatus===undefined);
    assert.deepEqual(events,['transport_handoff']);
    assert.equal(bodies.length,1);
    const local=normalizeSession({id:'pending',turns:[{role:'user',text:'Did this arrive?',delivery:'unconfirmed'}]})!;
    assert.equal(local.turns[0].delivery,'unconfirmed');
    assert.deepEqual(aiDjShareableHistory(local.turns,expectedBase),[]);
  });
  await test('actual agent search → bounded result handles → local confirmed proposal; playback stays private', async () => {
    reset(call(T.search, { queries: ['jazz'] }), (body) => {
      const data = lastTool(body).result.tracks;
      assert.equal(data.length, 24); assert.equal(data[0].id, 't1');
      assert.ok(!JSON.stringify(body).includes('private/track')); assert.ok(!JSON.stringify(body).includes('private.invalid'));
      assert.ok(!body.tools?.some((tool) => [String(T.queue), T.nowPlaying].includes(tool.function.name)));
      return call(T.propose, { trackIds: ['t2', 't2', 't25', 'not-disclosed'], note: 'Try it' })();
    }, answer);
    const out = await run();
    assert.equal(out.value.reply, 'Here is the set.');
    assert.deepEqual(out.value.proposal?.tracks.map((t) => t.id), [tracks[1].id]);
    assert.deepEqual(hostCalls, ['search', 'offer']);
    assert.equal(out.value.searched, true); assert.equal(out.value.toolCallCount, 2);
  });
  await test('local swap pool mirrors byte-bounded disclosed catalogue rows, never the unexposed remainder', async()=>{
    const rows=tracks.map((t,i)=>({...t,title:'竹'.repeat(100)+i,artist:'曲'.repeat(90),artists:['曲'.repeat(90)]}));
    const pool:Track[]=[];let wireCount=0;
    reset(call(T.search,{queries:['jazz']}),(body)=>{wireCount=lastTool(body).result.tracks.length;return answer();});
    await run(base,{...host,search:async()=>rows,onCatalogueDisclosed:t=>pool.push(t)});
    assert.ok(wireCount>0 && wireCount<24);assert.deepEqual(pool,rows.slice(0,wireCount));
  });
  await test('history keeps the question and drops a reply derived from unverifiable saved notes', () => {
    const url = 'https://music.test/v1';
    const turns = aiDjShareableHistory([
      {role:'user', text:'Suggest a mix'},
      {role:'assistant', text:'Based on your private note…', scopeVersion:1, privateScopes:['memory'], privateRecipient:url},
      {role:'assistant', text:'Public catalogue reply', scopeVersion:1},
    ], url);
    assert.deepEqual(turns.map(t => t.content), ['Suggest a mix', 'Public catalogue reply']);
  });
  await test('a named Chat-only grant makes exactly one prompt route ready; absent optional sources/titles stay local, actual agent catalogue grant needs no sibling duplicate',async()=>{
    const before=await app.loadAiPlatformSettings();
    try{
      await app.revokeAiDjPromptConsent();reset();await assert.rejects(app.grantAiDjChatPromptConsent('https://not-my-endpoint.invalid/v1'));assert.equal(bodies.length,0);
      const slim=await app.grantAiDjChatPromptConsent(expectedBase);assert.deepEqual(slim.consents.map(r=>[r.featureId,r.categories]),[['ai-dj-agent',['prompt']]]);
      assert.ok(!slim.remoteDataCategories.includes('catalogue_query'));assert.equal(bodies.length,0);
      reset(body=>{assert.equal(body.tools,undefined,'a simple chat with no relevant tools must work with a text-only endpoint');
        assert.ok(!JSON.stringify(body).includes('MY LOCAL SECRET'));return answer();});
      await run({...base,message:'Explain syncopation',memory:'MY LOCAL SECRET',context:{...base.context,sharePlayback:true,hasPreviousProposal:true,shareLibrary:true}});
      assert.deepEqual(hostCalls,[]);assert.equal(bodies.length,1);
      const [agent]=slim.consents;
      await app.aiSettingsRepository.save({...slim,remoteDataCategories:['prompt','catalogue_query','catalogue_result'],consents:[{...agent,categories:['prompt','catalogue_query','catalogue_result']}]});
      reset(body=>{assert.ok(body.tools?.some(t=>t.function.name===T.search));return call(T.search,{queries:['bebop guitar']})();},body=>{assert.ok(lastTool(body).result.tracks.length>0);return answer();});
      await run({...base,message:'Could you look up an upbeat jazz recording?'});assert.deepEqual(hostCalls,['search']);
      assert.equal(bodies.length,2);
    } finally{await app.aiSettingsRepository.save(before);}
  });
  await test('base consent never auto-enrolls a stale memory switch, preserves a single sender, or arms transfer after zero grants', async()=>{
    const before=await app.loadAiPlatformSettings();
    try {
      await app.revokeAiDjPromptConsent();
      const rejected=await app.setAiDjMemorySharing(true);
      assert.equal(rejected.memory.shareWithProvider,false);assert.ok(!rejected.remoteDataCategories.includes('memory'));
      let current=await app.grantAiDjPromptConsent();
      assert.ok(current.consents.every(r=>!r.categories.includes('memory')));
      // A real migrated state: note sharing had once been selected and the
      // category remains, but no matching sender receipt survived. No remote write.
      current=await app.aiSettingsRepository.save({...current,localPersonalization:'allowed',memory:{...current.memory,useLocally:true,shareWithProvider:true},remoteDataCategories:[...current.remoteDataCategories,'memory']});
      const after=await app.grantAiDjPromptConsent();
      assert.ok(!after.memory.shareWithProvider && !after.remoteDataCategories.includes('memory'));
      assert.ok(after.consents.every(r=>!r.categories.includes('memory')));
      reset(answer);await run({...base,memory:'Fixture local-only note: never transmit'});assert.equal(bodies.length,1);assert.ok(!JSON.stringify(bodies).includes('Fixture local-only note: never transmit'));
      // Conversely a legitimate Chat-only grant must survive, but not be copied to Mix or catalogue.
      const yes=await app.setAiDjMemorySharing(true);
      await app.aiSettingsRepository.save({...yes,consents:yes.consents.map(r=>r.featureId==='ai-dj-agent'?r:{...r,categories:r.categories.filter(c=>c!=='memory')})});
      const again=await app.grantAiDjPromptConsent();
      assert.deepEqual(again.consents.filter(r=>r.categories.includes('memory')).map(r=>r.featureId),['ai-dj-agent']);
    } finally {await app.aiSettingsRepository.save(before);}
  });
  await test('memory cannot go out disguised as a prompt; enabling and revoking are checked by real policy', async () => {
    reset(answer); const input = { ...base, memory: 'I prefer bossa nova' };
    await run(input);assert.equal(bodies.length,1);assert.ok(!JSON.stringify(bodies).includes(input.memory));
    await app.setAiDjMemorySharing(true);
    reset((body) => {
      const matches = body.messages.filter((m) => m.content?.includes('I prefer bossa nova'));
      assert.equal(matches.length, 1); assert.equal(matches[0].role, 'user');
      return answer();
    });
    await run(input);
    await app.setAiDjMemorySharing(false);
    reset(answer);await run(input);assert.equal(bodies.length,1);assert.ok(!JSON.stringify(bodies).includes(input.memory));
  });
  await test('queue duration returns only a whole-queue aggregate under the playback grant', async () => {
    await app.grantAiDjPromptConsent({ sharePlayback: true });
    reset(call(T.queue, {view:'duration'}), body => {
      assert.deepEqual(lastTool(body).result, {tracks:[],duration:{known:920,unknown:2,skipped:1,variableOrder:true}});
      return answer();
    });
    await run({ ...base, context: { ...base.context, sharePlayback: true } },
      {...host, upcomingDuration: () => ({known:920,unknown:2,skipped:1,variableOrder:true})});
    assert.ok(!hostCalls.includes('queue'));
  });
  await test('enabled player scope exposes only eight bounded ordered entries, no internal track URLs', async () => {
    await app.grantAiDjPromptConsent({ sharePlayback: true });
    reset(call(T.queue, {}), (body) => {
      const data = lastTool(body).result.tracks;
      assert.equal(data.length, 8); assert.equal(data[7].title, 'Track 7');
      assert.ok(!JSON.stringify(body).includes('private.invalid')); assert.ok(!JSON.stringify(body).includes('file:///'));
      return call(T.propose, { trackIds: ['position-1'], note: 'no' })();
    }, (body) => { assert.equal(lastTool(body).result.accepted, false); return answer(); });
    await run({ ...base, context: { ...base.context, sharePlayback: true } }); assert.deepEqual(hostCalls, ['queue']);
  });
  await test('old visible proposal can be refined without another network search', async () => {
    reset(call(T.previous, {}), (body) => {
      const rows = lastTool(body).result.tracks; assert.deepEqual(rows.map((x: any) => x.title), ['Track 7', 'Track 3']);
      return call(T.propose, { trackIds: [rows[1].id], note: 'The second one' })();
    }, answer);
    const out = await run({ ...base, context: { ...base.context, hasPreviousProposal: true } });
    assert.deepEqual(hostCalls, ['previous', 'offer']); assert.equal(out.value.proposal?.tracks[0].id, tracks[3].id);
  });
  await test('revocation during the catalogue call prevents the next transfer', async () => {
    reset(call(T.search, { queries: ['jazz'] }));
    await assert.rejects(run(base, { ...host, search: async () => { await app.revokeAiDjPromptConsent(); return tracks; } }));
    assert.equal(bodies.length, 1); assert.ok(!JSON.stringify(bodies[0]).includes('Track 0'));
  });
  await test('configured history of zero/40 and long assistant replies respect actual wire context', () => {
    const history = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content: 'm' + i }));
    const full = { ...base, history, contextBudget: { ...DEFAULT_CONTEXT_BUDGET, maxHistoryTurns: 40 } };
    assert.equal(prepareAiDjChatContext(full).history.length, 40);
    assert.equal(prepareAiDjChatContext({ ...full, contextBudget: { ...full.contextBudget, maxHistoryTurns: 0 } }).history.length, 0);
    const long = prepareAiDjChatContext({ ...full, history: [history[0], { role: 'assistant', content: 'a'.repeat(4_000) }] });
    assert.equal(long.history[1].content.length, 4_000);
  });
  await test('memory ranking uses the person’s own notes and handles unaccented Vietnamese', () => {
    const a = createMemoryNote('nhạc không lời')!, b = createMemoryNote('thích nhạc Trịnh')!;
    assert.equal(selectMemoryNotes([a, b], 900, 'vi', 'nhac Trinh')[0].id, b.id);
  });
  await test('an aborted late starter cannot supersede a healthy turn; hosts are per turn', async () => {
    await app.grantAiDjPromptConsent();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    reset(call(T.search, { queries: ['jazz'] }), answer);
    const first = run(base, { ...host, search: async () => { entered(); await waiting; return tracks; } });
    await started;
    const cancelled = new AbortController(); cancelled.abort();
    try {
      await assert.rejects(app.runAiDjAgentTurn(base, host, cancelled.signal), (e: any) => e.code === 'cancelled');
    } finally { release(); }
    assert.equal((await first).value.reply, 'Here is the set.'); assert.equal(bodies.length, 2);
  });
  await test('a forged player flag never reads the host without the actual settings grant', async () => {
    reset(call(T.queue, {}), answer);
    // The tool is offered only to a caller that requested it; the app still verifies stored consent.
    await run({ ...base, context: { ...base.context, sharePlayback: true } }).catch(() => undefined);
    assert.ok(!hostCalls.includes('queue')); assert.ok(!JSON.stringify(bodies).includes('Private artist'));
  });
  await test('round compaction drops whole call/result pairs and never slices a tool response', () => {
    const plan = prepareAiDjChatContext(base);
    const older = [{ role: 'assistant' as const, content: 'old-call' }, { role: 'tool' as const, content: 'old-result'.repeat(1050) }];
    const last = [{ role: 'assistant' as const, content: 'new-call' }, { role: 'tool' as const, content: 'new-result' }];
    const budget = { ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 2500, reserveForOutputTokens: 500 };
    const fitted = fitAiDjProviderRound(plan, [...older, ...last], budget, 2).messages;
    assert.deepEqual(fitted.slice(-2), last); assert.ok(!fitted.some((m) => m.content.includes('old-')));
    assert.throws(() => fitAiDjProviderRound(plan, older, budget, 2), (e: any) => e.code === 'context_too_small');
  });
  await test('a stale Settings dialog cannot grant a different recipient; observers only see persisted changes', async () => {
    await app.revokeAiDjPromptConsent();
    let writes = 0;
    const unsubscribe = app.aiSettingsRepository.subscribe(() => { writes++; });
    try {
      await assert.rejects(app.grantAiDjPromptConsent({ expectedBaseUrl: 'https://other.invalid/v1' }), (e:any) => e.code === 'consent_required');
      assert.equal(writes, 0); assert.equal((await app.loadAiPlatformSettings()).consents.length, 0);
      await app.grantAiDjPromptConsent({ expectedBaseUrl: 'https://dj.invalid/v1' }); assert.ok(writes > 0);
    } finally { unsubscribe(); }
  });
  await test('custom window includes real tool and response schemas; required content cannot fall off the request', async () => {
    const current = ('Discuss musical harmony. ' + 'cadence '.repeat(95)).trim();
    const generous = {...DEFAULT_CONTEXT_BUDGET,contextWindowTokens:20000,reserveForOutputTokens:256,maxHistoryTurns:40};
    const input = {...base,message:current,contextBudget:generous};
    reset(answer); await run(input);
    const wireTokens = (b: typeof bodies[number]) => Math.ceil(JSON.stringify(b).length / generous.charsPerToken);
    const mandatory = wireTokens(bodies[0]);
    assert.ok(bodies[0].tools?.length, 'the test must exercise actual provider tool descriptors');
    // One token less than the observed physical JSON estimate for the required messages + schemas.
    // Never claim trimming fixed it by dropping the user request, and never send an oversize call.
    reset();
    await assert.rejects(run({...input,contextBudget:{...generous,contextWindowTokens:mandatory+255}}), (e:any)=>e.code==='context_too_small');
    assert.equal(bodies.length,0);

    const history = Array.from({length:12},(_,i)=>({role:i%2===0?'user' as const:'assistant' as const,content:'History '+i+': '+'jazz '.repeat(94)}));
    reset(answer);await run({...input,history}); const fullCost=wireTokens(bodies[0]);
    const window=mandatory+256+650; assert.ok(fullCost+256>window);
    reset(answer);await run({...input,history,contextBudget:{...generous,contextWindowTokens:window}});
    const fitted=bodies[0];assert.ok(wireTokens(fitted)+256 <= window,'actual serialized Chat Completions request fits its estimated budget');
    assert.ok(fitted.messages.some(m=>m.content===current));assert.ok(fitted.messages.some(m=>m.role==='developer'||m.role==='system'));
  });
  await test('real adapter bounds output tokens on both formats and rejects an empty reserve before transport', async () => {
    const input = { ...base, contextBudget: { ...DEFAULT_CONTEXT_BUDGET, contextWindowTokens: 4096, reserveForOutputTokens: 256 } };
    reset(answer); await run(input); assert.equal(bodies[0].max_tokens, 256);
    const c = await setup(); await app.saveAiDjProviderConfig({ ...c, apiFormat: 'responses' });
    expectedRoute = 'responses';
    reset(() => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ reply: 'OK' }) }] }] }));
    await run(input); assert.equal(bodies[0].max_output_tokens, 256);
    await setup(); expectedRoute = 'chat/completions';
    reset(); await assert.rejects(run({ ...input, contextBudget: { ...input.contextBudget, reserveForOutputTokens: 0 } }),
      (e: any) => e.code === 'context_too_small'); assert.equal(bodies.length, 0);
  });
  await test('retention keeps an older conversation until an explicit, atomic erasure', async () => {
    const sessions = require('../../src/services/ai-dj/sessionStore') as typeof import('../../src/services/ai-dj/sessionStore');
    const { createSession } = require('../../src/services/ai-dj/sessions') as typeof import('../../src/services/ai-dj/sessions');
    const day = 86_400_000, make = (age: number) => ({ ...createSession(Date.now() - age * day), turns: [{ role: 'user' as const, text: 'Hi' }] });
    const recent = make(1), old = make(31); await sessions.saveAiDjSessions([recent, old]);
    const read=()=>sessions.loadAiDjSessions();
    const snapshot=await read();assert.deepEqual(snapshot.map(s=>s.id),[recent.id,old.id]);
    await assert.rejects(sessions.deleteAiDjSessions([]));
    await assert.rejects(sessions.deleteAiDjSessions([snapshot[0],snapshot[0]]));
    await assert.rejects(sessions.deleteAiDjSessions([snapshot[0],{...snapshot[1],id:'missing'}]));
    failWrites=true;
    try{await assert.rejects(sessions.deleteAiDjSessions(snapshot));}finally{failWrites=false;}
    assert.deepEqual(await read(),snapshot);
    const originallyStored=store.get(archive);
    store.set(archive,[snapshot[0],{...snapshot[1],turns:[null]}]);
    await assert.rejects(sessions.deleteAiDjSessions([snapshot[0]]));
    assert.deepEqual(store.get(archive),[snapshot[0],{...snapshot[1],turns:[null]}]);
    store.set(archive,originallyStored);
    const changed=await sessions.mutateAiDjSession(old.id,snapshot[1],{...snapshot[1],title:'Changed'});
    await assert.rejects(sessions.deleteAiDjSessions(snapshot));
    await assert.rejects(sessions.deleteAiDjSessions([changed[0],{...changed[1],title:'Old title, same rev'}]));
    assert.deepEqual(await read(),changed);
    const added={...createSession(Date.now()),turns:[{role:'user' as const,text:'New chat'}]};
    await sessions.mutateAiDjSession(added.id,undefined,added);
    const left=await sessions.deleteAiDjSessions(changed);
    assert.deepEqual(left.map(x=>x.id),[added.id]);
    assert.deepEqual(await read(),left);
    await assert.rejects(sessions.mutateAiDjSession(old.id,changed[1],{...changed[1],title:'late reply'}));
  });
  await test('failed individual erasures reject and show the prior on-device state', async () => {
    const memory = require('../../src/services/ai-dj/memoryStore') as typeof import('../../src/services/ai-dj/memoryStore');
    const sessions = require('../../src/services/ai-dj/sessionStore') as typeof import('../../src/services/ai-dj/sessionStore');
    const note = createMemoryNote('Own note')!; await memory.saveAiDjMemoryNotes([note]);
    failWrites = true;
    try {
      await assert.rejects(memory.saveAiDjMemoryNotes([])); assert.equal((await memory.loadAiDjMemoryNotes())[0].id, note.id);
      await assert.rejects(sessions.saveAiDjSessions([])); assert.equal((await sessions.loadAiDjSessions()).length, 1);
    } finally { failWrites = false; }
  });
  await test('session compare-and-set rejects stale send/reply, preserves separate conversations and detects identical-content ABA', async()=>{
    const repo=require('../../src/services/ai-dj/sessionStore') as typeof import('../../src/services/ai-dj/sessionStore');
    const original=(await repo.loadAiDjSessions())[0];
    const other={...original,id:'other-cas',title:'other'};
    await repo.mutateAiDjSession(other.id,undefined,other);
    const [a,b]=await Promise.allSettled([
      repo.mutateAiDjSession(original.id,original,{...original,turns:[],rewound:true},undefined,true),
      repo.mutateAiDjSession(original.id,original,{...original,title:'stale'})]);
    assert.equal(a.status,'fulfilled');assert.equal(b.status,'rejected');
    await assert.rejects(repo.assertAiDjSessionCurrent(original.id,original));
    const prior=(await repo.loadAiDjSessions()).find(s=>s.id===other.id)!;
    await repo.mutateAiDjSession(other.id,prior,{...prior,title:'other-edited'});
    let current=(await repo.loadAiDjSessions()).find(s=>s.id===original.id)!; assert.equal(current.turns.length,0);
    await repo.mutateAiDjSession(current.id,current,current);
    await assert.rejects(repo.assertAiDjSessionCurrent(current.id,current));
    assert.equal((await repo.loadAiDjSessions()).find(s=>s.id===other.id)?.title,'other-edited');
  });
  await test('stored pre-provenance replies remain on device across regrant and recipient change; classified new replies keep their scopes on the wire', async () => {
    const publicReply='PUBLIC-NEW-REPLY', secret='PRIVATE-V3-UPGRADE', privateNew='SCOPED-PLAYBACK-R1', other='SCOPED-RECIPIENT-R2';
    const legacy=[{role:'user',text:'Previous question'},{role:'assistant',text:secret}];
    const migrated=adoptLegacyConversation(legacy)!; assert.equal(migrated.turns[1].text,secret);
    const recipient=expectedBase, second='https://other.invalid/v1';
    const session=normalizeSession({id:'safe-import',turns:[...legacy,{role:'assistant',text:publicReply,scopeVersion:1},
      {role:'assistant',text:privateNew,scopeVersion:1,privateScopes:['playback_context'],privateRecipient:recipient},
      {role:'assistant',text:other,scopeVersion:1,privateScopes:['playback_context'],privateRecipient:second},
      {role:'assistant',text:'INVALID-SCOPE',scopeVersion:1,privateScopes:['unknown']},
      {role:'assistant',text:'MISSING-RECIPIENT',scopeVersion:1,privateScopes:['playback_context']} ]})!;
    assert.equal(session.turns.length,7);
    await app.grantAiDjPromptConsent(); reset(answer);
    await run({...base,history:aiDjShareableHistory(migrated.turns,recipient)});assert.ok(!JSON.stringify(bodies).includes(secret));
    const request=async (url:string,on:boolean) => {
      reset(answer); await run({...base,history:aiDjShareableHistory(session.turns,url),context:{...base.context,sharePlayback:on}});
      const wire=JSON.stringify(bodies); for(const marker of [secret,'INVALID-SCOPE','MISSING-RECIPIENT']) assert.ok(!wire.includes(marker),marker);
      assert.ok(wire.includes(publicReply));return wire;
    };
    assert.ok(!(await request(recipient,false)).includes(privateNew));
    await app.grantAiDjPromptConsent({sharePlayback:true});
    const granted=await request(recipient,true);assert.ok(granted.includes(privateNew));assert.ok(!granted.includes(other));
    const cfg=await setup();await app.saveAiDjProviderConfig({...cfg,baseUrl:second});expectedBase=second;
    try {
      await app.grantAiDjPromptConsent({sharePlayback:true});const switched=await request(second,true);
      assert.ok(!switched.includes(privateNew));assert.ok(switched.includes(other));
    } finally {expectedBase=recipient;await setup();await app.grantAiDjPromptConsent();}
  });
  await test('persisted transcript lease stops first send, tool dispatch, follow-up transfers and late answers if its history was replaced', async () => {
    await app.grantAiDjPromptConsent();
    let current=false;
    const guarded = (h=host) => app.runAiDjAgentTurn(base,h,undefined,{assertCurrent:async()=>{if(!current) throw Error('outdated');}});
    const cancelled=(error:unknown)=>(error as {code:string}).code==='cancelled';
    reset(answer);await assert.rejects(guarded(),cancelled);assert.equal(bodies.length,0);
    current=true;reset(()=>{current=false;return answer();});await assert.rejects(guarded(),cancelled);assert.equal(bodies.length,1);
    current=true;reset(()=>{current=false;return call(T.search,{queries:['jazz']})();});await assert.rejects(guarded(),cancelled);assert.equal(hostCalls.length,0);
    current=true;reset(call(T.search,{queries:['jazz']}),answer);await assert.rejects(guarded({...host,async search(){current=false;return tracks;}}),cancelled);
    assert.equal(bodies.length,1,'new provider hop withheld after local tool invalidates lease');
  });
  await test('automatic rewind continues from the real surviving user and assistant, never inserts a duplicate user or a private historical answer',async()=>{
    await app.grantAiDjPromptConsent();
    const continued={...base,resumeFromRewind:true,message:'Keep the tempo moderate',history:[
      {role:'user' as const,content:'Prepare a study mix'},
      {role:'assistant' as const,content:'Use the theme of a rainy evening'},
      {role:'user' as const,content:'Keep the tempo moderate'},
      {role:'assistant' as const,content:'The agreed public tempo is 84 BPM'},
      {role:'assistant' as const,content:'private-library-clue',privateScopes:['library' as const]}]};
    reset(answer);await run(continued);const msgs=bodies[0].messages;
    assert.deepEqual(msgs.filter(m=>m.role==='user').map(m=>m.content),['Prepare a study mix','Keep the tempo moderate']);
    assert.ok(msgs.some(m=>m.role==='assistant' && m.content?.includes('84 BPM')));assert.ok(!JSON.stringify(msgs).includes('private-library-clue'));
    assert.match(msgs.at(-1)!.content!,/continue from the most recent retained user request/i);
    reset(answer);await run({...continued,contextBudget:{...DEFAULT_CONTEXT_BUDGET,maxHistoryTurns:0}});const none=bodies[0].messages;
    assert.deepEqual(none.filter(m=>m.role==='user').map(m=>m.content),['Keep the tempo moderate']);
    assert.ok(!JSON.stringify(none).includes('84 BPM'));
  });
  await test('stored wording applies to regular and strict picked chat, never adding unrelated context; reset restores default',async()=>{
    const pref=require('../../src/services/ai-dj/preferences');
    await pref.saveAiDjPreferences({...pref.DEFAULT_AI_DJ_PREFERENCES,temperature:.9});
    await app.grantAiDjPromptConsent();reset(answer);await run();assert.equal(bodies[0].temperature,.9);
    reset(answer);await run({...base,history:[{role:'user',content:'PRIVATE PRIOR TEXT'}],context:{...base.context,selectedItem:{kind:'track',title:'Public title',artist:'Public artist',recipient:expectedBase}}});
    assert.equal(bodies[0].temperature,.9);assert.ok(!bodies[0].tools?.length);assert.ok(!JSON.stringify(bodies[0]).includes('PRIVATE PRIOR TEXT'));
    await pref.resetAiDjPreferences();reset(answer);await run();assert.equal(bodies[0].temperature,.2);
  });
  await test('one-shot Ask DJ sends only visibly selected display fields to the bound recipient; no other context, tools or device reads',async()=>{
    await app.grantAiDjPromptConsent();const r=expectedBase;
    const lockedHost:AiDjAgentToolHost={...host,previousLibraryOrigins(){throw Error('no access');},previousLibraryRecipient(){throw Error('no access');}};
    const input={...base,message:'What makes this track interesting?',history:[{role:'user' as const,content:'UNRELATED PRIVATE HISTORY'}],
      memory:'PRIVATE NOTE',context:{...base.context,sources:[],shareLibrary:true,sharePlayback:true,allowSuggestion:true,hasPreviousLibrary:true,
        selectedItem:{kind:'track' as const,title:'Selected fixture',artist:'Safe Artist',recipient:r}}};
    reset(answer);const result=await run(input,lockedHost);assert.equal(result.value.toolCallCount,0);assert.equal(result.value.proposal,undefined);
    const body=bodies[0]; assert.equal(body.tools?.length??0,0);
    const item=JSON.parse(body.messages.find(m=>m.role==='user')!.content!);
    assert.deepEqual(item,{question:input.message,selectedItem:{kind:'track',title:'Selected fixture',artist:'Safe Artist'}});
    for(const marker of ['UNRELATED PRIVATE HISTORY','PRIVATE NOTE',r])assert.ok(!JSON.stringify(body).includes(marker));
    reset(answer);await run({...input,context:{...input.context,selectedItem:{kind:'playlist',title:'Night lists',recipient:r}}},lockedHost);
    assert.deepEqual(JSON.parse(bodies[0].messages.at(-1)!.content!).selectedItem,{kind:'playlist',title:'Night lists'});
    for(const invalid of [{kind:'track',title:'file:///secret',recipient:r},{kind:'playlist',title:'Night',recipient:r,artist:'private'},
      {kind:'track',title:'Track',recipient:r,trackId:'secret'},{kind:'playlist',title:'private-contact@example.invalid',recipient:r}]){
      reset(answer);await assert.rejects(run({...input,context:{...input.context,selectedItem:invalid as typeof input.context.selectedItem}},lockedHost));assert.equal(bodies.length,0);
    }
    reset(answer);await assert.rejects(run({...input,context:{...input.context,selectedItem:{...input.context.selectedItem,recipient:'https://unreviewed.invalid/v1'}}},lockedHost));assert.equal(bodies.length,0);
    reset(call(T.search,{queries:['Night lists']}));await assert.rejects(run(input,lockedHost));assert.equal(hostCalls.length,0);
  });
  await exerciseSavedMusicWorkflow();
  await test('draft discovery and confirmed inference at a new recipient never inherit the old key or secret headers', async () => {
    const old = await setup(); const next = { ...old, baseUrl: 'https://other.invalid/v1', customHeaderNames: ['x-project-key'] };
    savedKey = 'only-for-old'; savedHeaders = [{ name: 'x-project-key', value: 'old-header' }];
    expectedBase = next.baseUrl;
    await app.discoverAiDjModels(next, old.baseUrl, undefined, []);
    assert.equal(lastHeaders.has('authorization'), false); assert.equal(lastHeaders.has('x-project-key'), false);
    await app.discoverAiDjModels(next, old.baseUrl, 'new-key', [{ name: 'x-project-key', value: 'new-header' }]);
    assert.equal(lastHeaders.get('authorization'), 'Bearer new-key'); assert.equal(lastHeaders.get('x-project-key'), 'new-header');
    await app.saveAiDjProviderConfig(next);
    assert.equal(savedKey, undefined); assert.deepEqual(savedHeaders, []);
    reset(); await assert.rejects(run(), (e: any) => e.code === 'consent_required'); assert.equal(bodies.length, 0);
    await app.grantAiDjPromptConsent(); reset(answer); await run();
    assert.equal(lastHeaders.has('authorization'), false); assert.equal(lastHeaders.has('x-project-key'), false);
  });
  await test('delete all cancels an in-flight provider and rejects late-mounted session/note saves', async () => {
    const mem = require('../../src/services/ai-dj/memoryStore') as typeof import('../../src/services/ai-dj/memoryStore');
    const ses = require('../../src/services/ai-dj/sessionStore') as typeof import('../../src/services/ai-dj/sessionStore');
    const { aiDjStorageVersion } = require('../../src/services/ai-dj/erasure') as typeof import('../../src/services/ai-dj/erasure');
    const beforeS = aiDjStorageVersion('sessions'), beforeM = aiDjStorageVersion('notes');
    let entered!: () => void, finish!: () => void;
    const start = new Promise<void>(r => { entered = r; });
    const stop = new Promise<void>(r => { finish = r; });
    reset(async () => { entered(); await stop; return answer(); });
    const running = assert.rejects(run(), (e: any) => e.code === 'cancelled');
    await start; const report = await app.clearAllAiData(); finish(); await running;
    assert.deepEqual(report.failed, []); await assert.rejects(ses.saveAiDjSessions([], beforeS)); await assert.rejects(mem.saveAiDjMemoryNotes([], beforeM));
    assert.equal((await ses.loadAiDjSessions()).length, 0); assert.equal((await mem.loadAiDjMemoryNotes()).length, 0);
  });
  console.log(passed + '/' + passed + ' passed');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
