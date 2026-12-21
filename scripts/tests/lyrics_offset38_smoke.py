"""Real player, two local recordings, synthetic timed lyrics. No network.
python scripts/tests/lyrics_offset38_smoke.py WEB_EXPORT OUT --chromium /path/to/chromium
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from lyrics_editor_integrity_smoke import HOST, wav
from player_compact_lyrics_smoke import SCALE

ART = 'Ngân Hà'
TITLES = ['Giữa hai mùa', 'Giữa hai mùa (Live)']
SIDE = """[00:00.00]Mây qua phố
[00:02.00]Có nắng trên vai
[00:04.00]Tên em trên cát
[00:06.00]{agent:v1}Có nắng trên vai
[00:06.00]{agent:v2}Gió lên mau
[00:08.00]Mùa hạ đến
[00:10.00]Từng vệt nắng ngoài khơi xa
[00:12.00]Có nắng trên vai
[00:16.00]Một bình minh khác
[00:22.00]Gió lên mau
[01:58.00]Mây qua phố"""
PREF = '@holysic/preferences_v1'


async def exercise(browser, root, out, width):
    small = width == 320
    height = 568 if small else 844
    p = await browser.new_page(viewport=dict(width=width, height=height), has_touch=True,
            reduced_motion='reduce' if small else 'no-preference', service_workers='block')
    p.set_default_timeout(9000)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    prefs = dict(playerStyle='FLAGSHIP', launchAnimation='off', language='vi', minimalHintSeen=True,
                 lyricsTapLead=0.1, autoPlaySimilar=False, musicVideo=False)
    await p.add_init_script(f"localStorage.setItem('{PREF}',{json.dumps(json.dumps(prefs))});" + """
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
          if(this.src.startsWith('blob:'))window.music=this;
          return play.apply(this,arguments);
        };
    """)

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == urlsplit(HOST).hostname:
            f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()

    tid = p.get_by_test_id
    label = lambda s: p.get_by_label(s, exact=True).last
    anchor = tid('lyrics-offset-anchor')
    field = label('Nhập số giây lệch')
    offsets = "()=>JSON.parse(localStorage.getItem('@holysic/preferences_v1')).lyricsOffsets"

    async def capture(tag):
        await p.screenshot(path=out/f'{width}-{tag}.png')

    async def open_panel():
        if not await label('Chỉnh lệch lời').is_visible():
            await label('Công cụ lời: đồng bộ, hiệu ứng, căn lề').tap()
        await label('Chỉnh lệch lời').tap()
        await expect(anchor).to_be_in_viewport()

    async def pinned():
        await expect(anchor).to_contain_text('4 / 11')
        await expect(anchor).to_contain_text('Có nắng trên vai')
        await expect(anchor).to_contain_text('00:06')

    async def visible(c):
        await expect(c).to_be_in_viewport()
        assert await c.evaluate("""e=>{const r=e.getBoundingClientRect();
          return r.left>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 && r.top>=-1 &&
          e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"""), str(c)

    try:
        await p.route('**/*', route)
        await p.goto(HOST)
        await p.get_by_text('Bỏ qua', exact=True).click()
        await p.get_by_role('tab', name='Thư viện', exact=True).click()
        await label('Nhạc trên máy').click()
        async with p.expect_file_chooser() as c:
            await p.get_by_text('Chọn tệp…', exact=True).click()
        files = []
        for title in TITLES:
            stem = ART + ' - ' + title
            files.extend([dict(name=stem+'.wav', mimeType='audio/wav', buffer=wav()),
                          dict(name=stem+'.lrc', mimeType='text/plain', buffer=SIDE.encode())])
        await (await c.value).set_files(files)
        await label('Quay lại').click()
        await p.get_by_role('tab', name='Tìm kiếm', exact=True).click()
        await tid('music-search-input').fill(ART)
        row = tid('search-device-import')
        await row.nth(1).wait_for()
        first, second = TITLES if await row.first.get_by_text(TITLES[0], exact=True).count() else TITLES[::-1]
        key = 'lf:' + ART + ' - ' + first + '.wav'
        await row.first.get_by_text(first, exact=True).click()
        await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
        if not await label('Thu nhỏ trình phát').is_visible():
            await tid('mini-player').click()
        await label('Lời nhạc').tap()
        await label('Đổi hoặc sửa lời bài hát').wait_for()
        await p.wait_for_timeout(900)
        await p.evaluate('music.currentTime=4.9')
        await open_panel()
        await pinned()
        await p.evaluate("""window.seeks=0;music.addEventListener('seeking',()=>seeks++);""")
        await capture('landed')
        await p.wait_for_function('music.currentTime>10')
        await pinned()
        await capture('held')
        await label('Câu sau').tap()
        await expect(anchor).to_contain_text('5 / 11')
        await expect(anchor).to_contain_text('Gió lên mau')
        await expect(anchor).to_contain_text('00:06')
        await anchor.press('ArrowLeft')
        await pinned()
        assert not await p.evaluate(offsets)
        assert await p.evaluate('seeks===0 && !music.paused')

        await field.fill('1.25')
        for w, h in [(height, width), (width, height)]:
            await p.set_viewport_size(dict(width=w, height=h))
            await p.wait_for_timeout(450)
            await pinned()
            await visible(anchor)
            await visible(label('Đóng chỉnh lệch'))
            await expect(field).to_have_value('1.25')
            assert not await p.evaluate(offsets)
            await capture('wide' if w>h else 'portrait')
        if small:
            await p.evaluate(SCALE, 2)
            await p.wait_for_timeout(550)
            await pinned()
            await visible(anchor)
            await visible(label('Câu sau'))
            await visible(label('Đóng chỉnh lệch'))
            await capture('large')
            await tid('lyrics-offset-scroll').hover()
            await p.mouse.wheel(0, 360)
            await p.wait_for_timeout(350)
            await visible(label('Áp dụng'))
            await label('Áp dụng').tap()
            await expect(tid('lyrics-offset-value')).to_have_text('+1.25 s')
            await pinned()
            await label('Đóng chỉnh lệch').tap()
            await expect(tid('lyrics-reader-dock')).to_have_count(0)
            assert await p.evaluate('!music.paused && !seeks')
            assert not errors, errors
            print('PASS 320×568/568×320: 2× text, reduced motion, draft, transport restored',flush=True)
            return

        await label('Tạm dừng').tap()
        await p.wait_for_function('music.paused')
        await label('Tiến độ bài hát').press('ArrowRight')
        await p.wait_for_timeout(450)
        await pinned()
        await anchor.press('Enter')
        paused = await p.evaluate('music.currentTime')
        await p.wait_for_timeout(650)
        assert abs((await p.evaluate(offsets))[key]/1000 - (paused-6)) < .011
        await label('Phát').tap()
        await p.wait_for_function('!music.paused')
        await p.evaluate("""document.addEventListener('pointerdown',()=>window.at=music.currentTime,
                             {capture:true,once:true})""")
        await anchor.click(delay=750)
        await p.wait_for_timeout(750)
        await pinned()
        start = await p.evaluate('window.at')
        saved = await p.evaluate(offsets)
        assert abs(saved[key]/1000 - (start-6-.1)) < .045, (start, saved)
        await capture('retap')
        await label('Lặp lại: Tắt').tap()
        await label('Lặp lại: Tất cả').tap()
        await label('Lặp lại: 1 bài').wait_for()
        await p.evaluate('music.currentTime=119.2')
        await p.wait_for_function('music.currentTime<4&&!music.paused')
        await pinned()
        await capture('loop')
        assert await p.evaluate(offsets) == saved
        await anchor.press('Escape')
        await expect(anchor).to_have_count(0)
        await tid('lyrics-page').wait_for()
        await open_panel()
        await expect(anchor).to_contain_text('1 / 11')
        await label('Bài tiếp').tap()
        await expect(anchor).to_have_count(0)
        await p.get_by_text(second, exact=True).last.wait_for()
        await label('Đổi hoặc sửa lời bài hát').wait_for()
        await open_panel()
        await expect(tid('lyrics-offset-value')).to_have_text('0.00 s')
        assert await p.evaluate(offsets) == saved
        await capture('next-edition')
        assert not errors, errors
        print('PASS 390×844/844×390: duplicates, duet, pause, seek, down time, loop, close and new edition',saved,flush=True)
    except Exception:
        await capture('failure')
        print('Errors', errors, 'offsets', await p.evaluate(offsets),flush=True)
        raise
    finally:
        await p.close()


async def run(a):
    a.out.mkdir(exist_ok=True, parents=True)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=a.chromium,
            args=['--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        try:
            for width in (390, 320):
                await exercise(browser, a.web.resolve(), a.out, width)
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('web', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('--chromium', default='/usr/bin/chromium')
    asyncio.run(run(parser.parse_args()))
