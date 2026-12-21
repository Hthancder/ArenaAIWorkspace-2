"""Audition ownership across output changes, page exit and real player Next; only synthetic media."""
import asyncio,base64,mimetypes,sys
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from library_download_continuity_smoke import HOST,COVER,SEED,SCALE,pcm
root=Path(sys.argv[1]).resolve()
out=Path(sys.argv[3]).resolve();out.mkdir(exist_ok=True,parents=True)
# Two short original rhythmic productions: muted keys, stereo bells, off-beat bass.
# No external recordings, copyrighted melodies, or downloaded lyrics.
import wave, numpy as np

mode=next((a for a in sys.argv[4:] if not a.startswith('--')),'route')
before='--before' in sys.argv[4:]
rng=np.random.default_rng(5277)
sr=44100
def sine(hz,t):return np.sin(np.pi*2*hz*t)
def note(n):return 440*2**((n-69)/12)
def produce(root,name,offset,bpm,variant):
 n=sr*19;song=np.zeros((n,2))
 def put(t,w,pan=0):
  left=round(t*sr);right=min(n,left+len(w))
  if right<=left:return
  song[left:right]+=w[:right-left,None]*np.array([1-.32*pan,1+.32*pan])
 for b in range(37):
  p=60/bpm;start=offset+p*b
  idx=(b//4)%4;chords=([[50,53,57,60],[46,50,53,57],[48,52,55,62],[45,48,52,55]] if not variant else [[53,57,60,64],[48,52,55,62],[50,53,57,60],[46,50,53,57]])
  chord=chords[idx]
  t=np.arange(int(sr*.4))/sr
  put(start,.64*np.sin(2*np.pi*(53*t+2.1*(1-np.exp(-t*55))))*np.exp(-t*21)+rng.normal(size=len(t))*.062*np.exp(-t*95))
  if b%2:put(start+.004,rng.normal(size=len(t))*.10*np.exp(-t*25))
  put(start+p*.5,.03*np.diff(rng.normal(size=len(t)+1))*np.exp(-t*47),-1 if b%2 else 1)
  bass=note(chord[0]-12)
  put(start+p*.29,.202*(sine(bass,t)+.23*sine(bass*2,t))*(1-np.exp(-t*90))*np.exp(-t*8))
  if b%2==0:
   w=np.arange(int(sr*.98))/sr
   for j,k in enumerate(chord):
    put(start+.022+j*.012,.058*(sine(note(k+12),w)+.11*sine(note(k+12)*2.005,w))*np.exp(-w*4)*(1-np.exp(-w*90)),(j-1.5)*.53)
  if variant or b%4!=3:
   h=note(chord[[3,2,1,3,0,3,2,1][b%8]]+(24 if variant else 12))
   bell=.070*(sine(h,t)+.21*sine(h*2.01,t))*np.exp(-t*10)*(1-np.exp(-t*210))
   put(start+p*(.51 if variant else .24),bell,.65)
   put(start+p*(1.26 if variant else .99),bell*.31,-.72)
 fade=int(.22*sr);song[-fade:]*=np.linspace(1,0,fade)[:,None]
 with wave.open(str(root/(name+'.wav')),'wb') as file:
  file.setparams((2,2,sr,0,'NONE','not compressed'))
  file.writeframes((song*31000).clip(-32767,32767).astype('<i2').tobytes())

produce(out,'a',.41,120,False)
produce(out,'b',.23,120,True)
produce(out,'slow',.23,97,True)

async def run(browser,w):
 ctx=await browser.new_context(viewport={'width':w,'height':844 if w==390 else 568},
   has_touch=True,service_workers='block',locale='vi-VN')
 await ctx.add_init_script("""window.started=[];window.released=[];window.media81={};
 const m=navigator.mediaSession,hook=m?.setActionHandler;
 if(hook)m.setActionHandler=function(key,cb){window.media81[key]=cb;return hook.call(this,key,cb)};
 const orig=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
     if(!window.started.includes(this))window.started.push(this);
     if(window.audition&&this!==window.audition)window.audibleAtPrimaryStart=!audition.muted&&!audition.paused;
     window.last=this;
   }
   return orig.apply(this,arguments)
 };
 const revoke=URL.revokeObjectURL;URL.revokeObjectURL=(u)=>{released.push(u);return revoke(u)};""")
 p=await ctx.new_page()
 p.set_default_timeout(15000)
 errors=[];logs=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda msg:logs.append(msg.text[:300]) if msg.type in ('warning','error') else None)
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname==urlsplit(HOST).hostname:
   if u.path=='/seed':return await r.fulfill(content_type='text/html',body='<title>seed</title>')
   if u.path in ('/a.wav','/b.wav','/slow.wav'):return await r.fulfill(path=out/u.path[1:],content_type='audio/wav')
   f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  if u.hostname==COVER:return await r.fulfill(body=art[int(Path(u.path).stem)%5],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
  await r.abort()
 await ctx.route('**/*',route)
 t=p.get_by_test_id
 label=lambda name:p.get_by_label(name,exact=True).last
 async def tap(what):
  el=t(what) if isinstance(what,str) else what
  await el.tap()
 async def shot(tag,delay=350):
  await p.wait_for_timeout(delay);await p.screenshot(path=out/f'{w}-{tag}.png')
  print(w,tag,await p.evaluate("()=>started.map(s=>[s.currentTime.toFixed(2),s.duration,s.paused])"),flush=True)
 try:
  await p.goto(HOST+'/seed')
  art=[base64.b64decode(s) for s in await p.evaluate(SEED,[5,pcm()])]
  await p.evaluate("""async()=> {
    const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
    const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1')),cache=await caches.open('holysic-offline-audio-v1');
    const queue=[];
    for(const [i,f] of Object.values(files).entries()){
      const url='/'+['a','b','slow','a','b'][i]+'.wav',wav=await fetch(url);
      f.sizeBytes=(await wav.clone().blob()).size;const id=f.track.id;
      await cache.put('/__holysic_offline__/'+id,wav);
      Object.assign(f.track,{title:['Nắng cuối ngày','Con đường ven biển','Mưa qua phố','Hồ sương','Gió về'][i],artist:['An','Lam','Thu','Gió','Khánh'][i],album:['Chiều','Lặng','Dốc','Dốc','Lối'][i],durationSec:19});
      queue.push(f.track);
    }
    put('preferences',{onboarded:true,themeMode:'dark',language:'vi',minimalHintSeen:true,
      launchAnimation:'off',autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true});
    put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
      firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
    put('downloads',files);put('playback_session',{queue,index:0,positionSec:0,shuffle:false,repeat:'OFF'});
  }""")
  await p.evaluate("""async() => {
    const read=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
    const queue=read('playback_session').queue;
    const d=read('downloads'),index=Object.keys(d)[4];
    const alone={...d[index],track:{...d[index].track,id:'itunes-download-only81',title:'Bài chỉ trong Đã tải'}};
    const cache=await caches.open('holysic-offline-audio-v1');
    await cache.put('/__holysic_offline__/'+alone.track.id,await cache.match('/__holysic_offline__/'+index));
    d[alone.track.id]=alone;
    localStorage.setItem('@holysic/downloads_v1',JSON.stringify(d));
    const offlineOnly={...queue[4],id:'itunes-unavailable-test',title:'Chỉ có trực tuyến'};
    localStorage.setItem('@holysic/playlists_v1',JSON.stringify([{
      id:'pair81',name:'Bài để thử nối',tracks:[queue[4],offlineOnly],
      trackIds:[queue[4].id,offlineOnly.id],createdAt:1,updatedAt:1}]));
  }""")
  await p.goto(HOST)
  await tap('mini-player-open')
  await tap(label('Phát'))
  await p.wait_for_function('started[0]&&!started[0].paused&&started[0].currentTime>.15')
  await p.wait_for_timeout(420);await tap(label('Hàng chờ'))
  await t('queue-select-upcoming').wait_for()
  origin_order=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(x=>x.id)")
  history=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(x=>x.track.id)")
  await tap('queue-options');await tap('queue-jukebox')
  await tap('jb-choose-first')
  await p.get_by_role('button',name='Hồ sương · Gió · Dốc').tap()
  await tap('jb-choose-second');await tap('jb-source-playlists')
  await p.get_by_role('button',name='Bài để thử nối · 2 bài',exact=True).tap()
  await p.get_by_role('button',name='Gió về · Khánh · Lối',exact=True).tap()
  await t('jb-analysis').wait_for()
  if mode=='picker':
   await tap('jb-choose-first')
   if before:
    assert await t('jb-source-back').count()==0
    assert await p.get_by_role('button',name='Hồ sương · Gió · Dốc',exact=True).is_visible()
    print('BASELINE_PICKER_LOSES_CURRENT_PLAYLIST_BETWEEN_SIDES',flush=True)
    return
   assert await t('jb-source-back').is_visible()
   assert await t('jb-current-playlist').get_by_text('Bài để thử nối',exact=True).is_visible()
   assert await p.get_by_role('button',name='Gió về · Khánh · Lối · Đã chọn cho đầu còn lại',exact=True).is_disabled()
   await p.keyboard.press('Escape')
   await t('jb-choose-first').wait_for()
   assert await p.evaluate('started.length===1&&!started[0].paused')
   await shot('picker-cancel')
   print('PICKER_REUSES_PLAYLIST_BUT_OTHER_SIDE_REMAINS_DISABLED',flush=True)
   return
  if mode=='lease':
   await p.evaluate("media81.nexttrack({action:'nexttrack'})")
   await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===1 && started.length===2&&!started[1].paused")
   if before:
    await p.get_by_text('Hàng chờ đã đổi. Mở lại để chọn đúng cặp.',exact=True).wait_for()
    assert await t('jb-quiet').count()==0
    await shot('old-reopen')
    print('BASELINE_NEXT_BLOCKS_AND_REQUIRES_REOPEN',flush=True)
    return
   await t('jb-quiet').wait_for()
   ids=await t('jb-pane').inner_text()
   assert ids.index('Hồ sương')<ids.index('Gió về') and '120 BPM' in ids,ids
   await shot('pair-retained')
   assert not await t('jb-resume-original').count()
  main=1 if mode=='lease' else 0
  await tap('jb-quiet');await t('jb-preview').wait_for()
  elapsed=await p.evaluate('(i)=>started[i].currentTime',main)
  if mode=='pending':
   await p.evaluate("""()=> {
     const original=CacheStorage.prototype.match;
     let once=true;
     CacheStorage.prototype.match=async function(...args){
       if(once&&String(args[0]).includes('__holysic_offline__')){
         once=false;window.verifyHeld=true;
         await new Promise(resolve=>window.releaseVerify=resolve);
       }
       return original.apply(this,args);
     }
   }""")
   await tap('jb-preview')
   await p.wait_for_function('window.verifyHeld')
   await p.evaluate("navigator.mediaDevices.dispatchEvent(new Event('devicechange'));window.releaseVerify()")
   await p.wait_for_timeout(700)
   assert await p.evaluate('started.length===1&&started[0].paused')
   assert not await t('jb-resume-original').count()
   print('REVOKED_WHILE_VERIFYING_NEVER_STARTS_DECODER',flush=True)
   return
  await tap('jb-preview')
  await p.wait_for_function('i=>started.length===i+2&&!last.paused&&last.currentTime>.4&&started[i].paused',arg=main)
  assert await p.evaluate('!last.muted&&last.volume>0&&last.duration>8')
  await p.evaluate('window.audition=last')
  if mode in ('route','pagehide'):
   action=("navigator.mediaDevices.dispatchEvent(new Event('devicechange'))" if mode=='route'
     else "window.dispatchEvent(new Event('pagehide'))")
   await p.evaluate(action)
   if before:
    await p.wait_for_timeout(520)
    assert await p.evaluate('!audition.paused&&audition.currentTime>.6&&started[0].paused')
    print('BASELINE_AUDITION_CONTINUES_AFTER_SIGNAL',mode,flush=True)
    return
   await p.wait_for_function('audition.paused&&!audition.hasAttribute("src")&&started[0].paused')
   await p.wait_for_timeout(460)
   assert await p.evaluate('audition.paused&&started.length===2&&started[0].paused')
   assert not await t('jb-resume-original').count()
   if mode=='route':
    await p.get_by_text('Đầu ra âm thanh đã thay đổi. Bản nghe thử đã dừng.',exact=False).wait_for()
    await shot('route-stopped')
   print('AUDITION_RETIRED_WHILE_ORIGINAL_STAYED_PAUSED',mode,elapsed,flush=True)
  elif mode=='next-active':
   await p.evaluate("media81.nexttrack({action:'nexttrack'})")
   await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===1&&started.length===3&&!started[2].paused&&started[2].currentTime>.2")
   assert await p.evaluate('audibleAtPrimaryStart===false&&audition.paused&&audition.muted&&!audition.hasAttribute("src")&&started[0].paused')
   assert not await t('jb-resume-original').count()
   await t('jb-quiet').wait_for()
   print('ACTIVE_AUDITION_RELEASES_BEFORE_HARDWARE_NEXT_STARTS',flush=True)
   main=1
  elif mode=='close':
   await tap('jb-back')
   await p.wait_for_function('audition.paused&&!audition.hasAttribute("src")&&started[0].paused')
   await t('queue-options').wait_for()
   await p.wait_for_timeout(500)
   assert await p.evaluate('started.length===2&&started[0].paused')
   print('CLOSING_PANE_DISPOSED_AUDIO_WITHOUT_AUTO_RESUME',elapsed,flush=True)
  else:
   await tap('jb-stop');await t('jb-resume-original').wait_for()
   paused=await p.evaluate('(i)=>started[i].currentTime',main)
   assert abs(paused-elapsed)<.06,(paused,elapsed)
   await tap('jb-resume-original')
   await p.wait_for_function('([i, pos])=>last===started[i]&&!last.paused&&last.currentTime>pos+.15',arg=[main,elapsed])
   print('EXPLICIT_RESUME_RETAINS_EXACT_NEW_OCCURRENCE_AND_TIME',mode,elapsed,paused,flush=True)
  current_order=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(x=>x.id)")
  since=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(x=>x.track.id)")
  assert current_order==origin_order and set(since)<=set(history+origin_order[:main+1]) and not errors,(current_order,since,errors)
 except:
  await shot('bad')
  print((await p.locator('body').inner_text())[-1300:],errors,logs[-3:],flush=True);raise
 finally:await ctx.close()
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(Path(sys.argv[2]).resolve()),args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  for w in (390,):await run(b,w)
  await b.close()
asyncio.run(main())
