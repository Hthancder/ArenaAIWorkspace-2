"""Really play the same local WAV in Poster, then cover/uncover it with the full-screen sleeve."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from full_cover38_smoke import enter_cover
import player_fixture61 as f

f.SEED=f.SEED.replace("  put('preferences',prefs);","""
  prefs.playerStyle='POSTER';prefs.appBackdrop='plain';prefs.playerSeekSpectrum='off';
  prefs.dockVisualizer='off';prefs.musicVideo=false;prefs.motionFx='off';prefs.fullCoverEffect='off';
  put('preferences',prefs);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
""")

class Counter:
 def __init__(self,b):self.b=b
 async def new_context(self,**kw):
  c=await self.b.new_context(**kw)
  await c.add_init_script("window.__HS_PERF__={};window.meter85=()=>__HS_PERF__['setValue:player']||0;")
  return c

async def scene(browser,a,w):
 c,p,errors=await f.player(Counter(browser),a.app,w,timeout=15500)
 t=p.get_by_test_id
 try:
  await p.wait_for_function('meter85()>32')
  await p.evaluate('window.posterAudio=song;window.posterStarts=starts')
  async def sample():
   start=await p.evaluate('meter85()')
   await p.wait_for_timeout(1700)
   return await p.evaluate('meter85()')-start
  here=await sample();assert here>0
  await p.screenshot(path=a.out/f'{w}-poster.png',animations='disabled')
  await enter_cover(p)
  await expect(t('full-cover-art')).to_be_visible()
  await p.wait_for_timeout(250)
  gone=await sample()
  # A genuine scope transition, not a paused player or a transport restart.
  assert await p.evaluate('song===posterAudio && starts===posterStarts && !song.paused')
  await p.screenshot(path=a.out/f'{w}-poster-covered.png',animations='disabled')
  await p.keyboard.press('Escape')
  await expect(t('full-cover-art')).to_have_count(0)
  back=await sample();assert back>0
  assert await p.evaluate('song===posterAudio && starts===posterStarts && !song.paused')
  assert not errors,errors
  print('POSTER_UPDATES_1700MS',w,'foreground',here,'covered',gone,'reopened',back,flush=True)
  if a.before:
   assert gone==0     # Baseline already stopped sampling behind fullscreen.
  else:
   assert gone==0 and await t('poster-spectrum').count()==1
   meter=t('poster-spectrum')
   regular=await t('player-sleeve').bounding_box()
   assert regular and (await meter.bounding_box())['height']<=70
   label=lambda name:p.get_by_label(name,exact=True).filter(visible=True).last
   toggle=p.get_by_role('switch',name='Phổ nhạc kiểu Poster',exact=True)
   async def meter_setting(on):
    await label('Thu nhỏ trình phát').tap()
    await p.get_by_role('tab',name='HolySic',exact=True).tap()
    if not await toggle.is_visible():await t('setting-row-player').tap()
    await expect(toggle).to_be_checked(checked=not on)
    await toggle.press('Space')
    await expect(toggle).to_be_checked(checked=on)
    await p.screenshot(path=a.out/(f'{w}-poster-setting-'+('on.png' if on else 'off.png')),animations='disabled')
    if w==390:
     style=t('settings-style')
     await style.scroll_into_view_if_needed();await style.press('Enter')
     await expect(t('style-studio-sample')).to_be_visible()
     await expect(t('poster-meter-preview')).to_have_count(1 if on else 0)
     assert await sample()==0
     await p.screenshot(path=a.out/(f'{w}-poster-studio-'+('on.png' if on else 'off.png')),animations='disabled')
     await p.keyboard.press('Escape')
     await expect(t('style-studio-sample')).to_have_count(0)
    await t('mini-player-open').press('Enter')
   await meter_setting(False)
   await expect(meter).to_have_count(0)
   await expect(t('player-sleeve-image')).to_be_visible()
   expanded=await t('player-sleeve').bounding_box()
   cold=await sample()
   assert expanded and expanded['width']>=regular['width']+12 and cold==0,(regular,expanded,cold)
   assert await p.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).posterSpectrum===false")
   assert await p.evaluate('song===posterAudio && starts===posterStarts && !song.paused')
   print('POSTER_OFF_FREES_SLEEVE_AND_DRAWS_ZERO',w,round(regular['width']),round(expanded['width']),cold,flush=True)
   await p.screenshot(path=a.out/f'{w}-poster-off.png',animations='disabled')
   await meter_setting(True)
   await expect(meter).to_be_visible()
   assert await sample()>0
   await p.set_viewport_size({'width':568,'height':320})
   await expect(t('poster-spectrum')).to_be_visible()
   await p.screenshot(path=a.out/f'{w}-poster-wide.png',animations='disabled')
   assert await p.evaluate('song===posterAudio && starts===posterStarts && !song.paused')
   print('POSTER_DRAWS_ONLY_WHEN_SHOWN_AND_REOPENS_SAME_WAV',w,flush=True)
 finally:await c.close()

async def main(a):
 a.app=a.app.resolve();a.out.mkdir(exist_ok=True,parents=True)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
  for w in (320,390):await scene(b,a,w)
  await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
 p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
 asyncio.run(main(p.parse_args()))
