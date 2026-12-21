"""Real R91/R92 navigation and media. No public catalogue or provider traffic."""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as f

ORIGINAL=f.SEED
EXTRA="""
  prefs.motionFx='off';prefs.themeMode=THEME;prefs.playlistView='grid';prefs.playlistSort='custom';
  prefs.musicVideo=PLAYER;prefs.videoAutoPlay=false;prefs.pipVideo=false;
  if(PLAYER){prefs.playerMinimal=true;prefs.minimalShow={mv:false,pip:false};}
  const label='Những ngày nắng còn ở lại bên hiên nhà';
  const play=Array.from({length:24},(_,i)=>{
    const rows=i===1?[queue[4]]:[queue[3]];
    return {id:'shelf92-'+i,name:i===0?label+' · Sân khấu':i===1?label+' · Phòng thu':'Kệ nhạc '+i,
      description:'Tuyển tập những bản thu',tracks:rows, trackIds:rows.map(t=>t.id),
      pinnedAt:i<2?100-i:undefined,createdAt:1000+i,updatedAt:1000+i};
  });
  put('playlists',play);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('preferences',prefs);
"""
HIT="""e=>{const r=e.getBoundingClientRect(),a=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return [r.width,r.height,e.contains(a),r.top,r.bottom]}"""
SHOW_Y="""e=>Math.round(e.getBoundingClientRect().top)"""
PREF="k=>JSON.parse(localStorage['@holysic/preferences_v1'])[k]"
class Size:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):return await self.b.new_context(**{**kw,'viewport':{'width':self.w,'height':self.h},'reduced_motion':'reduce'})

