"""R64: real Downloads selection on short screens, never contact a music service."""
import argparse, asyncio, mimetypes, re
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from download_album62_smoke import HOST, KEY, PROBE
from library_download_continuity_smoke import SEED, SCALE, pcm
from search_collections56_smoke import CASE

METRICS="""()=>{
  const rect=el=>{if(!el)return null;const b=el.getBoundingClientRect();return [b.x,b.top,b.width,b.height].map(Math.round)};
  const get=id=>document.querySelector('[data-testid="'+id+'"]');
  const selection=get('download-selection'),list=get('download-list');
  const dock=document.querySelector('[role="tablist"]');
  const top=Math.min(innerHeight,...[dock?.parentElement,get('mini-player')].filter(el=>el&&el.getBoundingClientRect().height>0).map(el=>el.getBoundingClientRect().top));
  const controls=selection?[...selection.querySelectorAll('[role=button]')].map(el=>{
    const b=el.getBoundingClientRect();
    return [el.getAttribute('aria-label'),...rect(el),el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))];
  }):[];
  return {list:rect(list),dock:top,room:Math.round(top-(list?.getBoundingClientRect().top??innerHeight)),
    header:rect(selection),controls,scrollWidth:selection?.scrollWidth,windowWidth:innerWidth};
}"""

