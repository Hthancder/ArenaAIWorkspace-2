"""Production Expo + intercepted Chromium: Library playlist context menu, no real credentials or network.

python scripts/tests/library_playlist_menu_smoke.py path/to/web-export [--chromium path/to/chromium]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed as dj_seed, KEY as DJ_SESSIONS
from playlist_editor_layout_smoke import LARGE_TEXT

LIB = '@holysic/playlists_v1'
TAGS = '@holysic/tags_v1'
NAME = 'Cà phê ban mai'
EMPTY = 'Mưa tháng sáu'
SYSTEM = 'Từ thư viện'
DENY = 'Không thể xoá. Hãy kiểm tra lại playlist và dung lượng trống.'
PIN_ERROR = 'Không lưu được thay đổi ghim. Hãy kiểm tra lại playlist.'


from playlist_view_tools import choose_shelf_layout

async def setup(browser, root, width=390):
    page = await browser.new_page(viewport={'width': width, 'height': 640 if width == 320 else 844},
                                  has_touch=True, service_workers='block')
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    async def serve(route):
        u = urlsplit(route.request.url)
        f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if u.hostname == 'playlist.invalid' and f.is_relative_to(root) and f.is_file():
            return await route.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await route.abort()

    await page.route('**/*', serve)
    rows = []
    for i, name in enumerate([NAME, EMPTY, SYSTEM, NAME, 'Vịnh xa', 'Trăng non']):
        song = dict(id='itunes-' + str(75400 + i), title='Bản thu ' + str(i), artist='Ca sĩ', source='itunes',
                    durationSec=180)
        row = dict(id='list-' + str(i), name=name, createdAt=50000+i, updatedAt=60000-i,
                   tracks=[] if i == 1 else [song], trackIds=[] if i == 1 else [song['id']])
        if i == 2:
            row['isSystem'] = True
        if i == 3:
            row['creator'] = 'Nhi'
        if i == 1:
            row['coverTint'] = '#128078'
        rows.append(row)
    seed = {LIB: rows, TAGS: dict(v=1,tags=[dict(id='id-moc',name='Mộc',color='#456789',createdAt=100)],
                                 songs={}, playlists={'list-0':['id-moc']}),
            '@holysic/preferences_v1': dict(onboarded=True, language='vi', launchAnimation='off',
                                            minimalHintSeen=True, themeMode='light' if width == 320 else 'dark')}
    await page.add_init_script("""if (!localStorage.getItem('fixture')) {
        localStorage.setItem('fixture','1');
        for (const [k,v] of Object.entries(""" + json.dumps(seed) + """)) localStorage.setItem(k, JSON.stringify(v));
    }
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v) {
        if (window.failSave && k==='@holysic/playlists_v1') throw new DOMException('full','QuotaExceededError');
        return set.call(this,k,v);
    };
    window.plays=0;
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function() {window.plays++; return play.apply(this,arguments)};
    """)
    await page.goto('https://playlist.invalid/')
    await page.get_by_role('tab', name='Thư viện', exact=True).click()
    await page.get_by_label(NAME+', 1 bài',exact=True).first.wait_for()
    await page.wait_for_timeout(300)  # tab reveal
    return page, errors


async def hold(page, target, swipe=False):
    await target.scroll_into_view_if_needed()
    box = await target.bounding_box()
    x, y = box['x'] + box['width'] * .6, box['y'] + min(56, box['height']/2)
    session = await page.context.new_cdp_session(page)
    async def event(kind, points):
        await session.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': points})
    await event('touchStart', [{'x': x, 'y': y}])
    if swipe:
        for n in range(1, 9):
            await event('touchMove', [{'x': x - n*9, 'y': y+2}])
    await page.wait_for_timeout(760)
    await event('touchEnd', [])
    await session.detach()
    await page.wait_for_timeout(350)


async def exercise(browser, root, width, screenshots=None):
    p, errors = await setup(browser, root, width)
    by = lambda title: p.get_by_label(title, exact=True)
    text = lambda s: p.get_by_text(s, exact=True)
    button = lambda s: p.get_by_role('button', name=s, exact=True)
    read = lambda key: p.evaluate('k=>JSON.parse(localStorage.getItem(k))', key)
    rail = p.get_by_test_id('library-playlist-overview')
    own = by(NAME + ', 1 bài')
    menu = p.get_by_role('dialog')
    pin = by('Ghim lên đầu')
    remove = by('Xoá playlist')
    management=p.get_by_test_id('playlist-manage')
    back = by('Quay lại')
    async def show_management():
        if await management.count() and await management.get_attribute('aria-expanded')=='false':
            await management.press('Enter')
    tapped = []

    def answer(confirm):
        async def handle(dialog):
            tapped.append(dialog.message)
            if confirm:
                await dialog.accept()
            else:
                await dialog.dismiss()
        p.once('dialog', handle)

    async def capture(name):
        if screenshots:
            screenshots.mkdir(exist_ok=True, parents=True)
            await p.screenshot(path=str(screenshots/f'{width}-{name}.png'))

    async def close():
        await by('Đóng').click()
        await expect(menu).to_have_count(0)

    try:
        if screenshots:
            await p.wait_for_timeout(3700)  # let the one-time update notice clear
        await capture('all')
        await hold(p, own, swipe=True)
        await expect(rail).to_be_visible()
        assert await rail.evaluate('el => el.scrollLeft > 0')
        await expect(menu).to_have_count(0)
        await expect(back).to_have_count(0)
        await rail.focus()
        await p.keyboard.press('Home')
        await expect(own).to_be_in_viewport(ratio=.96)
        await hold(p, own)
        await expect(pin).to_be_visible()
        await expect(back).to_have_count(0)
        await expect(by('Hỏi DJ về playlist này')).to_have_count(0)
        await expect(by('Phát')).to_be_enabled()
        await capture('hold')
        face=p.get_by_test_id('playback-peek-card')
        box=await face.bounding_box()
        assert box and box['height']<.8*(await p.evaluate('innerHeight')),box
        print('PLAYLIST_COMPACT_SHEET_HEIGHT',width,round(box['height'],1),flush=True)
        await expect(management).to_have_attribute('aria-expanded','false')
        await expect(remove).to_have_count(0)
        await show_management()
        await expect(remove).to_be_visible()
        await capture('management')
        await p.keyboard.press('Escape')
        await expect(management).to_be_focused()
        await expect(remove).to_have_count(0)
        await close()
        await expect(back).to_have_count(0)
        await own.tap()
        await expect(back).to_be_visible()
        await back.tap()
        await expect(back).to_have_count(0)
        await own.focus()
        await p.keyboard.press('Shift+F10')
        await expect(pin).to_be_visible()
        await expect(by('Đóng')).to_be_focused()
        await p.keyboard.press('Escape')
        await expect(menu).to_have_count(0)
        await expect(own).to_be_focused()
        await by(EMPTY + ', 0 bài').click(button='right')
        await expect(by('Phát')).to_be_disabled()
        await expect(by('Trộn bài')).to_be_disabled()
        await expect(by('Sửa playlist…')).to_be_enabled()
        await close()
        await hold(p, by(SYSTEM + ', 1 bài'))
        await expect(pin).to_be_visible()
        for title in ('Sửa playlist…', 'Đổi ảnh bìa…', 'Gắn thẻ…', 'Xoá playlist'):
            await expect(by(title)).to_have_count(0)
        await close()
        await by(SYSTEM + ', 1 bài').tap()
        await by('Tuỳ chọn').click()
        await expect(by('Ghim lên đầu Thư viện')).to_be_visible()
        await expect(remove).to_have_count(0)
        await expect(by('Sửa playlist…')).to_have_count(0)
        await by('Đóng').click()
        await expect(by('Ghim lên đầu Thư viện')).to_have_count(0)
        await back.click()
        await expect(back).to_have_count(0)
        assert await p.evaluate('window.plays') == 0
        print(width, 'PASS hold, scroll, tap, close, keyboard focus, right click, empty, system, no autoplay', flush=True)

        # Search matches, even two copies with the same name. Preserve query over menu and editor.
        query = by('Tìm trong thư viện')
        await query.fill('ca phe')
        await hold(p, by(NAME + ', 1 bài, Nhi'))
        await expect(pin).to_be_visible()
        await by('Sửa playlist…').click()
        await expect(by('Tên người tạo playlist')).to_have_value('Nhi')
        await by('Tên playlist').fill('Bình minh')
        await by('Lưu playlist').click()
        await expect(by('Tên playlist')).to_have_count(0)
        await expect(query).to_have_value('ca phe')
        rows = await read(LIB)
        assert rows[0]['name'] == NAME and rows[3]['name'] == 'Bình minh'
        await hold(p, own)
        await pin.tap()
        pinned = by(NAME + ', đã ghim, 1 bài')
        await expect(pinned).to_be_visible()
        assert [row['id'] for row in await read(LIB) if row.get('pinnedAt')] == ['list-0']
        await by('Xoá tìm kiếm').click()
        await expect(pinned).to_be_in_viewport()
        await pinned.press('Shift+F10')
        await by('Bỏ ghim').tap()
        await expect(own).to_be_visible()
        await button('Danh sách phát').click()
        for layout in ('Gọn', 'Lưới', 'Danh sách'):
            await choose_shelf_layout(page,layout)
            await hold(p, by(NAME + ', 1 bài · #Mộc'))
            await show_management()
            await expect(remove).to_be_visible()
            await close()
            await by('Tuỳ chọn: ' + NAME).press('Enter')
            await expect(pin).to_be_visible()
            await close()
        await button('Tất cả').click()
        await expect(own).to_be_visible()
        print(width, 'PASS search → matching creator edit → pin/unpin, three layouts and ⋯', flush=True)

        # Missing writes never claim a pin, remove tags or close the collection.
        before, tags = await read(LIB), await read(TAGS)
        await p.evaluate("""() => {
          window.failSave=true; window.falseSuccess=false;
          new MutationObserver(()=>{if(document.body.innerText.includes('Đã ghim “'))window.falseSuccess=true})
            .observe(document.body,{childList:true,subtree:true,characterData:true});
        }""")
        await own.press('Shift+F10')
        await pin.click()
        await expect(text(PIN_ERROR).last).to_be_visible()
        assert await read(LIB) == before
        assert not await p.evaluate('window.falseSuccess')
        await own.click()
        await by('Tuỳ chọn').click()
        answer(True)
        await show_management()
        await remove.click()
        await expect(text(DENY).last).to_be_visible()
        await expect(back).to_be_visible()
        await p.wait_for_timeout(350)
        assert await read(LIB) == before and await read(TAGS) == tags
        await back.tap()
        await expect(back).to_have_count(0)
        await p.evaluate('window.failSave=false')
        await own.press('Shift+F10')
        answer(False)
        await show_management()
        await remove.tap()
        await expect(menu).to_have_count(0)
        assert await read(LIB) == before and await read(TAGS) == tags

        # Missed storage event: same ID and name, different creation. No deletion by stale intent.
        await own.press('Shift+F10')
        await p.evaluate("""k=>{const rows=JSON.parse(localStorage.getItem(k));
            rows[0].createdAt++; localStorage.setItem(k, JSON.stringify(rows));}""", LIB)
        answer(True)
        await show_management()
        await remove.click()
        await expect(text(DENY).last).to_be_visible()
        assert (await read(LIB))[0]['createdAt'] == before[0]['createdAt'] + 1
        await p.reload()
        await p.get_by_role('tab', name='Thư viện', exact=True).click()
        await expect(own).to_be_visible()
        assert await read(TAGS) == tags
        await own.press('Shift+F10')
        answer(True)
        await show_management()
        await remove.click()
        await expect(own).to_have_count(0)
        await p.wait_for_function("k=>!JSON.parse(localStorage.getItem(k)).playlists['list-0']", arg=TAGS)
        assert len(tapped)==4 and all(NAME in q for q in tapped)
        assert await read(LIB) == before[1:]
        assert not errors, errors
        print(width, 'PASS failed pin, delete failure preserves tags and collection, cancel, ID reuse, retry', flush=True)

        if width == 320:
            await p.evaluate(LARGE_TEXT)
            empty = by(EMPTY + ', 0 bài')
            await empty.press('Shift+F10')
            await show_management()
            await expect(remove).to_be_visible()
            await remove.scroll_into_view_if_needed()
            box = await remove.bounding_box()
            assert box['x'] >= 0 and box['x'] + box['width'] <= 320 and box['height'] >= 44
            await capture('large')
            await p.keyboard.press('Escape')
            await expect(management).to_be_focused()
            await p.keyboard.press('Escape')
            await expect(empty).to_be_focused()
            print(width, 'PASS 2× text actions accessible and focus returns', flush=True)
    except Exception:
        print(errors, (await p.locator('body').inner_text())[-1200:])
        await capture('failure')
        raise
    finally:
        await p.context.close()


async def ask_without_autosending(browser, root):
    """The local menu stays usable offline. Activating DJ only opens a review."""
    p, errors = await setup(browser, root)
    calls = []

    async def fake_provider(route):
        headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
                   'Access-Control-Allow-Methods': 'POST, OPTIONS'}
        if route.request.method == 'OPTIONS':
            return await route.fulfill(status=204, headers=headers)
        calls.append(route.request.post_data_json)
        content = json.dumps({'reply': 'Tested listener response', 'searched': False, 'toolCallCount': 0})
        await route.fulfill(headers=headers, json={'choices': [{'finish_reason': 'stop', 'message': {'content': content}}]})

    try:
        await p.route('https://dj.invalid/**', fake_provider)
        config = dj_seed()
        del config[LIB], config[DJ_SESSIONS]
        await p.evaluate('f=>{for(let [k,v] of Object.entries(f))localStorage.setItem(k,JSON.stringify(v))}', config)
        await p.reload()
        await p.get_by_role('tab', name='Thư viện', exact=True).click()
        own = p.get_by_label(NAME + ', 1 bài', exact=True)
        await own.wait_for()
        await p.wait_for_timeout(420)
        original = await p.evaluate('k=>localStorage.getItem(k)', LIB)
        await hold(p, own)
        ask = p.get_by_label('Hỏi DJ về playlist này', exact=True)
        await expect(ask).to_be_visible()
        await p.context.set_offline(True)
        await expect(ask).to_have_count(0)
        await expect(p.get_by_label('Ghim lên đầu', exact=True)).to_be_visible()
        await p.context.set_offline(False)
        await expect(ask).to_be_visible()
        await ask.click()
        await expect(p.get_by_test_id('ai-dj-picked-chip')).to_contain_text(NAME)
        assert not calls
        question = 'Điều gì hợp với tên này?'
        await p.get_by_label('Tin nhắn cho DJ', exact=True).fill(question)
        await p.get_by_label('Gửi câu hỏi kèm mục này', exact=True).click()
        await p.get_by_text('Tested listener response', exact=True).wait_for()
        assert len(calls) == 1 and not calls[0].get('tools')
        msg = json.loads(calls[0]['messages'][-1]['content'])
        assert msg == dict(question=question, selectedItem=dict(kind='playlist', title=NAME))
        assert all(k not in json.dumps(calls[0], ensure_ascii=False) for k in ['list-0', 'Bản thu 0', 'Nhi', 'itunes-75400'])
        assert not errors and await p.evaluate('window.plays') == 0
        assert await p.evaluate('k=>localStorage.getItem(k)', LIB) == original
        print('PASS offline menus, reconnect and ask without autosending, title-only scope and no playback change')
    finally:
        await p.context.close()


async def run(args):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium, args=['--disable-dev-shm-usage'])
        try:
            await ask_without_autosending(browser, args.export.resolve())
            for width in (390, 320):
                await exercise(browser, args.export.resolve(), width, args.screenshots)
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--screenshots', type=Path)
    asyncio.run(run(parser.parse_args()))
