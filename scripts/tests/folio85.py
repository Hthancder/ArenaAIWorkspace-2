"""Same recordings/layout states across stock R84 and R85, no provider traffic."""
import argparse,asyncio,math,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

class Shape:
 def __init__(self,b,profile):self.browser=b;self.shape=profile
 async def new_context(self,**params):
  params['viewport']={'width':self.shape[0],'height':self.shape[1]}
  params['reduced_motion']='reduce'
  params['color_scheme']=self.shape[2]
  return await self.browser.new_context(**params)

async def run(b,a,profile):
 width,height,theme,variant=profile;tag=f'{width}-{theme}-{variant}'
 f.SEED=BASE.replace("  put('preferences',prefs);",f"""
  prefs.themeMode={theme!r};prefs.playerStyle={'POSTER' if variant=='poster' else 'FLAGSHIP'!r};
  prefs.miniPlayerStyle={'capsule' if variant=='poster' else 'glass'!r};
  prefs.openPlayerOnPlay=false;prefs.showMiniLyricsTicker=true;
  prefs.playerToolbar='adaptive';prefs.playerSeekSpectrum='off';
  prefs.ambientSpill=false;prefs.dockVisualizer='off';prefs.motionFx='off';
  prefs.downloadIndicator='off';prefs.enableBlur=true;
  put('app_meta',{{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}});
  const cut=['Sân khấu 2012','Phòng thu 2024'];
  for(let i=0;i<cut.length;i++){{
    Object.assign(queue[3+i],{{album:cut[i],albumId:'sleeve-'+i,artist:'Ngân Hà',releaseYear:[2012,2024][i],durationSec:120-i}});
  }}
  put('playlists',[{{id:'folio',name:'Một đêm không vội',description:'Một bên là sân khấu, một bên là phòng thu.',
    tracks:[queue[3],queue[4],queue[5]],trackIds:queue.slice(3,6).map(t=>t.id),createdAt:1,updatedAt:1}}]);
  put('history',[{{id:'last',track:queue[3],playedAt:Date.now()-86400000,playbackKind:'full',listenedSec:81}}]);
  put('liked_tracks',[queue[3],queue[4]]);
  put('preferences',prefs);
 """)
 c,p,errors=await f.player(Shape(b,profile),a.app,width,timeout=12000)
 t=p.get_by_test_id
 label=lambda s:p.get_by_label(s,exact=True).filter(visible=True).last
 async def tap(el):
  await el.wait_for(state='visible');await el.tap()
 async def shot(name):
  await p.wait_for_timeout(185)
  await p.screenshot(path=a.out/f'{tag}-{name}.png',animations='disabled')
 async def box(name,loc):
  if not await loc.count():return
  br=await loc.first.bounding_box()
  if br:print(tag,name, *(round(br[k],1) for k in ('x','y','width','height')),flush=True)
 try:
  await p.evaluate('window.original85=song;window.queue85=()=>JSON.parse(localStorage.getItem("@holysic/playback_session_v1")).queue.map(t=>t.id)')
  start=await p.evaluate('queue85()')
  await p.wait_for_function('song.currentTime>1.15')
  await shot('player')
  await box('sleeve',t('player-sleeve'))
  await box('player-tools',t('hs-personal-deck'))
  await tap(label('Hàng chờ'))
  await expect(t('queue-tracks')).to_be_visible()
  await shot('queue')
  await box('queue-list',t('queue-tracks'))
  await tap(t('queue-options'));await shot('queue-more')
  await t('queue-options').tap()
  await tap(label('Thu nhỏ trình phát'))
  if a.home:
   await tap(p.get_by_role('tab',name='Trang chủ',exact=True))
   home=t('home-scroll')
   await expect(home).to_be_visible()
   await shot('home')
   await box('home-height',home)
   await home.evaluate('e=>e.scrollTo(0,300)')
   await shot('home-scroll')
  await tap(p.get_by_role('tab',name='Thư viện',exact=True))
  await shot('library')
  await box('browse-library',t('library-chrome'))
  await box('mini-open',t('mini-player-open'))
  await box('mini-queue',t('mini-queue'))
  await box('dock',t('app-bottom-dock'))
  dock_blurs=await t('app-bottom-dock').evaluate("e=>Array.from(e.querySelectorAll('*')).filter(n=>{const s=getComputedStyle(n);return s.backdropFilter&&s.backdropFilter!=='none'}).length")
  print(tag,'live-dock-blurs',dock_blurs,flush=True)
  if a.strict and variant=='record' and height>460:assert dock_blurs==1
  libraryField=t('library-search')
  await box('library-field',libraryField)
  if a.extended:
   if a.strict:
    await tap(libraryField);await expect(libraryField).to_be_focused()
    await libraryField.fill('nang cuoi ngay')
    await expect(t('library-scroll').get_by_text('Nắng cuối ngày',exact=True).first).to_be_visible()
    await label('Xoá tìm kiếm').tap()
    await libraryField.blur()
   await tap(p.get_by_label('Một đêm không vội, 3 bài',exact=True).first)
   await expect(t('collection-hero')).to_be_visible()
   await expect(t('collection-scroll').get_by_text('Nắng cuối ngày',exact=True).first).to_be_visible()
   await shot('collection')
   await box('collection-hero',t('collection-hero'))
   first=t('collection-scroll').get_by_text('Nắng cuối ngày',exact=True).first
   await box('collection-first',first)
   if a.strict:
    pos=await first.bounding_box()
    assert pos['y']+pos['height']<height,(tag,pos)
    details=t('playlist-notes')
    await details.focus();await details.press('Enter')
    await expect(p.get_by_text('Một bên là sân khấu, một bên là phòng thu.',exact=True).last).to_be_visible()
    await p.keyboard.press('Escape')
    await expect(details).to_be_focused(timeout=4500)
    filter_field=t('collection-filter');await filter_field.focus();await filter_field.fill('2024')
    await expect(t('collection-scroll').get_by_text('Phòng thu 2024',exact=False).last).to_be_visible()
    await label('Xoá bộ lọc bài').tap()
    await expect(filter_field).to_be_focused()
   await tap(label('Quay lại'))
  await tap(p.get_by_role('tab',name='Tìm kiếm',exact=True))
  query=t('music-search-input')
  if a.strict:
   qr=await query.bounding_box()
   await p.touchscreen.tap(qr['x']+12,qr['y']+qr['height']/2)
   await expect(query).to_be_focused()
   assert qr['height']>=43.9,qr
  await query.fill('nang cuoi ngay');await query.press('Enter')
  await t('search-results').get_by_text('Nắng cuối ngày',exact=True).first.wait_for()
  await shot('search')
  await box('browse-search',query)
  if a.performance and width==390 and variant=='record':
   await query.focus()
   await p.set_viewport_size({'width':width,'height':352})
   await expect(t('mini-player')).to_be_hidden()
   changes,fraction=await p.evaluate(r'''async()=>{
     const mini=document.querySelector('[data-testid="mini-player"]');
     const fill=[...mini.querySelectorAll('*')].find(n=>/^\d+(\.\d+)?%$/.test(n.style.width)&&n.style.backgroundColor);
     if(!fill)throw Error('No real clock-driven dock fill');
     window.mini85Fill=fill;
     let n=0;
     const watch=new MutationObserver(records=>{n+=records.length});
     watch.observe(fill,{attributes:true,attributeFilter:['style']});
     await new Promise(r=>setTimeout(r,2400));watch.disconnect();
     return [n,parseFloat(fill.style.width)];
   }''')
   print(tag,'hidden-fill-mutations-2400ms',changes,flush=True)
   if a.strict:assert changes==0,changes
   await p.set_viewport_size({'width':width,'height':height});await query.blur()
   await expect(t('mini-player')).to_be_visible()
   await p.wait_for_function('start=>parseFloat(mini85Fill.style.width)>start',arg=fraction)
  assert await p.evaluate('original85===song&&!song.paused&&starts===1'),await p.evaluate('starts')
  assert await p.evaluate('queue85()')==start
  assert not errors,errors
  print('FOLIO_ENTRY_POINTS_KEEP_ONE_WAV',tag,flush=True)
 except:
  await shot('error')
  print(tag,errors,(await p.locator('body').inner_text())[-1300:],flush=True);raise
 finally:await c.close()

BASE=f.SEED
SCENES=[(390,844,'dark','record'),(320,568,'light','record'),(568,320,'dark','record'),(390,844,'dark','poster')]
async def main(a):
 a.out.mkdir(parents=True,exist_ok=True)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
  for profile in (SCENES if not a.first else SCENES[:1]):await run(b,a,profile)
  await b.close()

p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--first',action='store_true');p.add_argument('--extended',action='store_true');p.add_argument('--strict',action='store_true');p.add_argument('--performance',action='store_true');p.add_argument('--home',action='store_true')
a=p.parse_args();a.app=a.app.resolve();asyncio.run(main(a))
