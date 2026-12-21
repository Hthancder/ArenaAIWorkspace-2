import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f
from library_download_continuity_smoke import SCALE
BASE=f.SEED
EXTRA="""
 prefs.themeMode=THEME;prefs.motionFx='off';prefs.profileName='Người nghe những giai điệu đêm muộn';
 prefs.settingsMode='basic';prefs.language=LANG;
 put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
     firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
 put('liked',queue.slice(3,6));put('playlists',[{
  id:'shell-playlist',name:'Một tối nhiều gió',creator:'Ngân Hà',createdAt:20,updatedAt:20,
  tracks:queue.slice(3),trackIds:queue.slice(3).map(t=>t.id),
 }]);put('preferences',prefs);
"""
class Size:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):return await self.b.new_context(**{**kw,'viewport':{'width':self.w,'height':self.h},'reduced_motion':'reduce'})
BOX="""e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)}"""
async def test(b,a):
 f.SEED=BASE.replace("  put('preferences',prefs);",EXTRA.replace('THEME',repr(a.theme)).replace('LANG',repr('vi')))
 ctx,p,errors=await f.player(Size(b,a.width,a.height),a.web,a.width,timeout=15000,online=a.online)
 p.set_default_timeout(4500)
 def tag(s):return p.get_by_test_id(s)
 async def shot(s):
  await p.wait_for_timeout(220)
  await p.screenshot(path=a.out/f'{s}.png',animations='disabled')
 async def g(s):
  print('GEOM',s,await tag(s).first.evaluate(BOX) if await tag(s).count() else None,flush=True)
 try:
  await p.evaluate('window.original=song')
  await p.get_by_label('Thu nhỏ trình phát',exact=True).last.press('Enter')
  for names,key in [(('Trang chủ','Home'),'home'),(('Thư viện','Library'),'library'),
                    (('Tìm kiếm','Search'),'search'),(('HolySic',),'settings')]:
   hit=p.get_by_role('tab',name=names[0],exact=True)
   if not await hit.count() and len(names)>1:hit=p.get_by_role('tab',name=names[1],exact=True)
   await hit.press('Enter')
   target={'home':'home-scroll','library':'library-chrome','search':'music-search-input','settings':'settings-scroll'}[key]
   await tag(target).first.wait_for()
   if a.large:await tag(target).first.locator('..').evaluate(SCALE)
   await shot(key)
   await g(target)
   if key=='home':
    mix=tag('home-pick-mixit')
    if await mix.count():
     await g('home-pick-mixit')
     if not a.before and a.width>=500:
      mark=tag('home-pick-mark-mixit')
      if await mark.count():
       await g('home-pick-mark-mixit')
       assert await mark.evaluate('e=>e.getBoundingClientRect().bottom<document.querySelector("[data-testid=app-bottom-dock]").getBoundingClientRect().top+2')
   if key=='library' and a.large:
    title=p.get_by_text('Một tối nhiều gió',exact=True)
    if not a.before:
     rail=tag('library-sections')
     assert await rail.count()
     all_=p.get_by_role('button',name='Tất cả',exact=True).first
     if await all_.count():assert (await all_.bounding_box())['height']<=57,await all_.bounding_box()
     await rail.press('Enter')
     picker=tag('library-sections-sheet')
     await expect(picker.get_by_role('button',name='Đã tải',exact=True)).to_be_visible()
     await p.keyboard.press('Escape')
     await expect(rail).to_be_focused()
     assert await title.is_visible()
  if not a.large:
   search=p.get_by_role('textbox',name='Tìm cài đặt')
   await search.fill('độ nét khi lưu MV')
   video=tag('setting-row-video')
   await video.press('Enter')
   await tag('settings-page-video').wait_for()
   await shot('video-check')
   fit=tag('settings-mv-fit-open')
   link=tag('video-lyrics-display-link')
   await g('settings-mv-fit-open');await g('video-lyrics-display-link')
   await fit.press('Enter')
   await expect(fit).to_have_attribute('aria-expanded','true')
   await link.scroll_into_view_if_needed()
   await link.press('Enter')
   await tag('settings-page-lyrics').wait_for()
   await shot('video-lyrics-crosslink')
   via=await tag('settings-back').get_attribute('aria-label')
   print('CROSS_BACK_NAME',via,flush=True)
   if not a.before:
    assert via=='Video âm nhạc'
    await expect(tag('settings-parent-name')).to_have_text('Video âm nhạc')
    await expect(p.get_by_role('switch',name='Lời trên MiniPlayer',exact=True)).to_have_count(1)
   await tag('settings-back').press('Enter')
   await tag('settings-page-video').wait_for()
   fits=await fit.get_attribute('aria-expanded')
   focus=await link.evaluate('e=>document.activeElement===e')
   print('CROSS_BACK_FIT',fits,'focused',focus,flush=True)
   if not a.before:assert fits=='true' and focus
   await shot('video-resumed')
   await tag('settings-back').press('Enter')
   await search.fill('nguồn nhạc')
   src=tag('setting-row-sources')
   await src.press('Enter')
   store=p.get_by_text('Xem toàn bộ dung lượng ›',exact=True) if a.before else tag('settings-storage-link')
   await store.scroll_into_view_if_needed()
   await shot('source-storage-link')
   if a.before:await store.tap(force=True)
   else:await store.press('Enter')
   await tag('settings-page-storage').wait_for()
   await shot('source-storage-target')
   via=await tag('settings-back').get_attribute('aria-label')
   print('SOURCE_BACK_NAME',via,flush=True)
   if not a.before:assert via=='Nguồn nhạc & Modules'
   await tag('settings-back').press('Enter')
   print('SOURCE_RETURN',await tag('settings-page-sources').count(),await search.count(),flush=True)
   if not a.before:
    await expect(store).to_be_focused()
    await tag('settings-back').press('Enter')
    await expect(search).to_have_value('nguồn nhạc')
    await search.fill('lời trên miniplayer')
    await tag('setting-row-lyrics').press('Enter')
    ticker=p.get_by_role('switch',name='Lời trên MiniPlayer',exact=True)
    await expect(ticker).to_have_count(1)
    await expect(ticker).to_be_checked()
    await ticker.press('Space')
    await expect(ticker).not_to_be_checked()
    await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).showMiniLyricsTicker===false")
    await ticker.press('Space')
    await expect(ticker).to_be_checked()
  assert await p.evaluate('song===original&&!song.paused&&song.currentTime>1'),errors
  assert not errors,errors
  print('R95_SHELL_PASS',a.width,a.height,a.theme,a.large,a.before,flush=True)
 finally:await ctx.close()
async def main():
 ap=argparse.ArgumentParser();ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
 ap.add_argument('--width',type=int,default=568);ap.add_argument('--height',type=int,default=320)
 ap.add_argument('--before',action='store_true');ap.add_argument('--large',action='store_true');ap.add_argument('--online',action='store_true')
 ap.add_argument('--theme',default='dark');ap.add_argument('--chromium',type=Path,required=True)
 a=ap.parse_args();a.web=a.web.resolve();a.out.mkdir(parents=True,exist_ok=True)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(a.chromium.resolve()),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
  try:await test(b,a)
  finally:await b.close()
if __name__=='__main__':asyncio.run(main())
