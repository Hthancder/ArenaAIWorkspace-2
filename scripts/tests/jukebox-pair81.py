"""Choose a real Jukebox pair from Queue and Playlist, hear the seam, resume untouched queue."""
import asyncio,base64,mimetypes,re,subprocess,sys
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
scoped87='--r87-catalog' in sys.argv[4:]
formats87='--r87-formats' in sys.argv[4:]
scope88='--r88-scope' in sys.argv[4:]
retain88='--r88-keeps-pair' in sys.argv[4:]
index86='--r86-layout' in sys.argv[4:]
first86='--r85-layout' in sys.argv[4:]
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
if formats87:
 subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(out/'a.wav'),'-af',
  'pan=5.1|FL=FL|FR=FR|FC=0.2*FL+0.2*FR|LFE=0.1*FL|BL=0.2*FL|BR=0.2*FR',
  '-ar','48000','-c:a','pcm_s16le',str(out/'a-sur.wav')],check=True)
 subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(out/'b.wav'),
  '-ar','48000','-c:a','flac',str(out/'b-alt.flac')],check=True)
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
 await ctx.add_init_script("""window.decodes=0;
 const readFile=OfflineAudioContext.prototype.decodeAudioData;
 OfflineAudioContext.prototype.decodeAudioData=function(){decodes++;return readFile.apply(this,arguments)};
 window.started=[];window.released=[];const orig=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
     if(!window.started.includes(this))window.started.push(this);
     window.last=this;
   }
   return orig.apply(this,arguments)
 };
 const revoke=URL.revokeObjectURL;URL.revokeObjectURL=(u)=>{released.push(u);return revoke(u)};""")
 if '--r87-codec-debug' in sys.argv[4:]:
  await ctx.add_init_script("""(()=>{
    window.aud=[];const orig=OfflineAudioContext.prototype.decodeAudioData;
    OfflineAudioContext.prototype.decodeAudioData=async function(data,...args){
      const v=new Uint8Array(data.slice(0,12));
      const type=String.fromCharCode(...v.slice(0,4));
      try {
        const b=await orig.call(this,data,...args);
        let top=0;
        for(let i=0;i<b.numberOfChannels;i++){
          for(const s of b.getChannelData(i)){top=Math.max(Math.abs(s),top);}
        }
        aud.push([type,b.duration,b.numberOfChannels,top]);
        return b;
      }catch(e){aud.push([type,String(e)]);throw e}
    };
    const render=OfflineAudioContext.prototype.startRendering;
    OfflineAudioContext.prototype.startRendering=async function(...args){
      try{
        const b=await render.apply(this,args);let top=0;
        for(let i=0;i<b.numberOfChannels;i++)for(const s of b.getChannelData(i))top=Math.max(Math.abs(s),top);
        aud.push(['downmix',b.duration,b.numberOfChannels,top]);
        return b;
      }catch(e){aud.push(['downmix',String(e)]);throw e}
    };
  })()""")
 p=await ctx.new_page()
 p.set_default_timeout(15000)
 errors=[];logs=[];network=[];transfers=[];arrived=asyncio.Event();unblock=asyncio.Event()
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.on('console',lambda msg:logs.append(msg.text[:300]) if msg.type in ('warning','error') else None)
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname==urlsplit(HOST).hostname:
   if u.path=='/seed':return await r.fulfill(content_type='text/html',body='<title>seed</title>')
   if u.path in ('/a.wav','/b.wav','/slow.wav','/a-sur.wav','/b-alt.flac'):return await r.fulfill(path=out/u.path[1:],content_type='audio/flac' if u.path.endswith('.flac') else 'audio/wav')
   f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  if u.hostname==COVER:return await r.fulfill(body=art[int(Path(u.path).stem)%5],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
  if scoped87 and u.hostname=='itunes.apple.com' and u.path=='/search':
   from urllib.parse import parse_qs
   q=parse_qs(u.query)
   if scope88 and q.get('term')==['Hẹn một ngày'] and q.get('entity')==['song']:
    network.append('held');arrived.set()
    if network.count('held')==1:await unblock.wait()
    try:return await r.fulfill(json={'results':[]},headers={'Access-Control-Allow-Origin':'*'})
    except Exception:return
   if q.get('term')==['Lúa chiều'] and q.get('entity')==['song']:
    network.append(q['term'][0])
    rows=[dict(trackId=908001,artistName='Vân',trackName='Lúa chiều',collectionName='Đĩa mờ',
       collectionId=988001,trackTimeMillis=19000,previewUrl=HOST+'/a.wav',releaseDate='2024-08-01T00:00:00Z')]
    return await r.fulfill(json={'results':rows},headers={'Access-Control-Allow-Origin':'*'})
   return await r.fulfill(json={'results':[]},headers={'Access-Control-Allow-Origin':'*'})
  if scope88 and u.path=='/v1/tracks/LUA-87/stream':
   transfers.append('exact-audius-audio')
   return await r.fulfill(path=out/'a.wav',content_type='audio/wav',headers={'Access-Control-Allow-Origin':'*'})
  if scoped87 and u.path.endswith('/tracks/search'):
   q=unquote(u.query.replace('+',' '))
   if 'Lúa chiều' in q:
    network.append('audius')
    return await r.fulfill(json={'data':[dict(id='LUA-87',title='Lúa chiều',user={'name':'Vân'},duration=19,
      release_date='2024-08-01',is_streamable=True)]},headers={'Access-Control-Allow-Origin':'*'})
   return await r.fulfill(json={'data':[]},headers={'Access-Control-Allow-Origin':'*'})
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
  await p.evaluate("""async([padded,formats])=> {
    const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
    const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1')),cache=await caches.open('holysic-offline-audio-v1');
    const queue=[];
    for(const [i,f] of Object.values(files).entries()){
      const url='/'+(formats?['a.wav','b.wav','slow.wav','a-sur.wav','b-alt.flac'][i]:['a','b','slow','a','b'][i]+'.wav'),wav=await fetch(url);
      f.sizeBytes=(await wav.clone().blob()).size;const id=f.track.id;
      await cache.put('/__holysic_offline__/'+id,wav);
      Object.assign(f.track,{title:['Nắng cuối ngày','Con đường ven biển','Mưa qua phố','Hồ sương','Gió về'][i],artist:['An','Lam','Thu','Gió','Khánh'][i],album:['Chiều','Lặng','Dốc','Dốc','Lối'][i],durationSec:padded?[20.8,20.46,19,20.8,20.46][i]:19});
      queue.push(f.track);
    }
    put('preferences',{onboarded:true,themeMode:'dark',language:'vi',minimalHintSeen:true,
      launchAnimation:'off',autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true});
    put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
      firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
    put('downloads',files);put('playback_session',{queue,index:0,positionSec:0,shuffle:false,repeat:'OFF'});
  }""",[padded,formats87])
  if scope88:
   await p.evaluate("""()=>{
    const key='@holysic/preferences_v1';const prefs=JSON.parse(localStorage[key]);
    Object.assign(prefs,{downloadLyrics:true,downloadMv:true,downloadAsk:false});
    localStorage[key]=JSON.stringify(prefs);
   }""")
  await p.evaluate('window.r87Fixture='+('true' if scoped87 else 'false'))
  await p.evaluate("""async() => {
    const read=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
    const queue=read('playback_session').queue;
    const d=read('downloads'),index=Object.keys(d)[4];
    const alone={...d[index],track:{...d[index].track,id:'itunes-download-only81',title:'Bài chỉ trong Đã tải'}};
    const cache=await caches.open('holysic-offline-audio-v1');
    await cache.put('/__holysic_offline__/'+alone.track.id,await cache.match('/__holysic_offline__/'+index));
    d[alone.track.id]=alone;
    if(window.r87Fixture){
    const suspect={...alone,downloadedAt:Date.now()+2000,ambiguousLegacy:true,
      track:{...alone.track,id:'itunes-ambiguous-r87',title:'Bản tải cũ cần kiểm tra'}};
    suspect.ambiguousLegacy=false;
    suspect.audioCopy='hs2-modern7-1-evidence87';
    await cache.put('/__holysic_offline__/v2/'+suspect.audioCopy,new Response(new Uint8Array([1,2,3])));
    d[suspect.track.id]=suspect;
    const tiny=new Uint8Array(1024);
    for(let i=0;i<150;i++){
      const key='itunes-archive'+i;
      await cache.put('/__holysic_offline__/'+key,new Response(tiny,{headers:{'Content-Type':'audio/wav'}}));
      d[key]={...alone,sizeBytes:tiny.length,downloadedAt:alone.downloadedAt-i-1,
        track:{...alone.track,id:key,title:'Bản tải kho '+String(i).padStart(3,'0')}};
    }
    }
    localStorage.setItem('@holysic/downloads_v1',JSON.stringify(d));
    const offlineOnly={...queue[4],id:'itunes-unavailable-test',title:'Chỉ có trực tuyến'};
    localStorage.setItem('@holysic/playlists_v1',JSON.stringify([{
      id:'pair81',name:'Bài để thử nối',tracks:[queue[4],offlineOnly],
      trackIds:[queue[4].id,offlineOnly.id],createdAt:1,updatedAt:1}]));
  }""")
  await p.goto(HOST)
  if scope88 and '--before' not in sys.argv:
   await p.get_by_role('tab',name='Thư viện',exact=True).tap()
   await p.get_by_label('Nhạc trên máy',exact=True).tap()
   async with p.expect_file_chooser() as cf:await p.get_by_text('Chọn tệp…',exact=True).tap()
   await (await cf.value).set_files([dict(name='Đường trưa.wav',mimeType='audio/wav',buffer=(out/'a.wav').read_bytes())])
   await p.get_by_label('Quay lại',exact=True).last.tap()
  await tap('mini-player-open')
  await tap(label('Phát'))
  await p.wait_for_function('started[0]&&!started[0].paused&&started[0].currentTime>.15')
  await p.wait_for_timeout(420);await tap(label('Hàng chờ'))
  await t('queue-select-upcoming').wait_for()
  before=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(x=>x.id)")
  history=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(x=>x.track.id)")

  await tap('queue-options');await tap('queue-jukebox')
  if scope88:
   await tap('jb-choose-first')
   field=p.get_by_role('textbox',name='Tìm bài để nối',exact=True)
   if '--before' not in sys.argv:
    await field.fill('Tên tệp chỉ trên máy')
   await tap('jb-source-catalog')
   if '--before' not in sys.argv:
    assert await field.input_value()==''
    await field.press('Enter')
    assert network==[]
   await field.fill('Hẹn một ngày')
   await tap('jb-catalog-search')
   await asyncio.wait_for(arrived.wait(),8)
   await p.evaluate("""()=>{
     window.testOnline=false;
     Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.testOnline});
     dispatchEvent(new Event('offline'));
   }""")
   await t('jb-catalog-state').get_by_text('Ngoại tuyến',exact=False).wait_for()
   await p.evaluate("testOnline=true;dispatchEvent(new Event('online'))")
   await p.wait_for_timeout(700)
   unblock.set()
   replays=network.count('held')
   print('JUKEBOX_RECONNECT_REQUESTS',replays,flush=True)
   if '--before' in sys.argv:
    assert replays>1,replays
    return
   assert replays==1
   await t('jb-catalog-state').get_by_text('Đã dừng tìm',exact=False).wait_for()
   assert await field.input_value()=='Hẹn một ngày'
   await tap('jb-catalog-search')
   await p.wait_for_timeout(800)
   assert network.count('held')==2,network
   await field.fill('Lúa chiều')
   await tap('jb-catalog-search')
   await p.get_by_role('button',name=re.compile('^Lúa chiều.*Audius')).wait_for()
   await shot('scope-results')
   requests=len(network)
   await p.keyboard.press('Escape')
   await tap('jb-choose-first')
   assert await field.input_value()=='Lúa chiều'
   await p.get_by_role('button',name=re.compile('^Lúa chiều.*Audius')).wait_for()
   assert len(network)==requests,network
   catalog_row=p.get_by_role('button',name=re.compile('^Lúa chiều.*Audius'))
   async def expect_pairs_no_extra_attachments():
    from playwright.async_api import expect
    await expect(t('offline-download-pair-scope')).to_be_visible()
    scope=t('offline-download-pair-scope').locator('..')
    switches=scope.get_by_role('switch')
    assert await switches.count()==2
    for el in await switches.all():await expect(el).not_to_be_checked()
   await catalog_row.tap()
   await t('offline-download-confirm').wait_for()
   await shot('scope-confirm',0)
   await expect_pairs_no_extra_attachments()
   await p.keyboard.press('Escape')
   await t('offline-download-confirm').wait_for(state='hidden')
   assert await field.input_value()=='Lúa chiều'
   from playwright.async_api import expect
   await expect(catalog_row).to_be_focused()
   assert await p.evaluate('started.length===1&&!started[0].paused')
   print('JUKEBOX_R88_CACHED_DRAFT_NO_RESEND_AND_SECURE_CONFIRM',network,flush=True)
   await tap('jb-source-downloads')
   assert await field.input_value()=='Tên tệp chỉ trên máy'
   await tap('jb-device-library')
   await field.fill('duong trua')
   await shot('device-files')
   await p.get_by_role('button',name=re.compile('^Đường trưa')).tap()
   await t('jb-analysis').wait_for()
   assert await p.evaluate('started.length===1&&!started[0].paused')
   assert len(network)==requests and transfers==[]
   print('JUKEBOX_R88_IMPORTED_EXACT_LOCAL_COPY',flush=True)
   await tap('jb-choose-second')
   await tap('jb-source-catalog')
   assert await field.input_value()=='Lúa chiều' and len(network)==requests
   await catalog_row.tap()
   await expect_pairs_no_extra_attachments()
   await t('offline-download-confirm').tap()
   await t('offline-download-confirm').wait_for(state='hidden')
   await p.wait_for_function("JSON.parse(localStorage['@holysic/downloads_v1'])['audius-LUA-87']?.sizeBytes>1024")
   receipt=await p.evaluate('''()=>{
      const prefs=JSON.parse(localStorage['@holysic/preferences_v1']);
      const saved=JSON.parse(localStorage['@holysic/downloads_v1'])['audius-LUA-87'];
      return [prefs.downloadLyrics,prefs.downloadMv,prefs.downloadAsk,!!saved.withLyrics,!!saved.withMv];
   }''')
   assert receipt==[True,True,False,False,False] and transfers==['exact-audius-audio'],(receipt,transfers)
   exact=p.get_by_role('button',name=re.compile('^Lúa chiều.*Audius.*Dùng bản trên máy'))
   await exact.tap()
   await t('jb-analysis').wait_for()
   assert await p.evaluate('started.length===1&&!started[0].paused')
   print('JUKEBOX_R88_CONFIRMED_EXACT_AUDIO_ONLY_PRESERVES_DEFAULTS',receipt,flush=True)
   return
  await tap('jb-choose-first')
  await p.keyboard.press('Escape')
  await t('jb-choose-first').wait_for()
  await tap('jb-choose-first')
  await p.get_by_role('button',name='Hồ sương · Gió · Dốc').tap()
  await tap('jb-choose-second');await tap('jb-source-downloads')
  if scoped87:
   field=p.get_by_role('textbox',name='Tìm bài để nối',exact=True)
   legacy=p.get_by_role('button',name=re.compile(r'^Bản tải cũ cần kiểm tra.*Chưa xác minh tệp'))
   print('LEGACY_VISIBLE',await legacy.count(),flush=True)
   if '--before' in sys.argv:
    assert not await legacy.count() and not await t('jb-source-catalog').count()
    await shot('download-legacy-before')
    return
   await legacy.wait_for()
   assert await legacy.is_disabled()
   await shot('download-legacy-after')
   await field.fill('ban tai kho 149')
   await p.get_by_role('button',name=re.compile(r'^Bản tải kho 149')).wait_for()
   await t('jb-query-clear').tap()
   await tap('jb-source-catalog')
   await field.fill('Lúa chiều')
   await p.wait_for_timeout(400);assert not network,network
   await tap('jb-catalog-search')
   row=p.get_by_role('button',name=re.compile(r'^Lúa chiều.*Audius.*Tải bản đầy đủ'))
   await row.wait_for(timeout=24000);assert network.count('Lúa chiều')==1,network
   assert await p.get_by_role('button',name=re.compile(r'^Lúa chiều.*Apple.*chưa có bản đầy đủ')).is_disabled()
   await shot('catalog')
   await row.tap()
   await p.get_by_text('Tải để nghe offline',exact=True).wait_for()
   await p.get_by_test_id('offline-download-confirm').wait_for()
   await shot('catalog-confirm')
   await p.keyboard.press('Escape')
   await p.get_by_test_id('offline-download-confirm').wait_for(state='hidden')
   await t('jb-picker').wait_for()
   assert await p.evaluate('started.length===1&&!started[0].paused')
   await tap('jb-source-downloads')
   await field.fill('')
   print('CATALOG_EXPLICIT_SEARCH_AND_CANCEL_WITHOUT_DECODER_WRITE',network,flush=True)
  await p.get_by_role('button',name=re.compile(r'^Bài chỉ trong Đã tải')).tap()
  await t('jb-pane').get_by_text('Bài chỉ trong Đã tải',exact=True).wait_for()
  await t('jb-analysis').wait_for()
  assert '120 BPM' in await t('jb-analysis').inner_text()
  await tap('jb-swap')
  reversed_pair=await t('jb-pane').inner_text()
  assert reversed_pair.index('Bài chỉ trong Đã tải')<reversed_pair.index('Hồ sương')
  await tap('jb-swap')
  assert await p.evaluate("started.length===1&&!started[0].paused")
  print('DOWNLOAD_ONLY_RECORDING_DECODED_AND_SWAPPED_WITHOUT_QUEUE_CHANGE',flush=True)
  await tap('jb-choose-second');await tap('jb-source-playlists')
  await p.get_by_role('button',name='Bài để thử nối · 2 bài',exact=True).tap()
  await p.get_by_role('button',name='Chỉ có trực tuyến · Khánh · Lối · Chưa có bản dùng được trên máy',exact=True).wait_for()
  assert await p.get_by_role('button',name='Chỉ có trực tuyến · Khánh · Lối · Chưa có bản dùng được trên máy',exact=True).is_disabled()
  await shot('playlist-picker')
  if index86 or first86:
   row=p.get_by_role('button',name='Gió về · Khánh · Lối',exact=True)
   await p.set_viewport_size({'width':568,'height':320})
   await shot('playlist-landscape')
   area=await row.bounding_box()
   vp=await p.evaluate('innerHeight')
   hit=await row.evaluate('e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}')
   print('JUKEBOX_LANDSCAPE_LOCAL_ROW',round(area['y'],1),vp,hit,flush=True)
   if index86:
    assert area['height']>=44 and hit,area
    source=t('jb-source-playlists');src=t('jb-source-downloads')
    field=p.get_by_role('textbox',name='Tìm bài để nối',exact=True)
    await field.fill('gio ve')
    await src.press('Enter')
    assert await field.input_value()=='gio ve'
    await source.press('Enter')
    lib=p.get_by_role('textbox',name='Tìm playlist',exact=True)
    await lib.fill('bai de thu')
    await p.get_by_role('button',name='Bài để thử nối · 2 bài',exact=True).tap()
    assert await field.input_value()=='gio ve'
    await t('jb-query-clear').tap()
    assert await field.input_value()=='' and await field.evaluate('e=>e===document.activeElement')
    assert await p.evaluate('started.length===1&&!started[0].paused')
    print('JUKEBOX_PRESERVES_TRACK_QUERY_AND_DISTINCT_PLAYLIST_QUERY',flush=True)
   await p.set_viewport_size({'width':w,'height':844 if w==390 else 568})
  await p.get_by_role('button',name='Gió về · Khánh · Lối',exact=True).tap()
  await t('jb-analysis').wait_for();await shot('manual-pair')
  identity=await t('jb-pane').inner_text()
  assert '120 BPM' in identity and identity.index('Hồ sương')<identity.index('Gió về'),identity
  assert await p.evaluate("started.length===1&&!started[0].paused")
  if retain88:
   if '--before' in sys.argv:await tap('jb-original')
   else:
    await t('jb-original').focus()
    await p.keyboard.press('Space')
    await p.wait_for_function("""document.querySelector('[data-testid=jb-original]').getAttribute('aria-checked')==='true'""")
   decodes=await p.evaluate('window.decodes')
   await tap('jb-choose-second')
   await tap('jb-source-downloads')
   await p.keyboard.press('Escape')
   await t('jb-analysis').wait_for()
   selected=await t('jb-original').get_attribute('aria-checked')
   if selected is None:
    selected='true' if 'Bản gốc · Không bỏ quãng lặng' in await t('jb-analysis').inner_text() else 'false'
   change=await p.evaluate('window.decodes')-decodes
   print('JUKEBOX_R88_CANCEL_SELECTION',selected,change,flush=True)
   if '--before' in sys.argv:
    assert selected!='true' and change>=2,(selected,change)
    return
   assert selected=='true' and change==0,(selected,change)
   await tap('jb-flow')
  await tap('jb-quiet');await t('jb-preview').wait_for()
  prior=await p.evaluate('started[0].currentTime')
  await tap('jb-preview');await p.wait_for_function('started.length===2&&last.currentTime>.7')
  await shot('manual-preview')
  assert await p.evaluate('started[0].paused&&!last.paused&&last.duration>8&&!last.muted&&last.volume>0')
  proof=await p.evaluate("""async()=>{
    const buf=await (await fetch(last.src)).arrayBuffer();
    const view=new DataView(buf);
    let n=0,max=0;
    for(let i=44;i+1<view.byteLength;i+=2){
      const x=Math.abs(view.getInt16(i,true));
      if(x>0)n++;
      max=Math.max(max,x);
    }
    return [last.duration,buf.byteLength,n,max];
  }""")
  assert proof[0]>8 and proof[2]>100000 and proof[3]>1000,proof
  await tap('jb-stop');await t('jb-resume-original').wait_for();await tap('jb-resume-original')
  await p.wait_for_function('pos=>last===started[0]&&!last.paused&&last.currentTime>pos+.2',arg=prior)
  after=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(x=>x.id)")
  final_history=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(x=>x.track.id)")
  assert before==after and set(final_history)<=set(history+[before[0]]) and not errors,(before,after,history,final_history,errors)
  print('MANUAL_SOURCE_QUEUE_PLUS_PLAYLIST_EXACT_PCM_AND_ORIGINAL_RESUMED',w,proof,flush=True)
  if formats87:print('MIXED_WEB_48000_5_1_WAV_AND_48000_FLAC',proof,flush=True)
 except:
  await shot('bad')
  if formats87:print('AUDIT_CODEC_STAGE',await p.evaluate('window.aud'),flush=True)
  print((await p.locator('body').inner_text())[-1600:],errors,logs[-3:],flush=True);raise
 finally:unblock.set();await ctx.close()
async def main():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(Path(sys.argv[2]).resolve()),args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  for w in ((390,320) if index86 or first86 else (390,)):await run(b,w)
  await b.close()
asyncio.run(main())
