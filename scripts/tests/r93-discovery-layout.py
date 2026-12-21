"""Real music discovery screens, exact cached WAV, no outbound provider traffic."""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as f

BASE=f.SEED
EXTRA="""
  prefs.motionFx='off';prefs.themeMode=THEME;prefs.musicVideo=false;
  for(const i of [3,4]){
    const t=queue[i];t.album='Bên cửa gió';t.albumId='400931';t.artist='Ngân Hà';t.artistId='400992';t.releaseYear=2024;
    t.albumPosition={disc:1,number:i-2,total:7};
  }
  put('playlists',[{id:'r93-list',name:'Tối có tiếng gió',creator:'Ngân Hà',createdAt:1,updatedAt:1,
    description:'Những bản thu để nghe khi trời về đêm. '+('Đoạn cuối còn một phần ngân ở cuối bài. '.repeat(9)),
    tracks:[queue[3],queue[4]],trackIds:[queue[3].id,queue[4].id]}]);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('preferences',prefs);
"""
HIT="""e=>{const r=e.getBoundingClientRect(),a=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),e.contains(a)]}"""
class Size:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):return await self.b.new_context(**{**kw,'viewport':{'width':self.w,'height':self.h},'reduced_motion':'reduce'})

async def case(b,a):
 f.SEED=BASE.replace("  put('preferences',prefs);",EXTRA.replace('THEME',repr(a.theme)))
 c,p,errors=await f.player(Size(b,a.width,a.height),a.web,a.width,timeout=15500,online=a.case=='search')
 p.set_default_timeout(11500)
 queue_capture=await p.evaluate("() => JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(t=>t.id)")
 await p.evaluate('window.media93=song;window.starts93=starts')
 def t(s):return p.get_by_test_id(s)
 def by(s):return p.get_by_label(s,exact=True).filter(visible=True).last
 async def shot(s):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.wait_for_timeout(220)
   await p.screenshot(path=a.out/f'{s}.png',animations='disabled')
 async def same():
  assert await p.evaluate('song===media93&&!song.paused&&starts===starts93')
  assert await p.evaluate("() => JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(t=>t.id)")==queue_capture
  assert not errors,errors
 try:
  await by('Thu nhỏ trình phát').press('Enter')
  if a.case=='settings':
   await p.get_by_role('tab',name='HolySic',exact=True).tap()
   options=t('setting-row-player')
   await options.wait_for()
   await shot('settings-index')
   geometry=await options.evaluate(HIT)
   print('R93_SETTINGS_PLAYER_Y',geometry,flush=True)
   if a.before:return
   assert geometry[3]>=44 and geometry[4] and geometry[1]+geometry[3]<a.height-64,geometry
   await options.press('Enter')
   await expect(t('settings-page-player')).to_be_visible()
   await t('settings-back').press('Enter')
   await expect(options).to_be_focused()
   await expect(t('settings-about-banner')).to_have_count(0)
   await p.get_by_placeholder('Tìm cài đặt').fill('ghi cong')
   await t('setting-row-credits').press('Enter')
   await expect(t('settings-about-banner')).to_be_visible()
   await expect(p.get_by_role('button',name=re.compile('Mã nguồn gốc$'))).to_be_visible()
   await expect(p.get_by_role('button',name=re.compile('Discord$'))).to_be_visible()
   await shot('settings-credits')
   await same()
   return
  if a.case=='search':
   await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
   await t('music-search-input').wait_for()
   open_scope=t('search-scope-menu')
   await open_scope.press('Enter')
   scope=t('search-scope-device')
   await expect(scope).to_be_visible()
   await shot('search-scope')
   print('R93_SCOPE_GEOMETRY',await scope.evaluate(HIT),await t('search-apply').evaluate(HIT),flush=True)
   if a.before:return
   if a.large:
    await t('search-filter-list').evaluate(SCALE)
    await expect(t('search-apply')).to_be_visible()
    await shot('search-scope-large')
   await t('search-source-itunes').tap()
   await p.keyboard.press('Escape')
   await expect(open_scope).to_be_focused()
   assert await t('search-active-filter').count()==0
   await open_scope.press('Enter')
   await t('search-scope-device').tap()
   await t('search-apply').press('Enter')
   await expect(open_scope).to_be_focused()
   await expect(t('search-active-filter')).to_have_text(re.compile('trên máy',re.I))
   await p.evaluate("window.fixtureOnline=false;window.dispatchEvent(new Event('offline'))")
   requests=[]
   p.on('request',lambda r:requests.append(r.url))
   field=t('music-search-input')
   await field.fill('Tu kho khong gui 93')
   await field.press('Enter')
   await p.evaluate("window.fixtureOnline=true;window.dispatchEvent(new Event('online'))")
   await expect(open_scope).to_be_visible()
   await open_scope.press('Enter')
   await expect(t('search-scope-all')).to_contain_text('Tìm trên mạng')
   await expect(t('search-apply')).to_have_count(0)
   await shot('search-private')
   await p.keyboard.press('Escape')
   await expect(field).to_have_value('Tu kho khong gui 93')
   assert not [u for u in requests if 'khong%20gui%2093' in u.lower() or 'khong+gui+93' in u.lower()],requests
   await same()
   return
  await p.get_by_role('tab',name='Thư viện',exact=True).tap()
  if a.case=='album':
   search=t('library-search')
   await search.fill('Ben cua gio')
   hit=p.get_by_role('button',name=re.compile('^Album, Bên cửa gió,')).first
   await hit.tap()
   name='Bên cửa gió'
  else:
   await p.get_by_role('button',name=re.compile(r'^Tối có tiếng gió,')).filter(visible=True).first.tap()
   name='Tối có tiếng gió'
  await expect(t('collection-scroll').get_by_role('heading',name=name,exact=True)).to_be_visible()
  first=t('collection-song-row').first
  await first.wait_for()
  play=t('play-collection')
  await expect(play).to_be_visible()
  await shot(a.case+'-main')
  geometry={
   'hero': await t('collection-hero').evaluate(HIT),
   'song':await first.evaluate(HIT),
   'play':await play.evaluate(HIT),
  }
  print('R93_COLLECTION',a.case,geometry,flush=True)
  if not a.before and a.height<=360 and not a.large:
   assert geometry['play'][3]>=44 and geometry['play'][4]
   assert geometry['song'][1]+geometry['song'][3]//2<=a.height-8,geometry
  if a.case=='playlist':
   notes=t('playlist-notes')
   await notes.tap()
   if a.before:
    await p.wait_for_timeout(350)
    print('R92 playlist notes door expanded:',await notes.get_attribute('aria-expanded'),flush=True)
   await shot('playlist-notes')
   if not a.before:await expect(t('playlist-notes-sheet')).to_be_visible()
   await p.keyboard.press('Escape')
   if not a.before:await expect(notes).to_be_focused()
   option=by('Tuỳ chọn')
   await option.tap()
   if not a.before:await expect(t('collection-options-list')).to_be_visible()
   await shot('playlist-more')
   await p.keyboard.press('Escape')
   if not a.before:await expect(option).to_be_focused()
  filters=by('Sắp xếp: Mặc định')
  await filters.press('Enter')
  await t('listening-filters').wait_for()
  await shot(a.case+'-filter')
  if a.before:return
  if a.large:
   await t('listening-filters').evaluate(SCALE)
   await shot(a.case+'-filter-large')
  order=t('listening-filters').get_by_role('radio',name='Tên A–Z',exact=True)
  await order.scroll_into_view_if_needed()
  hit=await order.evaluate(HIT)
  assert hit[2]>=44 and hit[3]>=44 and hit[4],hit
  await order.press('Enter')
  await expect(by('Sắp xếp: Tên A–Z')).to_be_focused()
  await by('Quay lại').press('Enter')
  await expect(t('collection-scroll')).to_have_count(0)
  await same()
 finally:await c.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
  try:
   await case(b,a)
   print('R93_PASS',a.case,a.width,a.height,a.theme,'large' if a.large else '',flush=True)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('web',type=Path);q.add_argument('--chromium',required=True)
 q.add_argument('--case',choices=['search','album','playlist','settings'],required=True)
 q.add_argument('--width',type=int,default=568);q.add_argument('--height',type=int,default=320)
 q.add_argument('--out',type=Path);q.add_argument('--before',action='store_true');q.add_argument('--large',action='store_true')
 q.add_argument('--theme',choices=['dark','light'],default='dark')
 a=q.parse_args();a.web=a.web.resolve()
 asyncio.run(main(a))
