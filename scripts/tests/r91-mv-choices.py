"""Exact saved MV choices from an actual album/player; all network is intercepted."""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import HOST,SEED,pcm

UNSAVED='aabbccdd001'
FIRST='aabbccdd002'
SECOND='aabbccdd003'
OTHER='aabbccdd004'
KEY='@holysic/mv_saved_v1'
PICKS='@holysic/mv_picks_v1'
SEED_VIDEO="""async ([wavs,ids])=>{
 const [unsaved,first,second,other]=ids;
 const dk='@holysic/downloads_v1', rows=JSON.parse(localStorage.getItem(dk)), a=rows['itunes-r20-0'].track;
 const b=rows['itunes-r20-1'].track, now=Date.UTC(2026,11,16,14,35);
 const pref='@holysic/preferences_v1',old=JSON.parse(localStorage[pref]);
 localStorage[pref]=JSON.stringify({...old,onboarded:true,minimalHintSeen:true,resumeQueue:false,musicVideo:true,
   videoAutoPlay:true,videoAudio:false,themeMode:'dark',videoAmbient:false,crossfadeSec:0,jukeboxMode:'off'});
 localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
      firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}));
 const index={}, store=await caches.open('holysic-mv-v1');
 for(const [id,t,i,h,age,name] of [[first,a,0,480,61000,'Sân khấu đêm hè'],
   [second,a,1,1080,1000,'Bản quay chính thức'],[other,b,0,480,60000,'Video bài khác']]){
    const bytes=Uint8Array.from(atob(wavs[i]),s=>s.charCodeAt(0));
    const file=location.origin+'/__holysic_mv__/saved-'+id+'.webm';
    await store.put(file,new Response(bytes,{headers:{'Content-Type':'video/webm','Content-Length':String(bytes.length)}}));
    index[id]={videoId:id,trackId:t.id,title:t.title,artist:t.artist,artworkUrl:'',file,
       height:h,bytes:bytes.length,label:h+'p',savedAt:now-age,videoTitle:name};
 }
 localStorage.setItem('@holysic/mv_saved_v1',JSON.stringify(index));
 localStorage.setItem('@holysic/mv_picks_v1',JSON.stringify({[a.id]:{id:unsaved,at:now,title:'Bản phát trực tuyến chưa lưu'}}));
}"""
BOOT="""(()=>{
 Object.defineProperty(navigator,'onLine',{get:()=>window.netUp===true,configurable:true});
 window.audioPlays=[];
 const go=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
      window.song=this;audioPlays.push(this.src);
   }
   return go.apply(this,arguments);
 };
 window.songVideos=()=>[...document.querySelectorAll('video')].filter(el=>el.videoHeight>0&&!el.paused);
})()"""

