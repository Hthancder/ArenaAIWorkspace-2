"""Real Expo Web app with local WAV and a delayed mocked catalogue. No external requests."""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from player_reviews71_smoke import player, label, shot, keep_sound, same_sound, order, HIT, SCALE

async def run(browser,a,w):
    ctx,p,errors=await player(browser,a,w,True)
    t=p.get_by_test_id
    p.set_default_timeout(9000)
    await label(p,'Thu nhỏ trình phát').tap()
    await label(p,'Thu nhỏ trình phát').wait_for(state='hidden')
    await p.wait_for_timeout(600)
    await keep_sound(p)
    try:
        await shot(p,a,f'home-{w}')
        mix=t('home-pick-mixit')
        if not a.before:
            card=await mix.evaluate(HIT)
            dock=await t('app-bottom-dock').bounding_box()
            print('Home card / dock top',w,card,dock['y'],flush=True)
            assert card[-1] and card[1]+card[3]<=dock['y']+1
            if w==390:
                first=await t('home-shelf-0').evaluate(HIT)
                assert first[-1] and first[1]+first[3]<=dock['y'],first
            # Deliver a catalogue reply only after the listener leaves for Library.
            pending,release,done=asyncio.Event(),asyncio.Event(),asyncio.Event()
            async def delay(route):
                pending.set()
                await release.wait()
                await route.fulfill(json={'results':[{'trackName':'Đến muộn','artistName':'Lam',
                    'trackId':9981,'collectionId':9982}]},headers={'Access-Control-Allow-Origin':'*'})
                done.set()
            await p.route('https://itunes.apple.com/search?*',delay)
            await mix.tap()
            await asyncio.wait_for(pending.wait(),5)
            await expect(mix).to_contain_text('Đang chuẩn bị')
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        search=t('library-search')
        await search.fill('mua tren hien')
        if not a.before:
            release.set()
            await asyncio.wait_for(done.wait(),6)
            await p.unroute('https://itunes.apple.com/search?*',delay)
        await shot(p,a,f'library-{w}')
        if not a.before:
            await expect(t('library-scroll')).to_contain_text('2012 · 1:51')
            await expect(t('library-scroll')).to_contain_text('2024 · 1:59')
            await search.fill('mua 2012 1:51')
            await expect(t('library-scroll').get_by_text('Mưa trên hiên',exact=True)).to_have_count(1)
            await expect(t('library-scroll')).to_contain_text('2012 · 1:51')
            await search.fill('mua 2024 1:59')
            await expect(t('library-scroll').get_by_text('Mưa trên hiên',exact=True)).to_have_count(1)
            await expect(t('library-scroll')).to_contain_text('2024 · 1:59')
        await search.fill('')
        await search.blur()
        await p.get_by_test_id('scene-library').get_by_role('button',name='Đã tải',exact=True).tap()
        await search.fill('mua tren hien')
        await search.blur()
        await shot(p,a,f'downloads-{w}')
        await search.fill('mua 2024 1:59')
        await search.blur()
        listing=t('download-list')
        if a.before:
            await search.fill('mua tren hien')
            await search.blur()
            await p.set_viewport_size({'width':568,'height':320})
            await p.wait_for_timeout(400)
            await listing.evaluate(SCALE)
            await shot(p,a,f'landscape-{w}')
            return
        await expect(listing.get_by_text('Mưa trên hiên',exact=True)).to_have_count(1)
        await expect(listing).to_contain_text('2024 · 1:59')
        await expect(listing).not_to_contain_text('2012')
        await same_sound(p)
        await label(p,'Chọn bài tải').press('Enter')
        row=listing.get_by_role('checkbox').filter(has_text='Mưa trên hiên')
        await row.press('Space')
        await expect(row).to_have_attribute('aria-checked','true')
        messages=[]
        async def cancel(dialog):
            messages.append(dialog.message)
            await dialog.dismiss()
        p.once('dialog',cancel)
        await t('download-selection').get_by_label('Xoá',exact=True).press('Enter')
        assert len(messages)==1 and '2024 · 1:59' in messages[0] and '2012' not in messages[0],messages
        await t('download-selection').get_by_label('Xong',exact=True).press('Enter')
        await expect(listing).to_contain_text('2024 · 1:59')
        await search.fill('mua tren hien')
        await search.blur()
        await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(400)
        await listing.evaluate(SCALE)
        await shot(p,a,f'landscape-{w}')
        dock=t('app-bottom-dock')
        top=(await dock.bounding_box())['y']
        title=await listing.get_by_text('Mưa trên hiên',exact=True).first.evaluate(HIT)
        assert top>235 and title[-1] and title[1]+title[3]<=top,(title,top)
        for tab in await dock.get_by_role('tab').all():
            x,y,width,height,hit=await tab.evaluate(HIT)
            assert hit and width>=44 and height>=44,(x,y,width,height,hit)
        print('Landscape first row title / dock top',w,title,top,flush=True)
        await p.set_viewport_size({'width':w,'height':568 if w==320 else 844})
        await p.get_by_role('tab',name='Trang chủ',exact=True).tap()
        # A second late response must not override a deliberate Next on the same tab.
        pending.clear();release.clear();done.clear()
        await p.route('https://itunes.apple.com/search?*',delay)
        await mix.press('Enter')
        await asyncio.wait_for(pending.wait(),6)
        await t('mini-player').get_by_label('Bài tiếp',exact=True).press('Enter')
        await p.wait_for_function('song!==audioAtStart&&!song.paused&&song.currentTime>.2')
        await keep_sound(p)
        release.set()
        await asyncio.wait_for(done.wait(),5)
        await expect(mix).not_to_contain_text('Đang chuẩn bị')
        await p.unroute('https://itunes.apple.com/search?*',delay)
        await same_sound(p)
        await p.evaluate("window.fixtureOnline=false;window.dispatchEvent(new Event('offline'))")
        await expect(mix).to_contain_text('7 bài')
        await p.wait_for_timeout(700)
        await same_sound(p)
        await shot(p,a,f'offline-{w}')
        requests=[]
        p.on('request',lambda r:requests.append(r.url) if 'itunes.apple.com/search?' in r.url else None)
        await mix.press('Enter')
        await p.wait_for_function('song!==audioAtStart&&!song.paused&&song.currentTime>.25')
        await p.wait_for_function("""()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.length===7""")
        ids=await order(p)
        assert ids[0]!='itunes-nav61-4' and sorted(ids)==['itunes-nav61-'+str(i) for i in range(3,10)],ids
        assert not requests,requests
        assert not errors,errors
        print('PASS late mix, identities, download filters, local shuffle, audio',w,ids,flush=True)
    except Exception:
        await shot(p,a,f'error-{w}')
        print('ERROR',errors,(await p.locator('body').inner_text())[-600:],flush=True)
        raise
    finally:
        await ctx.close()

async def main(a):
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        try:
            for w in a.widths:await run(b,a,w)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--widths',type=int,nargs='+',default=[390,320])
    asyncio.run(main(ap.parse_args()))
