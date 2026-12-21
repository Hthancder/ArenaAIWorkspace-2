const test=require('node:test'), assert=require('node:assert/strict');
const ts=require('typescript'),vm=require('node:vm'),fs=require('node:fs');
const pins=require('../../src/services/home/folderPins.ts');
const {normalizeHome}=require('../../src/services/home/homeLayout.ts');
const code=ts.transpileModule(fs.readFileSync('src/services/local/localLibrary.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function make(){
  const exports={};
  vm.runInNewContext(code,{exports,crypto:require('node:crypto').webcrypto,require:name=>{
    if(name==='react-native')return {Platform:{OS:'web'}};
    if(name==='./moveIdentity')return require('../../src/services/local/moveIdentity.ts');
    if(name==='../storage/store')return {appDurable:{read:async(_,o)=>({value:o.fallback,source:'empty'})}};
    if(name==='../home/folderPins')return pins;
    return {};
  },console,setTimeout});
  const lib=exports.LocalLibrary;
  lib.loadMeta=async()=>{};
  lib.saveMeta=()=>{};
  lib.state.autoFetch=false;
  return lib;
}
test('only opaque keys survive Home normalization, never folder names or paths',()=>{
  const key='folder:'+'b'.repeat(32);
  const home=normalizeHome({doors:[key,key,'folder:My Music','folder:../','local'],
    sourceLabels:{[key]:{name:'Private',art:'https://example.invalid/Private'}}});
  assert.deepEqual(home.doors,[key,'local']);
  assert.ok(!JSON.stringify(home).includes('Private'));
});
test('actual web storage follows the same directory through rename and move',async()=>{
  const lib=make(),fs=lib.backend;
  fs.mkdir('Đêm');fs.mkdir('Album');fs.mkdir('Khác/Đêm');
  await lib.scan();
  const lookup=lib.folderIndex();
  assert.equal(lookup,lib.folderIndex());
  const index=await lookup;
  assert.equal(index.size,4);
  const id=[...index.keys()].find(id=>index.get(id).path==='Đêm');
  assert.ok(id);
  fs.move('Đêm','Album','Tháng 5');
  assert.equal(await lib.checkPin(id),null);
  await lib.scan();
  assert.equal((await lib.checkPin(id)).path,'Album/Tháng 5');
  fs.move('Album','','Mới');
  await lib.scan();
  assert.equal((await lib.checkPin(id)).path,'Mới/Tháng 5');
});
test('same path recreated before or after a scan does not reopen the pin',async()=>{
  const lib=make(),fs=lib.backend;
  fs.mkdir('Chill');await lib.scan();
  const [id]=(await lib.folderIndex()).keys();
  assert.ok(await lib.checkPin(id));
  fs.remove('Chill');fs.mkdir('Chill');
  assert.equal(await lib.checkPin(id),null);
  await lib.scan();
  assert.equal(await lib.checkPin(id),null);
  assert.equal((await lib.folderIndex()).size,1);
});
test('failed rescan disallows old key, access can be restored',async()=>{
  const lib=make(),fs=lib.backend;
  fs.mkdir('Jazz');await lib.scan();
  const [id]=(await lib.folderIndex()).keys();
  const list=fs.list;
  fs.list=()=>{throw Error('access denied');};
  await lib.scan();
  assert.equal(lib.getState().scanning,false);
  assert.match(lib.getState().error,/access denied/);
  assert.equal(await lib.checkPin(id),null);
  fs.list=list;await lib.scan();
  assert.equal((await lib.checkPin(id)).name,'Jazz');
});
test('late verification cannot open against a newer scan',async()=>{
  const lib=make(),fs=lib.backend;
  fs.mkdir('Jazz');await lib.scan();
  const [id]=(await lib.folderIndex()).keys();
  const keys=await fs.folderKeys(['Jazz']);
  let release;
  fs.folderKeys=()=>new Promise(resolve=>{release=()=>resolve(keys);});
  const result=lib.checkPin(id);
  await new Promise(resolve=>setImmediate(resolve));
  await lib.scan();
  release();
  assert.equal(await result,null);
});
test('ambiguous IDs spanning batches, malformed keys and truncated replies fail closed',async()=>{
  const root={folders:Array.from({length:131},(_,i)=>({folders:[],path:String(i)}))};
  const calls=[];
  const index=await pins.indexFolders(root,async paths=>{
    calls.push(paths.length);
    return paths.map(p=>p==='130'?'':p==='128'?'0'.repeat(32):p.padStart(32,'0'));
  });
  assert.deepEqual(calls,[128,3]);
  assert.equal(index.size,128);
  assert.equal(index.has('folder:'+'0'.repeat(32)),false);
  await assert.rejects(pins.indexFolders(root,async()=>[]),/Incomplete/);
});
