"""Queue affordances in the app's actual split Player, with a synthetic 21-track shelf."""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright,expect

from library_download_continuity_smoke import SCALE
from queue_continuity45_smoke import player


async def run(b,a):
    ctx,p,errors = await player(b,a.web.resolve(),320)
    tag=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True).last
    queue=tag('queue-tracks')
    async def snap(name):
        await p.wait_for_timeout(280)
        await p.screenshot(path=a.out/(name+'.png'))
    async def hit(el):
        # No automatic Playwright scrolling when testing a visible layout.
        return await el.evaluate('''e=>{
          const r=e.getBoundingClientRect(),a=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return e.contains(a)&&r.width>=43.9&&r.height>=43.9;
        }''')
    try:
        await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden')
        await p.evaluate('window.initial=song;window.initialStarts=starts;song.playbackRate=.5')
        await label('Hàng chờ').tap()
        await queue.wait_for()
        await snap('upright')
        await p.set_viewport_size(dict(width=568,height=320))
        await snap('wide')
        now=tag('queue-row-3')
        width=(await now.bounding_box())['width']
        status=await now.get_by_text('Nắng cuối ngày',exact=True).evaluate('e=>[e.clientWidth,e.scrollWidth]')
        await tag('queue-options').tap()
        await snap('tools')
        available=await hit(tag('queue-jukebox'))
        print('Current title: client / content',status,'track width',width,'Jukebox reachable',available)
        if a.before:return
        assert status[0]>=status[1]-1 and available
        for el in (label('Lưu playlist'),label('Xem trước xoá 17 bài sau')):
            assert await hit(el)
        await p.keyboard.press('Escape')
        await expect(tag('queue-options')).to_be_focused()
        await expect(tag('queue-jukebox')).to_have_count(0)
        for el in (tag('queue-options'),label('Tìm trong hàng chờ'),tag('queue-select-upcoming'),
                   tag('sessions-queue'),tag('queue-row-4'),tag('queue-grip-4'),tag('queue-remove-4')):
            assert await hit(el),(await el.get_attribute('aria-label'), await el.bounding_box())
        await expect(tag('queue-row-5').get_by_text('Studio',exact=False)).to_be_visible()
        await label('Tìm trong hàng chờ').tap()
        field=label('Tìm bài trong hàng chờ')
        result=tag('queue-match-details')
        await field.fill('mua qua pho')
        await expect(result).to_contain_text('Studio')
        await snap('same-title')
        for key,edition in [('ArrowDown','Mộc'),('ArrowUp','Studio'),('Enter','Mộc'),('Shift+Enter','Studio')]:
            await field.press(key)
            await expect(result).to_contain_text(edition)
            await expect(field).to_be_focused()
        await field.press('Escape')
        await expect(label('Tìm trong hàng chờ')).to_be_focused()
        await p.locator('body').evaluate(SCALE)
        await p.wait_for_timeout(360)
        await snap('wide-type')
        for el in (label('Tìm trong hàng chờ'),tag('queue-select-upcoming'),tag('sessions-queue')):
            assert await hit(el),(await el.get_attribute('aria-label'), await el.bounding_box())
        await p.set_viewport_size(dict(width=320,height=568))
        await snap('upright-type')
        assert await p.evaluate('song===initial&&!song.paused&&starts===initialStarts')
        assert not errors,errors
        print('PASS queue visible actions, duplicate keyboard search both directions, 2× text, same media')
    except Exception:
        await snap('error')
        raise
    finally:
        await ctx.close()


async def main():
    args=argparse.ArgumentParser()
    args.add_argument('web',type=Path)
    args.add_argument('out',type=Path)
    args.add_argument('--before',action='store_true')
    args.add_argument('--chromium',required=True)
    a=args.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:await run(b,a)
        finally:await b.close()

if __name__=='__main__':asyncio.run(main())
