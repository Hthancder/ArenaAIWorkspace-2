import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
import {searchSourceAccess} from '../../src/services/discovery/searchBroker';
import {canDownloadPairRecording} from '../../src/services/download/pairDownload';

const modules={soundcloud:true,bandcamp:true} as Parameters<typeof searchSourceAccess>[0];
const web=searchSourceAccess(modules,'web'), ios=searchSourceAccess(modules,'ios');
const base:Track={id:'audius-2024',title:'Cùng tên',artist:'Tác giả',durationSec:140,artworkUrl:'',
  source:'audius',streamUrl:'https://api.audius.co/v1/tracks/2024/stream?app_name=HolySic'};
test('exact full-track source works; a sibling, preview, live station and credentialled URL do not qualify',()=>{
  assert.equal(canDownloadPairRecording(base,web),true);
  assert.equal(canDownloadPairRecording({...base,id:'audius-2012'},web),false);
  assert.equal(canDownloadPairRecording({...base,streamUrl:base.streamUrl?.replace('/stream','/preview')},web),false);
  assert.equal(canDownloadPairRecording({...base,streamUrl:base.streamUrl?.replace('https://','https://user:pw@')},web),false);
  assert.equal(canDownloadPairRecording({...base,isLive:true},web),false);
  assert.equal(canDownloadPairRecording({...base,source:'itunes'},web),false);
});
test('native ID routes require both a well-formed ID and enabled access; no title fallback',()=>{
  const sc={...base,source:'soundcloud' as const,id:'sc-2024'};
  const bc={...base,source:'bandcamp' as const,id:'bc-23-2024'};
  assert.equal(canDownloadPairRecording(sc,web),false);
  assert.equal(canDownloadPairRecording(bc,web),false);
  assert.equal(canDownloadPairRecording(sc,ios),true);
  assert.equal(canDownloadPairRecording(bc,ios),true);
  assert.equal(canDownloadPairRecording({...bc,id:'bc-missing'},ios),false);
  assert.equal(canDownloadPairRecording(sc,searchSourceAccess({...modules,soundcloud:false},'ios')),false);
});
