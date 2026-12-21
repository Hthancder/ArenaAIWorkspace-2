"""Real Home entry against local WAV and a disconnected network (no remote requests)."""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

f.SEED=f.SEED.replace("  put('preferences',prefs);", """
  prefs.motionFx='off';
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  queue[3].album='Phòng thu 2024';queue[3].albumId='phong-thu-2024';queue[3].releaseYear=2024;
  put('liked_tracks',[queue[3],queue[4]]);
  put('preferences',prefs);
""")

class Shape:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):
  kw.update(viewport={'width':self.w,'height':self.h},reduced_motion='reduce')
  return await self.b.new_context(**kw)

async def scene(browser,a,w,h,scale):
 tag=f'{w}x{h}'+('-large' if scale>1 else '')
 c,p,errors=await f.player(Shape(browser,w,h),a.app,w,timeout=15000)
 t=p.get_by_test_id
 button=lambda name:p.get_by_role('button',name=name,exact=True).filter(visible=True).last
 try:
  await p.evaluate('window.main85=song;window.plays85=starts')
  await button('Thu nhỏ trình phát').press('Enter')
  await p.get_by_role('tab',name='Trang chủ',exact=True).wait_for()
  await expect(t('home-scroll')).to_be_visible()
  date=p.get_by_text(re.compile(r' · \d+ THÁNG \d+'),exact=False).filter(visible=True).first if a.before else t('home-date')
  menu=button('Lối tắt và tuỳ chỉnh trang chủ')
  alarm=p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=True).filter(visible=True)
  async def network(up):
   await p.evaluate('(up)=>{window.fixtureOnline=up;window.dispatchEvent(new Event(up?"online":"offline"));}',up)
  async def points(loc):
   return await loc.evaluate("""e=>{const r=e.getBoundingClientRect();return [
    r.x,r.y,r.width,r.height,
    [0.18,0.5,0.82].map(x=>{let at=document.elementFromPoint(r.left+r.width*x,r.top+r.height/2);return !!at&&(e===at||e.contains(at))})
    ]}""")
  await network(True)
  await p.wait_for_timeout(350)
  await network(False)
  if a.before:await expect(alarm).to_be_visible()
  else:await expect(t('home-network-status')).to_be_visible()
  await p.wait_for_timeout(350)
  if scale>1:
   await p.evaluate("""s=>{for(const el of document.querySelectorAll('[data-testid=home-scroll] [dir=auto]')){
    if(el.querySelector('svg'))continue;
    const x=getComputedStyle(el),f=parseFloat(x.fontSize),l=parseFloat(x.lineHeight)||f*1.35;
    if(f>0){el.style.setProperty('font-size',f*s+'px','important');el.style.setProperty('line-height',l*s+'px','important');}
   }}""",scale)
  d,m=await points(date),await points(menu)
  print(tag,'date:',d,'options:',m,flush=True)
  await p.screenshot(path=a.out/(tag+'-home.png'),animations='disabled')
  if a.before:
   # The old floating pill overlaps the date on the 390px baseline.
   alert=await alarm.bounding_box()
   overlap=max(0,min(d[1]+d[3],alert['y']+alert['height'])-max(d[1],alert['y']))
   print(tag,'baseline banner over date vertical overlap',round(overlap,1),flush=True)
   return
  assert d[3]>0 and all(d[4]),(tag,d)
  assert m[2]>=44 and m[3]>=44 and all(m[4]),(tag,m)
  await expect(alarm).to_have_count(0)
  await menu.press('Enter')
  await expect(button('Hủy')).to_be_visible()
  await button('Hủy').press('Enter')
  await expect(button('Hủy')).to_have_count(0)
  await network(True)
  await expect(t('home-network-status')).to_have_count(0)
  await network(False)
  await expect(t('home-network-status')).to_be_visible()
  assert await p.evaluate('main85===song && starts===plays85 && !song.paused'),(tag,errors)
  print('HOME_NETWORK_IN_OWN_SLOT_OPTIONS_AND_WAV_STAY_AVAILABLE',tag,flush=True)
 finally:await c.close()

async def main(a):
 a.app=a.app.resolve();a.out.mkdir(parents=True,exist_ok=True)
 async with async_playwright() as p:
  browser=await p.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
  for args in [(390,844,1),(320,568,2),(568,320,2)]:
   await scene(browser,a,*args)
  await browser.close()
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
 p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
 asyncio.run(main(p.parse_args()))
