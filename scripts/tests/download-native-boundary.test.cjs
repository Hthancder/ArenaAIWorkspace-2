// Simulated File/Directory boundary. Does not certify the iPhone or AVPlayer.
const assert=require('node:assert/strict');
const test=require('node:test');
const Module=require('node:module');
const root='file:///new/Documents/';
const files=new Map();
let failWrite=false;
class Directory {
  constructor(d,name){this.uri=d.uri+name+'/';this.exists=true}
}
class File {
  constructor(d,n){this.uri=n?d.uri+n:d;this.name=this.uri.split('/').pop()}
  get size(){return files.get(this.uri)?.length||0}
  get exists(){return files.has(this.uri)}
  open(){const data=files.get(this.uri);return {size:data.length,offset:0,readBytes(n){return data.slice(this.offset,this.offset+n)},close(){}}}
  create(){if(this.exists)throw Error();files.set(this.uri,Buffer.alloc(0))}
  write(b){if(failWrite)throw Error('no space');files.set(this.uri,b)}
  delete(){files.delete(this.uri)}
}
const loader=Module._load;
Module._load=function(name,...rest){
  if(name==='expo-file-system')return {Directory,File,Paths:{document:{uri:root}}};
  if(name==='react-native')return {Platform:{OS:'ios'},Image:{getSize:async()=>({width:25,height:25})}};
  if(name==='../library/libraryTools')return {rebaseDocumentUri:s=>s.replace('file:///old/Documents/',root)};
  return loader.call(this,name,...rest);
};
const {prepareDetails,restoreDownloads,rememberFiles,downloadingFile,protectedDownload,discardCopy,
  validUri}=require('../../src/services/download/downloadFiles');
const {newCopy}=require('../../src/services/download/downloadRecord');
Module._load=loader;
const dir=root+'holysic-offline/';
const art=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const fixture=()=>({track:{id:'T:1',title:'Phiên bản 1',source:'audius',artworkUrl:'data:image/png;base64,'+art.toString('base64')},
  localUri:dir+'T_1.m4a',downloadedAt:17,qualityLabel:'A',sizeBytes:200});
test('native boundary: rebases ownership on update and keeps both files through a cache clear',async()=>{
  const m=fixture();
  const af=dir+'T_1.artwork.jpg';
  files.set(m.localUri,Buffer.alloc(200,5));files.set(af,art);
  const prev=s=>s.replace('/new/','/old/');
  const restored=await restoreDownloads({'T:1':{...m,localUri:prev(m.localUri),artworkLocalUri:prev(af)}});
  assert.equal(restored['T:1'].localUri,m.localUri);
  assert.equal(restored['T:1'].artworkLocalUri,af);
  assert.equal(restored['T:1'].artworkBytes,12);
  assert.ok(protectedDownload(af)&&protectedDownload(m.localUri));
  const part=dir+'current.mp3';const release=downloadingFile(part);
  assert.ok(protectedDownload(part)&&protectedDownload(part+'.part'));
  release();assert.ok(!protectedDownload(part));
  assert.ok(!validUri(root+'custom.jpg',undefined,m.track.id,true));
  assert.ok(!validUri(dir+'T_1.artwork.png/../x',undefined,m.track.id,true));
});
test('native boundary: disk full during repair leaves original audio, no half-written cover; retry can succeed',async()=>{
  const m=fixture();files.set(m.localUri,Buffer.alloc(200,5));
  failWrite=true;const before=[...files.keys()];
  const failed=await prepareDetails(m,()=>false,()=>true);
  assert.equal(failed.row.artworkLocalUri,undefined);assert.deepEqual([...files.keys()],before);
  failWrite=false;
  const saved=await prepareDetails(m,()=>false,()=>true);const art=saved.row.artworkLocalUri;
  assert.ok(validUri(art,saved.row.artworkCopy,m.track.id,true));
  assert.ok(protectedDownload(art));rememberFiles({'T:1':saved.row});saved.release();
  assert.ok(protectedDownload(art));
  files.delete(art);
  const cold=await restoreDownloads({'T:1':saved.row});
  assert.ok(cold['T:1']&&!cold['T:1'].artworkLocalUri);
});
test('native boundary: never delete a shared file, unrelated original photo or another generation',async()=>{
  const m=fixture(), custom=root+'user.jpg';files.set(custom,art);files.set(m.localUri,Buffer.alloc(100));
  await discardCopy({...m,artworkLocalUri:custom},{other:{...m,track:{...m.track,id:'other'}}});
  assert.ok(files.has(custom)&&files.has(m.localUri));
  await discardCopy({...m,artworkLocalUri:custom},{});
  assert.ok(files.has(custom)&&!files.has(m.localUri));
  const replacement={...m,audioCopy:newCopy()};
  files.set(m.localUri,Buffer.alloc(100));
  await discardCopy(replacement,{});assert.ok(files.has(m.localUri));
});
test('native boundary: two v1 names collapsed into one filename are withheld rather than played as each other',async()=>{
  const m=fixture();files.set(m.localUri,Buffer.alloc(100));
  const other={...m,track:{...m.track,id:'T/1'}};
  assert.deepEqual(await restoreDownloads({'T:1':m,'T/1':other}),{});
  assert.deepEqual(await restoreDownloads({'T:1':{...m,ambiguousLegacy:true}}),{});
});