async def run(b,a):
 c=await b.new_context(viewport={'width':a.width,'height':844 if a.width>320 else 640},
       has_touch=True,service_workers='block',reduced_motion='reduce')
 await c.add_init_script(BOOT)
 await c.add_init_script("""window.netUp=true;
 window.wakeGets=[];window.wakeReleases=[];
 Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{
   request(kind){return new Promise(res=>{const n=wakeGets.length;
       wakeGets.push(()=>res({type:kind,released:false,release(){this.released=true;wakeReleases.push(n)}}));});}
 }});
 """)
 p=await c.new_page();p.set_default_timeout(12000)
 errors=[];outs=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname==urlsplit(HOST).hostname:
   if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
   f=(a.app.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(a.app.resolve()) and f.is_file():
    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  outs.append(r.request.url);return await r.abort()
 await c.route('**/*',route)
 def t(x):return p.get_by_test_id(x)
 def button(x):return p.get_by_role('button',name=x,exact=True).last
 def label(x):return p.get_by_label(x,exact=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.wait_for_timeout(280);await p.screenshot(path=a.out/f'{name}.png')
 try:
  await p.goto(HOST+'/seed')
  await p.evaluate(SEED,[5,pcm()])
  movies=[base64.b64encode(x.read_bytes()).decode() for x in (a.small,a.large)]
  await p.evaluate(SEED_VIDEO,[movies,[UNSAVED,FIRST,SECOND,OTHER]])
  await p.evaluate("""([id,key])=>{
    const dk='@holysic/downloads_v1', rows=JSON.parse(localStorage[dk]);
    rows['itunes-r20-0'].track.mvId=id;localStorage[dk]=JSON.stringify(rows);localStorage.removeItem(key);
  }""",[SECOND,PICKS])
  if a.menu_toggle:
   await p.evaluate("""()=>{
    const k='@holysic/preferences_v1';
    localStorage[k]=JSON.stringify({...JSON.parse(localStorage[k]),playerMinimal:true,
       minimalShow:{mv:false,pip:false},playerStyle:'FLAGSHIP'});
   }""")
  if a.journey:
   await p.evaluate("""()=>{const key='@holysic/downloads_v1',rows=JSON.parse(localStorage[key]);
     const a=rows['itunes-r20-0'].track, b=rows['itunes-r20-1'].track;
     a.album='Studio · 2024';a.releaseYear=2024;
     b.title=a.title;b.album='Live · 2012';b.releaseYear=2012;
     localStorage[key]=JSON.stringify(rows);
     const k='@holysic/preferences_v1';
     localStorage[k]=JSON.stringify({...JSON.parse(localStorage[k]),pipLyrics:true,pipVideo:true,
       pipCaptionPosition:'below',pipEffect:'glow',hiddenLyricEffects:['glow'],playerStyle:'FLAGSHIP'});
     const lyricsIndex={};
     for(const [track,text] of [[a,'Cánh đồng sáng'],[b,'Khán phòng mùa hạ']]){
       const lines=[{id:'r91a',text,startSec:0},{id:'r91b',text,startSec:30}];
       lyricsIndex[track.id]={kind:'override',provider:'User',synced:true,lines:2,fp:'r91-fixture',savedAt:1};
       localStorage.setItem('@holysic/lyrics_v1/'+track.id,JSON.stringify({trackId:track.id,provider:'User',
          synced:true,wordSynced:false,lines,editText: '[00:00.00]'+text+'\\n[00:30.00]'+text}));
     }
     localStorage.setItem('@holysic/lyrics_index_v1',JSON.stringify(lyricsIndex));
   }""")
  await p.goto(HOST)
  await p.get_by_role('tab',name='Thư viện',exact=True).tap()
  await button('Đã tải').tap()
  if a.journey:
   await t('download-list').get_by_text('Đường về nhà',exact=True).first.tap()
  else:await t('download-list').get_by_text('Đường về nhà',exact=True).tap()
  await p.wait_for_function('window.song&&!song.paused&&song.currentTime>.25',timeout=25000)
  await t('mini-player-open').tap()
  await p.wait_for_function('songVideos().length===1&&songVideos()[0].videoHeight===1080',timeout=25000)
  await p.evaluate('window.original=song;window.once=audioPlays.length;window.picture=songVideos()[0]')
  if a.menu_toggle:
   opts=label('Tuỳ chọn bài hát')
   await opts.tap()
   menu=t('player-tool-index')
   show_cover=menu.get_by_role('button',name='Xem ảnh bìa',exact=True)
   await expect(show_cover).to_be_visible()
   await show_cover.tap()
   await expect(menu).to_have_count(0)
   await expect(t('player-sleeve')).to_be_visible()
   await shot('player-cover-menu')
   await opts.tap()
   show_mv=menu.get_by_role('button',name='Xem MV',exact=True)
   await expect(show_mv).to_be_visible()
   await show_mv.tap()
   await p.wait_for_function('songVideos().length===1&&songVideos()[0].videoHeight===1080')
   await shot('player-saved-mv-menu')
   assert await p.evaluate('song===original&&!song.paused&&audioPlays.length===once')
   assert not errors,errors
   print('R92 hidden MV control switched cover/video, same saved 1080p video and same WAV',flush=True)
   return
  await label('Tuỳ chọn bài hát').tap()
  await p.get_by_text('Toàn màn hình',exact=True).last.tap()
  await t('fullscreen-mv-options').wait_for()
  if a.journey:
   # Browser fullscreen owns a real outer layer, so change device metrics via
   # Chromium (not its Playwright window size) while testing the landscape UI.
   cdp=await c.new_cdp_session(p)
   await cdp.send('Emulation.setDeviceMetricsOverride',dict(width=568,height=320,deviceScaleFactor=1,mobile=True,
       screenOrientation=dict(type='landscapePrimary',angle=90)))
   await p.wait_for_function('innerWidth>innerHeight')
   await t('fullscreen-passage-open').tap()
   await t('lyrics-find-input').wait_for()
   await t('passage-open-lyric-offset').press('Enter')
   timer=t('lyrics-offset-panel')
   await timer.wait_for()
   active=t('lyrics-offset-anchor')
   await expect(active).to_contain_text('Cánh đồng sáng')
   await label('Trễ hơn 0.1 giây').evaluate('(e)=>{for(let i=0;i<8;i++)e.click()}')
   await expect(t('lyrics-offset-value')).to_contain_text('0.80')
   await expect(active).to_contain_text('Cánh đồng sáng')
   if a.out:
    await p.wait_for_timeout(250)
    geom=await p.evaluate('''()=>{
     const r=document.querySelector('[data-testid="playback-peek-card"]').getBoundingClientRect();
     const b=[...document.querySelectorAll('button,[role=button]')].find(e=>e.getAttribute('aria-label')==='Trễ hơn 0.1 giây').getBoundingClientRect();
     return [innerWidth,innerHeight,r.height,b.top,b.bottom];
    }''')
    assert geom[0]>geom[1] and 0<=geom[3]<geom[4]<=geom[1],geom
    print('landscape card and 100ms button viewport bounds:',geom,flush=True)
    frame=await cdp.send('Page.captureScreenshot',dict(format='png',captureBeyondViewport=False,
         clip=dict(x=0,y=0,width=568,height=320,scale=1)))
    (a.out/'mv-lyrics-landscape.png').write_bytes(base64.b64decode(frame['data']))
   await p.keyboard.press('Escape')
   await t('lyrics-find-input').wait_for()
   await expect(t('passage-open-lyric-offset')).to_be_focused()
   await p.keyboard.press('Escape')
   await expect(t('playback-peek-card')).to_have_count(0)
   assert await p.evaluate('songVideos().length===1&&songVideos()[0].videoHeight===1080')
   await label('Thu nhỏ').tap()
   await cdp.send('Emulation.clearDeviceMetricsOverride')
   await p.set_viewport_size(dict(width=390,height=844))
   trigger=label('Mở cửa sổ nổi (PiP)')
   if not await trigger.count():
    await label('Tuỳ chọn bài hát').tap()
    trigger=p.get_by_text('Cửa sổ nổi (PiP)',exact=True).last
   assert await p.evaluate('!!window.documentPictureInPicture')
   async with c.expect_page(timeout=16000) as new_window:
    await trigger.tap()
   pip=await new_window.value
   await pip.locator('.line').wait_for(timeout=16000)
   await expect(pip.locator('.line')).to_contain_text('Cánh đồng sáng')
   await pip.set_viewport_size(dict(width=440,height=284))
   if a.out:await pip.screenshot(path=a.out/'mv-real-pip-lyrics.png')
   await pip.close()
   await p.wait_for_function('!documentPictureInPicture.window')
   assert await p.evaluate("JSON.parse(localStorage['@holysic/preferences_v1']).pipEffect==='glow'")
   assert await p.evaluate("""() => {const x=JSON.parse(localStorage['@holysic/preferences_v1']).lyricsOffsets;
       return Object.keys(x).length===1&&Object.values(x)[0]===800}""")
   await label('Tuỳ chọn bài hát').tap()
   await p.get_by_text('Toàn màn hình',exact=True).last.tap()
   await t('fullscreen-passage-open').tap()
   await t('passage-open-lyric-offset').tap()
   await expect(t('lyrics-offset-value')).to_contain_text('0.80')
   await expect(t('lyrics-offset-anchor')).to_contain_text('Cánh đồng sáng')
   assert await p.evaluate('song===original&&!song.paused&&audioPlays.length===once')
   assert not errors,errors
   print('R91 combined 1080p MV/landscape lyrics/real Document PiP exact recording; 800ms and pinned glow, one continuous decoder',flush=True)
   return
  if a.wake:
   await p.wait_for_function('wakeGets.length===1')
   await label('Thu nhỏ').tap()
   await p.evaluate('wakeGets[0]()')
   await p.wait_for_timeout(380)
   got=await p.evaluate('wakeReleases.length')
   assert got==(0 if a.before else 1),got
   assert await p.evaluate('song===original&&!song.paused&&audioPlays.length===once')
   print('R91 fullscreen wake token released after late grant:',got,flush=True)
   return
  await t('fullscreen-mv-options').tap()
  options=t('mv-options-panel')
  await expect(options).to_be_visible()
  if a.outer_exit:
   assert await p.evaluate('!!document.fullscreenElement')
   await t('mv-open-picker').tap()
   await t('mv-picker-sheet').wait_for()
   await p.evaluate('document.exitFullscreen()')
   await p.wait_for_timeout(380)
   assert await t('fullscreen-mv-options').count()==(0 if a.before else 1)
   assert await p.evaluate('song===original&&!song.paused&&audioPlays.length===once')
   print('R91 browser exits outer fullscreen; app video stage still mounted:',bool(await t('fullscreen-mv-options').count()),flush=True)
   return
  if a.before:
   await expect(options).to_contain_text('480p')
   await expect(options).to_contain_text('1080p')
   await shot('video-option-before')
   await t('mv-open-picker').tap()
   await t('mv-picker-sheet').wait_for()
   await expect(t('mv-saved-choices')).to_have_count(0)
   await shot('video-choices-before')
   print('R90: playing 1080p, management targets 480p; two physical copies hidden online',flush=True)
   return
  row=t('mv-saved-current')
  await expect(row).to_contain_text('Bản quay chính thức')
  await expect(row).to_contain_text('1080p')
  await shot('video-option-after')
  hist=len([url for url in outs if 'youtube' in url or 'invidious' in url])
  await t('mv-open-picker').tap()
  choices=t('mv-saved-choices')
  await expect(choices).to_contain_text('Sân khấu đêm hè')
  await expect(choices).to_contain_text('Bản quay chính thức')
  await expect(choices).not_to_contain_text('Video bài khác')
  await shot('video-choices-after')
  assert len([url for url in outs if 'youtube' in url or 'invidious' in url])==hist,outs
  if a.delete:
   await p.keyboard.press('Escape')
   await options.wait_for()
   seen=[]
   async def accept(d):seen.append(d.message);await d.accept()
   p.on('dialog',accept)
   await t('mv-delete-saved-current').tap()
   await p.wait_for_function("([k,id])=>!JSON.parse(localStorage[k])[id]",arg=[KEY,SECOND])
   assert seen and 'Bản quay chính thức' in seen[0]
   assert await p.evaluate("([k,f,o])=>Object.hasOwn(JSON.parse(localStorage[k]),f)&&Object.hasOwn(JSON.parse(localStorage[k]),o)",[KEY,FIRST,OTHER])
  else:
   await t('mv-saved-choice-'+FIRST).tap()
   await p.wait_for_function('songVideos().length===1&&songVideos()[0].videoHeight===480')
   assert await p.evaluate("([k,id])=>JSON.parse(localStorage[k])['itunes-r20-0'].id===id&&JSON.parse(localStorage[k])['itunes-r20-0'].preferSaved===true",[PICKS,FIRST])
   await p.evaluate("window.netUp=false;window.dispatchEvent(new Event('offline'))")
   await p.wait_for_timeout(400)
   assert await p.evaluate('songVideos()[0]?.videoHeight===480')
  assert not errors,errors
  assert await p.evaluate('song===original&&!song.paused&&audioPlays.length===once')
  print('R91 exact saved MV actions preserve original audio; other saved copies unchanged',flush=True)
 finally:await c.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
  try:await run(b,a)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('app',type=Path);q.add_argument('--chromium',required=True)
 q.add_argument('--small',type=Path,required=True);q.add_argument('--large',type=Path,required=True)
 q.add_argument('--out',type=Path);q.add_argument('--width',type=int,default=390)
 for flag in ['before','delete','outer-exit','wake','journey','menu-toggle']:q.add_argument('--'+flag,action='store_true')
 asyncio.run(main(q.parse_args()))
