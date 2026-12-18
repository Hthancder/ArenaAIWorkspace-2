// Optional offline DOM-level production smoke (Node 20+, jsdom 26); no browser or provider credentials.
const {JSDOM,VirtualConsole}=require('jsdom');
const {readFileSync}=require('node:fs');
const root=process.argv[2];
if (!root) throw Error('Pass the Expo web export directory');
const scenario = process.argv[3];
if (!scenario) {
  const { spawnSync } = require('node:child_process');
  for (const name of ['missing', 'partial', 'legacy', 'wrong-provider', 'upgraded-transcript']) {
    const result = spawnSync(process.execPath, [__filename, root, name], { stdio: 'inherit' });
    if (result.status !== 0) process.exit(result.status || 1);
  }
  process.exit(0);
}
const html=readFileSync(root+'/index.html','utf8');
const src=html.match(/<script src="([^"]+)"/)[1];
const vc=new VirtualConsole(); vc.on('jsdomError',e=>console.error('dom',e.message));vc.on('error',e=>console.error('react',e));
const j=new JSDOM(html,{url:'https://holysic.test/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
const w=j.window;
// jsdom has no Web Locks implementation. Each scenario owns one isolated window;
// serialize callbacks by lock name, including after a previous callback rejects.
const lockTails=new Map();
Object.defineProperty(w.navigator,'locks',{value:{request(name,options,cb){
  const callback=typeof options==='function'?options:cb;
  const result=(lockTails.get(name)||Promise.resolve()).then(()=>callback({name,mode:'exclusive'}));
  const tail=result.then(()=>{},()=>{});
  lockTails.set(name,tail);
  tail.then(()=>{if(lockTails.get(name)===tail)lockTails.delete(name);});
  return result;
}}});
Object.assign(w,{CSSFontFaceRule:class{},FontFace:class{load(){return Promise.resolve(this)}},TextDecoder,TextEncoder,fetch:async()=>{throw Error('offline test')},Response,Request,Headers,ResizeObserver:class{observe(){}unobserve(){}disconnect(){}},matchMedia:q=>({matches:false,media:q,addEventListener(){},removeEventListener(){},addListener(){},removeListener(){}})});
w.document.fonts={ready:Promise.resolve(),load:async()=>[],check:()=>true,add(){}};
w.addEventListener('error',e=>console.error('window',e.error?.stack));
const put=(k,v)=>w.localStorage.setItem(k,JSON.stringify(v));
const provider='custom-openai-compatible', features=['ai-dj','ai-dj-search','ai-dj-agent'];
put('@holysic/ai/custom_provider_v1',{version:1,label:'Test',allowInsecureHttp:false,baseUrl:'https://dj.invalid/v1',modelId:'test',modelMode:'manual',apiFormat:'chat_completions',models:[],customHeaderNames:[]});
const policy = 'ai-dj-custom-endpoint-v4';
const categories = ['prompt','catalogue_query','catalogue_result'];
const receipt = (id) => ({providerId: scenario === 'wrong-provider' ? 'unrelated-profile' : provider,
  featureId:id, policyVersion:scenario==='legacy'?'ai-dj-custom-endpoint-v3':policy,
  grantedAt:Date.now(), categories:id==='ai-dj'?['prompt']:id==='ai-dj-search'?['prompt','catalogue_query']:categories});
const consents = (scenario==='missing'?[]:scenario==='partial'?['ai-dj']:features).map(receipt);
put('@holysic/ai/settings_v1',{version:1,masterEnabled:true,providerProfileId:provider,modelId:'test',
  enabledFeatureIds:features,remoteDataCategories:scenario==='missing'?[]:categories,consents});
// Unclassified pre-sessions assistant text is still the owner's readable history, not a current grant.
const oldMarker='LEGACY-PRIVATE-ASSISTANT-4371';
if(scenario==='upgraded-transcript') put('@holysic/ai/ai_dj_conversation_v1',[
  {role:'user',text:'Previous ordinary question'},{role:'assistant',text:oldMarker},
]);
const endpointBodies=[];
w.fetch=async (url,init)=>{if(String(url).startsWith('https://dj.invalid/')){endpointBodies.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'Verified response '+endpointBodies.length,searched:false,toolCallCount:0})}}]}),{headers:{'Content-Type':'application/json'}})}throw Error('Offline test, other requests blocked');};
w.HTMLElement.prototype.scrollTo=function(){};

