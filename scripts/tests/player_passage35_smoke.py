"""Player → time → phrase / exact seek, using the same private player as Liquid.
No provider or internet: sidecar LRC plus an in-memory generated MP3.
"""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from liquid_smoke import open_player, FILE
from lyrics_find_smoke import LINES


async def scenario(browser, root, width, style, out, before=False):
    timed=style!='POSTER'
    lrc='\n'.join(f'[00:{i*5:02d}.00]'+line for i,line in enumerate(LINES)) if timed else None
    opts=dict(playerStyle=style,lyricsOffsets={'lf:'+FILE:1500})
    p,errors=await open_player(browser,root,out,width,'day' if width>320 else 'reduce',
        sidecar=lrc,preferences=opts,device_scale_factor=1.5,has_touch=True)
    p.set_default_timeout(6000)
    tag=f'{style}-{width}'
    tid=p.get_by_test_id; label=lambda name:p.get_by_label(name,exact=True).last
    async def shot(name):
        if out: await p.screenshot(path=out/f'{tag}-{name}.png')
    async def clock():
        return await p.evaluate('music.currentTime')
    async def drag(progress, mode, shot_name):
        bar=label('Tiến độ bài hát')
        await expect(bar).to_be_in_viewport()
        box=await bar.bounding_box()
        x,y=box['x'],box['y']+box['height']/2
        at=await clock()
        await p.mouse.move(x+box['width']*.11,y)
        await p.mouse.down()
        await p.mouse.move(x+box['width']*progress,y,steps=7)
        await p.wait_for_timeout(220)
        assert abs(await clock()-at)<.06, 'seek before release'
        await shot(shot_name)
        if not before:
            lens=tid('seek-lens')
            if mode=='off': await expect(lens).to_have_count(0)
            else:
                await expect(lens).to_be_in_viewport()
                if mode=='lyrics':await expect(lens).to_contain_text(LINES[4])
                else: assert 'Gió' not in await lens.inner_text()
        await p.mouse.up()
        await p.wait_for_timeout(440)
        assert abs(await clock()-progress*126)<1.4,(progress,await clock())
        await expect(tid('seek-lens')).to_have_count(0)
    try:
        await p.context.set_offline(True)
        await p.get_by_role('dialog').get_by_label('Tạm dừng',exact=True).last.click()
        await p.wait_for_function('music.paused')
        await p.wait_for_timeout(450)
        await shot('player')
        await drag(.186,'lyrics' if timed else 'clock','drag')
        if before:
            assert not await tid('passage-open').count()
            return
        if style=='LIQUID':
            # Real touch cancellation, followed by keyboard seeking: a cancelled
            # touch must not change the clock or strand the gesture lock.
            bar=label('Tiến độ bài hát')
            box=await bar.bounding_box()
            cdp=await p.context.new_cdp_session(p)
            async def touch(kind,x=None):
                points=[] if x is None else [dict(x=box['x']+x*box['width'],y=box['y']+box['height']/2)]
                await cdp.send('Input.dispatchTouchEvent',dict(type=kind,touchPoints=points))
            paused=await clock()
            await touch('touchStart',.54)
            await touch('touchMove',.73)
            await expect(tid('seek-lens')).to_be_in_viewport()
            await touch('touchCancel')
            await expect(tid('seek-lens')).to_have_count(0)
            await p.wait_for_timeout(320)
            assert abs(await clock()-paused)<.06
            await bar.press('ArrowRight')
            await p.wait_for_timeout(420)
            assert abs(await clock()-(paused+10))<.1
            await bar.press('ArrowLeft')
            await p.wait_for_timeout(420)
            assert abs(await clock()-paused)<.1
        await label('Hiện thời gian còn lại').click()
        await label('Hiện tổng thời lượng').click()
        await tid('passage-open').tap()
        await tid('passage-commit').wait_for()
        old=await clock()
        await p.wait_for_timeout(350)
        await shot('opened')
        if timed:
            await expect(tid('lyrics-hit-4')).to_contain_text(LINES[4])
            assert 'Mốc đang xem' in await tid('lyrics-hit-4').get_attribute('aria-label')
        await tid('passage-forward').click()
        await expect(tid('passage-commit')).to_contain_text('0:33')
        await tid('passage-back').click()
        await expect(tid('passage-commit')).to_contain_text('0:23')
        query=tid('lyrics-find-input')
        for wrong in ['1:60','9:00','1:0']:
            await query.fill(wrong)
            await expect(tid('passage-commit')).to_have_count(0)
        await query.fill('1:03')
        await expect(tid('passage-commit')).to_contain_text('1:03')
        await shot('clock')
        assert abs(await clock()-old)<.06
        await tid('passage-commit').tap()
        await expect(query).to_have_count(0)
        await p.wait_for_function('Math.abs(music.currentTime-63)<.06 && music.paused')
        await p.wait_for_timeout(550)
        if timed:
            await tid('passage-open').tap()
            await query.fill('duong ve')
            await expect(p.get_by_text('2 kết quả',exact=True)).to_be_visible()
            await p.wait_for_timeout(400)
            await shot('matches')
            await query.fill('hien dem nghe')
            await expect(tid('lyrics-hit-9')).to_contain_text(LINES[10])
            await expect(tid('lyrics-hit-1')).to_have_count(0)
            assert abs(await clock()-63)<.06
            await tid('lyrics-hit-9').tap()
            await expect(query).to_have_count(0)
            await p.wait_for_function('Math.abs(music.currentTime-46.5)<.06 && music.paused')
            await p.wait_for_timeout(450)
            await tid('passage-open').tap()
            await tid('passage-back').tap()
            await label('Đóng tìm đoạn nhạc').tap()
            await expect(query).to_have_count(0)
            assert abs(await clock()-46.5)<.06
        if style=='FLAGSHIP':
            await p.wait_for_timeout(500)
            await label('Giao diện tối giản').click(delay=680)
            await label('Tùy chỉnh và mẫu').click()
            await p.get_by_text('Thời gian',exact=True).last.click()
            await p.get_by_text('Áp dụng · ',exact=False).last.click()
            await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
            await p.get_by_text('Thời gian',exact=True).last.scroll_into_view_if_needed()
            await shot('custom')
            await label('Đóng').click()
            await p.wait_for_timeout(450)
            await drag(.186,'clock','time-only')
            await label('Giao diện tối giản').click(delay=680)
            await label('Tùy chỉnh và mẫu').click()
            await p.get_by_text('Tắt',exact=True).last.click()
            await p.get_by_text('Áp dụng · ',exact=False).last.click()
            await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
            await label('Đóng').click()
            await p.wait_for_timeout(450)
            await drag(.19,'off','off')
        assert await p.evaluate('music.paused && window.music===originalMusic && window.starts===window.startCount')
        assert not errors,errors
        print('PASS',tag,flush=True)
    except Exception:
        await shot('failure')
        raise
    finally:
        await p.context.close()


async def main(a):
    if a.out:a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        try:
            for width in a.width:
                for style in a.style:
                    await scenario(b,a.export.resolve(),width,style,a.out,a.baseline)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('export',type=Path)
    a.add_argument('--chromium',default='/usr/bin/chromium')
    a.add_argument('--baseline',action='store_true')
    a.add_argument('--out',type=Path)
    a.add_argument('--width',type=int,nargs='+',default=[390,320])
    a.add_argument('--style',nargs='+',default=['FLAGSHIP','LIQUID','POSTER'])
    asyncio.run(main(a.parse_args()))
