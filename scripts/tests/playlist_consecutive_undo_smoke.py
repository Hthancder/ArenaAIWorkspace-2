"""Two identical removal receipts in rapid succession must undo the latest row only."""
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
        row.update(tracks=tracks, trackIds=[t["id"] for t in tracks])

        async def persist(value):
            await side.evaluate('([k,p])=>localStorage.setItem(k, JSON.stringify([p]))', [LIB,value])

        await persist(row)
        page = await library(fixture)
        await page.get_by_label('My saved set,', exact=False).first.click()
        await page.get_by_label('Chọn bài', exact=True).click()
        remove = page.get_by_role('dialog').get_by_text('Xoá', exact=True)
        undo = page.get_by_label('Hoàn tác', exact=True)

        for title in ['Song A','Song B']:
            await page.get_by_text(title,exact=True).click()
            await remove.click()
            await page.get_by_text(title,exact=True).wait_for(state='hidden')
            await undo.wait_for()
            print('Removed',title, (await read(page,LIB))[0]['trackIds'])
        await undo.click()
        await page.get_by_text('Song B',exact=True).wait_for()
        ids=(await read(page,LIB))[0]['trackIds']
        print('After Undo latest item',ids)
        assert ids==['Song B','Song C'], ids
        await browser.close()

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium', default='/tmp/chromium')
    args = parser.parse_args()
    asyncio.run(exercise(args.export, args.chromium))
