"""Actual full-screen HolySic with local synthetic cover/day/night/white/missing assets."""
import argparse,asyncio,subprocess
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player
from full_cover38_smoke import enter_cover
FIXTURE='[00:00]Nắng ở bên thềm\n[00:28]Mặt nước còn dịu\n[01:50]Bóng mây trên đồi'
async def one(browser,a,kind):
 width=320 if kind=='missing' else 390
 p,errors=await open_player(browser,a.app.resolve(),a.out,width,kind,sidecar=FIXTURE,
   preferences={'playerStyle':'FLAGSHIP','fullCoverEffect':'both','minimalHintSeen':True},has_touch=True)
 p.set_default_timeout(14000)
 t=p.get_by_test_id
 art=t('full-cover-art')
 stage=t('full-cover-stage')
 glow=t('full-cover-light')
 mirror=t('full-cover-reflection')
 label=lambda s:p.get_by_label(s,exact=True).last
 async def controls():
  if await t('full-transport').locator('..').get_attribute('aria-hidden')=='true':
   await p.touchscreen.tap((await p.evaluate('innerWidth'))//2,80)
   await p.wait_for_timeout(350)
 async def shot(mark):
  assert not errors,errors
  await p.screenshot(path=str(a.out/(kind+'-'+mark+'.png')))
 await enter_cover(p)
 if kind!='missing':await expect(mirror).to_have_count(1)
 else:await expect(mirror).to_have_count(0)
 await controls()
 await shot('portrait')
 probe=await stage.evaluate("""async e=>{
  let writes=0;const o=new MutationObserver(list=>writes+=list.length);
  const glow=e.querySelector('[data-testid="full-cover-light"]');
  o.observe(e,{attributes:true,subtree:true,childList:true});
  const t=music.currentTime;
  const frames=new Set();
  for(let i=0;i<8;i++){await new Promise(r=>setTimeout(r,105));frames.add(getComputedStyle(glow).transform)}
  o.disconnect();
  const b=e.querySelector('[data-testid="full-cover-art"]').getBoundingClientRect();
  const l=glow.getBoundingClientRect();
  return {writes, delta:music.currentTime-t, same:music===originalMusic,
    gradients:glow.querySelectorAll('radialGradient').length, area:l.width*l.height/(b.width*b.height), transforms:frames.size};
 }""")
 assert probe['writes']==0 and probe['delta']>.63 and probe['same'],probe
 await p.set_viewport_size({'width':568,'height':320})
 await p.wait_for_timeout(540)
 await controls()
 await shot('landscape')
 if kind=='bright':
  # Original fixture is white. Sample 8px inside the upper edge, not the large center
  # (the old MV scrim dimmed this part of the otherwise plain-white album in landscape).
  r=await art.bounding_box()
  x,y=int(r['x']+r['width']/2),int(r['y']+8)
  raw=subprocess.check_output(['ffmpeg','-v','error','-i',str(a.out/(kind+'-landscape.png')),
    '-frames:v','1','-vf',f'crop=1:1:{x}:{y}','-f','rawvideo','-pix_fmt','rgb24','-'])
  print('WHITE ART EDGE',list(raw[:3]),flush=True)
  if a.new:assert min(raw[:3])>=248,raw[:3]
 if kind in ('day','missing'):
  await label('Hiệu ứng bìa').tap()
  await expect(t('full-cover-effects')).to_be_visible()
  await shot('wand')
  if a.new:
   await expect(t('full-effect-preview')).to_have_count(4)
   if kind=='missing':await expect(t('full-effect-help')).to_contain_text('chưa có ảnh bìa')
   for option in ('off','light','mirror','both'):
    c=t('full-option-'+option)
    await c.tap()
    await expect(c).to_have_attribute('aria-checked','true')
    await expect(glow).to_have_count(int(option in ('light','both')))
    await expect(mirror).to_have_count(int(kind!='missing' and option in ('mirror','both')))
   await p.get_by_text('Xong',exact=True).last.tap()
   await expect(t('full-cover-effects')).to_have_count(0)
 if a.new:
  # The two broad R46 fields give way to one six-region R65 projection.
  # Even at its largest scale it must occupy less than 2.9 cover areas.
  if await glow.locator('radialGradient[id^=sleeveLight]').count():
   assert probe['gradients']==6 and probe['area']<2.9,probe
  else:
   assert probe['gradients']==2 and probe['area']<3.6,probe
  assert probe['transforms']==1 if kind=='reduce' else probe['transforms']>=2,probe
  if kind=='missing':await expect(t('full-cover-sleeve')).to_have_count(1)
 await p.close()
 print('PASS',kind,probe,flush=True)
async def main(a):
 a.out.mkdir(exist_ok=True,parents=True)
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,
     args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
  for case in a.case:await one(b,a,case)
  await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True);p.add_argument('--baseline',dest='new',action='store_false')
 p.add_argument('--case',nargs='+',default=['day','night','bright','missing','reduce'])
 asyncio.run(main(p.parse_args()))
