import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveLook,lookFieldOverride,entry,packRow,unpackRow,origin,moveLooks,albumKey,withOrigin} from '../../src/services/playback/playerLook';
import {DEFAULT_PREFERENCES} from '../../src/constants/preferences';
import {projectQueue} from '../../src/services/playback/projectQueue';
const track={id:'x',albumId:'z',source:'itunes' as const,artist:'A',title:'B',durationSec:120,artworkUrl:''};
const p={...DEFAULT_PREFERENCES,playerLooks:{'list:a':{style:'GALLERY' as const,paper:'noir' as const},'album:itunes:z':{style:'CINEMATIC' as const}}};
test('independent priorities across session song playlist album and global',()=>{
 const song={...p,playerLooks:{...p.playerLooks,'song:x':{style:'LIQUID' as const}}};
 assert.equal(resolveLook(song,track,'a',{style:'TYPOGRAPHY'}).style,'TYPOGRAPHY');
 assert.equal(resolveLook(song,track,'a').style,'LIQUID');
 assert.equal(resolveLook(p,track,'a').style,'GALLERY');
 assert.equal(resolveLook(p,track,'a',{style:'GALLERY'}).paper,'noir');
 assert.equal(resolveLook(p,track).style,'CINEMATIC');
 assert.equal(resolveLook(p,{...track,albumId:undefined}).style,p.playerStyle);
});
test('queue occurrences retain origin across insert reorder storage and filtering',()=>{
 const a=entry(track,'a'),b=entry(track,'b');
 const queue=projectQueue([a,b,entry(track)].reverse(),2,()=>true,3).queue;
 const saved=JSON.parse(JSON.stringify(queue.map(packRow))).map(unpackRow);
 assert.deepEqual(saved.map((x:typeof a)=>origin(x)?.playlist),[undefined,'b','a']);
 assert.notEqual(origin(saved[1])?.key,origin(saved[2])?.key);
 assert.equal(JSON.stringify(a),JSON.stringify(track));
 assert.equal(origin(unpackRow(track))?.playlist,undefined);
 assert.equal(origin(withOrigin({...track,id:'moved'},a))?.playlist,'a');
});
test('album keys are provider scoped and never inferred from title',()=>{
 assert.notEqual(albumKey(track),albumKey({...track,source:'zing'}));
 assert.equal(albumKey({...track,albumId:undefined,album:'z'}),'');
});
test('move follows renamed file, never overwrites existing destination',()=>{
 const old={'song:x':{style:'LIQUID' as const}};
 const map={x:{...track,id:'y'}};
 assert.deepEqual(moveLooks(old,map),{'song:y':old['song:x']});
 const both={...old,'song:y':{style:'GALLERY' as const}};
 assert.deepEqual(moveLooks(both,map),both);
});

