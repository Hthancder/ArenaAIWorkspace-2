"""Real MiniPlayer, fixture recordings, no external calls.
python scripts/tests/mini_gesture50_smoke.py WEB --chromium PATH [--baseline]
"""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from queue_continuity45_smoke import player, TITLES

async def exercise(browser,a,kind):
    ctx,p,errors=await player(browser,a.web.resolve(),320)
    try:
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
        mini=p.get_by_test_id('mini-player')
        title=p.get_by_test_id('mini-title')
        await expect(title).to_have_text(TITLES[3])
        await p.wait_for_timeout(830)
        button=mini.get_by_label('Bài tiếp',exact=True)
        async def next_audio():
            await p.wait_for_function('song!==beforeGesture && !song.paused && song.currentTime>=0')
            await expect(title).to_have_text(TITLES[4])
        if kind=='hold':
            b=await button.bounding_box()
            await p.mouse.move(b['x']+b['width']/2,b['y']+b['height']/2)
            await p.evaluate('window.beforeGesture=song; song.currentTime=song.duration-1.45')
            await p.mouse.down()
            await next_audio()
            await p.evaluate('window.freshAt=performance.now();window.fresh=song')
            await p.wait_for_timeout(840)
            metrics=await p.evaluate("""()=>({
              position:song.currentTime, elapsed:(performance.now()-freshAt)/1000,
              same:song===fresh&&!song.paused,
            })""")
            await p.mouse.up()
            if a.baseline:
                assert metrics['same'] and metrics['position']>6,metrics
                print('BASE hold on A seeks into B',metrics,flush=True)
                return
            assert metrics['same'] and metrics['position']<metrics['elapsed']+1.0,metrics
            await expect(title).to_have_text(TITLES[4])
            await button.click()
            await expect(title).to_have_text(TITLES[5])
            print('PASS A hold stays with A; B begins normally; a fresh tap advances once',metrics,flush=True)
        elif kind=='up':
            b=await mini.bounding_box()
            x,y=b['x']+b['width']*.47,b['y']+b['height']/2
            await p.mouse.move(x,y)
            await p.mouse.down()
            await p.mouse.move(x,y-97,steps=10)
            await p.wait_for_function("""()=>{
              const n=document.querySelector('[data-testid="mini-player"]');
              return n && new DOMMatrix(getComputedStyle(n).transform).m42 < -24;
            }""")
            await p.evaluate('window.beforeGesture=song; song.currentTime=song.duration-.10')
            await next_audio()
            await p.mouse.up()
            await expect(p.get_by_label('Thu nhỏ trình phát',exact=True).last).to_be_visible()
            await expect(p.get_by_text(TITLES[4],exact=True).last).to_be_visible()
            print('PASS swipe up still opens the player across an ordinary track change',flush=True)
        else:
            async def drag():
                b=await mini.bounding_box()
                x=b['x']+b['width']*.64
                y=b['y']+b['height']/2
                await p.mouse.move(x,y)
                await p.mouse.down()
                await p.mouse.move(x-114,y,steps=12)
            await drag()
            # Real PanResponder receives and shows the old drag on A.
            await p.wait_for_function("""()=>{
              const n=document.querySelector('[data-testid="mini-player"]');
              return n && Math.abs(new DOMMatrix(getComputedStyle(n).transform).m41)>35
            }""")
            await p.evaluate('window.beforeGesture=song; song.currentTime=song.duration-.10')
            await next_audio()
            await p.mouse.up()
            if a.baseline:
                await expect(title).to_have_text(TITLES[5])
                print('BASE swipe begun on A skips to C after natural B',flush=True)
                return
            await p.evaluate('window.fresh=song')
            await p.wait_for_timeout(490)
            await expect(title).to_have_text(TITLES[4])
            assert await p.evaluate('song===fresh && !song.paused')
            await drag()
            await p.mouse.up()
            await expect(title).to_have_text(TITLES[5])
            print('PASS stale A swipe does not advance B; a fresh swipe advances once',flush=True)
        assert not errors,errors
    finally:
        await ctx.close()

async def main(a):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for kind in a.cases: await exercise(b,a,kind)
        await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path);p.add_argument('--chromium',required=True)
    p.add_argument('--baseline',action='store_true')
    p.add_argument('--cases',nargs='+',choices=['hold','swipe','up'],default=['hold','swipe','up'])
    asyncio.run(main(p.parse_args()))
