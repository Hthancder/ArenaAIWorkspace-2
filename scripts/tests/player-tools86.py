"""Same app playhead across Player tool index, minimal and exact recording."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SCALE
from player_reviews71_smoke import player,label,shot,keep_sound,same_sound,HIT

async def case(b,a,width):
    c,p,errors=await player(b,a,width)
    p.set_default_timeout(14500)
    t=p.get_by_test_id
    by=lambda s:label(p,s)
    tools=by('Tuỳ chọn bài hát')
    await keep_sound(p)
    try:
        await tools.press('Enter')
        await t('listening-sheet').wait_for()
        await shot(p,a,f'{width}-full')
        full=(await t('listening-sheet').bounding_box())['height']
        await by('Tối giản').press('Enter')
        await t('listening-sheet').wait_for(state='hidden')
        await tools.press('Enter')
        await t('listening-sheet').wait_for()
        await expect(by('Đầy đủ')).to_be_visible()
        await shot(p,a,f'{width}-minimal')
        compact=(await t('listening-sheet').bounding_box())['height']
        print('PLAYER_TOOL_HEIGHT',width,round(full,1),round(compact,1),flush=True)
        if not a.before:
            index=t('player-tool-index')
            await expect(index.get_by_role('heading',name='Màn hình',exact=True)).to_be_visible()
            await expect(index.get_by_role('heading',name='Phát nhạc',exact=True)).to_be_visible()
        await p.set_viewport_size({'width':568,'height':320})
        await t('listening-sheet').evaluate(SCALE)
        await shot(p,a,f'{width}-wide-minimal')
        for title in ('Hẹn giờ','Bài hát…'):
            node=by(title)
            await node.scroll_into_view_if_needed()
            hit=await node.evaluate(HIT)
            assert hit[2]>=44 and hit[3]>=44 and hit[4],(title,hit)
        await by('Bài hát…').press('Enter')
        await t('track-shortcuts').wait_for()
        if not a.before:
            open_details=t('track-info-disclosure')
            await open_details.press('Enter')
            await expect(t('track-info-copy')).to_contain_text('Nắng cuối ngày')
            await p.keyboard.press('Escape')
            await expect(open_details).to_be_focused()
        await p.keyboard.press('Escape')
        await t('track-shortcuts').wait_for(state='hidden')
        await expect(by('Đầy đủ')).to_be_visible()
        await by('Hẹn giờ').press('Enter')
        await t('listening-sheet').get_by_role('heading',name='Hẹn giờ tắt nhạc',exact=True).wait_for()
        await p.keyboard.press('Escape')
        await same_sound(p)
        assert not errors,errors
        print('PLAYER_TOOL_INDEX_KEEPS_AUDIO_AND_ROUTES',width,flush=True)
    finally:await c.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true')
    a=ap.parse_args();a.web=a.web.resolve();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),args=['--no-sandbox'])
        try:
            for width in (320,390):await case(b,a,width)
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
