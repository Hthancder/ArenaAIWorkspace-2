"""Same 21-track playlist and real WAV, with OS preference separate from the app."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

class NormalOS:
    def __init__(self,browser,os):self.browser=browser;self.os=os
    async def new_context(self,**kw):
        kw['reduced_motion']=self.os
        return await self.browser.new_context(**kw)

async def play(b,a,fx,os):
    f.SEED=BASE.replace("  put('preferences',prefs);",f"""
      prefs.motionFx={fx!r};
      put('preferences',prefs);
      put('app_meta',{{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}});
      put('playlists',[{{id:'folio85-motion',name:'Cánh cửa sổ',tracks:queue,trackIds:queue.map(t=>t.id),createdAt:1,updatedAt:1}}]);
    """)
    c,p,errors=await f.player(NormalOS(b,os),a.web.resolve(),390,timeout=20000)
    label=lambda x:p.get_by_label(x,exact=True).filter(visible=True).last
    try:
        await p.wait_for_function('song.currentTime>.5&&!song.paused')
        await p.evaluate('window.original85=song;window.originalStarts=starts')
        await label('Thu nhỏ trình phát').tap()
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await p.get_by_label('Cánh cửa sổ, 21 bài',exact=True).tap()
        scroller=p.get_by_test_id('collection-scroll')
        art=label('Đổi ảnh bìa')
        await expect(art).to_be_visible();await p.wait_for_timeout(425)
        start=await art.bounding_box()
        print('scroll geometry',await scroller.evaluate(
            'e=>[e.scrollHeight,e.clientHeight,e.getBoundingClientRect().y,getComputedStyle(e).overflowY]'),flush=True)
        await p.mouse.move(240,470);await p.mouse.wheel(0,148)
        await p.wait_for_function("document.querySelector('[data-testid=collection-scroll]').scrollTop>=50",timeout=4500)
        await p.wait_for_timeout(370)
        end=await art.bounding_box()
        print(fx,os,'cover-width',round(start['width'],2),'→',round(end['width'],2),flush=True)
        if not a.before:
            assert abs(end['width']-start['width'])<.5 if fx=='off' or os=='reduce' else start['width']-end['width']>4
            await label('Quay lại').tap()
            assert await p.evaluate('song===original85&&!song.paused&&starts===originalStarts')
            assert not errors,errors
    finally:await c.close()

BASE=f.SEED
async def main(a):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        for fx,os in [('off','no-preference'),('medium','no-preference'),('medium','reduce')]:
            await play(b,a,fx,os)
        await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('--chromium',required=True)
p.add_argument('--before',action='store_true');asyncio.run(main(p.parse_args()))
