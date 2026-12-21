// Actual resolver queue, lyrics load pipeline and ScrubBar. Device modules are fakes;
// ALL remote module factories are tripwires (including ones that return a promise eagerly).
import assert from 'node:assert/strict';
import test from 'node:test';
import type {Track} from '../../src/types/music';
import {deviceArtwork,devicePlaybackOnly} from '../../src/services/audio/devicePlayback';
const replace=(path:string,exports:unknown)=>{const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports} as NodeModule;};
const calls:string[]=[];
for(const provider of ['itunes','jiosaavn','monochrome','innertube','soundcloud','bandcamp','zing','invidious']){
  replace('../../src/services/providers/'+provider+'Provider',new Proxy({},{get:(_,key)=>typeof key==='string'&&!key.startsWith('__')?(..._args:unknown[])=>{calls.push(provider+':'+key);throw Error('unexpected online resolution');}:undefined}));
}
replace('../../src/services/providers/sourceMemory',{SourceMemory:{get:()=>{calls.push('SourceMemory');return undefined;}}});
replace('../../src/services/audio/streamFileCache',{StreamFileCache:{needsLocalFile:()=>false}});
replace('../../src/data/curatedCatalog',{getOrCreateSynthWavUri:()=> 'file:///synth.wav'});
const {createStreamCandidateQueue}=require('../../src/services/providers/streamResolver') as typeof import('../../src/services/providers/streamResolver');
const track:Track={id:'lf:Unreleased-private-take.wav',source:'local',title:'Private title',artist:'Private name',artworkUrl:'https://art.invalid/private',streamUrl:'https://media.invalid/private',durationSec:65};
const prefs={bitPerfect:false,preferInstantStart:true,rememberSources:true,moduleOrder:['monochrome','innertube','jiosaavn','itunes'],enabledModules:{monochrome:true,innertube:true,jiosaavn:true,itunes:true}} as any;
test('local import consumes only the trusted file/blob, never falls back after failure or exhaustion',async()=>{
 for(const t of [track,{...track,id:'opaque-import'},{...track,source:'itunes' as const}]){
   for(const uri of ['file:///user/import.wav','blob:https://holysic.invalid/owned','content://media/audio/1']){
    const q=createStreamCandidateQueue(t,prefs,[],uri);assert.equal((await q.next())?.url,uri);assert.equal(await q.next(),null);
   }
   for(const uri of [undefined,'https://attacker.invalid/private','file://remotehost/song']){
    const q=createStreamCandidateQueue(t,prefs,[],uri);assert.equal(await q.next(),null);assert.ok(q.diagnostics.some(d=>d.ok===false));}
 }
 assert.deepEqual(calls,[]);
});
test('offline downloaded rows, stale remote URL and missing bytes never run source memory or providers; normal online direct stations remain available',async()=>{
 const publicRow={...track,id:'itunes-12',source:'itunes' as const};
 for(const file of [undefined,'file:///downloads/abc','blob:https://app.invalid/ref']){
  const q=createStreamCandidateQueue(publicRow,prefs,[],file,true);const c=await q.next();assert.equal(c?.url,file);assert.equal(await q.next(),null);}
 assert.deepEqual(calls,[]);
 const station={...publicRow,source:'radio' as const,streamUrl:'https://station.invalid/stream'};
 assert.equal((await createStreamCandidateQueue(station,prefs,[]).next())?.url,station.streamUrl);
 assert.equal(deviceArtwork(track),'');assert.equal(deviceArtwork(track,'file:///art.jpg'),'file:///art.jpg');assert.equal(devicePlaybackOnly(publicRow,true),false);
});
test('ordinary playback lyrics: embedded/cache and cache miss remain entirely local, public online control still queries',async()=>{
 let embedded=false;
 replace('@react-native-async-storage/async-storage',{getItem:async()=>null,setItem:async()=>{}});
 replace('../../src/services/local/localLibrary',{isLocalTrack:(t:Track)=>t.id.startsWith('lf:'),LocalLibrary:{lyricsFor:async()=>embedded?{text:'fixture verses'}:null}});
 replace('../../src/services/lyrics/lyricsService',{lyricsFromText:(text:string)=>({lines:[{text,startSec:0}],synced:false})});
 let asked=0;
 replace('../../src/services/lyrics/lyricsSources',{queryOf:(t:Track)=>t,fetchOnlineLyrics:async()=>{asked++;return null;}});
 const {loadPlaybackLyrics}=require('../../src/services/lyrics/lyricsStore') as typeof import('../../src/services/lyrics/lyricsStore');
 assert.equal((await loadPlaybackLyrics(track,true)).lines.length,0);assert.equal(asked,0);
 embedded=true;assert.equal((await loadPlaybackLyrics(track,true)).lines[0].text,'fixture verses');assert.equal(asked,0);
 const p={...track,id:'itunes-12',source:'itunes' as const};
 assert.equal((await loadPlaybackLyrics(p,false)).lines.length,0);assert.equal(asked,0);
 await loadPlaybackLyrics(p,true);assert.equal(asked,1);
});
test('VoiceOver adjustable control: disabled live scrub has no actions; enabled responds to increment/decrement only',()=>{
 const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
 let props:any;
 function View(p:any){if(p.accessibilityRole==='adjustable')props=p;return React.createElement('div',null,p.children);}
 replace('react-native',{Animated:{Value:class{interpolate(){return 1;}},View},Platform:{OS:'web'},PanResponder:{create:()=>({panHandlers:{}})},View});
 replace('../../src/components/ui/TouchGuard',{TouchGuardOverlay:()=>null});replace('../../src/services/ui/scrollLock',{ScrollLock:{}});
 const {ScrubBar}=require('../../src/components/player/ScrubBar');const commits:number[]=[];
 const render=(disabled:boolean)=>renderToStaticMarkup(React.createElement(ScrubBar,{value:0.5,color:'white',disabled,step:0.25,onCommit:(v:number)=>commits.push(v)}));
 render(true);assert.equal(props.accessibilityState.disabled,true);assert.equal(props.onAccessibilityAction,undefined);assert.deepEqual(props.accessibilityActions,[]);
 render(false);assert.equal(props.accessibilityState.disabled,false);
 for(const actionName of ['increment','decrement','unknown'])props.onAccessibilityAction({nativeEvent:{actionName}});
 assert.deepEqual(commits,[0.75,0.25]);
});
test('a superseded selection cannot start or replace a player after native initialization completes',async()=>{
 let initialized!:()=>void,constructed=0,stillCurrent=true;
 const wait=new Promise<void>(resolve=>{initialized=resolve;});
 replace('react-native',{Platform:{OS:'ios'}});
 replace('expo-audio',{setAudioModeAsync:()=>wait,createAudioPlayer:()=>{constructed++;throw Error('test factory');}});
 replace('../../src/services/appActivity',{AppActivity:{},ScreenCover:{}});
 replace('../../src/services/audio/playbackClock',{PlaybackClock:{}});
 replace('../../src/services/perfProbe',{perfCount:()=>{}});
 replace('../../modules/holysic-dsp',{HolySicDSP:null});
 replace('../../modules/holysic-audio-session',{HolySicAudioSessionModule:null});
 const {audioEngine}=require('../../src/services/audio/audioEngine') as typeof import('../../src/services/audio/audioEngine');
 const attempt=audioEngine.loadAndPlay('file:///selected.wav',track,1,undefined,()=>stillCurrent);
 stillCurrent=false;initialized();await attempt;assert.equal(constructed,0);
});