w.eval(readFileSync(root+src,'utf8'));
const A=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const find=t=>w.document.querySelector('[aria-label="'+t+'"]');
const clickText=t=>{const e=[...w.document.querySelectorAll('div,span,button')].find(e=>e.children.length===0&&e.textContent===t);if(!e)throw Error('Missing '+t);(e.closest('[role=button]')||e).click();};
const wait=async(fn,msg)=>{for(let i=0;i<55;i++){if(fn())return;await sleep(75);}throw Error(msg+' :: '+w.document.body.textContent.slice(-550));};
(async()=>{
 await wait(()=>find('Nói với AI DJ'),'chat entry');find('Nói với AI DJ').click();await sleep(600);
 if(scenario==='upgraded-transcript'){
   await wait(()=>w.document.body.textContent.includes(oldMarker),'migrated reply remains locally visible with current grants');
   const send=async(q)=>{
     const input=find('Tin nhắn cho DJ');
     const proto=input.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;
     Object.getOwnPropertyDescriptor(proto,'value').set.call(input,q);
     input.dispatchEvent(new w.Event('input',{bubbles:true}));await sleep(100);
     find('Gửi').click();
   };
   await send('Recommend some jazz');await wait(()=>w.document.body.textContent.includes('Verified response 1'),'first new reply');
   await send('Tell me more');await wait(()=>w.document.body.textContent.includes('Verified response 2'),'second new reply');
   A.equal(endpointBodies.length,2);A.ok(!JSON.stringify(endpointBodies).includes(oldMarker),'legacy private marker reached provider');
   A.ok(endpointBodies[1].messages.some(m=>m.role==='assistant'&&m.content==='Verified response 1'),'ordinary current assistant reply missing from follow-up');
   A.ok(w.document.body.textContent.includes(oldMarker),'migration should not destroy local transcript');
   console.log('PASS upgraded-transcript: old private reply readable locally but absent from both provider requests; new ordinary reply carries across follow-up.');
   w.close();return;
 }
 await wait(()=>w.document.body.textContent.includes('Cho phép gửi tin nhắn'),'chat blocks without grant');
 clickText('Cài đặt AI & Quyền riêng tư');await sleep(800);
 await wait(()=>w.document.body.textContent.includes('Xem và xác nhận'),'settings grant entry');A.ok(!w.document.body.textContent.includes('Đã cho phép yêu cầu'),'Settings must not claim permission with incomplete grants');
 clickText('Xem và xác nhận');await sleep(280);
 clickText('Cho phép và lưu');await sleep(500);
 const settings=()=>JSON.parse(w.localStorage.getItem('@holysic/ai/settings_v1'));
 await wait(()=>settings().consents.filter(c=>c.policyVersion===policy&&c.providerId===provider).length===3,'three scoped receipts persisted');
 A.ok(!settings().remoteDataCategories.includes('memory') && !settings().remoteDataCategories.includes('playback_context'),'grant did not silently enable optional scopes');
 const home=()=>{const el=find('Trang chủ')||find('Home'); if(el)el.click();else clickText('Trang chủ');};
 home();await sleep(300);
 await wait(()=>find('Nói với AI DJ'),'return home');find('Nói với AI DJ').click();
 await wait(()=>w.document.body.textContent.includes('Nhạc không lời để tập trung') && !w.document.body.textContent.includes('Chưa chat được'),'reopened chat ready');
 clickText('Nhạc không lời để tập trung');await sleep(150);find('Gửi').click();await wait(()=>w.document.body.textContent.includes('Verified response 1'),'reply in existing chat');
 find('Cuộc trò chuyện mới').click();await sleep(150);
 clickText('Nhạc không lời để tập trung');await sleep(150);find('Gửi').click();await wait(()=>w.document.body.textContent.includes('Verified response 2'),'reply in new chat');
 A.equal(endpointBodies.length,2); A.ok(!JSON.stringify(endpointBodies[1]).includes('Verified response 1'),'new chat must not inherit old transcript');
 console.log('PASS '+scenario+': blocked chat and Settings agree → explicit grant → three current receipts for this provider → reopened and new chats both reply; no restart.');
 w.close();
})().catch(e=>{console.error(e);process.exitCode=1;w.close();});
