"""Offline Chromium, production Library → ⋯ → Edit Playlist, including 2× text.
Run: python scripts/tests/playlist_editor_layout_smoke.py <Expo web export> [--chromium <executable>]
"""
import argparse
import asyncio
from pathlib import Path
from urllib.parse import quote

from playwright.async_api import async_playwright, expect
from ai_dj_recipes_recovery_smoke import Fixture, LIB, read


PREF = '@holysic/preferences_v1'
TITLE = 'Mở nắng'
# Exercise the actual text layout, not a screenshot zoom. Include dynamically opened sheets.
LARGE_TEXT = """() => {
  const seen = new WeakSet();
  const scan = () => document.querySelectorAll('[dir=auto],input,textarea').forEach(el => {
    if (seen.has(el) || /[\ue000-\uf8ff]/.test(el.innerText)) return;
    if (!el.innerText && !el.matches('input,textarea')) return;
    seen.add(el);
    const css = getComputedStyle(el), size = parseFloat(css.fontSize), line = parseFloat(css.lineHeight);
    el.style.setProperty('font-size', 2*size + 'px', 'important');
    if (line) el.style.setProperty('line-height', 2*line + 'px', 'important');
  });
  new MutationObserver(scan).observe(document.body, {childList:true,subtree:true});
  scan();
}"""


def track(i):
    color = ['#f38259', '#467fcd', '#7039a2'][i]
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="{color}"/></svg>'
    return dict(id=f'itunes-{73402+i}', title=['Út', 'An', 'Hạ'][i], artist='Dàn hợp xướng',
                durationSec=240, source='itunes', artworkUrl='data:image/svg+xml,' + quote(svg))


async def reachable(target):
    await expect(target).to_be_visible()
    box = await target.evaluate("""el => {
        const r = el.getBoundingClientRect();
        const hit = el.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
        return {x:r.x, y:r.y, right:r.right, bottom:r.bottom, w:r.width, h:r.height, hit,
                fits:r.x>=0 && r.y>=0 && r.right<=innerWidth && r.bottom<=innerHeight};
    }""")
    assert box['fits'] and box['hit'] and min(box['w'], box['h']) >= 44, box


