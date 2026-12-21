"""R73/R74 on the same 21-row queue. Seven downloaded WAVs, no live network."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from player_reviews71_smoke import player,label,shot,QUEUE,keep_sound,same_sound,order

async def run(b,a,width):
    ctx,p,errors=await player(b,a,width,True)
    t=p.get_by_test_id
    async def capture(name):await shot(p,a,name+str(width))
    async def go(name):await label(p,name).click()
    async def session():return await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",QUEUE)
    async def step(name):
        start=await p.evaluate('starts')
        await go(name)
        await p.wait_for_function("s=>starts>s&&!song.paused&&song.currentTime>.05",arg=start)
        await p.wait_for_timeout(300)
        return (await session())['index']
    try:
        p.set_default_timeout(11000)
        await p.evaluate("window.fixtureOnline=false;dispatchEvent(new Event('offline'));song.playbackRate=.25")
        original=await order(p)
        await keep_sound(p)
        await capture('player')
        if not a.before and width==390:await t('player-next-preview').click()
        else:await go('Hàng chờ')
        await capture('queue')
        await go('Hàng chờ')
        await p.evaluate("Math.random=()=>.33")
        await go('Trộn bài')
        await p.wait_for_timeout(380)
        await go('Thu nhỏ trình phát')
        await p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=True).first.wait_for(state='hidden')
        await capture('home')
        if not a.before:
            await t('home-upcoming').wait_for()
            await expect(t('home-upcoming').locator('[data-testid^=home-next-]')).to_have_count(0)
            await go('Sắp phát')
            await expect(t('home-upcoming').locator('[data-testid^=home-next-]')).to_have_count(3)
            await go('Sắp phát')
            await expect(t('home-upcoming').locator('[data-testid^=home-next-]')).to_have_count(0)
            await go('Sắp phát')
            await t('home-open-queue').click()
            await t('queue-tracks').wait_for()
            await go('Thu nhỏ trình phát')
        for name,tab in [('search','Tìm kiếm'),('library','Thư viện'),('settings','HolySic')]:
            await p.get_by_role('tab',name=tab,exact=True).click()
            await p.wait_for_timeout(350)
            await capture(name)
            if not a.before:
                await t('mini-queue').click()
                await t('queue-tracks').wait_for()
                await go('Thu nhỏ trình phát')
        if a.before:
            await t('mini-player-open').click()
            await go('Hàng chờ')
        else:await t('mini-queue').click()
        await capture('shuffle')
        if not a.before:
            await t('queue-jump-next').click()
            await t('queue-play-order').wait_for()
            await capture('order')
            visible=await t('queue-play-order').locator('[data-testid^=play-order-]').evaluate_all(
                "rows=>rows.map(el=>Number(el.dataset.testid.slice('play-order-'.length)))")
            assert sorted(visible)==list(range(4,10)),visible
            await go('Về hàng chờ')
            await t('queue-tracks').wait_for()
        await go('Hàng chờ')
        await same_sound(p)
        if a.before:
            await p.evaluate('Math.random=()=>.95')
            actual=[3]+[await step('Bài tiếp') for _ in range(5)]
            print('R73',width,actual)
            assert actual==[3,9,8,9,8,9]
            return
        await p.evaluate('Math.random=()=>.95')
        actual=[3,await step('Bài tiếp'),await step('Bài tiếp')]
        assert actual[1:]==visible[:2],(actual,visible)
        assert await step('Bài trước')==actual[1]
        assert await step('Bài tiếp')==actual[2]
        saved=(await session())['shuffleOrder']
        print('Before reload',width,actual,visible,saved)
        await p.reload(wait_until='domcontentloaded')
        await t('mini-player-open').wait_for()
        await p.evaluate("window.fixtureOnline=false;dispatchEvent(new Event('offline'))")
        await p.wait_for_timeout(600)
        await t('mini-player-open').click()
        await go('Phát')
        await p.wait_for_function('window.song&&!song.paused&&song.currentTime>0')
        assert (await session())['shuffleOrder']==saved
        assert await step('Bài trước')==actual[1]
        assert await step('Bài tiếp')==actual[2]
        actual.extend([await step('Bài tiếp') for _ in range(4)])
        assert actual==[3]+visible and await order(p)==original,actual
        before=await p.evaluate('starts')
        await go('Bài tiếp')
        await p.wait_for_timeout(350)
        assert await p.evaluate('!song.paused&&starts==='+str(before))
        await p.evaluate('song.currentTime=song.duration-.35')
        await p.wait_for_function('song.ended||song.paused')
        await p.wait_for_timeout(650)
        assert await p.evaluate('song.paused&&starts==='+str(before))
        print('PASS ordered playback, previous, reload, natural stop, unchanged queue, tab switches',width,actual)
        await go('Trộn bài')
        await go('Trộn bài')
        await go('Thu nhỏ trình phát')
        await p.get_by_role('tab',name='Trang chủ',exact=True).click()
        if not await t('home-upcoming').locator('[data-testid^=home-next-]').count():
            await go('Sắp phát')
        row=t('home-upcoming').locator('[data-testid^=home-next-]').nth(1)
        target=int((await row.get_attribute('data-testid')).split('-')[-1])
        await row.click()
        await p.wait_for_function("([k,i])=>JSON.parse(localStorage.getItem(k)).index===i&&!song.paused",arg=[QUEUE,target])
        assert await order(p)==original
        assert not errors,errors
        print('PASS Home jumps to exact row',target)
    except Exception:
        print('ERROR',errors,(await p.locator('body').inner_text())[-620:])
        await capture('error')
        raise
    finally:await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    args=ap.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        for width in [390,320]:await run(browser,args,width)
        await browser.close()
asyncio.run(main())
