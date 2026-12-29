"""Play a local MP3 with its LRC through the app. Exported web bundle only; no network.
python scripts/tests/lyrics_reading37_smoke.py WEB_EXPORT OUT --chromium /path/to/chromium
"""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from liquid_smoke import open_player
from lyrics_find_smoke import LINES
from player_compact_lyrics_smoke import SCALE

VERSE = LINES + ['Một ngày rất xa', 'Chạm nhẹ đầu ngón tay', 'Nghe mùa đang lên',
                 'Trời còn mưa mãi', 'Gió chưa vào nhà', 'Tựa vai vào đêm',
                 'Những con đường sáng lên', 'Chờ em qua phố', 'Thành phố vừa lên đèn',
                 'Chuyến tàu cuối cùng']

def lyrics(plain=False):
    return '\n'.join(('' if plain else f'[{i//12:02}:{i%12*5:02}.00]') + line
                     for i, line in enumerate(VERSE))

async def exercise(browser, root, out, width, style, mode):
    plain = mode == 'plain'
    prefs = dict(playerStyle=style, miniPlayerStyle='card' if width > 320 else 'capsule')
    if not plain and mode != 'hidden':
        prefs['miniPlayerAction'] = 'lyrics'
    if mode == 'hidden':
        prefs.update(showMiniLyricsTicker=False,playerMinimal=True)
    p, errors = await open_player(browser,root,out,width,'day' if width > 320 else 'reduce',
        sidecar=lyrics(plain), preferences=prefs, has_touch=True)
    p.set_default_timeout(6500)
    tid = p.get_by_test_id
    label = lambda s: p.get_by_label(s,exact=True).last
    mini, ticker = tid('mini-player'), tid('mini-lyrics')
    dock, toggle, page = tid('lyrics-reader-dock'), tid('lyrics-reader-toggle'), tid('lyrics-page')
    live = tid('lyrics-follow')
    tag = f'{mode}-{width}'
    async def shot(name):
        await p.wait_for_timeout(470)
        await p.screenshot(path=out/f'{tag}-{name}.png')
    async def room():
        return await page.evaluate('el=>el.clientHeight')
    async def visible(*controls):
        for c in controls:
            await expect(c).to_be_in_viewport()
            assert await c.evaluate("""e=>{const r=e.getBoundingClientRect();
              return r.left>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1
                && r.top>=-1 && e.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2))}"""),str(c)
    async def playing():
        assert not errors, errors
        assert await p.evaluate('music===originalMusic && starts===startCount && !music.paused && music.currentTime > 0')
    try:
        await label('Thu nhỏ trình phát').tap()
        await mini.wait_for()
        await shot('mini')
        if not plain and mode != 'hidden':
            await ticker.tap()
            await dock.wait_for()
            await visible(toggle, tid('lyrics-find-open'), label('Thu nhỏ trình phát'))
            await shot('read')
            await playing()
            await toggle.tap()
        else:
            await expect(ticker).to_have_count(0)
            await mini.tap()
            if style != 'TYPOGRAPHY':
                await label('Lời nhạc').tap()
        await page.wait_for()
        await expect(dock).to_have_count(0)
        await shot('controls')
        short = await room()
        await visible(toggle, tid('lyrics-find-open'))
        if mode == 'timed':
            # A real wheel just as the view expands must win over resize
            # suppression. Rotation alone, below, must not latch it.
            await page.hover()
            await toggle.focus()
            await p.evaluate("""()=>{
                window.entered=performance.now();
                window.addEventListener('wheel',()=>window.wheeled=performance.now(),{once:true,passive:true});
            }""")
            await p.keyboard.press('Enter')
            await dock.wait_for()
            await p.mouse.wheel(0,355)
            await live.wait_for()
            print(tag, 'first wheel ms', await p.evaluate('Math.round(window.wheeled-window.entered)'), flush=True)
            assert await page.evaluate('el=>el.scrollTop>250')
            await live.tap()
            await expect(live).to_have_count(0)
        else:
            await toggle.tap()
            await dock.wait_for()
        await shot('full')
        full = await room()
        print(tag, 'height', short, full, flush=True)
        assert full >= short + 95, (short,full)
        await visible(toggle, tid('lyrics-find-open'), dock.get_by_label('Tạm dừng'), dock.get_by_label('Bài tiếp'))
        await playing()
        if mode == 'large':
            assert await p.evaluate(SCALE,2)>30
            await shot('2x')
            await visible(toggle, tid('lyrics-find-open'), dock.get_by_label('Tạm dừng'), dock.get_by_label('Bài tiếp'))
            await label('Công cụ lời: đồng bộ, hiệu ứng, căn lề').tap()
            await shot('2x-tools')
            await visible(label('Chỉnh lệch lời'), tid('lyrics-style-open'),label('Thu gọn công cụ lời'))
            await label('Thu gọn công cụ lời').tap()
            await visible(toggle)
        elif mode == 'timed':
            await page.hover()
            await p.mouse.wheel(0,480)
            await live.wait_for()
            await expect(dock.get_by_test_id('lyrics-follow')).to_be_visible()
            await shot('detached')
            assert (await page.bounding_box())['y'] + (await room()) <= (await live.bounding_box())['y']
            y = await page.evaluate('e=>e.scrollTop')
            assert y > 350
            t = await p.evaluate('music.currentTime')
            await p.wait_for_timeout(5300)
            await expect(live).to_be_visible()
            assert abs((await page.evaluate('e=>e.scrollTop')) - y) < 5
            assert await p.evaluate('music.currentTime') > t + 4
            await live.tap()
            await shot('follow')
            await expect(live).to_have_count(0)
            assert (await page.evaluate('e=>e.scrollTop')) < y - 100
            await tid('lyrics-find-open').tap()
            await tid('lyrics-find-input').fill('tua vai')
            await tid('lyrics-hit-16').tap()
            await p.wait_for_function('music.currentTime>=79 && music.currentTime<85')
            await shot('late')
            await expect(page.get_by_label(VERSE[16],exact=True)).to_be_in_viewport()
            await playing()
            await p.set_viewport_size({'width':844 if width==390 else 568, 'height':width})
            await shot('wide')
            await visible(toggle, tid('lyrics-find-open'), dock.get_by_label('Tạm dừng'), dock.get_by_label('Bài tiếp'))
            await expect(page.get_by_label(VERSE[16],exact=True)).to_be_in_viewport()
            await p.set_viewport_size({'width':width, 'height':844 if width==390 else 568})
            await p.wait_for_timeout(450)
            await expect(live).to_have_count(0)
            await playing()
            await dock.get_by_label('Tạm dừng').tap()
            await p.wait_for_function('music.paused')
            await dock.get_by_label('Phát',exact=True).tap()
            await p.wait_for_function('!music.paused')
        elif plain:
            await tid('lyrics-find-open').tap()
            await tid('lyrics-find-input').fill('tua vai')
            t = await p.evaluate('music.currentTime')
            await tid('lyrics-hit-16').tap()
            await expect(tid('lyrics-reading-line')).to_have_text(VERSE[16])
            await shot('plain-hit')
            assert await p.evaluate('music.currentTime') < t+4
            await expect(live).to_have_count(0)
        await dock.get_by_label('Về trình phát:',exact=False).tap()
        await expect(dock).to_have_count(0)
        await label('Thu nhỏ trình phát').tap()
        await mini.wait_for()
        await p.wait_for_timeout(500)
        await mini.tap()
        await label('Thu nhỏ trình phát').wait_for()
        await expect(dock).to_have_count(0)
        assert not errors, errors
        print('PASS', tag, flush=True)
    except Exception:
        await p.screenshot(path=out/f'{tag}-failed.png')
        print('ERROR',tag,errors,await p.evaluate('[music.currentTime, starts, music.paused]'))
        raise
    finally:
        await p.close()

async def main(args):
    args.out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,
            args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        failures = []
        for case in [(390,'FLAGSHIP','timed'), (320,'LIQUID','timed'), (320,'LIQUID','large'),
                     (390,'TYPOGRAPHY','plain'), (320,'FLAGSHIP','hidden')]:
            if args.only and f'{case[2]}-{case[0]}' not in args.only: continue
            try:
                await exercise(b,args.root.resolve(),args.out,*case)
            except Exception as err:
                failures.append(case)
                print('Issue',case,repr(err)[:600],flush=True)
        await b.close()
        assert not failures, failures

if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('root',type=Path)
    a.add_argument('out',type=Path)
    a.add_argument('--chromium',required=True)
    a.add_argument('--only',nargs='*')
    asyncio.run(main(a.parse_args()))
