"""Verify first real filtered download action, not only that a control exists."""
import argparse, asyncio, mimetypes, re
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from download_album62_smoke import HOST, KEY, PROBE
from library_download_continuity_smoke import SEED, SCALE, pcm
from search_collections56_smoke import CASE

HIT="""(button,dy)=>{
  const r=button.getBoundingClientRect();
  const dock=document.querySelector('[role=tablist]');
  const bar=(dock?.parentElement??dock)?.getBoundingClientRect().top??innerHeight;
  return {width:r.width,height:r.height,top:r.top,bottom:r.bottom,dock:bar,
    target:button.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height*dy))};
}"""

async def journey(browser,a,scale):
    c=await browser.new_context(viewport={'width':390,'height':785},has_touch=True,
          service_workers='block',locale='vi-VN',reduced_motion='reduce')
    p=await c.new_page()
    p.set_default_timeout(18000)
    network,errors=[],[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    await p.add_init_script(PROBE)
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':
                return await r.fulfill(body='<title>Local download layout</title>',content_type='text/html')
            f=(a.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        else:
            network.append(u.hostname)
        await r.abort()
    await c.route('**/*',route)
    rows=p.get_by_test_id('download-list')
    btn=lambda name:p.get_by_role('button',name=name,exact=True)
    async def shot(s):
        a.out.mkdir(exist_ok=True,parents=True)
        await p.screenshot(path=a.out/f'{"before-" if a.before else "after-"}{scale}-{s}.png',animations='disabled')
    try:
        await p.goto(HOST+'/seed',wait_until='domcontentloaded')
        wav=pcm();art=await p.evaluate(SEED,[10,wav])
        await p.evaluate(CASE,[art,390 if scale==1 else 320,wav])
        await c.set_offline(True)
        await p.goto(HOST,wait_until='domcontentloaded')
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await btn('Đã tải').tap()
        await btn('Cách xem').tap()
        await btn('Nhóm theo: Album').tap()
        lookup=p.get_by_label('Tìm trong Đã tải',exact=True)
        await lookup.fill('con duong ven bien')
        await lookup.blur()
        play=rows.get_by_role('button',name=re.compile(r'^Phát kết quả trong Cánh đồng · An Nhiên · 2024'))
        await play.wait_for()
        await p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
        await p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=False).filter(visible=True).first.wait_for(state='hidden')
        await p.set_viewport_size({'width':568,'height':320})
        if scale==2:await rows.evaluate(SCALE)
        await p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        await p.wait_for_timeout(220)
        hit=await play.evaluate(HIT,.5)
        await shot('first-action')
        print('BASE' if a.before else 'MEASURE',scale,'first album action',hit,flush=True)
        assert hit['height']>=44 and hit['width']>=44,hit
        if a.before:
            assert hit['bottom']>hit['dock']+5 or not hit['target'],hit
            return
        for selector in (btn('Chọn bài tải'),btn('Cách xem'),btn('Trộn kết quả'),p.get_by_test_id('download-repair-artwork')):
            box=await selector.bounding_box()
            assert box and box['height']>=44 and box['x']>=0 and box['x']+box['width']<=568 and box['y']+box['height']<hit['dock'],box
        if scale==2:
            # Keep large text. The first group must already be identifiable
            # above the dock and one short user scroll reaches its full target.
            assert hit['top']<=hit['dock']-8,hit
            await p.mouse.move(280,214)
            await p.mouse.wheel(0,50)
            await p.wait_for_function("""()=>new Promise(r=>requestAnimationFrame(()=>r(true)))""")
            await p.wait_for_timeout(250)
            reached=await play.evaluate(HIT,.5)
            assert 25<=hit['top']-reached['top']<=52,(hit,reached)
            hit=reached
            await shot('after-user-scroll')
        assert hit['bottom']<=hit['dock']-1 and hit['target'],hit
        # Coordinate tap avoids Playwright locator's automatic scroll-to-hit.
        b=await play.bounding_box()
        await p.touchscreen.tap(b['x']+b['width']/2,b['y']+b['height']/2)
        await p.wait_for_function('window.music?.currentTime>.2&&!music.paused')
        queue=await p.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)',KEY)
        assert queue==['itunes-r20-0'],queue
        await expect(lookup).to_have_value('con duong ven bien')
        assert not network and not errors,(network,errors)
        step='before scroll' if scale==1 else 'after one deliberate scroll'
        print(f'PASS short landscape {step}: {scale}, visible 44px group play, real one-track local audio, all view/selection/cover controls reachable.',flush=True)
    except Exception:
        await shot('failure')
        raise
    finally:await c.close()
async def main(a):
    a.root=a.root.resolve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage',
           '--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
        for scale in [1,2]:await journey(b,a,scale)
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('root',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
    asyncio.run(main(p.parse_args()))