async def case(b,a):
 f.SEED=ORIGINAL.replace("  put('preferences',prefs);",EXTRA.replace("THEME",repr(a.theme)).replace("PLAYER","true" if a.case=='player' else "false"))
 c,p,errors=await f.player(Size(b,a.width,a.height),a.web,a.width,timeout=16000)
 p.set_default_timeout(14000)
 t=p.get_by_test_id
 def by(text):return p.get_by_label(text,exact=True).filter(visible=True).last
 def button(text):return p.get_by_role('button',name=text,exact=True).filter(visible=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.wait_for_timeout(170)
   await p.screenshot(path=a.out/(name+'.png'),animations='disabled')
 async def same():
  assert await p.evaluate('song===r92sound&&!song.paused&&starts===r92starts')
  assert not errors,errors
 await p.evaluate('window.r92sound=song;window.r92starts=starts')
 try:
  if a.case=='queue':
   await by('Hàng chờ').tap()
   await expect(t('queue-tracks')).to_be_visible()
   cur=t('queue-row-3'); await expect(cur).to_be_visible()
   initial=await cur.evaluate(SHOW_Y)
   await shot('queue-closed')
   await t('queue-options').press('Enter')
   menu=t('queue-extra-actions');await expect(menu).to_be_visible()
   after=await cur.evaluate(SHOW_Y)
   await shot('queue-open')
   print('R92_QUEUE_ROW_Y_VALUES',initial,after,flush=True)
   if a.before:
    assert after>initial+22
    return
   assert abs(after-initial)<2,(initial,after)
   await expect(menu.get_by_role('heading',name='Nghe & lưu')).to_be_visible()
   await expect(menu.get_by_role('heading',name='Quản lý hàng chờ')).to_be_visible()
   await expect(t('queue-jukebox')).to_be_visible()
   await t('queue-jukebox').evaluate(HIT)
   await p.keyboard.press('Escape')
   await expect(menu).to_have_count(0)
   await expect(t('queue-options')).to_be_focused()
   await t('queue-options').press('Enter')
   if a.large:
    await menu.evaluate(SCALE)
    await shot('queue-large-type')
    for x in (t('queue-jukebox'),by('Lưu playlist'),by('Xem trước xoá 17 bài sau')):
     await x.scroll_into_view_if_needed()
     hit=await x.evaluate(HIT)
     assert hit[0]>=44 and hit[1]>=44 and hit[2],hit
   await by('Xem trước xoá 17 bài sau').press('Enter')
   await expect(t('queue-clear-review')).to_be_visible()
   await p.keyboard.press('Escape')
   await expect(t('queue-options')).to_be_focused()
   assert abs(await cur.evaluate(SHOW_Y)-initial)<2
   assert await p.evaluate("JSON.parse(localStorage['@holysic/playback_session_v1']).queue.length===21")
   await t('queue-options').press('Enter');await t('queue-jukebox').tap()
   await expect(t('jb-pane')).to_be_visible()
   await p.keyboard.press('Escape')
   await expect(t('queue-tracks')).to_be_visible()
   assert abs(await cur.evaluate(SHOW_Y)-initial)<2
   await t('queue-tracks').evaluate('e=>{e.scrollTop=e.scrollHeight}')
   await t('queue-return-now').wait_for()
   old_at=await t('queue-tracks').evaluate('e=>Math.round(e.scrollTop)')
   assert old_at>200,old_at
   await t('queue-options').press('Enter')
   await expect(menu).to_be_visible()
   assert await t('queue-tracks').evaluate('e=>Math.round(e.scrollTop)')==old_at
   await p.keyboard.press('Escape')
   await expect(t('queue-options')).to_be_focused()
   assert await t('queue-tracks').evaluate('e=>Math.round(e.scrollTop)')==old_at
   print('R92 queue options retained deep scroll',old_at,flush=True)
  elif a.case=='shelf':
   await by('Thu nhỏ trình phát').tap()
   await p.get_by_role('tab',name='Thư viện',exact=True).tap()
   await p.get_by_role('button',name=re.compile('Xem tất cả: Playlist',re.I)).first.tap()
   shelf=t('library-playlist-list')
   await expect(shelf).to_be_visible()
   await shot('shelf')
   names=['Sân khấu','Phòng thu']
   row=lambda n:shelf.get_by_role('button',name=re.compile(r'^Những ngày nắng còn ở lại bên hiên nhà · '+n+', đã ghim')).first
   if a.before:
    values=[]
    for n in names:
     tracked=row(n).get_by_test_id('playlist-shelf-title')
     values.append(await tracked.evaluate("""e=>({clamp:getComputedStyle(e).webkitLineClamp,
      client:e.clientWidth,scroll:e.scrollWidth})"""))
    print('R91 full long title clamped, same start in both cards',values,flush=True)
    return
   for n in names:
    await expect(row(n).get_by_test_id('playlist-visible-qualifier')).to_contain_text(n)
    suffix=await row(n).get_by_test_id('playlist-visible-qualifier').evaluate("""e=>{
       const r=new Range();r.selectNodeContents(e);const p=e.parentElement.getBoundingClientRect(),x=r.getBoundingClientRect();
       return x.width>10&&x.right<=p.right+1&&x.bottom<=p.bottom+1
    }""")
    assert suffix
   top=await row('Sân khấu').evaluate(SHOW_Y)
   opener=t('playlist-view-launcher')
   await opener.press('Enter')
   view=t('playlist-view-options')
   await expect(view.get_by_role('heading',name='Bố cục')).to_be_visible()
   await expect(view.get_by_role('heading',name='Sắp xếp')).to_be_visible()
   assert await row('Sân khấu').evaluate(SHOW_Y)==top
   await shot('shelf-view')
   await expect(button('Bố cục: Lưới')).to_be_focused()
   await p.keyboard.press('End')
   await expect(button('Sắp xếp: Thứ tự của bạn')).to_be_focused()
   await p.keyboard.press('ArrowUp')
   await expect(button('Sắp xếp: Theo người tạo')).to_be_focused()
   await p.keyboard.press('Escape')
   await expect(opener).to_be_focused()
   await opener.press('Enter')
   await button('Bố cục: Danh sách').press('Enter')
   await expect(opener).to_be_focused()
   assert await p.evaluate(PREF,'playlistView')=='list'
   await expect(row('Phòng thu').get_by_test_id('playlist-visible-qualifier')).to_contain_text('Phòng thu')
   await opener.press('Enter')
   await button('Sắp xếp: Theo tên (A–Z)').press('Enter')
   await expect(opener).to_be_focused()
   assert await p.evaluate(PREF,'playlistSort')=='alpha'
   await row('Phòng thu').press('Enter')
   await p.get_by_text(re.compile('^Những ngày nắng còn ở lại bên hiên nhà · Phòng thu$')).filter(visible=True).last.wait_for()
   print('R92 playlist qualifier visible on actual card, both options persist, no layout shift on open',flush=True)
  else:
   await by('Tuỳ chọn bài hát').press('Enter')
   tool=t('player-tool-index')
   await expect(tool).to_be_visible()
   restore=by('Đầy đủ')
   floating=by('Mở cửa sổ nổi (PiP)')
   start_mv=by('Phát MV')
   await shot('player')
   if a.before:
    assert await floating.count()==0 and await restore.count()==0
    print('R91 in-tool PiP and Full player missing when MV is enabled; opted-off rail stays absent',flush=True)
    return
   for y in (restore,floating,start_mv):await expect(y).to_be_visible()
   assert await p.evaluate(PREF,'playerMinimal') is True
   async with c.expect_page(timeout=18000) as expected:
    await floating.tap()
   pip=await expected.value
   await pip.locator('.stage').wait_for()
   assert await p.evaluate('!!documentPictureInPicture.window')
   await pip.close()
   await p.wait_for_function('!documentPictureInPicture.window')
   assert await p.evaluate(PREF,'minimalShow')=={'mv':False,'pip':False}
   await by('Tuỳ chọn bài hát').press('Enter')
   await restore.press('Enter')
   await p.wait_for_function('!JSON.parse(localStorage["@holysic/preferences_v1"]).playerMinimal')
   print('R92 Player minimal menu opens real Document PiP and toggles layout without resetting rail prefs',flush=True)
  await same()
 finally:await c.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
    args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
  try:await case(b,a)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('web',type=Path);q.add_argument('--chromium',required=True)
 q.add_argument('--case',choices=['queue','shelf','player'],required=True)
 q.add_argument('--width',type=int,default=568);q.add_argument('--height',type=int,default=320)
 q.add_argument('--out',type=Path);q.add_argument('--before',action='store_true');q.add_argument('--large',action='store_true')
 q.add_argument('--theme',choices=['dark','light'],default='dark')
 a=q.parse_args();a.web=a.web.resolve()
 asyncio.run(main(a))
