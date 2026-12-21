"""Design walk: many playlists, long exact-edition names, wide/empty covers, both themes."""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f
from playlist_view_tools import choose_shelf_layout

class Skin:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):
  return await self.b.new_context(**{**kw,'viewport':{'width':self.w,'height':self.h},'reduced_motion':'reduce'})

SEED=f.SEED
async def scene(b,a,w,h,theme):
 f.SEED=SEED.replace("  put('preferences',prefs);", """
  prefs.motionFx='off';prefs.themeMode='"""+theme+"""';prefs.playlistView='grid';prefs.playlistSort='custom';
  const long='Những ngày nắng còn ở lại bên hiên nhà';
  const longSong='Nắng cuối ngày (Khi chúng ta nghe lại bản thu ở nhà hát nhỏ)';
  queue[3].title=longSong;queue[3].album='Sân khấu 2012';queue[3].releaseYear=2012;
  queue[4].title=longSong;queue[4].album='Phòng thu 2024';queue[4].releaseYear=2024;
  queue[4].artworkUrl='';
  const wide=document.createElement('canvas');wide.width=384;wide.height=114;
  const g=wide.getContext('2d');g.fillStyle='#283747';g.fillRect(0,0,384,114);
  g.fillStyle='#ebafa1';g.beginPath();g.arc(276,41,32,0,6.2832);g.fill();
  g.fillStyle='#596967';g.beginPath();g.moveTo(0,80);g.quadraticCurveTo(120,35,384,88);g.lineTo(384,114);g.lineTo(0,114);g.fill();
  queue[3].artworkUrl=wide.toDataURL();
  const play = Array.from({length:28},(_,i)=>{
    const tracks=i===0?[queue[3]]:i===1?[queue[4]]:i===2?[]:[queue[3],queue[4],queue[7]];
    return {id:'shelf-'+i,name:i===0?long+' · Sân khấu':i===1?long+' · Phòng thu':i===2?'Một cuốn sổ còn để trống':
      ['Đêm có tiếng gió','Một buổi chiều nhẹ','Chạy về phía nắng','Cạnh hiên tháng sáu'][i%4]+' '+i,
      description:i<2?'Tuyển tập dành cho những hôm cần chút yên, giữ nguyên bản thu.':'',coverTint:i===2?'#455a58':undefined,tracks,
      trackIds:tracks.map(t=>t.id),pinnedAt:i<2?1002-i:undefined,createdAt:1000+i,updatedAt:1000+i};
  });
  put('playlists',play);put('liked_tracks',[queue[3],queue[4]]);
  put('history',[{id:'earlier',track:queue[4],playedAt:Date.now()-8e6,listenedSec:49,playbackKind:'full'}]);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('preferences',prefs);
""")
 tag=f'{w}x{h}-{theme}'
 c,p,e=await f.player(Skin(b,w,h),a.app,w,timeout=14500)
 t=p.get_by_test_id
 button=lambda n:p.get_by_role('button',name=n,exact=True).filter(visible=True).last
 async def shot(label):
  await p.wait_for_timeout(220)
  await p.screenshot(path=a.out/(tag+'-'+label+'.png'),animations='disabled')
 try:
  await p.evaluate('window.denseAudio85=song;window.denseStarts85=starts')
  await shot('player-wide-art')
  await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
  await p.get_by_role('tab',name='Thư viện',exact=True).tap()
  await expect(t('library-scroll')).to_be_visible()
  await shot('overview')
  await button('Xem tất cả: Playlist').tap() if await button('Xem tất cả: Playlist').count() else await p.get_by_role('button',name=re.compile('Xem tất cả: Playlist',re.I)).first.tap()
  await t('playlist-view-launcher').or_(p.get_by_role('tab',name='Xem dạng Lưới',exact=True)).first.wait_for()
  shelf=t('library-playlist-list')
  stage=lambda tail:shelf.get_by_role('button',name=re.compile(r'^Những ngày nắng còn ở lại bên hiên nhà · '+tail+', đã ghim')).first
  async def title_metrics(mode):
   widths=[]
   for end in ('Sân khấu','Phòng thu'):
    loc=stage(end)
    qualifier=loc.get_by_test_id('playlist-visible-qualifier')
    if await qualifier.count():
     await expect(qualifier).to_contain_text(end)
     widths.append([1,await qualifier.is_visible()])
     continue
    title=loc.get_by_text('Những ngày nắng còn ở lại bên hiên nhà · '+end,exact=True)
    check=await title.evaluate("""(e,end)=>{
     const text=e.firstChild, r=e.getBoundingClientRect(), i=text?.textContent?.lastIndexOf(end)??-1;
     if(i<0)return [-1,false];
     const range=document.createRange();range.setStart(text,i);range.setEnd(text,i+end.length);
     const rects=[...range.getClientRects()];
     const s=getComputedStyle(e);
     const lines=parseInt(s.webkitLineClamp,10)||Math.max(1,Math.round(r.height/(parseFloat(s.lineHeight)||r.height)));
     return [lines,rects.length>0 &&
       rects.every(x=>x.bottom<=r.bottom+2&&x.right<=r.right+2)]
    }""",end)
    widths.append(check)
   print('LIBRARY_EDITION_ENDS',tag,mode,widths,flush=True)
   if not a.before and h>=460 and mode!='compact':
    assert all(lines>=2 for lines,_ in widths),(tag,mode,widths)
    # The narrow regular list stays a two-line scan, not a larger grid in disguise.
    if mode=='grid' or w>=390:assert all(shown for _,shown in widths),(tag,mode,widths)
   if not a.before and mode=='compact':assert all(lines==1 for lines,_ in widths)
  await shot('grid')
  await title_metrics('grid')
  if not a.before:
   await expect(stage('Phòng thu').get_by_test_id('playlist-jacket-print')).to_have_count(1)
   await expect(stage('Sân khấu').get_by_test_id('playlist-jacket-print')).to_have_count(0)
   empty=shelf.get_by_role('button',name=re.compile('^Một cuốn sổ còn để trống')).first
   await expect(empty.get_by_test_id('playlist-jacket-print')).to_have_count(0)
   assert await empty.get_by_test_id('playlist-jacket').evaluate("e=>getComputedStyle(e).backgroundColor==='rgb(69, 90, 88)'")
   if w==320:
    late=shelf.get_by_role('button',name=re.compile('^Cạnh hiên tháng sáu 27,')).first
    await shelf.evaluate('e=>{e.scrollTop=e.scrollHeight;}')
    await late.wait_for();await late.focus()
    await p.set_viewport_size({'width':568,'height':320})
    await expect(late).to_be_focused()
    await p.set_viewport_size({'width':320,'height':568})
    await expect(late).to_be_focused()
    await shelf.evaluate('e=>{e.scrollTop=0;}')
    await expect(stage('Sân khấu')).to_be_visible()
    print('DENSE_LIBRARY_LAST_TILE_FOCUS_ROTATES_SAME_NAME',flush=True)
  await choose_shelf_layout(p,'Gọn')
  await title_metrics('compact')
  await choose_shelf_layout(p,'Danh sách')
  await shot('list')
  await title_metrics('list')
  title=p.get_by_role('button',name=re.compile('^Những ngày nắng còn ở lại bên hiên nhà · Phòng thu, đã ghim')).last
  await title.press('Enter')
  await p.get_by_text('Những ngày nắng còn ở lại bên hiên nhà · Phòng thu',exact=True).filter(visible=True).last.wait_for()
  await shot('playlist')
  assert await p.evaluate('song===denseAudio85&&starts===denseStarts85&&!song.paused')
  if w==390:
   row=t('collection-song-row').first
   await row.get_by_text(re.compile('^Nắng cuối ngày')).tap()
   await p.wait_for_function('song!==denseAudio85 && !song.paused && song.currentTime>.2')
   back=button('Quay lại')
   if await back.is_visible():await back.tap()
   if not await t('player-sleeve').count():await t('mini-player-open').tap()
   await expect(t('player-sleeve-unavailable')).to_be_visible()
   assert await p.evaluate("""()=>{const plan=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));
     return plan.queue[plan.index].id==='itunes-nav61-4';}""")
   await shot('player-without-art')
  assert not e,e
  print('DENSE_LIBRARY_REAL_ENTRY_SAME_WAV',tag,flush=True)
 finally:await c.close()

async def main(a):
 a.app=a.app.resolve();a.out.mkdir(exist_ok=True,parents=True)
 async with async_playwright() as w:
  b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
  for profile in ((390,844,'light'),(568,320,'dark'),(320,568,'dark')):
   await scene(b,a,*profile)
  await b.close()
p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium');p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
