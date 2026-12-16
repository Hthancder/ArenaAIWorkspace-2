// Actual component + production effect, store, owner and workbench; mocks React hooks/views, storage and external I/O. No device rendering. Run from repo root.
process.env.NODE_ENV ||= 'production'; // React Native initializes its globals from this build flag.
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),Module=require('node:module');
const root=process.cwd(),ts=require(path.join(root,'node_modules/typescript'));
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,file)=>m._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2021,esModuleInterop:true},fileName:file}).outputText,file);
const hooks=[],old=Module._load;let fakeRaw=null,appSubs=0,revoked=false,pause,entered,ranks=0;
const g={recipient:'https://dj.invalid',stamp:'mix-v1:1:2:3'},rows=[1,2,3].map(id=>({id,title:'T'+id,artist:'A'+id,durationSec:200}));
const fakeStore={getItem:async()=>fakeRaw,setItem:async(k,v)=>{fakeRaw=v},removeItem:async()=>{fakeRaw=null}};
const fakeReact={useCallback:f=>f,useEffect:f=>hooks.push(f),useRef:value=>({current:value}),useState:f=>[typeof f==='function'?f():f,()=>{}]};
const stubs={'./AiDjMixSampleRows':{AiDjMixSampleRows:'AiDjMixSampleRows'},'react':fakeReact,'react/jsx-runtime':{jsx:(t,p)=>({t,p}),jsxs:(t,p)=>({t,p}),Fragment:'Fragment'},'react-native':{AppState:{addEventListener:()=>{appSubs++;return {remove(){appSubs--}}}},ScrollView:'ScrollView',Text:'Text',TextInput:'TextInput',View:'View'},'../ui/SheetModal':{SheetModal:'SheetModal'},'../ui/Tap':{Tap:'Tap'},'../../theme/ui':{T:new Proxy({},{get:()=>()=>''}),themedSheet:()=>({})},'@react-native-async-storage/async-storage':fakeStore,'./mixReadOnlyAccess':{readStoredMixGrant:async()=>{if(revoked)throw Error('fixture revoked');return g},assertStoredMixAccess:async()=>{if(revoked)throw Error('fixture revoked')}},'./mixRecipeEngine':{checkMixRecipeGrant:async()=>{if(revoked)throw Error('fixture revoked');return g},
collectMixRecipe:async(c,s,guard)=>{if(entered){entered(s);await pause}await guard();return rows},
rankMixRecipe:async(c,r,a,b,s,guard)=>{await guard();ranks++;return rows.map(x=>x.id)}},'./mixLibrary':{eligibleMixRows:async r=>r}};
Module._load=function(q,p,m){return q in stubs?stubs[q]:old.call(this,q,p,m)};
require(path.join(root,'node_modules/react-native/Libraries/Core/setUpGlobals.js'));
assert.equal(global.window,global);assert.equal(typeof window.addEventListener,'undefined');assert.equal(typeof document,'undefined');
const comp=require(path.join(root,'src/components/screens/AiDjMixWorkbench.tsx')).AiDjMixWorkbench;
const svc=n=>require(path.join(root,'src/services/ai-dj',n));
const {mixWorkbench:api}=svc('mixWorkbench.ts'),{mixRunOwner:owner}=svc('mixRunOwner.ts');
const tick=()=>new Promise(r=>setImmediate(r)),criteria={vibe:'jazz',count:3};
async function main(){
 for(const raw of [null,'{"version":0,"recipes":[]}','{bad']){
  fakeRaw=raw;hooks.length=0;comp({vi:true,onClose(){},onOpenSettings(){}});
  assert(hooks.length);const offs=hooks.map(f=>f());const off=()=>offs.reverse().forEach(f=>typeof f==='function'&&f());await tick();assert.equal(appSubs,1);
  off();assert.equal(appSubs,0);assert.equal(fakeRaw,raw);
 }
 fakeRaw=null;
 assert.equal((await api.start(criteria,g,new AbortController().signal)).stage,'ready');
 delete global.window;
 let updates=0;const off=api.subscribe(()=>updates++);await owner.run(async()=>{});assert.equal(updates,2);
 await api.pin('Pinned',criteria);assert.equal(updates,3);off();await owner.run(async()=>{});assert.equal(updates,3);
 const target=new EventTarget(),observers=new Set();
 global.document={};global.window={addEventListener:(t,f)=>{observers.add(f);target.addEventListener(t,f)},removeEventListener:(t,f)=>{assert(observers.delete(f));target.removeEventListener(t,f)}};
 Object.defineProperty(global,'navigator',{value:{locks:{request:(name,fn)=>fn()}},configurable:true});
 const event=key=>target.dispatchEvent(Object.assign(new Event('storage'),{key}));
 const offWeb=api.subscribe(()=>updates++);const before=updates;
 event('@holysic/ai/settings_v1');assert.equal(updates,before+1);event('@holysic/ai/mix_workspace_v1');assert.equal(updates,before+2);offWeb();assert.equal(observers.size,0);
 fakeRaw=null;let release;pause=new Promise(r=>release=r);const collecting=new Promise(r=>entered=r);
 const job=api.start(criteria,g,new AbortController().signal);const stopped=assert.rejects(job);
 const signal=await collecting;assert.equal(signal.aborted,false);revoked=true;event('@holysic/ai/settings_v1');await tick();assert.equal(signal.aborted,true);
 release();await stopped;assert.equal(ranks,1);assert.equal(observers.size,0);assert(!owner.running());
 console.log('PASS: native empty/legacy/corrupt mount and cleanup; native ready; SSR store/owner cleanup; web storage notification and cancellation before rank');
}
main().catch(e=>{console.error(e);process.exitCode=1});
