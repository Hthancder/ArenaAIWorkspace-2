"""Jukebox: real Expo web, local-only synthetic WAVs. Requires Python, numpy, playwright.
Optional --padded compares 94 BPM with quiet padding and ends before the broader smoke.
python scripts/tests/jukebox39_smoke.py WEB_EXPORT CHROMIUM PROOF_DIRECTORY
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

padded='--padded' in sys.argv[4:]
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
 for b in (range(int((19-offset)*bpm/60)+1) if padded else range(37)):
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

produce(out,'a',.29 if padded else .41,94 if padded else 120,False)
produce(out,'b',.08 if padded else .23,94 if padded else 120,True)
produce(out,'slow',.23,97,True)
if padded:
 for name,side,seconds in [('a','post',1.8),('b','pre',1.46)]:
  p=out/(name+'.wav')
  with wave.open(str(p),'rb') as w:
   pars=w.getparams();data=w.readframes(w.getnframes())
  padding=bytes(round(seconds*sr)*4)
  with wave.open(str(p),'wb') as w:
   w.setparams(pars);w.writeframes((padding+data) if side=='pre' else (data+padding))


async def run(browser,w):
 ctx=await browser.new_context(viewport={'width':w,'height':844 if w==390 else 568},
   has_touch=True,service_workers='block',locale='vi-VN')
 await ctx.add_init_script("""window.started=[];window.released=[];const orig=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
     if(!window.started.includes(this))window.started.push(this);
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
  await p.evaluate("""async(padded)=> {
    const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
    const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1')),cache=await caches.open('holysic-offline-audio-v1');
    const queue=[];
    for(const [i,f] of Object.values(files).entries()){
      const url='/'+['a','b','slow','a','b'][i]+'.wav',wav=await fetch(url);
      f.sizeBytes=(await wav.clone().blob()).size;const id=f.track.id;
      await cache.put('/__holysic_offline__/'+id,wav);
      Object.assign(f.track,{title:['Nắng cuối ngày','Con đường ven biển','Mưa qua phố','Hồ sương','Gió về'][i],artist:['An','Lam','Thu','Gió','Khánh'][i],album:['Chiều','Lặng','Dốc','Dốc','Lối'][i],durationSec:padded?[20.8,20.46,19,20.8,20.46][i]:19});
      queue.push(f.track);
    }
    put('preferences',{onboarded:true,themeMode:'dark',language:'vi',minimalHintSeen:true,
      launchAnimation:'off',autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true});
    put('downloads',files);put('playback_session',{queue,index:0,positionSec:0,shuffle:false,repeat:'OFF'});
  }""",padded)
  await p.goto(HOST)
  await tap('mini-player');await tap(label('Phát'))
  await p.wait_for_function('started[0]&&!started[0].paused&&started[0].currentTime>.15')
  await p.wait_for_timeout(1300);await tap(label('Hàng chờ'))
  await t('queue-select-upcoming').wait_for()
  await p.wait_for_timeout(1800)
  await tap('queue-options');await shot('menu')
  await tap('queue-jukebox');await t('jb-analysis').wait_for();await shot('ready')
  assert ('94 BPM' if padded else '120 BPM') in await t('jb-analysis').inner_text()
  await tap('jb-quiet');await t('jb-preview').wait_for()
  await shot('preview')
  # No hidden copy of the main transport inside the foreground-only room.
  assert not await t('queue-select-upcoming').count()
  if w==320:
   await p.set_viewport_size({'width':568,'height':320})
   await shot('wide')
   await p.set_viewport_size({'width':320,'height':568})
   await t('jb-preview').wait_for()
  await tap('jb-preview');await p.wait_for_function('started.length===2&&last.currentTime>.3')
  await shot('seam')
  assert await p.evaluate('()=>started[0].paused&&!last.paused&&!last.muted&&last.volume>0')
  async def capture(name):
   await p.evaluate("""async()=>{window.src=last.src;window.audioData=await (await fetch(src)).blob()}""")
   env=await p.evaluate("""async()=>await new Promise(r=>{let f=new FileReader();f.onload=()=>r(f.result.split(',')[1]);f.readAsDataURL(audioData)})""")
   (out/name).write_bytes(base64.b64decode(env))
  if w==390:
   await capture('actual.wav')
   data=np.frombuffer(wave.open(str(out/'actual.wav')).readframes(1000000),dtype='<i2').reshape(-1,2)/32768
   levels=np.sqrt((data.reshape(-1,441,2)**2).mean(axis=(1,2)))
   beats=np.where((levels>.185)&(np.hstack(([0],levels[:-1]))<=.185))[0]
   if not padded:assert len(beats)==20 and all(np.diff(beats)==50),beats
   assert abs(data).max()<.98, abs(data).max()
   print('actual PCM',len(data),'frames, peak',abs(data).max(), 'kick spacing',np.diff(beats))
   await p.wait_for_function('last.currentTime>4.48')
   await shot('blend')
  await tap('jb-compare')
  await p.wait_for_function('started.length===3&&last.currentTime>.3')
  assert await p.evaluate('()=>started[1].paused&&!last.paused&&last.duration===8')
  await shot('reference')
  assert 'Bản gốc' in await t('jb-analysis').inner_text()
  if padded and w==390:await capture('original-actual.wav')
  await tap('jb-compare')
  await p.wait_for_function('started.length===4&&last.currentTime>.3')
  assert await p.evaluate('()=>started[2].paused&&!last.paused&&last.duration>8')
  await shot('back-to-blend')
  await tap('jb-stop')
  if w==390:assert await p.evaluate('released.includes(src)')
  if padded:
   assert 'Bỏ 3,26 giây' in await t('jb-pane').inner_text()
   await tap('jb-full')
   await p.wait_for_function('started.length===5&&last.currentTime>.4')
   sample=await p.evaluate('last.duration')
   assert 35.15<sample<35.20, sample
   await shot('full')
   # Exact lyric cue now covering too much of this overlap; current job must
   # end before the user attempts the pair with a narrower set of choices.
   await tap('jb-back')
   await p.evaluate(r'''()=>{
     const k='@holysic/lyrics_index_v1',id='itunes-r20-1';
     const cf=JSON.parse(localStorage.getItem('@holysic/downloads_v1'))[id].track;
     const norm=(s)=>s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu,'');
     const lines=[{id:'entry',text:'original synthetic cue',startSec:1.60,endSec:2.0}];
     localStorage.setItem(k,JSON.stringify({[id]:{kind:'override',provider:'User',synced:true,lines:1,
       fp:[norm(cf.title),norm(cf.artist),Math.round(cf.durationSec/4)].join('|'),savedAt:4}}));
     localStorage.setItem('@holysic/lyrics_v1/'+id,JSON.stringify({trackId:id,lines,provider:'User',synced:true,wordSynced:false}));
   }''')
   await p.reload();await tap('mini-player');await tap(label('Hàng chờ'))
   await tap('queue-options');await tap('queue-jukebox')
   await p.get_by_text('Giữ nguyên hai bài.',exact=False).wait_for()
   assert not await t('jb-flow').count()
   await shot('voice-protected')
   assert not errors,errors
   return
  await tap('jb-short');await shot('short')
  await tap('jb-long');await shot('long')
  await tap('jb-original');await shot('original')
  await tap('jb-flow');await tap('jb-full')
  await p.wait_for_function('started.length===5&&last.currentTime>.4');await shot('full')
  assert abs((await p.evaluate('last.duration'))-36.18)<.002
  await tap('jb-pause');await p.wait_for_function('last.paused');await shot('pause')
  await tap('jb-pause');await p.wait_for_function('!last.paused')
  await tap('jb-seam');await p.wait_for_function('last.currentTime>14.1');await shot('goto')
  await p.wait_for_function('last.currentTime>19.4')
  await shot('b')
  assert await p.evaluate('started[0].paused')
  await tap('jb-back')
  assert await p.evaluate('started.every(s=>s.paused)')
  await tap('queue-options');await tap('queue-jukebox');await t('jb-preview').wait_for()
  await tap('jb-next');await p.wait_for_timeout(800);await shot('unmatched')
  assert 'Giữ nguyên' in await t('jb-analysis').inner_text()
  await tap('jb-next');await shot('album')
  assert 'cùng album' in await t('jb-pane').inner_text()
  assert not await t('jb-full').count()
  await tap('jb-prev');await tap('jb-prev');await t('jb-preview').wait_for()
  if w==390:
   # A new playback intent wins without two decoders progressing together.
   await tap('jb-full')
   await p.wait_for_function('started.length===6&&last.currentTime>.2')
   await p.evaluate('async()=>{window.mixed=last;await started[0].play()}')
   await p.wait_for_function('mixed.paused&&!started[0].paused')
   await shot('interrupted')
   await tap('jb-quiet')
   await t('jb-preview').wait_for()
   # A replacement in another tab must never reuse old decoded audio.
   await p.evaluate('''()=>{
     const key='@holysic/downloads_v1',rows=JSON.parse(localStorage.getItem(key));
     delete rows['itunes-r20-1'];localStorage.setItem(key,JSON.stringify(rows));
     window.dispatchEvent(new StorageEvent('storage',{key}));
   }''')
   await p.get_by_text('Cần cả hai bản thu',exact=False).wait_for()
   assert not await t('jb-full').count()
   await shot('removed')
  else:
   await t('jb-pane').evaluate(SCALE)
   await shot('large')
   for id in ['jb-back','jb-full','jb-preview','jb-next','jb-short','jb-original']:
    rect=await t(id).bounding_box()
    assert rect and rect['x']>=-1 and rect['x']+rect['width']<=w+1,(id,rect)
  assert not errors,errors
 except:
  await shot('bad')
  print((await p.locator('body').inner_text())[-1300:],errors,logs[-3:],flush=True);raise
 finally:await ctx.close()
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(Path(sys.argv[2]).resolve()),args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  for w in (390,320):await run(b,w)
  await b.close()
asyncio.run(main())
