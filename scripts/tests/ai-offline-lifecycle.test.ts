// Execute the real connectivity hook with deterministic React, NetInfo and
// foreground events. This is a contract test, not an iPhone/radio claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import {aiAvailableNow,aiOnlineEpoch,onAiOffline,observeAiAvailability,publishAiConnection,sameAiConnection} from '../../src/services/net/aiAvailability';
import {musicShareIngress} from '../../src/services/ai-dj/musicShareIngress';

test('unknown → available → same-tick interruption: stop before render and never inherit prior authority',()=>{
  assert.equal(aiAvailableNow(),false);
  const events:string[]=[];
  const faulty=onAiOffline(()=>{throw Error('unrelated listener');});
  const stop=onAiOffline(()=>{assert.equal(aiAvailableNow(),false);events.push('stop');});
  const unwatch=observeAiAvailability(()=>events.push(aiAvailableNow()?'on':'off'));
  publishAiConnection(true);const previous=aiOnlineEpoch();assert.ok(sameAiConnection(previous));
  publishAiConnection(true);publishAiConnection(false);publishAiConnection(false);publishAiConnection(true);
  assert.deepEqual(events,['on','stop','off','on']);
  assert.equal(sameAiConnection(previous),false);assert.equal(aiAvailableNow(),true);
  stop();faulty();unwatch();publishAiConnection(false);assert.equal(events.length,4);
});

test('an offline deep link while inactive cannot replay an import on a later foreground',async()=>{
  let reads=0,clears=0;
  const inbox=musicShareIngress({enabled:async()=>true,read:()=>{reads++;return [];},
    clear:()=>{clears++;},publish:()=>assert.fail()});
  inbox.foreground(false);
  inbox.signal('holysic://library',false);
  assert.equal(clears,0);
  inbox.signal('holysic://expo-sharing',false);inbox.foreground(true);
  await Promise.resolve();await Promise.resolve();
  assert.deepEqual([reads,clears],[0,1]);
});

test('iOS: positive native route, no JS ping, no stale event after teardown; Android: negative reachability beats Wi-Fi',async()=>{
  const saved=new Map<string,NodeModule|undefined>();
  function mock(name:string,replacement:unknown){
    const path=require.resolve(name);
    saved.set(path,require.cache[path]);
    require.cache[path]={exports:replacement,loaded:true} as NodeModule;
  }
  let dispose:()=>void=()=>{};
  let update:(s:Record<string,unknown>)=>void=()=>{};
  let foreground:(event:string)=>void=()=>{};
  let checks=0,requests=0,removed=0;
  const seen:unknown[]=[];
  const Platform={OS:'ios'};
  mock('react',{useState:()=>[null,(s:unknown)=>seen.push(s)],useEffect:(fn:()=>()=>void)=>{dispose=fn();}});
  mock('react-native',{Platform,AppState:{addEventListener:(_:string,fn:typeof foreground)=>{
    foreground=fn;return {remove(){removed++;}};
  }}});
  mock('@react-native-community/netinfo',{
    configure(c:{reachabilityShouldRun:()=>boolean}){checks++;assert.equal(c.reachabilityShouldRun(),false);},
    addEventListener(fn:typeof update){update=fn;return ()=>{removed++;};},
    refresh:async()=>{requests++;},
  });
  try{
    const {useConnectivity}=require('../../src/services/net/connectivity');
    useConnectivity();
    assert.equal(checks,1);assert.equal(aiAvailableNow(),false);
    update({type:'unknown',isConnected:false,isInternetReachable:false});assert.equal(aiAvailableNow(),false);
    update({type:'wifi',isConnected:true,isInternetReachable:false});assert.equal(aiAvailableNow(),true);
    const old=aiOnlineEpoch();
    update({type:'none',isConnected:false,isInternetReachable:false});assert.equal(aiAvailableNow(),false);
    update({type:'cellular',isConnected:true,isInternetReachable:false});
    assert.equal(sameAiConnection(old),false);assert.equal(aiAvailableNow(),true);
    foreground('active');await Promise.resolve();assert.equal(requests,1);
    dispose();assert.equal(removed,2);
    update({type:'wifi',isConnected:true});assert.equal(aiAvailableNow(),false);
    assert.deepEqual(seen,[true,false,true]);
    Platform.OS='android';useConnectivity();update({type:'wifi',isConnected:true,isInternetReachable:false});
    assert.equal(aiAvailableNow(),false);
    update({type:'wifi',isConnected:true,isInternetReachable:true});assert.equal(aiAvailableNow(),true);
    dispose();
  }finally{
    for(const [id,mod] of saved){if(mod)require.cache[id]=mod;else delete require.cache[id];}
    publishAiConnection(false);
  }
});