async def journey(browser,a,width):
    c=await browser.new_context(viewport={'width':width,'height':568 if width==320 else 800},
          has_touch=True,service_workers='block',locale='vi-VN',reduced_motion='reduce')
    p=await c.new_page(); p.set_default_timeout(15000)
    network,errors=[],[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    await p.add_init_script(PROBE)
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed': return await r.fulfill(body='<title>Downloads selection</title>',content_type='text/html')
            f=(a.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        else: network.append(u.hostname)
        await r.abort()
    await c.route('**/*',route)
    rows=p.get_by_test_id('download-list')
    bar=p.get_by_test_id('download-selection')
    hidden=p.get_by_test_id('download-hidden-picks')
    btn=lambda name,scope=p:scope.get_by_role('button',name=name,exact=True)
    pick=lambda name:rows.get_by_role('checkbox',name=re.compile('^'+re.escape(name)+' ·'))
    lookup=p.get_by_test_id('library-search')
    async def shot(name):
        await p.wait_for_timeout(270)
        await p.screenshot(path=a.out/f'{width}-{name}.png',animations='disabled')
        m=await p.evaluate(METRICS)
        print(width,name,m,flush=True)
        return m
    async def viewport(w,h):
        await p.set_viewport_size({'width':w,'height':h})
        await p.wait_for_timeout(240)
    async def search(v):
        await lookup.fill(v)
        await lookup.blur()
    try:
        await p.goto(HOST+'/seed',wait_until='domcontentloaded')
        wav=pcm();art=await p.evaluate(SEED,[10,wav])
        await p.evaluate(CASE,[art,width,wav])
        await p.evaluate("""() => {
          localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',
            version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}));
          const k='@holysic/preferences_v1';
          localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),offlinePill:false}));
        }""")
        await c.set_offline(True)
        await p.goto(HOST,wait_until='domcontentloaded')
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await btn('Đã tải').tap()
        await btn('Chọn bài tải').wait_for()
        for label in ('Đã cập nhật HolySic','Ngoại tuyến · nhạc trên máy vẫn phát'):
            await p.get_by_text(label,exact=False).filter(visible=True).first.wait_for(state='hidden')
        await btn('Cách xem').tap()
        await btn('Nhóm theo: Album').tap()
        await btn('Chọn bài tải').tap()
        edition=rows.get_by_role('checkbox',name=re.compile('^Cánh đồng · An Nhiên · 2024'))
        await edition.tap()
        await btn('Phát',bar).tap()
        await p.wait_for_function('window.music?.currentTime>.2&&!music.paused')
        await expect(bar).to_have_count(0)
        queue=await p.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)',KEY)
        print('ORDER',width,queue,flush=True)
        assert queue==(['itunes-r20-0','itunes-r20-1'] if a.before else ['itunes-r20-1','itunes-r20-0']),queue
        # Use the same third edition as MiniPlayer in both comparison frames,
        # regardless of the correction to the preceding bulk playback order.
        await p.evaluate('window.bulkAudio=music')
        await rows.get_by_role('button',name=re.compile('^Phát Cánh đồng · An Nhiên · 2012')).press('Enter')
        await p.wait_for_function('music!==bulkAudio&&music.currentTime>.2&&!music.paused')
        await p.evaluate('window.firstMusic=music;window.startPosition=music.currentTime')
        await p.wait_for_function('(k)=>JSON.parse(localStorage.getItem(k)).queue[0].id==="itunes-r20-2"',arg=KEY)
        await btn('Cách xem').tap()
        await btn('Nhóm theo: Thư mục').tap()
        await search('khong khop')
        await expect(rows.get_by_text('Không tìm thấy trong Đã tải',exact=True)).to_be_visible()
        await shot('empty')
        if not a.before:
            for control in ('Chọn bài tải','Cách xem','Trộn kết quả'):
                await expect(btn(control)).to_have_count(0)
            await expect(rows.get_by_text('Không tìm thấy trong Đã tải',exact=True)).to_be_in_viewport()
        await search('')
        await btn('Chọn bài tải').tap()
        await pick('Con đường ven biển').tap()
        await pick('Phố bên sông').press('Enter')
        await search('canh dong')
        await expect(hidden).to_contain_text('1 đã chọn')
        await shot('selected')
        await viewport(568,320)
        landscape=await shot('landscape')
        await bar.evaluate(SCALE)
        large=await shot('large')
        if a.before:
            assert landscape['room']<0 and not all(t[-1] for t in landscape['controls'])
            return
        for m in (landscape,large):
            assert m['room']>=44 and m['scrollWidth']<=m['list'][2]+1,m
            assert len(m['controls'])>=6,m
            for name,x,y,w,h,hit in m['controls']:
                assert min(w,h)>=44 and y+h<=m['dock']+1 and hit,(name,m)
        assert await p.evaluate('window.firstMusic===music&&!music.paused&&music.currentTime>startPosition')
        folder=btn('Vào thư mục',bar)
        rect=await folder.bounding_box()
        await p.touchscreen.tap(rect['x']+rect['width']/2,rect['y']+rect['height']/2)
        picker=p.get_by_test_id('download-picker-body')
        await expect(picker.get_by_role('heading',name='Xếp 1 bài vào thư mục')).to_be_visible()
        await p.keyboard.press('Escape')
        await expect(picker).to_have_count(0)
        await expect(folder).to_be_focused()
        if a.keyboard:
            # Walk from the restored folder opener using genuine Tab presses.
            # A browser-visible row can still sit behind the floating MiniPlayer.
            if width == 320:
                await rows.evaluate(SCALE)
                await p.wait_for_timeout(230)
            async def keyboard_hits():
                hit=await p.evaluate("""() => {
                    const e=document.activeElement,b=e.getBoundingClientRect(),x=b.left+b.width/2,y=b.top+b.height/2;
                    return [e.getAttribute('aria-label'),y,e.contains(document.elementFromPoint(x,y))];
                }""")
                print('Tab hit:',hit,flush=True)
                assert hit[2] and large['list'][1] <= hit[1] < large['dock'],hit
            current=pick('Con đường ven biển')
            for _ in range(12):
                await p.keyboard.press('Tab')
                if await current.evaluate('el=>document.activeElement===el'):break
            await expect(current).to_be_focused()
            await shot('focus-song')
            await keyboard_hits()
            clock=await p.evaluate('music.currentTime')
            for key,state in [('Space','false'),('Space','true'),('Enter','false'),('Enter','true')]:
                await p.keyboard.down(key)
                if key=='Space': await p.keyboard.down(key)  # held key repeat
                await p.keyboard.up(key)
                await p.wait_for_timeout(160)
                await expect(current).to_have_attribute('aria-checked',state)
                await expect(current).to_be_focused()
                await keyboard_hits()
                await expect(hidden).to_contain_text('1')
            assert await p.evaluate('(t)=>music===firstMusic&&!music.paused&&music.currentTime>t',clock)
            other=pick('Qua thềm cỏ')
            await p.keyboard.press('Tab')
            await expect(other).to_be_focused()
            await expect(other).to_have_attribute('aria-checked','false')
            await keyboard_hits()
            await p.keyboard.press('Shift+Tab')
            await expect(current).to_be_focused()
            await keyboard_hits()
        await viewport(width,568 if width==320 else 800)
        await bar.evaluate(SCALE)
        portrait=await shot('portrait-large')
        assert portrait['room']>=62 and all(t[-1] for t in portrait['controls']),portrait
        await expect(lookup).to_have_value('canh dong')
        current=pick('Con đường ven biển')
        await expect(current).to_have_attribute('aria-checked','true')
        if a.keyboard:
            await expect(current).to_be_focused()
        # Coordinate taps, never an automatic Playwright scroll into view.
        for expected in ('false','true'):
            box=await current.bounding_box()
            cx,cy=box['x']+box['width']/2,box['y']+box['height']/2
            # The action strip retracts after the last visible pick is cleared.
            bounds=await p.evaluate(METRICS) if a.keyboard and expected=='true' else portrait
            assert bounds['list'][1] <= cy < bounds['dock'],(box,bounds)
            assert await current.evaluate('(e,xy)=>e.contains(document.elementFromPoint(...xy))',[cx,cy])
            await p.touchscreen.tap(cx,cy)
            await expect(current).to_have_attribute('aria-checked',expected)
            print(f'ROW {width}: {cx:.1f},{cy:.1f} → {expected}',flush=True)
        await expect(pick('Phố bên sông')).to_have_count(0)
        await btn('Chọn mọi kết quả',bar).press('Enter')
        await expect(hidden).to_contain_text('1 đã chọn')
        await btn('Bỏ chọn kết quả',bar).press('Enter')
        await expect(btn('Xoá',bar)).to_have_count(0)
        await search('')
        await expect(pick('Phố bên sông')).to_have_attribute('aria-checked','true')
        await expect(pick('Con đường ven biển')).to_have_attribute('aria-checked','false')
        await btn('Xong',bar).tap()
        await expect(btn('Đã tải')).to_be_visible()
        await expect(btn('Nhạc trên máy')).to_be_visible()
        await expect(btn('Chọn bài tải')).to_be_visible()
        await shot('done')
        assert await p.evaluate('window.firstMusic===music&&!music.paused&&music.currentTime>startPosition')
        assert await p.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)',KEY)==['itunes-r20-2']
        assert not network and not errors,(network,errors)
        print(f'PASS {width}: exact 2024 disc order, no dead results, real 568x320 folder tap at 2x, hidden ID retained, same 2012 audio.',flush=True)
    except Exception:
        await shot('failure')
        raise
    finally:await c.close()
async def main(a):
    a.root=a.root.resolve();a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage',
           '--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths:await journey(b,a,width)
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('root',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
    p.add_argument('--keyboard',action='store_true',help='Tab through rows before the return to portrait')
    p.add_argument('--widths',nargs='+',type=int,default=[320,390])
    asyncio.run(main(p.parse_args()))