import {snapshotLook,albumRows} from '../../src/services/playback/playerLook';
import {createDurable} from '../../src/services/storage/durable';
test('motion false survives storage and inherits independently of the style',()=>{
 const prefs={...p,playerLooks:{...p.playerLooks,'song:x':{motion:false},global:{tone:'warm' as const,motion:true}}};
 const r=resolveLook(JSON.parse(JSON.stringify(prefs)),track,'a',{style:'LIQUID'});
 assert.equal(r.motion,false);
 assert.equal(r.sources.motion,'song:x');
 assert.equal(r.sources.paper,'list:a');
 assert.equal(r.tone,'warm');
 assert.equal(r.sources.tone,'global');
 assert.equal(resolveLook(prefs,track,'a',{motion:true}).motion,true);
 assert.equal(resolveLook(prefs,track,'a',{}).motion,false);
});
test('a preset copies presentation only, independent of subsequent changes to source',()=>{
 const v={...resolveLook(p,track,'a'),motion:false,lyrics:'private',playlist:'private'};
 const saved=snapshotLook(v);
 v.paper='album';
 assert.deepEqual(saved,{style:'GALLERY',paper:'noir',tone:'album',text:'editorial',motion:false,ending:true,vocalTail:'reprise',coverEnd:'auto',seekPreview:'lyrics'});
 const applied=snapshotLook(saved);
 saved.style='LIQUID';
 assert.equal(applied.style,'GALLERY');
 assert.deepEqual(snapshotLook({motion:'false',tone:'?'} as any),{});
});
test('Gallery uses ordered unique tracks within one provider album only',()=>{
 const tracks=[track,{...track,id:'extra',source:'zing' as const},{...track,id:'y'},track];
 assert.deepEqual(albumRows(track,tracks).map(t=>t.id),['x','y']);
 assert.deepEqual(albumRows({...track,albumId:undefined},tracks),[]);
});
test('failed writes do not count as saved and the same draft can be retried',async()=>{
 let fail=true;
 let disk='';
 const durable=createDurable({getItem:async()=>disk,setItem:async(_,s)=>{if(fail)throw Error('full');disk=s},removeItem:async()=>{}},{retryDelayMs:1});
 const draft={playerLooks:{'song:x':{motion:false}}};
 durable.gate(['p']);
 assert.equal(await durable.writeChecked('p',draft),false);
 durable.open(['p']);
 assert.equal(await durable.writeChecked('p',draft),false);
 assert.equal(disk,'');
 fail=false;
 assert.equal(await durable.writeChecked('p',draft),true);
 assert.deepEqual(JSON.parse(disk),draft);
});

test('seek lens has independent scoped inheritance, reset and storage',()=>{
 const pref={...p,playerLooks:{...p.playerLooks,'list:a':{seekPreview:'clock' as const},'song:x':{seekPreview:'off' as const}}};
 const active=resolveLook(pref,track,'a',{seekPreview:'lyrics'});
 assert.equal(active.sources.seekPreview,'session');
 assert.equal(snapshotLook(active).seekPreview,'lyrics');
 assert.equal(resolveLook(pref,track,'a').seekPreview,'off');
 assert.equal(resolveLook(pref,{...track,id:'y'},'a').seekPreview,'clock');
 assert.equal(resolveLook(p,track).seekPreview,'lyrics');
 assert.equal(snapshotLook({seekPreview:'unknown' as any}).seekPreview,undefined);
});


test('a more specific effect or scrub hint can override a global edit without changing layout',()=>{
 const prefs={...DEFAULT_PREFERENCES,playerLooks:{'song:x':{vocalTail:'off' as const,seekPreview:'clock' as const},
   global:{vocalTail:'curtain' as const,seekPreview:'off' as const}}};
 const planned=resolveLook(prefs),live=resolveLook(prefs,track);
 const before=(k:string)=>k==='song:x';
 assert.equal(planned.style,live.style);
 assert.equal(live.source,'global');
 assert.deepEqual(lookFieldOverride('vocalTail',planned,live,before),{scope:'song:x',field:'vocalTail'});
 assert.deepEqual(lookFieldOverride('seekPreview',planned,live,before),{scope:'song:x',field:'seekPreview'});
 assert.equal(lookFieldOverride('style',planned,live,before),undefined);
});

test('same values do not warn; more specific motion or master off masks an ending',()=>{
 const prefs={...DEFAULT_PREFERENCES,playerLooks:{'song:x':{vocalTail:'curtain' as const},
   global:{vocalTail:'curtain' as const,coverEnd:'iris' as const}}};
 const planned=resolveLook(prefs),same=resolveLook(prefs,track);
 const before=(k:string)=>k!=='global';
 assert.equal(lookFieldOverride('vocalTail',planned,same,before),undefined);
 assert.deepEqual(lookFieldOverride('coverEnd',planned,resolveLook(prefs,track,undefined,{motion:false}),before),
   {scope:'session',field:'motion'});
 assert.deepEqual(lookFieldOverride('vocalTail',planned,resolveLook(prefs,track,undefined,{ending:false}),before),
   {scope:'session',field:'ending'});
});
