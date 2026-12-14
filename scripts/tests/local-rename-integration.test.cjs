// The real LocalLibrary rename/move entry points with a controlled file backend.
const test=require('node:test'),assert=require('node:assert/strict');
const ts=require('typescript'),vm=require('node:vm'),fs=require('node:fs');
const code=ts.transpileModule(fs.readFileSync('src/services/local/localLibrary.ts','utf8'),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText;
function make(fail='') {
  const exports={},durable=new Map();
  vm.runInNewContext(code,{exports,require:name=>{
    if(name==='./moveIdentity')return require('../../src/services/local/moveIdentity.ts');
    if(name==='../storage/store')return {appDurable:{
      writeChecked:async(k,v)=>{durable.set(k,structuredClone(v));return true},
      read:async(k,{fallback})=>({value:durable.get(k)??fallback,source:durable.has(k)?'stored':'empty'})
    }};
    if(name==='./tagReader')return {decodeText:bytes=>Buffer.from(bytes).toString()};
    if(name==='react-native')return {Platform:{OS:'web'}};
    if(name==='./pairedFileMove')return require('../../src/services/local/pairedFileMove.ts');
    if(name==='../audio/formatSniff')return {PLAYABLE_EXT:/\.(wav|mp3)$/i};
    return {};
  },console,setTimeout});
  const library=exports.LocalLibrary, files=new Map([['a.wav','audio'],['a.lrc','words']]);
  let scanned=0,notified=0,remapped=[];
  library.state.ready=true;
  library.state.files=['a.wav','c.wav'].map((path,i)=>({path,track:{id:'lf:'+path,localIdentity:'identity'+i}}));
  library.backend={
    proof:async path=>files.has(path)?'recording-'+files.get(path).replaceAll(' ','-'):undefined,
    exists:p=>files.has(p),
    move(from,dir,name){
      if(from===fail)throw Error('IO');
      const target=dir?dir+'/'+name:name;
      if(!files.has(from)||files.has(target))throw Error('collision');
      files.set(target,files.get(from));files.delete(from);
    }
  };
  library.lrcByBase=new Map([['a','a.lrc']]);
  library.namesIn=()=>[];
  library.applyRenames=pairs=>{remapped.push(...JSON.parse(JSON.stringify(pairs)))};
  library.scan=async()=>{scanned++};
  library.emitRemap=()=>{notified++};
  return {library,files,counts:()=>({scanned,notified,remapped})};
}
test('actual rename refuses destination lyric collision before any audio move',async()=>{
  const {library,files,counts}=make();
  files.set('b.lrc','another recording');
  await assert.rejects(library.rename('a.wav','b'),/lyrics_file_exists/);
  assert.equal(files.get('a.wav'),'audio');assert.equal(files.get('a.lrc'),'words');
  assert.equal(files.get('b.lrc'),'another recording');
  assert.equal(counts().notified,0);
});
test('actual rename rolls back if the sidecar move fails',async()=>{
  const {library,files}=make('a.lrc');
  await assert.rejects(library.rename('a.wav','b'),/lyrics_file_move_failed/);
  assert.ok(files.has('a.wav')&&!files.has('b.wav'));
});
test('actual rename commits both paths then rescans and notifies once',async()=>{
  const {library,files,counts}=make();
  assert.equal(await library.rename('a.wav','b'),'b.wav');
  assert.equal(files.get('b.lrc'),'words');
  assert.deepEqual(counts(),{scanned:1,notified:1,remapped:[['a.wav','b.wav']]});
});
test('partial batch publishes successful earlier moves before surfacing later conflict',async()=>{
  const {library,files,counts}=make();
  files.set('c.wav','next');files.set('c.lrc','second words');files.set('Album/c.lrc','keep');
  library.lrcByBase.set('c','c.lrc');
  await assert.rejects(library.move(['a.wav','c.wav'],'Album'),/lyrics_file_exists/);
  assert.equal(files.get('Album/a.lrc'),'words');assert.equal(files.get('c.wav'),'next');
  assert.equal(files.get('Album/c.lrc'),'keep');
  assert.deepEqual(counts(),{scanned:1,notified:1,remapped:[['a.wav','Album/a.wav']]});
});

test('restored song finds its own mixed-case LRC before the delayed library scan',async()=>{
  const {library,files,counts}=make();
  library.state.ready=false;
  library.lrcByBase.clear();
  files.set('Album/A.wav','music');
  files.set('Album/A.LRC','[00:01]Đúng bài');
  library.backend.list=async dir=>{
    assert.equal(dir,'Album');
    return [{name:'A.LRC',isDir:false}];
  };
  library.backend.reader=async path=>{
    const bytes=Buffer.from(files.get(path));
    return {size:bytes.length,read:async()=>bytes,close(){}};
  };
  const own=await library.lyricsFor({id:'lf:Album/A.wav'});
  assert.equal(own?.text,'[00:01]Đúng bài');
  assert.equal(counts().scanned,0);
});
test('saved playback never follows an unrelated file with the same basename',async()=>{
 const {library,files}=make();
 library.backend.uri=path=>'mock:'+path;
 library.backend.list=async()=>{throw Error('must not walk')};
 library.byName.set('a.wav','a.wav');
 const missing=await library.locate({id:'lf:Missing/a.wav'},true);
 assert.equal(missing.how,'missing');
 assert.equal(missing.uri,undefined);
 files.set('Missing/a.wav','restored');
 // A legacy id has no generation; it must not silently play a replacement.
 const candidate={id:'lf:Missing/a.wav',localIdentity:'explicitly-confirmed'};
 library.byId.set(candidate.id,{path:'Missing/a.wav',track:candidate});
 assert.equal((await library.locate({id:candidate.id},true)).how,'missing');
 const found=await library.locate(candidate,true);
 assert.equal(found.how,'path');
 assert.equal(found.uri,'mock:Missing/a.wav');
});
