"""Run on a web export with Playwright and a generated WAV, optionally --before for R74."""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from player_reviews71_smoke import player,label,shot,QUEUE,order,keep_sound,same_sound

async def run(b,a,width):
    ctx,p,errors=await player(b,a,width,True)
    p.set_default_timeout(9000)
    t=p.get_by_test_id
    async def grab(name):await shot(p,a,name+str(width))
    async def go(name):await label(p,name).click()
    async def tab(name):
        await t('app-bottom-dock').get_by_role('tab',name=name,exact=True).click()
        await p.wait_for_timeout(400)
    async def saved():return await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",QUEUE)
    async def geom(name,el):
        r=await el.bounding_box()
        print(width,name,[round(r[k],1) for k in ('x','y','width','height')],flush=True)
        return r
    try:
        await p.evaluate("window.fixtureOnline=false;dispatchEvent(new Event('offline'));song.playbackRate=.2;Math.random=()=>.33")
        await keep_sound(p)
        initial=await order(p)
        await go('Hàng chờ')
        await grab('queue')
        view=await geom('queue viewport',t('queue-tracks'))
        if not a.before:
            assert view['height']>=200
            await t('queue-summary').click()
            await t('queue-offline-recovery').wait_for()
            await grab('details')
            await t('queue-summary').click()
            await t('queue-offline-recovery').wait_for(state='hidden')
        await go('Hàng chờ')
        await go('Trộn bài')
        await go('Hàng chờ')
        await t('queue-tracks').wait_for()
        await p.wait_for_timeout(350)
        before=(await saved())['shuffleOrder']
        await t('queue-remove-4').click()
        await t('queue-row-undo').click()
        await p.wait_for_timeout(500)
        after=(await saved())['shuffleOrder']
        print('queue undo',width,'original rows',await order(p)==initial,'next local slot before/after',
              [next(i for i in seq[1:] if 4<=i<=9) for seq in [before,after]])
        assert await order(p)==initial
        if not a.before:assert before==after,(before,after)
        await grab('shuffle')
        await go('Thu nhỏ trình phát')
        await p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=True).first.wait_for(state='hidden')
        await grab('home')
        dock=await geom('dock',t('app-bottom-dock'))
        if not a.before:
            assert dock['height']<=120
            await go('Sắp phát')
            await grab('expanded')
            await go('Sắp phát')
        for name,section in [('search','Tìm kiếm'),('library','Thư viện'),('settings','HolySic')]:
            await tab(section)
            await grab(name)
            if name=='search':
                await t('music-search-input').fill('mua')
                await grab('results')
                if not a.before:
                    await expect(t('search-results')).to_contain_text('2012 · 1:51')
                    await t('music-search-input').fill('mua 2024 1:59')
                    await expect(t('search-device-download')).to_have_count(1)
                    await expect(t('search-device-download')).to_contain_text('2024 · 1:59')
                    await grab('filtered')
                await t('music-search-input').fill('')
                await t('music-search-input').blur()
            if name=='library':
                await geom('library header',t('library-chrome'))
                if not a.before:
                    await t('library-sections').click()
                    await grab('sections')
                    await t('library-sections-sheet').get_by_role('button',name='Lịch sử nghe',exact=True).click()
                    await t('library-day-replay').wait_for()
                    await t('library-sections').click()
                    await t('library-sections-sheet').get_by_role('button',name='Đã tải',exact=True).click()
                    await t('download-list').wait_for()
            if name=='settings':await geom('first setting',t('setting-row-player'))
        await same_sound(p)
        assert not errors,errors
        print('PASS',width)
    except Exception:
        print(errors,(await p.locator('body').inner_text())[-490:])
        await grab('error')
        raise
    finally:await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',default='/tmp/chromium')
    ap.add_argument('--before',action='store_true')
    a=ap.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        for w in [320,390]:await run(b,a,w)
        await b.close()
asyncio.run(main())
