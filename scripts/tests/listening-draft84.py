"""R84: the actual Playlist / Search / Downloads / Queue product, no live providers."""
import argparse,asyncio,base64,io,math,mimetypes,re,struct,wave
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED as ART,pcm

HOST='https://listening84.holysic.test'
A,B,C,D,E='Chiều nhẹ','Bến sương','Bến sương','Mây chậm','Khúc cuối'
BOOT="""(()=>{
 Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
 window.waves=[];window.actions={};
 const m=navigator.mediaSession,hook=m?.setActionHandler;
 if(hook)m.setActionHandler=function(k,v){actions[k]=v;return hook.call(this,k,v)};
 const go=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
     if(!waves.includes(this))waves.push(this);
     window.lastAudio=this;
   }
   return go.apply(this,arguments)
 };
 window.playingFromStore=()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'null');
 window.rows84=()=>playingFromStore()?.queue.map(t=>t.albumId);
 window.history84=()=>JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(e=>e.track.albumId);
 window.actualHz=async(audio)=>new DataView(await (await fetch(audio.src)).arrayBuffer()).getInt16(46,true);
})()"""
SEED="""async([arts,bytes,titles,empty,theme])=>{
 const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
 const c=await caches.open('holysic-offline-audio-v1');
 const albums=['Hiên','Sân khấu 2012','Phòng thu 2024','Chạng vạng','Dọc sông'];
 const tracks=titles.map((title,i)=>({id:'track84-'+i,title,artist:i===1||i===2?'An Lâm':'Minh Vũ',
   album:albums[i],albumId:'cut-'+i,releaseYear:[2021,2012,2024,2018,2022][i],source:'audius',
   artworkUrl:'data:image/png;base64,'+arts[i],durationSec:60,isrc:'rec84-'+i}));
 const saved={};
 for(const [i,t] of tracks.entries()){
   const data=Uint8Array.from(atob(bytes[i]),x=>x.charCodeAt(0)),copy='hs2-draft84-'+i+'-exactrecording84';
   await c.put('/__holysic_offline__/v2/'+copy,new Response(data,{headers:{'Content-Type':'audio/wav'}}));
   saved[t.id]={track:t,localUri:'blob:expired',sizeBytes:data.length,audioCopy:copy,
     downloadedAt:1670000000000+i,qualityLabel:'WAV',artworkLocalUri:t.artworkUrl};
 }
 put('downloads',saved);put('playlists',[{id:'draft-pl',name:'Đĩa đêm',tracks:[tracks[1],tracks[4]],
   trackIds:[tracks[1].id,tracks[4].id],createdAt:1,updatedAt:1}]);
 if(empty)localStorage.removeItem('@holysic/playback_session_v1');
 else put('playback_session',{queue:[tracks[0],tracks[4]],index:0,positionSec:0,shuffle:false,repeat:'OFF'});
 put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
 put('preferences',{onboarded:true,language:'vi',themeMode:theme,launchAnimation:'off',minimalHintSeen:true,
    resumeQueue:true,openPlayerOnPlay:false,aiDjEnabled:false,musicVideo:false,autoPlaySimilar:false,downloadIndicator:'off',
    jukeboxMode:'off',crossfadeSec:0});
}"""
def wav(hz):
 f=io.BytesIO()
 with wave.open(f,'wb') as w:
  w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000)
  w.writeframes(b''.join(struct.pack('<h',round(1800*math.sin(2*math.pi*hz*i/8000))) for i in range(8000))*60)
 return base64.b64encode(f.getvalue()).decode()
