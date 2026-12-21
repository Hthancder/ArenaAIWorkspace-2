"""Real Expo/Chromium settings flow, no media mock. Pass EXPORT and CHROMIUM.
python scripts/tests/jukebox_settings41_smoke.py ../production /usr/bin/chromium ../proof
"""
import asyncio, mimetypes, sys
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright, expect

HOST = 'https://holysic.test'
root = Path(sys.argv[1]).resolve()
out = Path(sys.argv[3]).resolve()
out.mkdir(exist_ok=True, parents=True)

async def exercise(browser, width, theme, supported=True):
    page = await browser.new_page(
        viewport={'width': width, 'height': 568 if width == 320 else 844},
        has_touch=True, service_workers='block', locale='vi-VN',
    )
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    if not supported:
        # Older/unavailable renderer. Does not stub the HolySic UI, prefs or transport.
        await page.add_init_script("window.OfflineAudioContext=undefined")

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == urlsplit(HOST).hostname:
            if u.path == '/seed':
                return await r.fulfill(content_type='text/html', body='<!doctype html><title>Seed</title>')
            f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    await page.route('**/*', route)
    await page.goto(HOST+'/seed')
    await page.evaluate("""([theme, supported])=>localStorage.setItem('@holysic/preferences_v1',JSON.stringify({
        onboarded:true, minimalHintSeen:true, launchAnimation:'off', language:'vi', themeMode:theme,
        ...(supported ? {} : {jukeboxMode:'long',jukeboxFallback:'crossfade'})
    }))""", [theme, supported])
    await page.goto(HOST, wait_until='domcontentloaded')
    setting = page.get_by_test_id('settings-jukebox')
    tag = page.get_by_test_id

    async def open_setting():
        skip = page.get_by_text('Bỏ qua', exact=True)
        if await skip.count() and await skip.first.is_visible():
            await skip.first.tap()
        await page.get_by_role('tab', name='HolySic', exact=True).tap()
        await page.get_by_placeholder('Tìm cài đặt').fill('jukebox')
        await page.get_by_text('Phát nhạc & chất lượng', exact=True).first.tap()
        await setting.scroll_into_view_if_needed()
        await tag('jb-settings-toggle').tap()

    async def shot(name):
        if name != 'failure':
            await page.get_by_text('Đã cập nhật HolySic · cài đặt và thư viện vẫn giữ nguyên', exact=True).wait_for(state='hidden', timeout=9000)
        await page.wait_for_timeout(220)
        await page.screenshot(path=out / f'settings-{width}-{theme}-{name}.png', timeout=6000)
        assert not errors, errors
        assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')

    async def persisted(expected):
        await page.wait_for_function("""w=>{
            const p=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
            return Object.entries(w).every(([k,v])=>p[k]===v);
        }""", arg=expected)

    try:
        print('Open settings', width, theme, flush=True)
        await open_setting()
        print('Found Jukebox', flush=True)
        if not supported:
            await expect(tag('jb-listening-status')).to_contain_text('chưa hỗ trợ')
            assert not await tag('jb-mode-long').count()
            await persisted({'jukeboxMode': 'long'})
            await shot('unsupported')
            print('PASS unsupported build hides activation, keeps saved preference', width, theme)
            return
        await expect(tag('jb-mode-off')).to_have_attribute('aria-checked', 'true')
        assert not await tag('jb-fallback-preserve').count()
        print('Tap flow', flush=True)
        await tag('jb-mode-flow').tap()
        await expect(tag('jb-mode-flow')).to_have_attribute('aria-checked', 'true')
        await expect(tag('jb-fallback-preserve')).to_have_attribute('aria-checked', 'true')
        print('Tap fallback', flush=True)
        await tag('jb-fallback-crossfade').tap()
        print('Read preferences', flush=True)
        await persisted({'jukeboxMode': 'flow', 'jukeboxFallback': 'crossfade'})
        await expect(setting).to_contain_text('Chuyển bài mượt đang tắt')
        print('Choose 6s', flush=True)
        await page.get_by_label('Crossfade 6s', exact=True).tap()
        await expect(setting).to_contain_text('Dùng mức 6 giây')
        await setting.evaluate('el=>el.scrollIntoView({block:"center"})')
        await shot('enabled')
        if width == 320:
            await page.set_viewport_size({'width': 568, 'height': 320})
            await page.evaluate("""()=>{for(const el of document.querySelectorAll('[data-testid="settings-jukebox"] *'))
              if(el.childElementCount===0 && el.innerText && !getComputedStyle(el).fontFamily.toLowerCase().includes('ionicon'))
                el.style.fontSize=parseFloat(getComputedStyle(el).fontSize)*2+'px'}""")
            choice = tag('jb-fallback-preserve')
            await choice.tap()
            await expect(choice).to_have_attribute('aria-checked','true')
            await choice.evaluate('el=>el.scrollIntoView({block:"center"})')
            await shot('568x320-2x')
            await page.set_viewport_size({'width': 320, 'height': 568})
        # Off keeps Crossfade settings and the last fallback preference; no destructive migration.
        await tag('jb-mode-off').tap()
        await persisted({'jukeboxMode': 'off', 'crossfadeSec': 6})
        await expect(tag('jb-mode-off')).to_have_attribute('aria-checked', 'true')
        await tag('jb-mode-short').tap()
        await persisted({'jukeboxMode': 'short'})
        await page.reload(wait_until='domcontentloaded')
        await open_setting()
        await expect(tag('jb-mode-short')).to_have_attribute('aria-checked', 'true')
        print('PASS defaults, fallback, narrow text/rotation where applicable, off and reload', width, theme)
    except BaseException:
        await shot('failure')
        raise
    finally:
        await page.close()

async def main():
    async with async_playwright() as w:
        b = await w.chromium.launch(executable_path=sys.argv[2], args=['--disable-dev-shm-usage'])
        for width, theme, support in [(390, 'dark', True), (320, 'light', True), (320, 'dark', False)]:
            await exercise(b, width, theme, support)
        await b.close()

asyncio.run(main())
