"""Real normal player/queue Jukebox, local synthetic fixtures only.
python scripts/tests/jukebox_live41_smoke.py WEB_EXPORT CHROMIUM PROOF_DIRECTORY
"""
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

case=sys.argv[4] if len(sys.argv)>4 else 'full'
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
 for b in range(38):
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
produce(out,'slow',.34,120,True)


async def run(browser,w):
 ctx=await browser.new_context(viewport={'width':w,'height':844 if w==390 else 568},
   has_touch=True,service_workers='block',locale='vi-VN')
 await ctx.add_init_script("""window.started=[];window.released=[];window.completed=0;const orig=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
     if(!window.started.includes(this)){
       window.started.push(this);
       this.addEventListener('ended',()=>window.completed++,{once:true});
     }
     window.last=this;
   }
   return orig.apply(this,arguments)
 };
 const revoke=URL.revokeObjectURL;URL.revokeObjectURL=(u)=>{released.push(u);return revoke(u)};""")
 p=await ctx.new_page()
 p.set_default_timeout(45000)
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
  art=[base64.b64decode(s) for s in await p.evaluate(SEED,[3,pcm()])]
  await p.evaluate("""async(mode)=> {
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
      launchAnimation:'off',autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true,jukeboxMode:mode,jukeboxFallback:'crossfade',crossfadeSec:2});
    put('downloads',files);put('playback_session',{queue,index:0,positionSec:0,shuffle:false,repeat:'OFF'});
  }""","off" if case=="off" else "flow")

  await p.goto(HOST)
  await tap('mini-player')
  # Allow cold session and offline-blob paths to finish restoring before the
  # deliberate Play gesture. An earlier gesture may safely use original audio.
  await p.wait_for_timeout(700)
  await tap(label('Phát'))
  await p.wait_for_function('started[0]&&!started[0].paused&&started[0].currentTime>.18')
  letinfo=await p.evaluate('()=>[last.currentTime,last.duration,last.src]')
  print('Began',letinfo,flush=True)
  await shot('first')
  if case=='off':
   assert letinfo[1]==19,letinfo
   assert await p.evaluate('started.length===1&&navigator.mediaSession.metadata.title==="Nắng cuối ngày"')
   return
  assert abs(letinfo[1]-53.07)<.03,letinfo
  if case in ('control','veto'):
   await tap(label('Tạm dừng'));await p.wait_for_function('last.paused')
   pos=await p.evaluate('last.currentTime')
   await p.wait_for_timeout(400)
   assert abs(await p.evaluate('last.currentTime')-pos)<.05
   await tap(label('Phát'));await p.wait_for_function('!last.paused')
   await tap(label('Hàng chờ'));await tap('queue-options')
   await tap('queue-jukebox');await tap('jb-settings-toggle')
   await t('jb-keep-original').wait_for()
   await p.wait_for_function('last.currentTime>3')
   at=await p.evaluate('last.currentTime')
   await tap('jb-keep-original')
   await p.wait_for_function('started[0].paused && started.length===2 && !last.paused && last.duration===19')
   assert await p.evaluate('last.currentTime') > at-.35
   assert await p.evaluate('navigator.mediaSession.metadata.title==="Nắng cuối ngày"')
   await shot('restored')
   if case=='veto':
    await p.wait_for_function('started[1].currentTime>17.45')
    assert await p.evaluate('started.length===2&&!started[1].paused')
    await p.wait_for_function('started.length===3&&started[1].paused')
    assert await p.evaluate('window.completed===1')
    assert await p.evaluate('navigator.mediaSession.metadata.title==="Con đường ven biển"')
    print('Explicit original held automatic boundary despite 2 s legacy crossfade',flush=True)
   return
  audio=await p.evaluate('''async()=>await new Promise(async r=>{let f=new FileReader();
    f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(await (await fetch(last.src)).blob())})''')
  (out/'actual.wav').write_bytes(base64.b64decode(audio))
  await tap(label('Hàng chờ'));await t('queue-options').wait_for()
  await tap('queue-options');await shot('live-a')
  for title,min_time in [('Con đường ven biển',19),('Mưa qua phố',37)]:
   await p.wait_for_function('args=>last.currentTime>=args',arg=min_time)
   await p.wait_for_function("args=>navigator.mediaSession?.metadata?.title===args",arg=title)
   assert await p.evaluate('started.length===1&&!last.paused')
   print('Boundary',title,await p.evaluate('navigator.mediaSession.metadata.title'),await p.evaluate('last.currentTime'),flush=True)
   await shot('live-'+str(min_time))
  await p.wait_for_function('window.completed===1&&last.paused',timeout=50000)
  await shot('end')
  assert not errors,errors
  data=await p.evaluate('''()=>({history:JSON.parse(localStorage.getItem('@holysic/history_v1')),
                                    current:JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))})''')
  played=[h for h in data['history'] if h['id'].startswith('ev-')]
  assert [x['track']['title'] for x in played]==['Mưa qua phố','Con đường ven biển','Nắng cuối ngày'],played
  assert all(x['playbackKind']=='full' and x['listenedSec']>=13 for x in played),played
  assert data['current']['index']==2 and [x['id'] for x in data['current']['queue']]==['itunes-r20-0','itunes-r20-1','itunes-r20-2']
  print('Verified one normal play + history entry per occurrence, exact queue after C',flush=True)
 except:
  await shot('bad')
  print((await p.locator('body').inner_text())[-1300:],errors,logs[-3:],flush=True);raise
 finally:await ctx.close()

async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(Path(sys.argv[2]).resolve()),args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  await run(b,320 if case=='control' else 390);await b.close()
asyncio.run(main())
