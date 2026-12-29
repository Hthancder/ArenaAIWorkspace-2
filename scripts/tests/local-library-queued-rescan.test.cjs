const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
function compile(file){
 let text=fs.readFileSync(file,'utf8');
 text=text.replace(/^import\s+\*\s+as\s+(\w+)\s+from\s+(['"])(.*?)\2;$/gm,(_m,name,_q,mod)=>`const ${name}=require(${JSON.stringify(mod)});`);
 text=text.replace(/^import\s+\{([^}]+)\}\s+from\s+(['"])(.*?)\2;$/gm,(_m,names,_q,mod)=>`const {${names.replace(/\btype\s+/g,'')}}=require(${JSON.stringify(mod)});`);
 const js=new Bun.Transpiler({loader:'ts'}).transformSync(text);
 const names=[...js.matchAll(/^export (?:const|let|var|function|class) ([A-Za-z_$][\w$]*)/gm)].map(match=>match[1]);
 return js.replace(/export\s*\{[^}]*\};?/g,'').replace(/\bexport\s+/g,'')+names.map(name=>`exports.${name}=${name};`).join('\n');
}
const source=compile('src/services/local/localLibrary.ts');
const identitySource=compile('src/services/local/moveIdentity.ts');
const pairSource=compile('src/services/local/pairedFileMove.ts');
function evaluate(code,require){const exports={};vm.runInNewContext(code,{exports,require,console,setTimeout,clearTimeout,Buffer,URL});return exports}
const identity=evaluate(identitySource,()=>({})),paired=evaluate(pairSource,()=>({}));
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function mount(files,tagReader,picker={}){
 const base='file:///mock/';
 const rel=uri=>decodeURIComponent(uri.slice(base.length));
 class File{
  constructor(uri){this.uri=uri;this.name=rel(uri).split('/').pop()}
  get exists(){return Object.hasOwn(files,rel(this.uri))}
  get size(){return Buffer.byteLength(files[rel(this.uri)]||'')}
  get modificationTime(){return 100000}
   open(){const data=Buffer.from(files[rel(this.uri)]||'');return {size:data.length,offset:0,readBytes(n){return data.subarray(this.offset,this.offset+n)},close(){}}}
   move(to){const destination=rel(to.uri);if(picker.failMove?.(rel(this.uri),destination))throw Error('move_failed');files[destination]=files[rel(this.uri)];delete files[rel(this.uri)]}
   copy(to){const destination=rel(to.uri);if(picker.failCopy?.(rel(this.uri),destination))throw Error('copy_failed');files[destination]=files[rel(this.uri)]}
 }
 class Directory{
  constructor(uri,...rest){this.uri=typeof uri==='string'?uri:base+(rest[0]||'')}
  get exists(){const prefix=rel(this.uri);return !prefix||Object.keys(files).some(k=>k.startsWith(prefix+'/'))}
  list(){
   const prefix=rel(this.uri),seen=new Map();
   for(const key of Object.keys(files)){
    if(prefix&&!key.startsWith(prefix+'/'))continue;
    const tail=prefix?key.slice(prefix.length+1):key,part=tail.split('/')[0];
    if(!part)continue;
    const child=prefix?prefix+'/'+part:part;
    if(tail.includes('/'))seen.set(part,new Directory(base+encodeURIComponent(child).replaceAll('%2F','/')));
    else if(!seen.has(part))seen.set(part,new File(base+child.split('/').map(encodeURIComponent).join('/')));
   }
   return [...seen.values()];
  }
 }
 const durable={async read(_key,op){return {source:'empty',value:op.fallback}},async write(){return true},async writeChecked(){return true}};
 const stubs={
  'react-native':{Platform:{OS:'ios'},AppState:{addEventListener(){}},Linking:{openURL:async()=>{}}},
  'expo-file-system':{File,Directory,Paths:{document:new Directory(base),cache:base}},
  'expo-file-system/legacy':{async getInfoAsync(){return {exists:false}}},
  '../../../modules/holysic-shortcuts':{},'../home/folderPins':{},
   'expo-document-picker':{getDocumentAsync:picker.getDocumentAsync||(async()=>({canceled:true,assets:[]}))},'../storage/store':{appDurable:durable},
  './moveIdentity':identity,'./pairedFileMove':paired,
  '../import/m3u':{},'./metadataLookup':{},'./tagReader':{readTags:tagReader,decodeText:()=>''},
  '../audio/formatSniff':{PLAYABLE_EXT:/\.wav$/i,MIDI_EXT:/\.mid$/i,UNPLAYABLE_EXT:/$^/,extForMime:()=>undefined},
  '../audio/midiRender':{},
 };
 const exports=evaluate(source,name=>stubs[name]||{});
 return exports.LocalLibrary;
}
test('a queued scan request stays pending until the scan it requested has published its folder tree',async()=>{
 const first=deferred(),firstStarted=deferred();let oldRead=false;
 const files={'old.wav':'old'};
 const lib=mount(files,async reader=>{
  if(reader.size===3&&!oldRead){oldRead=true;firstStarted.resolve();await first.promise}
  return {title:'Track',durationSec:30};
 });
 const initial=lib.scan();
 const started=await Promise.race([firstStarted.promise.then(()=>true),new Promise(resolve=>setTimeout(()=>resolve(false),100))]);
 assert.ok(started,`first tag read did not start: ${lib.state.error||'no scan error'}`);
 files['Album/new.wav']='new audio';
 const requested=lib.scan();
 assert.notEqual(requested,initial,'a reconnect scan must represent the queued rescan, not the already-running scan');
 let completed=false;const done=requested.then(()=>{completed=true});
 first.resolve();
 assert.equal(completed,false,'the reconnect scan promise must not resolve before the currently running scan yields');
 first.resolve();
 await done;
 await initial;
});
test('a later picker copy failure still publishes earlier files copied by the same import',async()=>{
 const files={'incoming/one.wav':'first bytes','incoming/two.wav':'second bytes'};
 const picker={
  getDocumentAsync:async()=>({canceled:false,assets:[
   {uri:'file:///mock/incoming/one.wav',name:'one.wav',mimeType:'audio/wav'},
   {uri:'file:///mock/incoming/two.wav',name:'two.wav',mimeType:'audio/wav'},
  ]}),
  failMove:(_from,to)=>to==='two.wav',
  failCopy:(_from,to)=>to==='two.wav',
 };
 const lib=mount(files,async()=>({title:'Imported track',durationSec:20}),picker);
 await lib.scan();
 await assert.rejects(lib.importFromPicker(''));
 assert.equal(lib.getState().files.length,1,'successful files from the partial batch must be visible after the operation fails');
 assert.equal(lib.getState().files[0].name,'one.wav');
});
