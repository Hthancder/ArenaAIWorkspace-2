// No live transports. Exercise the actual Apple parser/adapter as well as broker state.
import assert from 'node:assert/strict';
import { collectSearch, searchSourceAccess } from '../../src/services/discovery/searchBroker';
import { searchItunesAlbums, searchItunesTracks } from '../../src/services/providers/itunesProvider';

async function main() {
  const modules = {itunes: true, jiosaavn: true, monochrome: false, innertube: false,
    zing: true, soundcloud: true, bandcamp: false, invidious: true};
  const web = searchSourceAccess(modules, 'web');
  assert.deepEqual(web, {itunes: true, jiosaavn: true, monochrome: false, innertube: false,
    video: false, zing: false, soundcloud: false, bandcamp: false, deezer: false, audius: true, radio: true});
  assert.deepEqual(searchSourceAccess(modules, 'ios'), {...web, zing: true, soundcloud: true, deezer: true});
  assert.equal(searchSourceAccess({...modules, innertube: true}, 'ios').video, true);
  const original = globalThis.fetch;
  const calls: string[] = [];
  let mode: 'partial' | 'failed' | 'empty' | 'malformed' = 'partial';
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (mode === 'malformed') return Response.json({ message: 'service busy' });
    if (mode === 'failed' || (mode === 'partial' && String(url).includes('entity=album')))
      return new Response(null, {status:503});
    return Response.json({results: mode === 'empty' ? [] : [
      {trackId:101,trackName:'Available Song',artistName:'Artist'}]});
  };
  let skippedCalls = 0;
  const lanes = [
    {id:'itunes',enabled:true,run:async (s:AbortSignal) => ({tracks:await searchItunesTracks('test',20,'VN',s)})},
    {id:'itunes-albums',enabled:true,run:async (s:AbortSignal) => ({albums:await searchItunesAlbums('test',8,'VN',s)})},
    {id:'disabled',enabled:false,run:async () => {skippedCalls++;return {};}},
  ];
  try {
    const partial = await collectSearch(lanes);
    assert.equal(partial.status,'partial'); assert.deepEqual(partial.sources,{itunes:'succeeded','itunes-albums':'failed',disabled:'skipped'});
    assert.deepEqual(partial.tracks.map(t=>t.title),['Available Song']);
    mode = 'failed'; assert.equal((await collectSearch(lanes)).status,'unavailable');
    mode = 'malformed'; assert.equal((await collectSearch(lanes)).status,'unavailable');
    mode = 'empty'; assert.equal((await collectSearch(lanes)).status,'ok');
    assert.equal((await collectSearch(lanes.slice(2))).status,'skipped');
    assert.equal(skippedCalls,0); assert.equal(calls.length,8);

    let timedSignal:AbortSignal|undefined;
    const hung = {id:'hung',enabled:true,run:(s:AbortSignal) => {timedSignal=s;return new Promise<never>(()=>{});}};
    assert.equal((await collectSearch([...lanes,hung],undefined,15)).status,'partial'); assert.ok(timedSignal?.aborted);
    const ac = new AbortController(); const pending=collectSearch([hung],ac.signal); ac.abort();
    await assert.rejects(pending,{name:'AbortError'});
    await assert.rejects(collectSearch(lanes,ac.signal),{name:'AbortError'});
    assert.equal(calls.length,10);
    console.log('PASS: genuine adapter partial/failed/malformed/empty, disabled source, deadlines and stale cancellation');
  } finally {globalThis.fetch=original;}
}
void main().catch(e=>{console.error(e);process.exitCode=1;});
