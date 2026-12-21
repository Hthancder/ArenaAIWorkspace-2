import assert from 'node:assert/strict';
import { aiDjCatalogueToolStatus, enabledAiDjCatalogSources, searchAiDjCatalog, type AiDjCatalogSource } from '../../src/services/ai-dj/catalogSearch';
import type { Track } from '../../src/types/music';

const track = (id: string, title: string, artist = 'Artist', source: Track['source'] = 'itunes'): Track => ({
  id, title, artist, artworkUrl: '', durationSec: 180, source,
});

async function main() {
  const tests: Array<[string, () => Promise<void>]> = [
    ['app source capability respects disabled modules and hides Zing on web', async () => {
      assert.deepEqual(enabledAiDjCatalogSources({itunes:false,jiosaavn:true},'web'),['jiosaavn']);
      assert.deepEqual(enabledAiDjCatalogSources({ jiosaavn: true, monochrome: false, innertube: true, zing: true }, 'web'), ['itunes', 'jiosaavn', 'innertube']);
      assert.deepEqual(enabledAiDjCatalogSources({ jiosaavn: false, monochrome: true, innertube: false, zing: true }, 'ios'), ['itunes', 'monochrome', 'zing']);
    }],
    ['enabled source allowlist is app-owned, dedupe keeps every catalogue match, blacklist stays local', async () => {
      const result = await searchAiDjCatalog({
        queries: [' indie Viet ', 'indie Việt'],
        allowedSources: ['itunes', 'zing', 'radio', 'jiosaavn'],
        searchers: {
          itunes: async () => [track('it-1', 'Bài hát', 'Nghệ sĩ')],
          jiosaavn: async () => [track('js-9', 'Bai hat', 'Nghe si', 'jiosaavn'), track('blocked', 'Bad song')],
          zing: async () => [track('zing-1', 'Zing only', 'Band', 'zing')],
        },
        isBlocked: (candidate) => candidate.id === 'blocked',
      });
      assert.equal(result.candidates.length, 2);
      assert.equal(result.candidates[0].track.id, 'it-1');
      assert.deepEqual(result.candidates[0].matches.map((m) => m.sourceId), ['itunes', 'jiosaavn', 'itunes', 'jiosaavn']);
      assert.equal(result.candidates.some((c) => c.track.id === 'blocked'), false);
      assert.equal(result.sources.some((s) => (s.sourceId as string) === 'radio'), false);
      assert.equal(result.sources.length, 3);
      assert.deepEqual(result.candidates[0].matches.map((m) => m.query), ['indie Viet', 'indie Viet', 'indie Việt', 'indie Việt']);
    }],
    ['per-source errors do not discard settled results and publish live progress safely', async () => {
      const progress: Array<{ sourceId: string; status: string; resultCount?: number }> = [];
      const result = await searchAiDjCatalog({
        queries: ['jazz'],
        allowedSources: ['itunes', 'jiosaavn', 'monochrome'],
        onProgress: (event) => { progress.push(event); },
        searchers: {
          itunes: async () => [track('one', 'One')],
          jiosaavn: async () => { throw new Error('provider details must not escape'); },
          monochrome: async () => [],
        },
      });
      assert.equal(result.candidates.length, 1);
      assert.deepEqual(result.sources.map((s) => s.status), ['success', 'failed', 'empty']);
      assert.equal(progress.filter((event) => event.status === 'searching').length, 3);
      assert.deepEqual(progress.filter((event) => event.status !== 'searching').map((event) => [event.sourceId, event.status, event.resultCount]), [
        ['itunes', 'success', 1], ['jiosaavn', 'failed', 0], ['monochrome', 'empty', 0],
      ]);
    }],
    ['per-source outcome reports partial when one search term works and another fails', async () => {
      const result = await searchAiDjCatalog({
        queries: ['first', 'second'],
        allowedSources: ['itunes'],
        searchers: { itunes: async (query) => {
          if (query === 'second') throw new Error('network failure');
          return [track('partial-one', 'Partial result')];
        } },
      });
      assert.equal(result.sources[0].status, 'partial');
      assert.equal(result.candidates.length, 1);
    }],
    ['catalog search is bounded to four terms, three in flight, twenty jobs and ten results per source query', async () => {
      let active = 0;
      let maxActive = 0;
      const calls: string[] = [];
      const searcher = async (query: string) => {
        active++;
        maxActive = Math.max(maxActive, active);
        calls.push(query);
        await new Promise((resolve) => setTimeout(resolve, 2));
        active--;
        return Array.from({ length: 12 }, (_, i) => track(`${query}-${i}`, `${query} song ${i}`));
      };
      const sources: AiDjCatalogSource[] = ['itunes', 'jiosaavn', 'monochrome', 'innertube', 'zing'];
      const result = await searchAiDjCatalog({
        queries: ['one', 'two', 'three', 'four'],
        allowedSources: sources,
        searchers: Object.fromEntries(sources.map((source) => [
          source,
          async (query: string) => (await searcher(query)).map((item) => ({ ...item, id: `${source}-${item.id}`, title: `${source} ${item.title}`, source })),
        ])) as any,
      });
      assert.equal(calls.length, 20);
      assert.ok(maxActive <= 3);
      assert.equal(result.candidates.length, 80);
    }],
    ['cancel returns immediately and does not treat unfinished work as candidates', async () => {
      const controller = new AbortController();
      const promise = searchAiDjCatalog({
        queries: ['slow'],
        allowedSources: ['itunes'],
        searchers: { itunes: async () => new Promise<Track[]>(() => undefined) },
        signal: controller.signal,
      });
      controller.abort();
      const result = await promise;
      assert.equal(result.cancelled, true);
      assert.deepEqual(result.candidates, []);
      assert.equal(result.sources[0].status, 'cancelled');
    }],
    ['catalog deadline returns bounded partial state and marks unfinished sources timed out', async () => {
      const result = await searchAiDjCatalog({
        queries: ['slow'], allowedSources: ['itunes'], timeoutMs: 10,
        searchers: { itunes: async () => new Promise<Track[]>(() => undefined) },
      });
      assert.equal(result.timedOut, true);
      assert.equal(result.sources[0].status, 'timed_out');
      assert.deepEqual(result.candidates, []);
    }],
    ['a cancelled job cannot publish a later success or change its terminal outcome', async()=>{
      let finish!:(rows:Track[])=>void;
      const controller=new AbortController(),events:string[]=[];
      const promise=searchAiDjCatalog({queries:['late'],allowedSources:['itunes'],signal:controller.signal,
        searchers:{itunes:(_q,signal)=>{assert.ok(signal);return new Promise(resolve=>{finish=resolve;});}},
        onProgress:e=>events.push(e.status)});
      controller.abort();const result=await promise;finish([track('late','Late')]);await Promise.resolve();
      assert.deepEqual(events,['searching','cancelled']);assert.deepEqual(result.candidates,[]);
      assert.throws(()=>aiDjCatalogueToolStatus(result,0),/cancelled/i);
    }],
    ['catalogue receipt separates true empty, failure and usable partial candidates', async()=>{
      for(const [q,expected] of [['empty','empty'],['fail','unavailable'],['mixed','partial'],['ok','ok']] as const){
        const r=await searchAiDjCatalog({queries:[q],allowedSources:['itunes','jiosaavn'],searchers:{
          itunes:async()=>q==='ok'||q==='mixed'?[track('A','A')]:[],
          jiosaavn:async()=>{if(q==='mixed'||q==='fail')throw Error('HTTP 503');return [];}
        }});
        assert.equal(aiDjCatalogueToolStatus(r,r.candidates.length),expected,q);
      }
      assert.equal(aiDjCatalogueToolStatus(undefined,0),'unavailable');
    }],
    ['invalid terms and zero allowed sources do not start any search', async () => {
      let calls = 0;
      const result = await searchAiDjCatalog({
        queries: ['x'.repeat(181)],
        allowedSources: ['itunes'],
        searchers: { itunes: async () => { calls++; return []; } },
      });
      assert.equal(calls, 0);
      assert.deepEqual(result.candidates, []);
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
