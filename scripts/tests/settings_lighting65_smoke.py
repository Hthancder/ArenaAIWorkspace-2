"""Local Settings navigation, artwork and playback. No external requests or live provider.
python scripts/tests/settings_lighting65_smoke.py WEB OUT --chromium CHROMIUM [--baseline]
"""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright, expect

from library_download_continuity_smoke import SCALE
from liquid_smoke import open_player
from full_cover38_smoke import enter_cover


async def run(browser, a, width, theme):
    p, errors = await open_player(browser, a.web.resolve(), a.out, width, 'day' if theme == 'light' else 'night',
        has_touch=True, preferences={'themeMode': theme, 'settingsMode': 'full', 'playerStyle': 'FLAGSHIP',
                                     'motionTabs': False, 'appOrbParticles': False, 'appBackdrop': 'plain'})
    p.set_default_timeout(19000)
    expect.set_options(timeout=10000)
    get = lambda label: p.get_by_label(label, exact=True).last
    text = lambda label: p.get_by_text(label, exact=True).last
    tag = p.get_by_test_id
    setting = p.get_by_placeholder('Tìm cài đặt')
    prefix = f'{width}-{theme}-'

    async def shot(name):
        await p.wait_for_timeout(420)
        await p.screenshot(path=a.out / (prefix + name + '.png'), animations='disabled')
        assert not errors, errors

    async def center(target):
        await target.evaluate("e => e.scrollIntoView({block:'center'})")

    async def prefs(**values):
        await p.wait_for_function("""values=>{
          const s = JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
          return Object.entries(values).every(([k,v])=>s[k] === v);
        }""", arg=values)

    async def clip(node):
        return await node.evaluate("""e=>[...e.querySelectorAll('[dir=auto]')].filter(t=>t.textContent.trim()
          && t.clientWidth>0 && t.scrollWidth>t.clientWidth+1).map(t=>[t.textContent,t.clientWidth,t.scrollWidth])""")

    async def accessible(locator):
        return await locator.evaluate("""e=>{
          const b=e.getBoundingClientRect(), x=b.x+b.width/2,y=b.y+b.height/2;
          const dock=document.querySelector('[data-testid="app-bottom-dock"]').getBoundingClientRect();
          return [b.y,b.bottom,dock.y,e.contains(document.elementFromPoint(x,y)),e.matches(':focus-visible')];
        }""")

    async def scope(panel):
        tab = tag('settings-scope-' + panel)
        await tab.tap()
        await expect(tab).to_have_attribute('aria-selected', 'true')
        await expect(tag('app-background-grid' if panel == 'app' else 'settings-lighting-' + panel)).to_be_visible()

    try:
        await get('Thu nhỏ trình phát').tap()
        await p.get_by_role('tab', name='HolySic', exact=True).tap()
        await shot('home')
        player = get('Trình phát')
        top, end, dock, hit, _ = await accessible(player)
        print(width, 'Player row/dock', top, end, dock, flush=True)
        if not a.baseline:
            assert end <= dock and hit, (top, end, dock, hit)
        look = get('Giao diện & màu sắc')
        await center(look)
        await shot('menu')
        y = (await look.bounding_box())['y']
        await look.tap()
        await shot('look')
        if a.baseline:
            old = text('Hiệu ứng bìa toàn màn hình')
            await center(old)
            await shot('lighting')
            print(width, 'R64 palette/level target heights', (await text('Ambient Light').locator('..').bounding_box())['height'],
                  (await text('Mạnh').locator('..').bounding_box())['height'], flush=True)
        else:
            link = tag('settings-light-link')
            await center(link)
            sy = (await link.bounding_box())['y']
            await link.tap()
            await expect(tag('settings-lighting-player')).to_be_visible()
            await shot('lighting')
            await tag('settings-back').tap()
            await p.wait_for_timeout(390)
            returned = (await link.bounding_box())['y']
            assert abs(sy - returned) < 2, (sy, returned)
        await get('Cài đặt').tap()
        await shot('back')
        returned = (await look.bounding_box())['y']
        print(width, 'home return', y, returned, flush=True)
        assert a.baseline or abs(y - returned) < 2, (y, returned)
        await setting.fill('anh sang')
        await shot('light-query')
        if not a.baseline:
            await tag('setting-row-backdrop').tap()
            await expect(tag('settings-lighting-player')).to_be_visible()
            await tag('settings-back').tap()
            await expect(setting).to_have_value('anh sang')
        await setting.fill('bia noi')
        await shot('depth-query')
        await get('Nền & hiệu ứng').tap()
        await shot('depth-destination')
        if a.baseline:
            await expect(tag('app-background-grid')).to_be_visible()
            await expect(text('Hiệu ứng bìa toàn màn hình')).to_have_count(0)
            await get('Cài đặt').tap()
        else:
            await expect(tag('settings-lighting-cover')).to_be_visible()
            await expect(tag('app-background-grid')).to_have_count(0)
            await scope('app')
            await shot('app')
            await tag('app-background-color').tap()
            draft = get('Màu nền riêng')
            await draft.fill('#E5DBBA')
            await scope('player')
            await scope('app')
            await expect(draft).to_have_value('#E5DBBA')
            assert not await p.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/preferences_v1')).appBgColor === '#E5DBBA'""")
            await tag('app-background-plain').tap()
            await scope('player')
            await shot('to-player')
            for panel in ['AMBIENT','APPLE_MUSIC','COVER_GRADIENT','DARK_GRADIENT','SOLID']:
                target = tag('settings-light-' + panel)
                box = await target.bounding_box()
                assert min(box['width'], box['height']) >= 44, (panel, box)
            await tag('settings-light-SOLID').tap()
            await prefs(playerBackground='SOLID')
            await shot('palette')
            await tag('settings-light-undo').tap()
            await prefs(playerBackground='AMBIENT')
            await center(tag('settings-toggle-ambientBreathing'))
            await p.wait_for_timeout(220)
            await tag('settings-toggle-ambientBreathing').tap()
            await expect(tag('settings-toggle-ambientBreathing')).to_have_attribute('aria-checked', 'false')
            await prefs(ambientBreathing=False)
            await center(tag('settings-light-undo'))
            await tag('settings-light-undo').tap()
            await prefs(ambientBreathing=True)
            await tag('settings-light-level-off').tap()
            await prefs(ambientLight='off')
            await expect(tag('settings-toggle-ambientBreathing')).to_be_disabled()
            await shot('light-off')
            await scope('cover')
            await shot('cover-off')
            await tag('settings-light-mirror').tap()
            await prefs(fullCoverEffect='mirror', ambientLight='off')
            await shot('mirror')
            # The switch changes the actual full-screen composition and not the other way around.
            await tag('mini-player-open').tap()
            await enter_cover(p)
            await expect(tag('full-cover-reflection')).to_be_visible()
            await expect(tag('full-cover-light')).to_have_count(0)
            await shot('mirror-playing')
            await get('Hiệu ứng bìa').tap()
            await tag('full-option-light').tap()
            await tag('full-cover-effects').get_by_text('Xong', exact=True).tap()
            await prefs(fullCoverEffect='light', ambientLight='off')
            await get('Thu nhỏ').tap()
            await get('Thu nhỏ trình phát').tap()
            await expect(tag('settings-light-light')).to_have_attribute('aria-checked', 'true')
            await expect(tag('settings-light-undo')).to_have_count(0)
            await tag('settings-light-auto').tap()
            await prefs(fullCoverEffect='auto', ambientLight='off')
            await scope('player')
            page = tag('settings-page-backdrop')
            assert not await clip(page), await clip(page)
            await page.evaluate(SCALE)
            await shot('player-2x')
            assert not await clip(page), await clip(page)
            await p.set_viewport_size({'width': 568, 'height': 320})
            await shot('player-wide-2x')
            assert not await clip(page), await clip(page)
            await tag('settings-scope-player').focus()
            for _ in range(10):
                await p.keyboard.press('Tab')
                await p.wait_for_timeout(130)
                active = p.locator(':focus')
                top, bottom, dock, hit, focused = await accessible(active)
                assert hit and focused and (top + bottom) / 2 < dock, (top, bottom, dock, hit, focused)
            await shot('last-focus')
            await expect(tag('settings-light-level-high')).to_be_focused()
            await p.keyboard.press('Space')
            await prefs(ambientLight='high')
            await expect(tag('settings-toggle-ambientSpill')).to_be_enabled()
            await tag('settings-toggle-ambientSpill').focus()
            await p.keyboard.down('Space')
            await p.keyboard.down('Space')
            await p.keyboard.up('Space')
            await prefs(ambientSpill=False)
            await p.set_viewport_size({'width': width, 'height': 568 if width == 320 else 844})
            await tag('settings-back').tap()
            await expect(setting).to_have_value('bia noi')
            await setting.fill('mở trình phát khi chọn bài')
            await expect(tag('setting-row-controls')).to_be_visible()
            await setting.fill('eq')
            await expect(tag('settings-tool-equalizer')).to_be_visible()
            await setting.fill('tổng kết')
            await expect(tag('settings-tool-recap')).to_be_visible()
            await setting.press('Escape')
            await expect(setting).to_have_value('')
            assert await p.evaluate('music===originalMusic && !music.paused && starts<=startCount+1')
        await setting.fill('')
        await center(look)
        await p.locator('body').evaluate(SCALE)
        await center(look)
        await shot('menu-2x')
        if not a.baseline:
            assert not await clip(tag('settings-index')), await clip(tag('settings-index'))
        print(width, 'PASS no page errors', flush=True)
    except BaseException:
        await shot('failure')
        raise
    finally:
        await p.close()


async def main(a):
    a.out.mkdir(exist_ok=True, parents=True)
    async with async_playwright() as w:
        b = await w.chromium.launch(executable_path=a.chromium, args=['--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        for width in a.width:
            await run(b, a, width, 'dark' if width == 320 else 'light')
        await b.close()


if __name__ == '__main__':
    arg = argparse.ArgumentParser()
    arg.add_argument('web', type=Path)
    arg.add_argument('out', type=Path)
    arg.add_argument('--chromium', required=True)
    arg.add_argument('--baseline', action='store_true')
    arg.add_argument('--width', type=int, nargs='+', default=[320, 390])
    asyncio.run(main(arg.parse_args()))
