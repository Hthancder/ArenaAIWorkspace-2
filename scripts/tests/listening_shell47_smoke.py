"""App listening chrome, local PCM/art, no provider. Run with --baseline for R46."""
import argparse,asyncio,base64,io,math,wave
from pathlib import Path
from playwright.async_api import async_playwright,expect
import queue_continuity45_smoke as fixture

def pulse():
  # An observable envelope for the actual audio analyser, not an injected spectrum.
  rate=8000
  b=io.BytesIO()
  with wave.open(b,'wb') as w:
    w.setnchannels(1);w.setsampwidth(2);w.setframerate(rate)
    w.writeframes(b''.join(int((1000+6200*(.5+.5*math.sin(i/rate*2*math.pi*1.6))**2)*
      math.sin(i/rate*2*math.pi*164)).to_bytes(2,'little',signed=True) for i in range(rate*37)))
  return base64.b64encode(b.getvalue()).decode()
fixture.audio=pulse

SNAP="""async([app,dock])=>{
  const media=window.song, from=media.currentTime;
  let a=0,d=0;
  const x=new MutationObserver(xs=>a+=xs.length),y=new MutationObserver(xs=>d+=xs.length);
  const opts={attributes:true,attributeFilter:['style'],childList:true,subtree:true};
  x.observe(app,opts);y.observe(dock,opts);
  await new Promise(r=>setTimeout(r,1360));
  x.disconnect();y.disconnect();
  return {app:a,dock:d,delta:+(media.currentTime-from).toFixed(3),same:window.song===media,paused:media.paused};
}"""
async def case(b,a,mode):
  width=390 if mode=='live' else 320
  ctx,p,errors=await fixture.player(b,a.app.resolve(),width)
  tag=p.get_by_test_id; label=lambda s:p.get_by_label(s,exact=True).last
  close=label('Thu nhỏ trình phát')
  root=tag('app-album-backdrop')
  dock=tag('dock-light')
  cover=tag('app-ambient-cover')
  paused=label('Tạm dừng')
  t=lambda s:p.get_by_role('tab',name=s,exact=True)
  try:
    await p.evaluate("""mode=>{
      const k='@holysic/preferences_v1', v=JSON.parse(localStorage.getItem(k));
      Object.assign(v,{appBackdrop:'ambient',appBgStrength:'high',appBgReactive:true,
        dockVisualizer:'glow',motionFx:mode==='off'?'off':'medium'});
      localStorage.setItem(k,JSON.stringify(v));
    }""",mode)
    if mode=='reduce':await p.emulate_media(reduced_motion='reduce')
    await p.reload(wait_until='domcontentloaded')
    await tag('mini-player-open').tap()
    await label('Phát').tap()
    await p.wait_for_function('window.song&&!song.paused')
    await close.tap()
    await expect(close).to_have_count(0)
    await t('Trang chủ').click()
    await p.wait_for_timeout(720)
    if a.baseline:
      # A witness that the image is still a large, extra blurred surface in R46.
      old=p.locator('[style*="blur(90px)"]').first
      await expect(old).to_have_count(1)
      ratio=await old.evaluate("e=>(e.getBoundingClientRect().width*e.getBoundingClientRect().height)/e.parentElement.getBoundingClientRect().width/e.parentElement.getBoundingClientRect().height")
      await p.screenshot(path=a.out/(mode+'-home.png'))
      print('R46',mode,'blur90',round(ratio,3),flush=True)
      return
    await expect(cover).to_have_count(1)
    box=await cover.bounding_box();stage=await root.bounding_box()
    assert box and stage, (box,stage)
    ratio=box['width']*box['height']/stage['width']/stage['height']
    assert ratio<1.12,ratio
    first=await p.evaluate(SNAP,[await root.element_handle(),await dock.element_handle()])
    assert first['same'] and first['delta']>1.15 and not first['paused'],first
    if mode!='live': assert first['app']==first['dock']==0,first
    await p.screenshot(path=a.out/(mode+'-home.png'))
    # Both pointer and keyboard reach actual tabs with readable focus.
    home=t('Trang chủ');search=t('Tìm kiếm');lib=t('Thư viện')
    await expect(home).to_have_attribute('tabindex','0')
    await expect(search).to_have_attribute('tabindex','-1')
    await home.press('ArrowRight')
    await expect(search).to_be_focused()
    await expect(search).to_have_attribute('aria-selected','true')
    await search.press('ArrowRight')
    await expect(lib).to_be_focused()
    await expect(lib).to_have_attribute('aria-selected','true')
    await lib.press('Home')
    await expect(home).to_be_focused()
    assert await p.evaluate('window.song&&!song.paused')
    if mode=='live':
      await tag('mini-player-open').tap()
      await expect(close).to_be_visible()
      await p.wait_for_timeout(760)
      bg_before=await cover.evaluate("e=>e.querySelector('img')?.src||e.style.backgroundImage")
      await p.evaluate('window.beforeSkip=song')
      await label('Bài tiếp').tap()
      await p.wait_for_function('song!==beforeSkip&&!song.paused')
      bg_covered=await cover.evaluate("e=>e.querySelector('img')?.src||e.style.backgroundImage")
      assert bg_before==bg_covered and bg_before, (bg_before,bg_covered)
      covered=await p.evaluate(SNAP,[await root.element_handle(),await dock.element_handle()])
      assert covered['app']==covered['dock']==0 and covered['same'] and covered['delta']>1.15,covered
      await close.tap()
      await expect(close).to_have_count(0)
      await expect(cover).to_have_count(1)
      await p.wait_for_function("""prev=>[...document.querySelectorAll('[data-testid="app-ambient-cover"]')].some(el=>
        (el.querySelector('img')?.src||el.style.backgroundImage)!==prev)""",arg=bg_before)
      await p.set_viewport_size({'width':568,'height':320})
      await expect(t('Trang chủ')).to_be_visible()
      await t('Trang chủ').press('End')
      assert await p.get_by_role('tab',selected=True).count()==1
      await p.screenshot(path=a.out/'live-wide.png')
    assert not errors,errors
    print('PASS',mode,'ambient surface',round(ratio,3),first,'real audio / arrow order / stable cover',flush=True)
  finally:await ctx.close()

async def main(a):
  a.out.mkdir(parents=True,exist_ok=True)
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    for mode in a.case:await case(b,a,mode)
    await b.close()
if __name__=='__main__':
  p=argparse.ArgumentParser()
  p.add_argument('app',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
  p.add_argument('--case',nargs='+',default=['live','off','reduce']);p.add_argument('--baseline',action='store_true')
  asyncio.run(main(p.parse_args()))
