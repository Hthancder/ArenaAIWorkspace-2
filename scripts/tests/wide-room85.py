"""The desktop/tablet room and the pocket player are the same transport, not a new player."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

class Shape:
 def __init__(self,b):self.browser=b
 async def new_context(self,**kw):
  return await self.browser.new_context(**{**kw,'viewport':{'width':1024,'height':768},'reduced_motion':'reduce'})

SEED=f.SEED
async def scene(browser,a,style):
 f.SEED=SEED.replace("  put('preferences',prefs);", """
  prefs.playerStyle='"""+style+"""';prefs.motionFx='off';prefs.enableBlur=true;
  put('preferences',prefs);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
""")
 c,p,e=await f.player(Shape(browser),a.app,1024,timeout=15000)
 t=p.get_by_test_id
 button=lambda n:p.get_by_role('button',name=n,exact=True).filter(visible=True).last
 try:
  await p.evaluate('window.roomAudio85=song;window.roomPlay85=starts')
  if not a.before:await expect(t('wide-listening-room')).to_be_visible()
  await expect(t('player-sleeve')).to_be_visible()
  await p.wait_for_timeout(350)
  art=await t('player-sleeve').bounding_box()
  play=await button('Tạm dừng').bounding_box()
  action=await button('Lời nhạc').bounding_box()
  header=await button('Thu nhỏ trình phát').bounding_box()
  assert art and play and action and header,(art,play,action,header)
  gap=round(action['y']-(play['y']+play['height']))
  print(style,'album',round(art['width']),'bottom transport to lyrics',gap,'header y',round(header['y']),flush=True)
  await p.screenshot(path=a.out/f'{style.lower()}-1024.png',animations='disabled')
  if a.before:return
  assert (art['width']>=366 if style=='POSTER' else art['width']>=438) and 18<=gap<150 and header['y']<36,(art,gap,header)
  for control in (button('Tạm dừng'),button('Lời nhạc'),button('Hàng chờ')):
   assert await control.evaluate('e=>{const r=e.getBoundingClientRect();return Math.min(r.width,r.height)>=44&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))}'),await control.bounding_box()
  await p.set_viewport_size({'width':568,'height':320})
  await expect(t('wide-listening-room')).to_have_count(0)
  await button('Hàng chờ').tap()
  await expect(t('queue-tracks')).to_be_visible()
  await p.keyboard.press('Escape')
  await expect(t('player-sleeve')).to_be_visible()
  await p.set_viewport_size({'width':1024,'height':768})
  await expect(t('wide-listening-room')).to_be_visible()
  assert await p.evaluate('song===roomAudio85 && starts===roomPlay85 && !song.paused')
  assert not e,e
  print('WIDE_LISTENING_ROOM_RETURNS_WITH_SAME_WAV',style,flush=True)
 finally:await c.close()

async def main(a):
 a.app=a.app.resolve();a.out.mkdir(exist_ok=True,parents=True)
 async with async_playwright() as w:
  b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
  for style in ('POSTER','FLAGSHIP'):await scene(b,a,style)
  await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
 p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
 asyncio.run(main(p.parse_args()))
