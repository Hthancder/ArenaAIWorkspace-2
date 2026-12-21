"""R36 Up Next continuity. Synthetic PCM/covers only. WEB --chromium PATH [--before] [--proof DIR]."""
import argparse
import asyncio
import base64
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST, COVER, SEED, SCALE, pcm

TITLES = ['Đường về nhà', 'Nắng cuối ngày', 'Con đường ven biển', 'Mưa qua phố',
          'Hẹn tháng tư', 'Lên đồi ngắm gió', 'Mưa qua phố', 'Khoảng trời riêng',
          'Sáng tháng năm', 'Chiều bên hồ', 'Nắng và em', 'Buổi chiều mùa hạ']


async def case(browser, root, width, proof, before=False, film=None):
    ctx = await browser.new_context(viewport={'width': width, 'height': 568 if width == 320 else 844},
                                    has_touch=True, service_workers='block', locale='vi-VN')
    await ctx.add_init_script("""window.starts=0; const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement && this.src.startsWith('blob:')) {window.song=this;starts++;}
        return play.apply(this,arguments);
      };""")
    page = await ctx.new_page()
    page.set_default_timeout(9500)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == urlsplit(HOST).hostname:
            if u.path == '/seed':
                return await r.fulfill(content_type='text/html', body='<title>seed</title>')
            f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname == COVER:
            return await r.fulfill(body=art[int(Path(u.path).stem) % 5], content_type='image/png',
                                   headers={'Access-Control-Allow-Origin': '*'})
        await r.abort()
    await ctx.route('**/*', route)
    tid = page.get_by_test_id
    label = lambda s: page.get_by_label(s, exact=True).last

    async def shot(name):
        await page.wait_for_timeout(880 if film else 380)
        if proof:
            proof.mkdir(parents=True, exist_ok=True)
            await page.screenshot(path=proof / f'{name}-{width}.png')
    try:
        await page.goto(HOST + '/seed')
        art = [base64.b64decode(s) for s in await page.evaluate(SEED, [len(TITLES), pcm()])]
        await page.evaluate("""names=>{
          const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
          const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
          const queue=Object.values(files).map((d,i)=>Object.assign(d.track,{title:names[i],
            album:i===3?'Studio':i===6?'Mộc':'Mùa hạ',artist:['Trúc','Lam','Mộc','Hạ Anh','Mi'][i%5]}));
          queue[6].artist=queue[3].artist;
          put('preferences',{onboarded:true,themeMode:'dark',language:'vi',minimalHintSeen:true,
            launchAnimation:'off',autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true});
          put('downloads',files);put('playback_session',{queue,index:1,positionSec:0,shuffle:false,repeat:'OFF'});
        }""", TITLES)
        await page.goto(HOST)
        await tid('mini-player').tap()
        await label('Phát').tap()
        await page.wait_for_function('window.song && !song.paused && song.currentTime>.20')
        await page.wait_for_timeout(1200)
        await label('Hàng chờ').tap()
        begin = tid('queue-select-upcoming')
        await begin.wait_for()
        await page.wait_for_timeout(3600)
        if film:
            await film.start(page, ctx)
        await shot('queue')
        await begin.tap()
        await shot('select')
        if before:
            return
        field = tid('queue-selection-search')
        review = tid('queue-selection-review')
        apply = tid('queue-selection-apply')
        undo = tid('queue-selection-undo')
        pick = lambda slot: tid('queue-pick-' + str(slot))
        async def search_for(query):
            if film:
                await field.fill('')
                await field.press_sequentially(query, delay=80)
                await page.wait_for_timeout(480)
            else:
                await field.fill(query)

        async def expect_order(order):
            await page.wait_for_function("""a=>[...document.querySelectorAll('[data-testid^="queue-pick-"]')]
              .map(x=>+x.dataset.testid.slice(11)).join(',')===a.join(',')""", arg=order)
        async def expect_positions(order):
            for position, slot in enumerate(order, 1):
                # Current track cannot be removed. Check the current row and
                # its slot explicitly rather than waiting on a nonexistent X.
                if slot==1:
                    assert position==2
                    await expect(tid('queue-row-1')).to_contain_text(TITLES[slot])
                    await expect(tid('queue-remove-1')).to_have_count(0)
                    continue
                await label(f'Xoá {TITLES[slot]} khỏi hàng chờ, vị trí {position}').wait_for()
        async def playing():
            await page.wait_for_function('a=>window.song===original && starts===a.n && !song.paused && song.currentTime>a.t', arg=start)
        start = await page.evaluate('()=>{window.original=song;return {n:starts,t:song.currentTime}}')
        await expect(apply).to_be_disabled()
        await search_for('mua qua pho')
        await expect_order([3, 6])
        await expect(pick(6)).to_contain_text('Mộc')
        await pick(6).tap()
        await shot('match')
        await search_for('doi ngam')
        await pick(5).tap()
        if film:
            await page.wait_for_timeout(600)
        await search_for('hen')
        await pick(4).tap()
        await expect(tid('queue-selection-duration')).to_contain_text('2:15')
        await shot('selected')
        await review.tap()
        await expect_order([4, 5, 6])
        await shot('review')
        await tid('queue-order-picked').tap()
        await expect_order([6, 5, 4])
        await shot('picked')
        await tid('queue-up-4').tap()
        await expect_order([6, 4, 5])
        await shot('arrange')
        if not film:
            await tid('queue-order-queue').tap()
            await expect_order([4, 5, 6])
            await tid('queue-order-custom').tap()
            await expect_order([6, 4, 5])
            await pick(4).press('ArrowUp')
            await expect_order([4, 6, 5])
            await pick(4).press('ArrowDown')
            await expect_order([6, 4, 5])
            await review.tap()
            await expect(field).to_have_value('hen')
            await field.fill('khongco')
            await expect(page.get_by_text('Không có bài phù hợp phía sau.', exact=True)).to_be_visible()
            await review.tap()
            await expect_order([6, 4, 5])
            await page.set_viewport_size({'width':920, 'height':480})
            await expect(tid('queue-order-custom')).to_have_attribute('aria-checked', 'true')
            await expect_order([6, 4, 5])
            await page.set_viewport_size({'width':width, 'height':568 if width == 320 else 844})
            await expect_order([6, 4, 5])
        await apply.tap()
        await expect_positions([0, 1, 6, 4, 5, 2, 3])
        await expect(undo).to_be_visible()
        await shot('committed')
        await playing()
        await undo.tap()
        await expect_positions(range(7))
        await expect(undo).to_have_count(0)
        await shot('restored')
        await playing()
        if film:
            return
        await tid('queue-tracks').evaluate('e=>e.scrollTop=e.scrollHeight')
        await tid('queue-return-now').tap()
        await expect(tid('queue-tracks').get_by_text(TITLES[1],exact=True)).to_be_in_viewport(ratio=.95)
        await expect(tid('queue-return-now')).to_have_count(0)
        await label('Tìm trong hàng chờ').tap()
        search = label('Tìm bài trong hàng chờ')
        await search.fill('mua qua')
        await label('Kết quả tiếp theo').tap()
        await expect(tid('queue-match-details')).to_contain_text('7. Mưa qua phố')
        await tid('queue-find-select').tap()
        await expect(field).to_have_value('mua qua')
        group = tid('queue-selection-matches')
        await group.tap()
        await expect(tid('queue-selection-duration')).to_contain_text('1:30')
        await expect(pick(3)).to_have_attribute('aria-checked', 'true')
        await expect(pick(6)).to_have_attribute('aria-checked', 'true')
        await shot('artist')
        await group.tap()
        await expect(apply).to_be_disabled()
        await page.get_by_text('Huỷ', exact=True).tap()
        await expect(search).to_have_value('mua qua')
        await expect(tid('queue-match-details')).to_contain_text('7. Mưa qua phố')
        await tid('queue-find-select').tap()
        await group.tap()
        await apply.tap()
        await expect_positions([0, 1, 3, 6, 2, 4])
        await undo.tap()
        await expect_positions(range(7))
        await playing()
        await begin.tap()
        await pick(2).tap()
        await pick(3).tap()
        await pick(4).tap()
        await review.tap()
        await tid('queue-down-2').tap()
        await expect_order([3, 2, 4])
        pane = tid('queue-selection-pane')
        await pane.evaluate(SCALE)
        await shot('large')
        assert await pane.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        await page.get_by_text('Huỷ', exact=True).tap()
        await expect_positions(range(7))
        await playing()
        await begin.tap()
        await field.fill('ha anh')
        await pick(6).tap()
        await apply.tap()
        await undo.wait_for()
        await label('Trộn bài').tap()
        await expect(undo).to_have_count(0)
        await label('Trộn bài').tap()
        await expect(undo).to_have_count(0)
        await expect_positions([0, 1, 6, 2, 3])
        await playing()
        # The red swipe animates for 200 ms. A second edit can shift its row
        # before the callback runs. Never remove the neighbour at that index.
        async def swipe(title):
            row = tid('queue-tracks').get_by_text(title, exact=True)
            await row.scroll_into_view_if_needed()
            box = await row.bounding_box()
            y = box['y'] + box['height'] / 2
            session = await ctx.new_cdp_session(page)
            for x in [width - 108, width - 128, width - 157, width - 195, 82, 30, 2]:
                await session.send('Input.dispatchTouchEvent', {
                    'type': 'touchStart' if x == width - 108 else 'touchMove',
                    'touchPoints':[{'x':x, 'y':y}], 'modifiers':0})
            await session.send('Input.dispatchTouchEvent', {'type':'touchEnd', 'touchPoints':[]})
        if width == 390:
            await swipe(TITLES[4])
            await label('Xoá ' + TITLES[2] + ' khỏi hàng chờ, vị trí 4').evaluate('e=>e.click()')
            await page.wait_for_timeout(600)
            # Direct edit wins. Nothing in the new queue can stand in for the
            # callback's target at slot 4, even if title and source matched.
            await expect_positions([0, 1, 6, 3, 4, 5, 7])
            await swipe(TITLES[7])
            await page.wait_for_timeout(600)
            await expect_positions([0, 1, 6, 3, 4, 5, 8])
            await playing()
        assert not errors, errors
    except Exception:
        await shot('error')
        print(await page.locator('body').inner_text(), errors)
        raise
    finally:
        if film:
            await film.finish()
        await ctx.close()


async def main(args):
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=str(Path(args.chromium).resolve()),
                                     args=['--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'])
        for width in (390, 320):
            await case(b, args.export.resolve(), width, args.proof, args.before)
            print(f'PASS {width} px')
        await b.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium', required=True)
    parser.add_argument('--before', action='store_true')
    parser.add_argument('--proof', type=Path)
    asyncio.run(main(parser.parse_args()))
