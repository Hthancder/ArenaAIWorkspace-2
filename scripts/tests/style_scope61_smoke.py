"""Style Studio scope conflicts on a pinned local recording in the real web app.
python scripts/tests/style_scope61_smoke.py WEB OUT --chromium BIN [--before]
"""
import argparse
import asyncio
import re
from pathlib import Path

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
from player_fixture61 import player


async def scenario(browser,a,width):
    print('Open pinned Style Studio',width,flush=True)
    ctx,p,errors=await player(browser,a.web.resolve(),width,timeout=44000,overrides={'vocalTail':'off','seekPreview':'clock'})
    p.set_default_timeout(24000)
    tag=p.get_by_test_id
    label=lambda name:p.get_by_label(name,exact=True).last
    button=lambda name:p.get_by_role('button',name=name,exact=True).last
    text=lambda name:p.get_by_text(name,exact=True).last

    async def shot(mark):
        await p.wait_for_timeout(220)
        await p.screenshot(path=a.out/(str(width)+'-'+mark+'.png'),animations='disabled')

    async def placement(c):
        await c.scroll_into_view_if_needed()
        d=await c.evaluate("""e=>{
          const b=e.getBoundingClientRect(), h=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          return [b.width,b.height,b.top,b.bottom,e.contains(h)];
        }""")
        assert d[0]>=44 and d[1]>=44 and d[2]>=-.5 and d[3]<=await p.evaluate('innerHeight + .5') and d[4],d

    async def store():
        return await p.evaluate('JSON.parse(localStorage.getItem("@holysic/preferences_v1")).playerLooks')

    try:
        print('Player ready',width,flush=True)
        await p.evaluate('window.original=song;window.runs=starts')
        await label('Tạm dừng').tap()
        await p.wait_for_function('song.paused')
        await label('Tuỳ chọn bài hát').tap()
        await text('Kiểu').tap()
        scope=p.get_by_label(re.compile('^Áp dụng cho · ')).last
        await scope.wait_for()
        print('Studio ready',width,flush=True)
        await scope.tap()
        await label('Toàn ứng dụng').tap()
        await expect(scope).to_have_attribute('aria-label','Áp dụng cho · Toàn ứng dụng')
        await label('Tùy chỉnh và mẫu').tap()
        if not a.before:await button('Ấm').tap()
        await tag('ending-open').tap()
        if not a.before:
            await tag('ending-vocalTail').tap()
            await tag('ending-vocalTail-curtain').tap()
            await p.keyboard.press('Escape')
            await tag('ending-editor').wait_for(state='detached',timeout=5000)
            await expect(tag('ending-open')).to_be_focused()
            await label('Áp dụng · Toàn ứng dụng').wait_for()
            assert not (await store()).get('global'), 'Escape must not apply either draft'
            await tag('ending-open').tap()
        await tag('ending-vocalTail').tap()
        await tag('ending-vocalTail-curtain').tap()
        apply=label('Áp dụng · Toàn ứng dụng')
        await placement(apply)
        await shot('choose-ending')
        if not a.before:
            impact=tag('style-playback-impact')
            await expect(impact).to_contain_text('Hết lời')
            await expect(impact).to_contain_text('Tắt')
        await apply.tap()
        await tag('ending-editor').wait_for(state='detached')
        looks=await store()
        key=next(k for k in looks if k.startswith('song:'))
        assert looks['global']['vocalTail']=='curtain' and looks[key]['vocalTail']=='off',looks
        if not a.before:assert looks['global']['tone']=='warm',looks
        await shot('saved-global')
        if a.before:
            assert await tag('style-playback-impact').count()==0
            await button('Đã áp dụng · Hoàn tác').wait_for()
            print('BASE explicit global curtain saved, song override still Off after closing picker, no persistent receipt.',flush=True)
            return
        impact=tag('style-playback-impact')
        await expect(impact).to_contain_text('Hết lời')
        await expect(impact).to_contain_text('Tắt')
        await expect(impact).to_contain_text('Bài này')
        await expect(impact).not_to_contain_text('Bản thu')
        await expect(impact).to_have_attribute('aria-label',re.compile(r'Bản thu.*hòa âm riêng'))
        undo=button('Đã lưu · Hoàn tác')
        await placement(undo)
        if width==320:
            dialog=p.get_by_role('dialog').last
            await dialog.evaluate(SCALE)
            await p.set_viewport_size({'width':568,'height':320})
            await dialog.evaluate(SCALE)
            await placement(undo)
            await placement(scope)
            await shot('landscape-2x')
            await p.set_viewport_size({'width':320,'height':568})
        await undo.tap()
        await p.wait_for_function("()=>!JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks.global?.vocalTail")
        actual=await store()
        assert actual[key]=={'vocalTail':'off','seekPreview':'clock'} and not actual.get('global'),actual
        # Non-ending fields have the same rule; selecting a wider scope never silently
        # erases a more specific setting or pretends the current track changed.
        await button('Tắt').last.tap()
        await expect(impact).to_contain_text('Khi kéo thanh tua')
        await expect(impact).to_contain_text('Thời gian')
        await apply.tap()
        looks=await store()
        assert looks['global']['seekPreview']=='off' and looks[key]['seekPreview']=='clock',looks
        await expect(impact).to_contain_text('Thời gian')
        await shot('seek-scope')
        assert await p.evaluate('song===original&&song.paused&&starts===runs') and not errors,errors
        print('PASS',width,'Global endings/scrubbing preserved, explicit Song overrides survive apply and undo, no player restart.',flush=True)
    except Exception:
        print('FAIL',width,errors,(await p.locator('body').inner_text())[-600:],flush=True)
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,
            args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths: await scenario(b,a,width)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--widths',nargs='+',type=int,choices=(320,390),default=[320,390])
    asyncio.run(main(ap.parse_args()))