async def scenario(root, browser, vi):
    ctx = await browser.new_context(viewport={'width': 320, 'height': 640}, has_touch=True, service_workers='block')
    fixture = Fixture(root, ctx)
    await fixture.start()
    page = await fixture.home()
    errors = []
    page.on('pageerror', lambda exc: errors.append(str(exc)))
    choose = lambda a, b: a if vi else b
    text = lambda s: page.get_by_text(s, exact=True)
    label = lambda s: page.get_by_label(s, exact=True)
    button = lambda s: page.get_by_role('button', name=s, exact=True)
    prefs = await read(page, PREF) or {}
    prefs.update(language=choose('vi', 'en'), themeMode=choose('dark', 'light'), launchAnimation='off')
    tracks = [track(i) for i in [0, 1, 0, 2]]
    tracks[2].update(id='itunes-80826', artist='Dàn hợp xướng (Live)')  # same title, another take
    pl = dict(id='editor-fixture', name=TITLE, tracks=tracks, trackIds=[t['id'] for t in tracks],
              createdAt=120, updatedAt=122, creator='Kim', coverUrl=tracks[1]['artworkUrl'])
    await page.evaluate("""data => {
        for (const [key,value] of Object.entries(data)) localStorage.setItem(key,JSON.stringify(value));
    }""", {PREF: prefs, LIB: [pl]})
    await page.reload()
    await page.get_by_role('tab', name=choose('Thư viện', 'Library'), exact=True).click()
    await button(choose('Danh sách phát', 'Playlists')).click()
    await page.evaluate(LARGE_TEXT)
    name = label(choose('Tên playlist', 'Playlist name'))
    desc = label(choose('Mô tả', 'Description'))
    creator = label(choose('Tên người tạo playlist', 'Playlist creator'))
    save = label(choose('Lưu playlist', 'Save playlist'))
    discard = button(choose('Bỏ thay đổi?', 'Discard?'))
    keep = button(choose('Sửa tiếp', 'Keep editing'))
    grips = label(choose('Kéo để sắp xếp', 'Drag to reorder'))
    undo = label(choose('Hoàn tác', 'Undo'))
    sort = label(choose('Sắp xếp', 'Sort'))
    dialog = page.get_by_role('dialog').last

    async def open_editor(title):
        await label(choose('Tuỳ chọn: ', 'Options: ') + title).click()
        await label(choose('Sửa playlist…', 'Edit Playlist…')).click()
        await expect(name).to_have_value(title)
        await expect(dialog).to_be_visible()
        await page.wait_for_timeout(420)  # sheet transition

    try:
        await open_editor(TITLE)
        await reachable(button(choose('Huỷ', 'Cancel')))
        await reachable(save)
        await name.fill(TITLE + ' · x')
        await page.keyboard.press('Escape')
        for target in (discard, keep, save):
            await reachable(target)
        await expect(keep).to_be_focused()
        await page.keyboard.press('Escape')
        await expect(discard).to_have_count(0)
        await expect(name).to_have_value(TITLE + ' · x')
        await expect(name).to_be_focused()
        await name.fill('   ')
        await expect(save).to_be_disabled()
        await name.fill('Bình minh')
        await name.press('Enter')
        await expect(desc).to_be_focused()
        await desc.fill('Sớm mai\nCó gió')
        await label(choose('Xoá tên người tạo', 'Remove creator')).click()
        await expect(creator).to_be_focused()
        await creator.fill('Mèo')
        await page.set_viewport_size({'width': 320, 'height': 360})
        await page.keyboard.press('Escape')
        for target in (discard, keep, save):
            await reachable(target)
        await keep.tap()
        await expect(creator).to_have_value('Mèo')
        await page.set_viewport_size({'width': 390, 'height': 844})
        await text(choose('Ảnh của một bài', 'A song’s cover')).click()
        await label('Hạ').last.click()
        await text(choose('Tự động', 'Automatic')).click()
        await expect(dialog.locator('svg rect').first).to_have_attribute('fill', '#f38259')
        await page.get_by_test_id('playlist-editor-tab-songs').click()
        # Use a real touch stream on the handle with the enlarged row metric.
        await grips.nth(1).scroll_into_view_if_needed()
        await grips.first.scroll_into_view_if_needed()
        first = await grips.first.bounding_box()
        point = {'x': first['x'] + first['width']/2, 'y': first['y'] + first['height']/2}
        cdp = await ctx.new_cdp_session(page)
        await cdp.send('Input.dispatchTouchEvent', {'type':'touchStart', 'touchPoints':[point]})
        for i in range(1, 7):
            dest = dict(point, y=point['y'] + first['height']*i/6)
            await cdp.send('Input.dispatchTouchEvent', {'type':'touchMove', 'touchPoints':[dest]})
        await cdp.send('Input.dispatchTouchEvent', {'type':'touchEnd', 'touchPoints':[]})
        await cdp.detach()
        await expect(dialog.locator('svg rect').first).to_have_attribute('fill', '#467fcd')
        await undo.click()
        await expect(dialog.locator('svg rect').first).to_have_attribute('fill', '#f38259')
        await grips.first.focus()
        await page.keyboard.press('ArrowDown')
        await expect(grips.nth(1)).to_be_focused()
        await expect(dialog.locator('svg rect').first).to_have_attribute('fill', '#467fcd')
        await page.keyboard.press('ArrowDown')
        await expect(grips.nth(2)).to_be_focused()
        await undo.click()
        await expect(dialog.locator('svg rect').first).to_have_attribute('fill', '#f38259')
        await sort.click()
        for vi_label, en_label in [('Tên A–Z', 'Title'), ('Nghệ sĩ', 'Artist'), ('Offline lên đầu', 'Offline first'), ('Đảo ngược', 'Reverse')]:
            option = label(choose(vi_label, en_label))
            await option.scroll_into_view_if_needed()
            await reachable(option)
        await label(choose('Đảo ngược', 'Reverse')).click()
        await expect(dialog.locator('svg rect').first).to_have_attribute('fill', '#7039a2')
        for song in ('Hạ', 'Út', 'An', 'Út'):
            await label(choose('Bỏ ', 'Remove ') + song).first.click()
        await expect(text(choose('Playlist trống', 'No songs'))).to_be_visible()
        await reachable(undo)
        await undo.click()
        await expect(grips).to_have_count(4)
        assert (await read(page, LIB))[0] == pl
        await grips.first.press('ArrowDown')
        await page.set_viewport_size({'width': 320, 'height': 360})
        await page.evaluate('key => window.failKey=key', LIB)
        await save.click()
        error = page.get_by_test_id('playlist-editor-error')
        await expect(error).to_be_in_viewport()
        await reachable(save)
        await page.get_by_test_id('playlist-editor-tab-info').click()
        await expect(desc).to_have_value('Sớm mai\nCó gió')
        assert (await read(page, LIB))[0] == pl
        await page.evaluate('window.failKey=null')
        await page.keyboard.press('Escape')
        await reachable(discard)
        await reachable(save)
        await save.tap()
        await expect(name).to_have_count(0)
        saved = (await read(page, LIB))[0]
        assert saved['name'] == 'Bình minh' and saved['description'] == 'Sớm mai\nCó gió'
        assert saved['creator'] == 'Mèo' and not saved.get('coverUrl')
        assert saved['trackIds'] == [tracks[i]['id'] for i in (1, 0, 2, 3)], saved
        await page.set_viewport_size({'width': 390, 'height': 844})
        await open_editor('Bình minh')
        await name.fill('Do not save')
        await page.keyboard.press('Escape')
        await discard.click()
        await expect(name).to_have_count(0)
        assert (await read(page, LIB))[0] == saved
        assert not errors and not fixture.errors, (errors, fixture.errors)
        print('PASS', prefs['language'], '2× text: header, discard, keyboard, cover, drag, order, undo to zero, quota retry and save')
    finally:
        await ctx.close()


async def run(root, exe):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=exe, args=['--no-sandbox'])
        try:
            for vi in (True, False):
                await scenario(root, browser, vi)
        finally:
            await browser.close()


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('export', type=Path)
    ap.add_argument('--chromium')
    args = ap.parse_args()
    asyncio.run(run(args.export.resolve(), args.chromium))
