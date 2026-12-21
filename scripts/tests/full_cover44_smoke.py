"""Genuine full-screen queue hand-off with local WAV and held image fixtures.

python scripts/tests/full_cover44_smoke.py WEB_EXPORT OUT --chromium PATH
No network, provider calls or native-device claims.
"""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED,pcm,HOST
from full_cover38_smoke import enter_cover

async def run(b,app,out,base=False,reduce=False,natural=False,stale=False,quiet=False):
  ctx=await b.new_context(viewport={'width':390,'height':844},has_touch=True,service_workers='block',
    reduced_motion='reduce' if reduce else 'no-preference')
  p=await ctx.new_page()
  p.set_default_timeout(14000)
  awaited=asyncio.Event(); permit=asyncio.Event()
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  await p.add_init_script("""const f=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.music=this;return f.apply(this,arguments)};""")
  async def route(r):
    u=urlsplit(r.request.url)
    if u.hostname=='listen.invalid':
      if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
      f=(app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
      if f.is_relative_to(app) and f.is_file():
        return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    if u.hostname=='covers.invalid':
      i=int(Path(u.path).stem)
      if i==1:
        awaited.set()
        try: await asyncio.wait_for(permit.wait(),45)
        except TimeoutError: return await r.abort()
      if i==2:return await r.fulfill(status=404,headers={'Access-Control-Allow-Origin':'*'})
      return await r.fulfill(body=arts[i],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
    return await r.abort()
  await ctx.route('**/*',route)
  await p.goto(HOST+'/seed')
  arts=[base64.b64decode(v) for v in await p.evaluate(SEED,[5,pcm()])]
  await p.evaluate("""async quiet=>{
    const key='@holysic/playback_session_v1', data=JSON.parse(localStorage.getItem(key)),
      d=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
    data.queue.splice(2,1,{...d['itunes-r20-2'].track,_playerRow:{key:'last',playlist:'p1'}});
    const cache=await caches.open('holysic-offline-audio-v1'), full=await cache.match('/__holysic_offline__/itunes-r20-1');
    await cache.put('/__holysic_offline__/itunes-r20-2',full);
    localStorage.setItem(key,JSON.stringify(data));
    const k='@holysic/preferences_v1', prefs=JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k,JSON.stringify({...prefs,playerStyle:'FLAGSHIP',musicVideo:false,fullCoverEffect:quiet?'off':'both',autoPlaySimilar:false,minimalHintSeen:true}));
  }""",quiet)
  await p.goto(HOST+'/',wait_until='domcontentloaded')
  await p.get_by_text('Bỏ qua',exact=True).click()
  await p.get_by_test_id('mini-player').click()
  tag=p.get_by_test_id
  scope=tag('full-transport')
  art=tag('full-cover-art')
  await p.get_by_label('Thu nhỏ trình phát',exact=True).wait_for()
  await enter_cover(p)
  await scope.get_by_label('Phát',exact=True).tap()
  await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
  await expect(tag('full-cover-reflection')).to_have_count(0 if quiet else 1)
  await p.evaluate("""()=>{window.oldLight=document.querySelector('[data-testid="full-cover-light"]');window.oldMusic=music;window.oldBreath=oldLight?.getAnimations()[0]}""")
  prefix='R43' if base else 'R44-reduce' if reduce else 'R44-natural' if natural else 'R44-stale' if stale else 'R44-off' if quiet else 'R44'
  async def shot(name):
    f=out/f'{prefix}-{name}.png'; await p.screenshot(path=str(f))
    return f
  await shot('A')
  originalBox=await art.bounding_box()
  if natural: await p.evaluate('music.currentTime=music.duration-.24')
  else: await scope.get_by_label('Bài tiếp',exact=True).tap()
  await p.wait_for_function('music!==oldMusic && !music.paused')
  await expect(p.get_by_text('Những ngày xưa',exact=True).last).to_be_visible()
  await asyncio.wait_for(awaited.wait(),5)
  await p.wait_for_timeout(360)
  await expect(tag('full-cover-reflection')).to_have_count(0)
  assert await art.bounding_box()==originalBox
  await shot('waiting')
  if not base:
    await expect(tag('full-art-wait')).to_have_count(1)
    # A real natural boundary may briefly buffer. Its motion policy can
    # cancel a breathing animation, but must not replace the glow node or
    # stack multiple animations on it after playback starts again.
    light=await p.evaluate("""()=>{
      const current=document.querySelector('[data-testid="full-cover-light"]');
      const anims=current?.getAnimations()??[];
      return [current===oldLight,anims.length,
        !oldBreath||oldBreath.playState==='idle'||anims[0]===oldBreath];
    }""")
    assert light[0] and light[1]<=1 and light[2],light
  if not base and not reduce and not stale and not quiet:
    await p.set_viewport_size({'width':568,'height':320})
    await expect(tag('full-art-wait')).to_have_count(1)
    lBox=await art.bounding_box(); tBox=await scope.bounding_box()
    assert lBox and tBox and lBox['x']+lBox['width']<tBox['x'],(lBox,tBox)
    await shot('waiting-landscape')
  if stale:
    await scope.get_by_label('Bài tiếp',exact=True).tap()
    await p.get_by_text('Con đường ven biển',exact=True).last.wait_for()
    await expect(tag('full-art-wait')).to_have_count(0)
    permit.set()
    await p.wait_for_timeout(550)
    await expect(tag('full-cover-reflection')).to_have_count(0)
    await expect(art.locator('img')).to_have_count(0)
    await expect(art.get_by_test_id('full-art-image')).to_have_css('opacity','1')
    assert not errors,errors
    await shot('C-no-art')
    await p.get_by_label('Hiệu ứng bìa',exact=True).tap()
    await expect(tag('full-effect-help')).to_contain_text('Chưa tải được ảnh bìa')
    await ctx.close()
    print('PASS old decode discarded; 404 fell back and no reflected placeholder',flush=True)
    return
  await p.evaluate('''()=>{window.newMusic=music;window.opacitySamples=[];
    const start=performance.now();
    const read=()=>{const cover=document.querySelector('[data-testid="full-art-image"]');
      if(cover)opacitySamples.push(+getComputedStyle(cover).opacity);
      if(performance.now()-start<950)requestAnimationFrame(read)
    };read();
  }''')
  permit.set()
  await expect(tag('full-cover-reflection')).to_have_count(0 if quiet else 1)
  await expect(tag('full-art-wait')).to_have_count(0)
  assert await p.evaluate('music===newMusic&&!music.paused')
  await shot('B')
  assert await p.evaluate("""quiet=>document.querySelectorAll('[data-testid="full-cover-light"]').length===+!quiet""",quiet)
  if not base:
    alpha=await p.evaluate('opacitySamples')
    partial=[a for a in alpha if 0<a<1]
    if reduce or quiet: assert not partial,partial
    else: assert len(set(partial))>=2,alpha
    print('OPACITY',prefix,'sampled',len(alpha),'intermediate',len(set(partial)),flush=True)

  if not base:
    smooth=await tag('full-cover-stage').evaluate('''async el=>{
      let changes=0;const observer=new MutationObserver(rows=>changes+=rows.length);
      const t=music.currentTime;observer.observe(el,{attributes:true,childList:true,subtree:true});
      await new Promise(r=>setTimeout(r,920));observer.disconnect();
      return [changes,music.currentTime-t,music===newMusic,music.paused];
    }''')
    assert smooth[0]==0 and smooth[1]>.58 and smooth[2] and not smooth[3],smooth
    print('STEADY',prefix,smooth,flush=True)
    if not natural and not reduce and not quiet:
      await p.set_viewport_size({'width':390,'height':844})
      await p.wait_for_timeout(460)
      if await scope.locator('..').get_attribute('aria-hidden')=='true':
        await p.get_by_label('Hiện / ẩn điều khiển',exact=True).press('Enter')
        await p.wait_for_timeout(520)
      if await scope.locator('..').get_attribute('aria-hidden')=='true':
        await p.touchscreen.tap(195,480)
        await p.wait_for_timeout(430)
      await shot('B-portrait')
  assert not errors,errors
  print('PASS',prefix,await p.evaluate('music.currentTime'),flush=True)
  await ctx.close()

async def main(a):
  a.out.mkdir(exist_ok=True,parents=True)
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,
      args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    for case in a.case:
      await run(b,a.app.resolve(),a.out,case=='baseline',case=='reduce',case=='natural',case=='stale',case=='quiet')
    await b.close()
if __name__=='__main__':
  p=argparse.ArgumentParser()
  p.add_argument('app',type=Path);p.add_argument('out',type=Path)
  p.add_argument('--chromium', required=True)
  p.add_argument('--case',nargs='+',choices=['baseline','normal','natural','reduce','stale','quiet'],default=['normal','natural','reduce','stale','quiet'])
  asyncio.run(main(p.parse_args()))
