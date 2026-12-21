"""Drag the artwork, let A end while the pointer stays down, then release on B."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from queue_continuity45_smoke import player

async def run(b,a,quiet):
  ctx,p,errors=await player(b,a.app.resolve(),390)
  try:
    if quiet:await p.emulate_media(reduced_motion='reduce')
    cover=p.get_by_test_id('player-sleeve')
    await expect(cover).to_be_visible()
    await p.evaluate('window.gestureA=song')
    async def start():
      # Stay in the album area, not the separate transport or dock.
      box=await cover.bounding_box()
      assert box and box['width']>200,box
      x=box['x']+box['width']*.74
      y=box['y']+box['height']*.49
      await p.mouse.move(x,y)
      await p.mouse.down()
      await p.mouse.move(x-145,y,steps=8)
    async def shot(name):
      if a.out:
        a.out.mkdir(parents=True,exist_ok=True)
        await p.screenshot(path=a.out/(('quiet-' if quiet else 'motion-')+name+'.png'))
    await start()
    await p.evaluate('gestureA.currentTime=gestureA.duration-.10')
    await p.wait_for_function('song!==gestureA && !song.paused')
    await expect(p.get_by_text('Gió mỏng',exact=True).last).to_be_visible()
    await p.evaluate('window.gestureB=song;window.gestureAt=song.currentTime')
    await p.mouse.up()
    if a.baseline:
      await p.wait_for_function('song!==gestureB&&!song.paused')
      await expect(p.get_by_text('Mưa qua phố',exact=True).last).to_be_visible()
      await shot('late-skipped-c')
      print('REPRO R49: swipe began on A, A naturally ended, release skipped B to C',flush=True)
      return
    # Observe actual elapsed audio, not a wall-clock sleep: Chromium can
    # briefly buffer B while the test suite builds a second Expo bundle.
    # Require B still owning output after the old animation opportunity.
    await p.wait_for_timeout(230)
    assert await p.evaluate('song===gestureB'), 'releasing A skipped B'
    await p.wait_for_function('song===gestureB&&!song.paused&&song.currentTime>gestureAt+.38',timeout=3800)
    await expect(p.get_by_text('Gió mỏng',exact=True).last).to_be_visible()
    await shot('stayed-on-b')
    await start()
    await p.mouse.up()
    await p.wait_for_function('song!==gestureB&&!song.paused')
    await expect(p.get_by_text('Mưa qua phố',exact=True).last).to_be_visible()
    await shot('new-swipe-on-b')
    assert not errors,errors
    print('PASS', 'reduce' if quiet else 'motion', 'late swipe ignored, B continued, a new swipe advanced once',flush=True)
  finally:await ctx.close()

async def main(a):
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    for q in a.cases:await run(b,a,q=='reduce')
    await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('app',type=Path);p.add_argument('--chromium',required=True)
 p.add_argument('--out',type=Path);p.add_argument('--baseline',action='store_true')
 p.add_argument('--cases',nargs='+',default=['motion','reduce'])
 asyncio.run(main(p.parse_args()))
