"""Offline, real controls: Collection stack, sort, filtered selections, Save, creation and failed writes.
python scripts/tests/collection_path_smoke.py WEB_EXPORT [--chromium /path/to/chromium]
"""
import argparse
import asyncio
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect

LIB = '@holysic/playlists_v1'
PREFS = '@holysic/preferences_v1'


async def exercise(browser, root):
    page = await browser.new_page(viewport={'width': 320, 'height': 640}, has_touch=True, service_workers='block')
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(15000)

    async def route(r):
        url = urlsplit(r.request.url)
        f = (root / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
        if url.hostname != 'listen.invalid' or not f.is_relative_to(root) or not f.is_file():
            return await r.abort()
        await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')

    await page.route('**/*', route)
    await page.add_init_script("""(() => {
      const track = (title,id) => ({id, title, artist:'Ngân Hà', album:'Đường xa', source:'itunes',
                                    durationSec:180, artworkUrl:'', previewUrl:''});
      const list = (name,id,tracks) => ({name,id,createdAt:11,updatedAt:22,tracks,trackIds:tracks.map(t=>t.id)});
      const a=list('Mở nắng','a',[track('Ước mơ 02','itunes-222'),track('Ước mơ 01','itunes-111')]);
      const b=list('Lặng gió','b',[track('Thu','itunes-333')]);
      const lib='@holysic/playlists_v1';
      if (!localStorage.getItem(lib)) {
        localStorage.setItem(lib,JSON.stringify([a,b]));
        localStorage.setItem('@holysic/preferences_v1',JSON.stringify({language:'vi',launchAnimation:'off'}));
        localStorage.setItem('@holysic/tags_v1',JSON.stringify({v:1,tags:[
          {id:'summer',name:'Mùa hè',createdAt:1,color:'#FDD37B'}],
          playlists:{a:['summer'],b:['summer']},songs:{}}));
      }
      const set=Storage.prototype.setItem;
      window.attempts=[];
      Storage.prototype.setItem=function(k,v){
        if(k===lib){
          window.attempts.push(JSON.parse(v));
          if(window.failSaves)throw new DOMException('Simulated storage full','QuotaExceededError');
        }
        return set.call(this,k,v);
      };
    })()""")
    await page.goto('https://listen.invalid/')
    text = lambda s: page.get_by_text(s, exact=True)
    by = lambda s: page.get_by_label(s, exact=True)
    read = lambda key: page.evaluate('k=>JSON.parse(localStorage.getItem(k))', key)
    library = page.get_by_role('tab', name='Thư viện', exact=True)
    await text('Bỏ qua').or_(library).first.wait_for()
    if await text('Bỏ qua').is_visible():
        await text('Bỏ qua').click()
    await library.click()
    await text('Danh sách phát').click()
    await text('Mở nắng').last.click()
    query = by('Lọc bài trong danh sách')
    await query.click()
    await page.keyboard.type('uoc mo', delay=45)
    await expect(query).to_have_value('uoc mo')
    await expect(query).to_be_focused()
    await by('Sắp xếp: Mặc định').click()
    await by('Tên A–Z').click()
    await by('Sắp xếp: Tên A–Z').wait_for()
    tag = by('Thẻ Mùa hè, mở')
    await tag.click()
    playlist = by('Lặng gió')
    await playlist.last.click()
    await by('Gỡ khỏi playlist: Thu').wait_for()
    await by('Quay lại').click()
    await expect(playlist.last).to_be_focused()
    await page.keyboard.press('Escape')
    await expect(tag).to_be_focused()
    await expect(query).to_have_value('uoc mo')
    await by('Sắp xếp: Tên A–Z').wait_for()
    await expect(page.get_by_role('dialog')).to_have_count(1)

    await by('Chọn bài').click()
    await query.fill('02')
    await text('Ước mơ 02').click()
    await query.fill('01')
    await text('Ước mơ 01').click()
    await text('2 đã chọn · 1 ngoài bộ lọc').wait_for()
    confirmations = []

    async def decline(dialog):
        confirmations.append(dialog.message)
        await dialog.dismiss()

    page.once('dialog', decline)
    await page.get_by_test_id('collection-actions').get_by_text('Xoá', exact=True).click()
    assert len(confirmations) == 1 and '1 bài ngoài bộ lọc' in confirmations[0], confirmations
    assert len((await read(LIB))[0]['tracks']) == 2
    await text('Vào playlist').click()
    field = page.get_by_test_id('playlist-add-name')
    await field.fill('Mùa thu, bản thu 1')
    await page.set_viewport_size({'width':320, 'height':350})
    await expect(field).to_be_in_viewport(ratio=0.95)
    await page.evaluate('window.failSaves=true')
    create = page.get_by_test_id('playlist-add-create')
    await create.click()
    await page.wait_for_function('window.attempts.length > 0')
    await expect(field).to_have_value('Mùa thu, bản thu 1')
    await expect(create).to_be_enabled()
    assert len(await read(LIB)) == 2
    await page.evaluate('window.failSaves=false; window.attempts=[]')
    await create.click()
    await field.wait_for(state='detached')
    saved = await read(LIB)
    assert len(saved) == 3 and saved[0]['trackIds'] == ['itunes-111','itunes-222']
    assert saved[1]['trackIds'] == ['itunes-222','itunes-111']
    assert await page.evaluate('window.attempts.length') == 1
    await query.fill('no match')
    await text('Không có bài nào khớp bộ lọc').wait_for()
    await by('Xong').click()  # No matches must not trap selection mode.
    await by('Quay lại').click()
    await query.wait_for(state='detached')
    add=by('Thêm playlist')
    if await add.is_visible():await add.click()
    await by('Tạo playlist mới').click()
    title = by('Tên danh sách phát')
    await title.fill('Lá mới')
    await title.press('Enter')
    await expect(by('Mô tả')).to_be_focused()
    await by('Tên người tạo playlist').fill('Thu An')
    await page.evaluate('window.failSaves=true;window.attempts=[]')
    await text('Tạo ngay').click()
    await page.wait_for_function('window.attempts.length>0')
    await expect(page.get_by_role('button',name='Tạo ngay',exact=True)).to_be_enabled()
    await expect(title).to_have_value('Lá mới')
    assert len(await read(LIB)) == 3
    assert (await read(PREFS)).get('playlistCreator') != 'Thu An'
    await page.evaluate('window.failSaves=false')
    await text('Tạo ngay').click()
    await title.wait_for(state='detached')
    await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.playlistCreator==='Thu An'", arg=PREFS)
    saved = await read(LIB)
    assert len(saved) == 4 and saved[0]['name'] == 'Lá mới' and saved[0]['creator'] == 'Thu An'
    assert saved[0]['tracks'] == []
    await page.reload()
    await library.wait_for()
    assert await read(LIB) == saved
    assert not errors, errors
    await page.close()
    print('PASS: nested Back/focus, sort, cross-filter selection, atomic retry, no-match escape, creator only on save, reload.')


async def run(options):
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=options.chromium, args=['--disable-dev-shm-usage'])
        try:
            await exercise(b, options.web.resolve())
        finally:
            await b.close()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('web',type=Path)
    p.add_argument('--chromium')
    asyncio.run(run(p.parse_args()))
