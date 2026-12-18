// Tests the application's real scan, move, recovery, Locate and sidecar code with fake Expo primitives.
// No actual iPhone, document provider, directory or listener files are accessed.
// Run with Node and TypeScript installed, from the project root.
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm'), assert=require('node:assert/strict'),test=require('node:test'),crypto=require('node:crypto');
const ts=require(path.resolve('node_modules/typescript'));
const code=name=>ts.transpileModule(fs.readFileSync('src/services/local/'+name+'.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const localSource=code('localLibrary');
function pure(name){const exports={};vm.runInNewContext(code(name),{exports});return exports}
const binding=pure('moveIdentity'),pair=pure('pairedFileMove');
const MOVES='@holysic/local_moves_v1',original='ORIGINAL',other='IMPOSTOR',words='[00:03]Đúng bài';
function fixture(){return {files:{'a.wav':original,'a.lrc':words},disk:{}}}
function mount(data,after=()=>{},queried=[]){
 const {files,disk}=data;
 const base='file:///mock/';
 const rel=uri=>decodeURIComponent(uri.slice(base.length));
 class File{
  constructor(uri){this.uri=uri;this.name=rel(uri)}
  get exists(){return Object.hasOwn(files,this.name)}
  get size(){return Buffer.byteLength(files[this.name])}
  get modificationTime(){return 100000}
  open(){const buf=Buffer.from(files[this.name]);return {size:buf.length,offset:0,readBytes(n){return buf.subarray(this.offset,this.offset+n)},close(){}}}
  rename(name){assert.ok(this.exists);assert.ok(!Object.hasOwn(files,name));files[name]=files[this.name];delete files[this.name];after('renamed-'+name)}
 }
 class Directory{
  constructor(uri){this.uri=uri}
  get exists(){return this.uri===base}
  list(){return Object.keys(files).map(n=>new File(base+encodeURIComponent(n)))}
 }
 const durable={
  async read(k,op){return Object.hasOwn(disk,k)?{source:'stored',value:structuredClone(disk[k])}:{source:'empty',value:op.fallback}},
  async write(k,v){disk[k]=structuredClone(v);after('write-'+k);return true},
  async writeChecked(k,v){return this.write(k,v)}
 };
 const exports={};
 const env={exports,console,setTimeout,clearTimeout,require:name=>{
  if(name==='react-native')return {Platform:{OS:'ios'}};
  if(name==='expo-file-system')return {File,Directory,Paths:{document:new Directory(base)}};
  if(name==='expo-file-system/legacy')return {async getInfoAsync(uri,{md5}){
   assert.equal(md5,true);queried.push(rel(uri));
   const raw=files[rel(uri)];
   return raw?{exists:true,size:Buffer.byteLength(raw),md5:crypto.createHash('md5').update(raw).digest('hex')}:{exists:false}
  }};
  if(name==='./tagReader')return {readTags:async()=>({durationSec:240,title:'Chieu',artist:'Minh'}),decodeText:b=>Buffer.from(b).toString()};
  if(name==='./pairedFileMove')return pair;
  if(name==='./moveIdentity')return binding;
  if(name==='../audio/formatSniff')return {PLAYABLE_EXT:/\.wav$/i,MIDI_EXT:/\.mid$/i};
  if(name==='../storage/store')return {appDurable:durable};
  return {};
 }};
 vm.runInNewContext(localSource,env);
 return exports.LocalLibrary;
}
async function scan(lib){
 await lib.scan();
 assert.equal(lib.state.error,undefined);
 return lib.state.files.map(f=>f.track)
}
async function cases(){
 const data=fixture(),frames={};
 const lib=mount(data,k=>{if(k==='write-'+MOVES&&data.disk[MOVES].entries[0]?.pending)frames.before=structuredClone(data);
  if(k.startsWith('renamed-'))frames[k]=structuredClone(data)});
 const [a]=await scan(lib);
 frames.original=structuredClone(data);
 await lib.rename('a.wav','b');
 assert.equal((await lib.locate(a,true)).uri,'file:///mock/b.wav');
 frames.done=structuredClone(data);
 return {a,frames}
}
test('F4 fresh runtime after durable intent: unchanged original remains exact; matching metadata at destination cannot hijack it',async()=>{
 const {a,frames}=await cases();
 const before=frames.before;before.files['b.wav']=other;
 const lib=mount(before);await scan(lib);
 assert.equal((await lib.locate(a,true)).uri,'file:///mock/a.wav');
 assert.equal((await lib.lyricsFor(a,true,true))?.text,words);
});
test('F4 fresh runtime after move, before scan: exact old owner follows real file, not a same-size/tags/timestamp occupant or sidecar',async()=>{
 const {a,frames}=await cases();
 for(const phase of ['renamed-b.lrc','done']){
  const data=frames[phase];data.files['a.wav']=other;data.files['a.lrc']='[00:03]Decoy';
  const lib=mount(data);const tracks=await scan(lib);
  assert.equal((await lib.locate(a,true)).uri,'file:///mock/b.wav');
  assert.equal((await lib.lyricsFor(a,true,true))?.text,words);
  assert.equal(tracks.length,2);
  assert.equal(tracks.filter(t=>t.id===a.id).length,1);
  assert.equal(binding.sameLocalFile(a,tracks.find(t=>t.id===a.id)),true);
  const fresh=mount(data);await scan(fresh);
  assert.equal((await fresh.locate(a,true)).uri,'file:///mock/b.wav');
 }
});
test('F4 crash with identical bytes at both paths: old recording remains unbound with no automatic sidecar',async()=>{
 const {a,frames}=await cases();
 const data=frames['renamed-b.lrc'];data.files['a.wav']=original;
 const lib=mount(data);await scan(lib);
 assert.equal((await lib.locate(a,true)).how,'missing');
 assert.equal(await lib.lyricsFor(a,true,true),null);
});
test('F4 replaced destination with identical metadata but different bytes: no playback, no returned sidecar',async()=>{
 const {a,frames}=await cases();
 const data=frames.done;data.files['b.wav']=other;
 const lib=mount(data);await scan(lib);
 assert.equal((await lib.locate(a,true)).how,'missing');
 assert.equal(await lib.lyricsFor(a,true,true),null);
});
test('F4 power loss right after audio rename: old sidecar must not attach to a new occupant',async()=>{
 const {a,frames}=await cases();
 const data=frames['renamed-b.wav'];data.files['a.wav']=other;
 const lib=mount(data);const tracks=await scan(lib);
 const decoy=tracks.find(t=>t.id!==a.id);
 const left=await lib.lyricsFor(decoy,true,true);
 assert.equal((await lib.lyricsFor(a,true,true))?.text,words);
 assert.equal(left,null);
});
test('F4 unlinked legacy path is not sufficient proof after a fresh scan',async()=>{
 const data=fixture();
 const [initial]=await scan(mount(data));
 const legacy={...initial};delete legacy.localIdentity;
 const fresh=mount(data);await scan(fresh);
 assert.equal((await fresh.locate(legacy,true)).how,'missing');
});
test('F4 no full-file hashes at launch; attest only chosen recording, reopen exact, detect replacement of equal size/time/tags',async()=>{
 const data=fixture();data.files['unrelated.wav']='UNRELATED';
 const queried=[];
 const lib=mount(data,()=>{},queried);
 const rows=await scan(lib);
 const a=rows.find(t=>t.id==='lf:a.wav');
 assert.deepEqual(queried,[]);
 await lib.attest([a,a]);
 assert.ok(queried.includes('a.wav'));
 assert.ok(!queried.includes('unrelated.wav'));
 const snapshot=structuredClone(data),start=[];
 const same=mount(snapshot,()=>{},start);
 await scan(same);
 assert.deepEqual(start,[]);
 assert.equal((await same.locate(a,true)).uri,'file:///mock/a.wav');
 assert.equal((await same.lyricsFor(a,true,true))?.text,words);
 const swapped=structuredClone(snapshot);swapped.files['a.wav']=other;
 const changed=mount(swapped);await scan(changed);
 assert.equal((await changed.locate(a,true)).how,'missing');
 assert.equal(await changed.lyricsFor(a,true,true),null);
});
test('F4 rename after a manual save preserves the original logical ID for multiple moves',async()=>{
 const data=fixture(),lib=mount(data),[a]=await scan(lib);
 await lib.attest([a]);
 await lib.rename('a.wav','b');
 await lib.rename('b.wav','c');
 data.files['a.wav']=other;data.files['b.wav']=other;
 const fresh=mount(data);
 const tracks=await scan(fresh);
 assert.equal((await fresh.locate(a,true)).uri,'file:///mock/c.wav');
 assert.equal((await fresh.lyricsFor(a,true,true))?.text,words);
 assert.equal(new Set(tracks.map(t=>t.id)).size,3);
});