async def test(browser,a,width):
 c=await browser.new_context(viewport={'width':width,'height':320 if width>=568 else 844 if width==390 else 628},
     has_touch=True,locale='vi-VN',service_workers='block',reduced_motion='reduce')
 await c.add_init_script(BOOT)
 p=await c.new_page();p.set_default_timeout(15000)
 t=p.get_by_test_id;errors=[];network=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname==urlsplit(HOST).hostname:
   if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
   f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(a.app) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  if u.scheme in ('http','https'):network.append(r.request.url)
  await r.abort()
 await c.route('**/*',route)
 def label(n):return p.get_by_label(n,exact=True).filter(visible=True).last
 async def shot(name):
  await p.screenshot(path=a.out/f'{width}-{name}.png',animations='disabled')
 async def catalog(expected):
  await p.wait_for_function('want=>JSON.stringify(rows84())===JSON.stringify(want)',arg=expected)
 async def playlist_menu(title):
  await p.get_by_role('tab',name='Thư viện',exact=True).tap()
  await p.get_by_role('button',name='Tất cả',exact=True).tap()
  if a.journey:await shot('library')
  await label('Đĩa đêm, 2 bài').tap()
  sheet=t('collection-scroll')
  await expect(sheet.get_by_text(title,exact=True)).to_be_visible()
  if a.journey:await shot('playlist')
  await sheet.get_by_text(title,exact=True).click(delay=550)
  await expect(t('track-actions-list')).to_be_visible()
 async def search_menu():
  await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
  box=t('music-search-input')
  await box.fill('ben suong 2024');await box.press('Enter')
  await expect(t('search-results').get_by_text(C,exact=True).last).to_be_visible()
  if a.journey:await shot('search')
  await t('search-results').get_by_role('button',name=re.compile('^Tuỳ chọn Bến sương')).last.tap()
  await expect(t('track-actions-list')).to_be_visible()
 async def draft_pick():
  await label('Gom vào lượt nghe').tap()
  await expect(t('track-actions-list')).to_have_count(0)
  await label('Xem').wait_for()
 try:
  await p.goto(HOST+'/seed');arts=await p.evaluate(ART,[5,pcm()])
  await p.evaluate(SEED,[arts,[wav(hz) for hz in (220,310,440,550,660)],[A,B,C,D,E],a.mode=='empty','light' if width==320 else 'dark'])
  if a.mode=='setlist-layout':
   await p.evaluate("""async()=>{
    const get=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
    const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
    const files=get('downloads'),original=files['track84-3'];
    const cache=await caches.open('holysic-offline-audio-v1'), audio=await cache.match('/__holysic_offline__/v2/'+original.audioCopy);
    const choices=await Promise.all(Array.from({length:19},async(_,i)=>{
      const n=1+i, id='track84-setlist-'+n, copy='hs2-setlist86-'+n+'-exactrecording';
      const track={...original.track,id,title:'Khúc tháng mười '+String(n).padStart(2,'0'),
        album:n%2?'Bản phòng thu · Tập một':'Bản trên sân khấu · Tập hai',albumId:'setlist-cut-'+n,isrc:'setlist-rec-'+n};
      await cache.put('/__holysic_offline__/v2/'+copy,audio.clone());
      files[id]={...original,track,audioCopy:copy};
      return track;
    }));
    put('downloads',files);
    put('playlists',get('playlists').concat([{
      id:'setlist86',name:'Tuyển tập tháng mười',tracks:choices,
      trackIds:choices.map(t=>t.id),createdAt:3,updatedAt:3
    }]));
   }""")
  await p.goto(HOST)
  if a.mode!='empty':
   await t('mini-player-open').tap();await label('Phát').tap()
   await p.wait_for_function('waves.length===1&&!lastAudio.paused&&lastAudio.currentTime>.3')
   await p.evaluate('window.firstAudio=lastAudio;window.beforeHz=actualHz(firstAudio)')
   await label('Thu nhỏ trình phát').tap()
   await catalog(['cut-0','cut-4'])
  await playlist_menu(B)
  if a.before:
   assert not await label('Gom vào lượt nghe').count()
   await label('Phát kế tiếp').tap();await catalog(['cut-0','cut-1','cut-4'])
  else:
   await draft_pick()
   if a.mode!='empty':await catalog(['cut-0','cut-4'])
  await label('Quay lại').tap()
  await search_menu()
  if a.before:
   await label('Phát kế tiếp').tap();await catalog(['cut-0','cut-2','cut-1','cut-4'])
   assert await p.evaluate('firstAudio===lastAudio&&!firstAudio.paused&&waves.length===1')
   await t('mini-player-open').tap();await label('Hàng chờ').tap()
   await shot('queue-before')
   print('R83_IMMEDIATE_PLAY_NEXT_MUTATES_AND_REVERSES_CROSS_SURFACE_PICKS',width,flush=True);return
  await draft_pick()
  if a.mode=='empty':
   await label('Xem').tap()
   await t('draft-apply').tap()
   await catalog(['cut-1','cut-2'])
   await p.wait_for_function('waves.length===1&&!lastAudio.paused&&lastAudio.currentTime>.2')
   assert await p.evaluate('actualHz(lastAudio)')==round(1800*math.sin(2*math.pi*310/8000))
   print('EXPLICIT_EMPTY_PLAYER_STARTS_THE_FIRST_DRAFT_RECORDING',width,flush=True);return
  await catalog(['cut-0','cut-4'])
  await p.get_by_role('tab',name='Thư viện',exact=True).tap()
  await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
  list_=t('download-list')
  await expect(list_.get_by_text(D,exact=True)).to_be_visible()
  await t('library-search').fill('may cham')
  await expect(list_.get_by_text(D,exact=True)).to_be_visible()
  await list_.get_by_role('button',name='Thêm',exact=True).tap()
  await draft_pick()
  await catalog(['cut-0','cut-4'])
  if a.mode=='race':
   await label('Xem').tap()
   await expect(t('draft-row')).to_have_count(3)
   await p.evaluate("actions.nexttrack({action:'nexttrack'})")
   await p.wait_for_function("playingFromStore()?.index===1&&!lastAudio.paused")
   await expect(t('draft-refresh-anchor')).to_be_visible()
   await shot('changed')
   assert not await t('draft-apply').count()
   if a.r85:
    await t('draft-refresh-anchor').focus()
    await t('draft-refresh-anchor').press('Enter')
    await expect(t('draft-apply')).to_be_focused()
    await expect(t('draft-anchor-recording')).to_contain_text('Dọc sông')
   else:await t('draft-refresh-anchor').tap()
   await expect(t('draft-anchor')).to_have_text('Sau '+E)
   await p.wait_for_function('lastAudio.currentTime>.85&&!lastAudio.paused')
   await expect(t('draft-apply')).to_be_enabled()
   await t('draft-apply').tap();await catalog(['cut-0','cut-4','cut-1','cut-2','cut-3'])
   print('STALE_ANCHOR_CANNOT_COMMIT_UNTIL_THE_NEW_CURRENT_TRACK_IS_REVIEWED',width,flush=True);return
  await t('mini-player-open').tap();await label('Hàng chờ').tap()
  await t('queue-options').tap()
  await expect(t('queue-open-listening-draft')).to_be_visible()
  await t('queue-open-listening-draft').tap()
  await expect(t('draft-row')).to_have_count(3)
  assert await t('draft-list').get_by_text('Sân khấu 2012',exact=False).count()==1
  assert await t('draft-list').get_by_text('Phòng thu 2024',exact=False).count()==1
  if a.mode=='setlist-layout':
   await t('draft-place-next').press('Enter')
   card=t('playback-peek-card')
   small=(await card.bounding_box())['height']
   print('DRAFT_SHORT_QUEUE_SHEET',width,round(small),flush=True)
   await shot('short')
   await t('draft-row-menu-1').press('Enter')
   await label('Xuống').focus()
   await p.keyboard.press('Escape')
   if a.setlist86: await expect(t('draft-row-menu-1')).to_be_focused()
   elif not await t('draft-close').count():
    print('DRAFT_OLD_ESCAPE_CLOSED_THE_WHOLE_SHEET',flush=True)
    await t('queue-options').tap()
    await t('queue-open-listening-draft').tap()
    await t('draft-close').wait_for()
   await p.set_viewport_size({'width':568,'height':320})
   await shot('wide-short')
   await p.set_viewport_size({'width':width,'height':844 if width==390 else 628})
   await t('draft-close').tap()
   await label('Thu nhỏ trình phát').tap()
   await p.get_by_role('tab',name='Thư viện',exact=True).tap()
   await p.get_by_role('button',name='Tất cả',exact=True).tap()
   await label('Tuyển tập tháng mười, 19 bài').tap()
   await label('Chọn bài').tap()
   await p.get_by_text('Chọn tất cả',exact=True).last.tap()
   await label('Gom các bài đã chọn vào lượt nghe').tap()
   await label('Xem').tap()
   await expect(t('draft-row')).to_have_count(22)
   scroll=t('draft-list')
   await expect(t('draft-anchor')).to_be_in_viewport()
   await scroll.evaluate('el=>el.scrollTop=el.scrollHeight')
   await expect(t('draft-discard')).to_be_in_viewport()
   clipped=await scroll.evaluate("""el=>{
     const item=document.querySelector('[data-testid=draft-anchor]'),r=item.getBoundingClientRect();
     let top=el.getBoundingClientRect().top;
     if(!el.contains(item))top=el.closest('[data-testid=queue-draft-review]').getBoundingClientRect().top;
     return r.bottom<=top+1;
   }""")
   print('DRAFT_ANCHOR_CLIPPED_AFTER_SCROLL',width,clipped,flush=True)
   assert clipped!=a.setlist86
   assert await p.evaluate('firstAudio===lastAudio&&!firstAudio.paused&&waves.length===1')
   await shot('tail')
   await expect(t('draft-apply')).to_be_in_viewport()
   await t('draft-apply').tap()
   await catalog(['cut-0','cut-1','cut-2','cut-3']+
       ['setlist-cut-'+str(i) for i in range(1,20)]+['cut-4'])
   await expect(t('draft-receipt')).to_be_visible()
   await t('draft-undo').tap()
   await catalog(['cut-0','cut-4'])
   assert await p.evaluate('firstAudio===lastAudio&&!firstAudio.paused&&waves.length===1')
   print('SETLIST_MULTISELECT_STICKY_ANCHOR_APPLY_UNDO',width,flush=True)
   return
  if a.r85:
   await expect(t('draft-anchor-recording')).to_contain_text('Hiên')
   await t('draft-row-menu-0').tap()
   await expect(label('Nghe thử')).to_be_disabled()
   await expect(t('draft-row-actions').get_by_text('Tạm dừng bài đang nghe để nghe thử.',exact=True)).to_be_visible()
   await t('draft-row-menu-0').tap()
  await t('draft-row-menu-2').tap()
  for _ in range(2):await label('Lên').tap()
  assert await t('draft-row').first.get_by_text(D,exact=True).count()==1
  await t('draft-row-menu-0').tap()
  if a.mode=='sample':
   await p.evaluate("actions.pause({action:'pause'});window.historyBefore=history84()")
   await p.wait_for_function('firstAudio.paused')
   await t('draft-row-menu-0').tap();await label('Nghe thử').tap()
   await p.wait_for_function('waves.length===2&&lastAudio.currentTime>.2&&!lastAudio.paused&&firstAudio.paused')
   assert await p.evaluate('actualHz(lastAudio)')==round(1800*math.sin(2*math.pi*550/8000))
   await shot('sample')
   await p.evaluate("window.sample84=lastAudio;navigator.mediaDevices.dispatchEvent(new Event('devicechange'))")
   await p.wait_for_function('sample84.paused&&!sample84.hasAttribute("src")&&firstAudio.paused')
   assert await p.evaluate('JSON.stringify(historyBefore)===JSON.stringify(history84())')
   await catalog(['cut-0','cut-4'])
   print('AUDITION_USES_EXACT_BYTES_WITHOUT_HISTORY_OR_PRIMARY_RESTART',width,flush=True);return
  if a.journey:await t('draft-place-next').tap()
  else:await t('draft-place-end').tap()
  await shot('draft')
  apply=t('draft-apply')
  frame=await apply.bounding_box()
  assert frame and frame['height']>=44 and frame['y']+frame['height']<=(p.viewport_size or {})['height'],frame
  # Dispatch a repeated activation on the actual button in the same task,
  # like a double tap before React's optimistic disabled state can paint.
  if a.r85 and width==390:
   await apply.focus()
   await apply.press('Enter')
  else:await apply.evaluate('el=>{el.click();el.click()}')
  await catalog(['cut-0','cut-3','cut-1','cut-2','cut-4'] if a.journey else ['cut-0','cut-4','cut-3','cut-1','cut-2'])
  await expect(t('draft-receipt')).to_be_visible()
  if a.r85 and width==390:await expect(t('draft-undo')).to_be_focused()
  assert await p.evaluate('firstAudio===lastAudio&&!firstAudio.paused&&waves.length===1')
  await shot('applied')
  await t('draft-close').tap()
  if a.journey:
   await expect(t('queue-tracks')).to_be_visible()
   await shot('queue')
   await label('Xong').tap()
   await p.wait_for_function("typeof actions.nexttrack==='function'")
   await p.evaluate("actions.nexttrack({action:'nexttrack'})")
   # Bookkeeping can commit before Chrome starts the new source.
   # Read the playing audio bytes, not just the new queue index.
   first_sample=round(1800*math.sin(2*math.pi*550/8000))
   await p.wait_for_function('''async expected=>{
     if(playingFromStore()?.index!==1||lastAudio.paused||lastAudio.currentTime<=.25)return false;
     try{return await actualHz(lastAudio)===expected}catch{return false}
   }''',arg=first_sample)
   await p.wait_for_timeout(220)
   await shot('listen')
   assert not errors and not network,(errors,network)
   print('REAL_LIBRARY_SEARCH_DRAFT_TO_FIRST_EXACT_WAV_550_HZ',width,flush=True)
   return
  await label('Thu nhỏ trình phát').tap()
  await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
  box=t('music-search-input');await box.fill('khuc cuoi');await box.press('Enter')
  await t('search-results').get_by_role('button',name=re.compile('^Tuỳ chọn Khúc cuối')).last.tap()
  await label('Cuối hàng chờ').tap()
  await catalog(['cut-0','cut-4','cut-3','cut-1','cut-2','cut-4'])
  await t('mini-player-open').tap()
  if not await t('queue-options').is_visible():await label('Hàng chờ').tap()
  await t('queue-options').tap();await t('queue-open-listening-draft').tap()
  if a.r85 and width==390:
   await t('draft-undo').focus()
   await t('draft-undo').press('Enter')
   await expect(t('draft-focus')).to_be_focused()
   print('DRAFT_KEYBOARD_FOCUS_CONTINUES_FROM_APPLY_TO_UNDO_TO_HEADING',flush=True)
  else:await t('draft-undo').tap()
  await catalog(['cut-0','cut-4','cut-4'])
  assert await p.evaluate('firstAudio===lastAudio&&!firstAudio.paused&&waves.length===1')
  assert not errors and not network,(errors,network)
  print('THREE_SURFACES_ONE_ORDERED_EDIT_UNDO_PRESERVES_LATER_MANUAL_EDIT_AND_DECODER',width,flush=True)
 except:
  await shot('error')
  print('TRACE',errors,network,await p.evaluate('rows84()'),(await p.locator('body').inner_text())[-1950:],flush=True)
  raise
 finally:await c.close()

async def main(a):
 a.out.mkdir(parents=True,exist_ok=True)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
  for w in map(int,a.widths.split(',')):await test(b,a,w)
  await b.close()

p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
p.add_argument('--before',action='store_true');p.add_argument('--r85',action='store_true');p.add_argument('--journey',action='store_true');p.add_argument('--mode',choices=['main','race','sample','empty','setlist-layout'],default='main')
p.add_argument('--widths',default='390');p.add_argument('--chromium',required=True);p.add_argument('--setlist86',action='store_true')
a=p.parse_args();a.app=a.app.resolve();asyncio.run(main(a))
