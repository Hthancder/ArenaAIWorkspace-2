// Transport contract against simulated Expo File and process tasks; never an iPhone build.
const {test}=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const disk=new Map();
class File{
  constructor(parent,name){this.uri=name?parent.uri+name:parent;}
  get name(){return this.uri.split('/').pop()}
  get parentDirectory(){return {uri:this.uri.slice(0,-this.name.length)}}
  get size(){return disk.get(this.uri)?.length||0}
  get exists(){return disk.has(this.uri)}
  move(target){assert.ok(this.exists);disk.set(target.uri,disk.get(this.uri));disk.delete(this.uri);this.uri=target.uri}
  delete(){disk.delete(this.uri)}
  static downloadFileAsync(){throw Error('Unexpected second attempt')}
}
let make;
const load=Module._load;
Module._load=function(name,...args){
  if(name==='expo-file-system')return {File};
  if(name==='expo-file-system/legacy')return {createDownloadResumable:(...args)=>make(...args)};
  return load.call(this,name,...args);
};
const {downloadWithProgress,downloadAudioBlob}=require('../../src/services/download/audioTransfer');
Module._load=load;
const url='https://audio.invalid/one',target=new File('file:///test/scoped.mp3');
function install(work){
  disk.clear();
  const calls={downloads:0,detached:0};
  make=(address,part,options,tick)=>{
    assert.equal(address,url);assert.equal(part,target.uri+'.part');
    return {
      downloadAsync:async()=>{calls.downloads++;return work(part,tick);},
      cancelAsync:async()=>{calls.detached++;},
    }
  };
  return calls;
}
test('file move publishes only complete temporary copies; detach progress when the SDK resolves',async()=>{
  const calls=install(async(part,tick)=>{
    tick({totalBytesWritten:4,totalBytesExpectedToWrite:-1});
    tick({totalBytesWritten:8,totalBytesExpectedToWrite:8});
    disk.set(part,Buffer.alloc(8));return {status:200,headers:{'Content-Length':'8'}};
  });
  const seen=[];
  const result=await downloadWithProgress(url,target,{},(...e)=>seen.push(e));
  assert.equal(result.uri,target.uri);
  assert.deepEqual([...disk.keys()],[target.uri]);
  assert.deepEqual(seen,[[4,0],[8,8]]);
  assert.deepEqual(calls,{downloads:1,detached:1});
});
test('native abort / quota / partial audio / failure before first byte never restart or retain a copy',async()=>{
  for(const kind of ['abort','error','quota','partial','missing','range','short','portal','manifest']){
    const control=new AbortController();
    const calls=install(async(part,tick)=>{
      if(kind==='error')throw Error('network');
      if(kind==='abort')control.abort();
      if(kind!=='missing')disk.set(part,Buffer.alloc(8));
      if(kind==='quota')throw Error('no space');
      tick({totalBytesWritten:8,totalBytesExpectedToWrite:kind==='short'?9:8});
      if(kind==='portal'||kind==='manifest')return {status:200,headers:{'Content-Type':kind==='portal'?'text/html':'audio/x-mpegurl'}};
      return {status:kind==='partial'?206:200,headers:kind==='range'?{'Content-Range':'bytes 0-7/10'}:{}};
    });
    await assert.rejects(downloadWithProgress(url,target,{},undefined,control.signal),e=>!e.message.includes('Unexpected second attempt'));
    assert.equal(disk.size,0);
    assert.deepEqual(calls,{downloads:1,detached:1});
  }
});
test('measured web bytes, absent totals, incomplete status, disconnect and hidden challenge pages',async t=>{
  let send;
  t.mock.method(global,'fetch',async(_,opts)=>send(opts.signal));
  for(const headers of [{},{'Content-Length':'7'}]){
    const parts=[];
    send=()=>new Response(new ReadableStream({start(c){
      c.enqueue(new Uint8Array(3));c.enqueue(new Uint8Array(4));c.close();
    }}),{headers});
    const copy=await downloadAudioBlob(url,{},(...bytes)=>parts.push(bytes));
    assert.equal(copy.size,7);
    const expected=Number(headers['Content-Length']||0);
    assert.deepEqual(parts,[[3,expected],[7,expected]]);
  }
  for(const options of [{status:206},{status:503},{headers:{'Content-Type':'text/html'}},
      {headers:{'Content-Type':'application/problem+json'}},{headers:{'Content-Length':'9'}},{headers:{'Content-Range':'bytes 0-6/20'}}]){
    send=()=>new Response(Buffer.alloc(7),options);
    await assert.rejects(downloadAudioBlob(url));
  }
  const control=new AbortController();
  send=signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('lost'))));
  const pending=downloadAudioBlob(url,{},undefined,control.signal);control.abort();
  await assert.rejects(pending,/lost/);
});
test('an idle native audio transfer yields without a second attempt; healthy progress resets the timer',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let finish,emit;
  const calls=install(async(part,tick)=>new Promise(resolve=>{
    emit=tick;
    finish=()=>{disk.set(part,Buffer.alloc(3));resolve({status:200,headers:{}})};
  }));
  const pending=downloadWithProgress(url,target);
  t.mock.timers.tick(59_000);
  emit({totalBytesWritten:1,totalBytesExpectedToWrite:3});
  t.mock.timers.tick(59_000);assert.equal(calls.detached,0);
  t.mock.timers.tick(1_001);assert.equal(calls.detached,1);
  finish();await assert.rejects(pending,/incomplete/);
  assert.deepEqual(calls,{downloads:1,detached:1});assert.equal(disk.size,0);
});
