"""Check the real playlist removal and Undo controls against cross-tab writes."""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright
from ai_dj_playlist_interleave_smoke import library
from ai_dj_recipes_recovery_smoke import Fixture, LIB, read


async def exercise(root, executable):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable)
        context = await browser.new_context(viewport={'width': 390, 'height': 844})
        fixture = Fixture(root.resolve(), context)
        await fixture.start()
        side = await fixture.home()
        row = (await read(side, LIB))[0]
        tracks = [dict(id=t, title=t, artist='Artist', album='Album', durationSec=180,
                       artworkUrl='', previewUrl='') for t in ['Song A', 'Song B', 'Song C']]
        row.update(tracks=tracks[:2], trackIds=['Song A', 'Song B'])

        async def persist(value):
            await side.evaluate('([k,p])=>localStorage.setItem(k, JSON.stringify([p]))', [LIB,value])

        await persist(row)
        page = await library(fixture)
        await page.get_by_label('My saved set,', exact=False).first.click()
        track_filter = page.get_by_label('Lọc bài trong danh sách', exact=True)
        await track_filter.fill('song b')
        await page.get_by_text('Song A', exact=True).wait_for(state='hidden')
        await page.get_by_text('Song B', exact=True).wait_for()
        await track_filter.fill('no match')
        await page.get_by_text('Không có bài nào khớp bộ lọc', exact=True).wait_for()
        await page.get_by_label('Xoá bộ lọc bài', exact=True).click()
        await page.get_by_text('Song A', exact=True).wait_for()
        await page.get_by_label('Chọn bài', exact=True).click()
        remove = page.get_by_role('dialog').get_by_text('Xoá', exact=True)
        undo = page.get_by_label('Hoàn tác', exact=True)

        async def remove_a():
            await page.get_by_text('Song A', exact=True).click()
            await remove.click()
            await undo.wait_for()
            assert (await read(page, LIB))[0]['trackIds'] == ['Song B']

        await remove_a()
        await undo.click()
        await page.get_by_text('Song A', exact=True).wait_for()
        assert (await read(page, LIB))[0]['trackIds'] == ['Song A', 'Song B']
        await remove_a()
        concurrent = dict(row, tracks=tracks[1:], trackIds=['Song B', 'Song C'])
        await persist(concurrent)
        await page.get_by_text('Song C', exact=True).wait_for()
        await undo.click()
        await page.wait_for_function("""k => document.body.textContent.includes('Không thể hoàn tác.')
            || !JSON.parse(localStorage.getItem(k))[0].trackIds.includes('Song C')""", arg=LIB)
        actual = (await read(page, LIB))[0]['trackIds']
        assert actual == concurrent['trackIds'], f'Undo overwrote the later edit: {actual}'
        await page.get_by_text('Không thể hoàn tác. Hãy kiểm tra danh sách bài hiện tại.', exact=True).wait_for()
        assert (await read(page, LIB))[0]['trackIds'] == concurrent['trackIds']
        await page.evaluate('k=>window.failKey=k', LIB)
        await page.get_by_text('Song B', exact=True).click()
        await remove.click()
        await page.get_by_text('Không thể xoá bài. Hãy kiểm tra playlist rồi thử lại.', exact=True).wait_for()
        assert (await read(page, LIB))[0]['trackIds'] == concurrent['trackIds']
        await page.evaluate('window.failKey=null')
        await remove.click()
        await undo.wait_for()
        assert (await read(page, LIB))[0]['trackIds'] == ['Song C']
        await track_filter.wait_for()
        await browser.close()
        print('PASS original order restored, later edit preserved, failed removal retried from selection.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium', default='/tmp/chromium')
    args = parser.parse_args()
    asyncio.run(exercise(args.export, args.chromium))
