const test=require('node:test'),A=require('node:assert/strict'),Module=require('node:module'),path=require('node:path');
const src=k=>require(path.resolve(__dirname, '../../src/services', k));
const BT='BluetoothA2DPOutput',W='Headphones';
const l1={id:'1',days:[5],target:'night',all:false,start:1320,end:360,enabled:true,port:BT};
const l2={id:'2',days:[0,1,2,3,4,5,6],target:'focus',all:false,start:1200,end:1380,enabled:true};
const model=src('spaces/model'),gate=src('spaces/gate'),journal=src('lyrics/editingSession');
const book={...model.empty,manual:null,items:[{id:'night',name:'Đêm',symbol:'moon',visual:{tone:'oled'}},{id:'focus',name:'Tập trung',symbol:'sunny',visual:{tone:'ivory'}}],rules:[l1,l2]};
const appKey='@holysic/spaces_v1',store=new Map([[appKey,JSON.stringify(book)]]),listeners={},effects=[];
const hooks={useEffect(fn){const d=fn();if(d)effects.push(d)},useSyncExternalStore(sub,read){return read()}};
const event=(k,f)=>{listeners[k]=f;return{remove(){delete listeners[k]}}};
const state={supported:true,route:{outputs:[{type:W}]}};
const AudioOutput={subscribe(f){event('port',f);return ()=>delete listeners.port},snapshot(){return state},onClockChange(f){return event('clock',f)}};
const storage={getItem:async k=>store.get(k)||null,setItem:async(k,v)=>store.set(k,v),removeItem:async k=>store.delete(k)};
const db={writeChecked:async(k,v)=>{store.set(k,JSON.stringify(v));return true}};
const rn={AppState:{currentState:'active',addEventListener:event},Platform:{OS:'ios'},Keyboard:{addListener:event}};
const orig=Module._load;
Module._load=function(id,p,...args){if(p?.filename.endsWith('/spaces/runtime.ts')){
 if(id==='react')return hooks;if(id==='react-native')return rn;if(id==='../storage/store')return {appDurable:db};if(id==='../audio/audioOutput')return {AudioOutput};
 if(id==='@react-native-async-storage/async-storage')return storage;
}return orig.call(this,id,p,...args)};
const runtime=src('spaces/runtime');
Module._load=orig;
function output(route){state.route={outputs:route?[{type:route}]:[]};listeners.port()}
function app(s){rn.AppState.currentState=s;listeners.change(s)}
function curr(){return runtime.currentSpace()?.id}
test('real G runtime mounted with fake React/iOS listeners: route debounce, boundary, nested holds, manual override, background and foreground, cleanup',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:+new Date(2026, 11, 11, 21, 59, 55)});
 const tick=ms=>t.mock.timers.tick(ms);
 runtime.useActiveSpace(true);
 await new Promise(setImmediate);
 A.equal(runtime.useSpaces().status,'ready');
 tick(2100);A.equal(curr(),'focus');
 output(BT);tick(1500);output(W);tick(1500);A.equal(curr(),'focus');
 output(BT);tick(1999);A.equal(curr(),'focus');tick(101);A.equal(curr(),'night');
 const release=journal.beginLyricsEditSession('fixture-A'),unlock=gate.holdSpace();
 output(W);tick(2100);A.equal(curr(),'night');release();A.equal(curr(),'night');A.equal(journal.isLyricsEditorActive('fixture-A'),false);
 output(BT);tick(1150);output(W);tick(2100);unlock();A.equal(curr(),'focus');
 listeners.keyboardWillShow();output(BT);tick(2200);A.equal(curr(),'focus');
 A.equal(await runtime.save({...runtime.useSpaces().book,manual:{id:null,until:Date.now()+3000}},true),true);A.equal(curr(),undefined);
 listeners.keyboardDidHide();tick(2999);A.equal(curr(),undefined);tick(30);A.equal(curr(),'night');
 app('background');output(W);tick(9*3600*1000);A.equal(curr(),'night');
 output(BT);app('active');tick(2100);A.equal(curr(),undefined);
 t.mock.timers.setTime(+new Date(2026, 11, 11, 22, 45, 10));listeners.clock();A.equal(curr(),'night');
 output(undefined);tick(2100);A.equal(curr(),'focus');
 output(BT);tick(1500);app('inactive');tick(3000);A.equal(curr(),'focus');app('active');tick(1800);A.equal(curr(),'focus');tick(300);A.equal(curr(),'night');
 A.deepEqual(Object.keys(listeners).sort(),['change','clock','keyboardDidHide','keyboardWillShow','port']);
 for(const fin of effects.reverse())fin();A.equal(Object.keys(listeners).length,0);A.equal(JSON.parse(store.get(appKey)).revision,1);
});

test('G7 only verified failures during the same application count; two failures retain source and enter safe defaults',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:+new Date(2026,11,11,22,5)});
 const value={...book,revision:78,manual:{id:'focus'}},guard=appKey+'::failure';
 store.set(appKey,JSON.stringify(value));
 store.set(guard,'77-2'); // different revision; must not suppress this one
 effects.length=0;
 const frame=global.requestAnimationFrame,cancel=global.cancelAnimationFrame;
 global.requestAnimationFrame=f=>setTimeout(f,16);global.cancelAnimationFrame=clearTimeout;
 try{
   runtime.useActiveSpace(true);
   await new Promise(setImmediate);
   A.equal(runtime.useSpaces().status,'ready');A.equal(curr(),'focus');
   A.equal(runtime.recoverRender(),true);
   A.equal(runtime.recoverRender(),false);
   A.equal(store.get(guard),'78-1');A.equal(runtime.useSpaces().status,'safe');A.equal(curr(),undefined);
   await runtime.reload();
   A.equal(curr(),'focus');
   A.equal(runtime.recoverRender(),true);A.equal(store.get(guard),'78-2');
   await runtime.reload();
   A.equal(runtime.useSpaces().status,'safe');A.equal(curr(),undefined);
   A.deepEqual(runtime.useSpaces().book,value);
   A.deepEqual(JSON.parse(store.get(appKey)),value);
   const cleared={...value,manual:{id:null},rules:value.rules.map(r=>({...r,enabled:false}))};
   A.equal(await runtime.save(cleared,true),true);
   A.equal(store.has(guard),false);
   await runtime.reload();t.mock.timers.tick(2200);
   A.equal(runtime.useSpaces().status,'ready');A.equal(curr(),undefined);
   A.equal(runtime.recoverRender(),false);
   A.deepEqual(runtime.useSpaces().book,{...cleared,revision:79});
 }finally{
   for(const fn of effects.splice(0).reverse())fn();
   global.requestAnimationFrame=frame;global.cancelAnimationFrame=cancel;
 }
});
