"""Full-screen playback/visual check, exact Expo export in Chromium.
python scripts/tests/full_cover42_smoke.py WEB_EXPORT OUT --chromium /path/to/chromium [--baseline OLD_EXPORT]
"""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from liquid_smoke import open_player
from full_cover38_smoke import enter_cover

async def exercise(browser, root, out, label, width, reduced, *, baseline=False):
    page, errors = await open_player(browser, root.resolve(), out, width, 'reduce' if reduced else 'day',
        sidecar='[00:00]Nắng ở bên thềm\n[00:28]Mặt nước còn dịu\n[01:50]Bóng mây trên đồi',
        preferences={'playerStyle': 'FLAGSHIP', 'fullCoverEffect': 'both',
                     'playerLooks': {'global': {'ending': True, 'coverEnd': 'iris' if baseline or reduced else 'off'}}}, has_touch=True)
    page.set_default_timeout(9500)
    tag = page.get_by_test_id
    button = lambda n: page.get_by_label(n, exact=True).last
    prefix = f'{label}-{width}'
    stage = tag('full-cover-stage')
    async def shot(name):
        assert not errors, errors
        await page.screenshot(path=out / f'{prefix}-{name}.png')
    async def where():
        return await stage.evaluate("""el=>{
          const box=n=>{const e=document.querySelector('[data-testid='+n+']');const b=e?.getBoundingClientRect();
          return b && [b.x,b.y,b.width,b.height];};
          const shutter=el.querySelector('[data-testid=iris-top]');
          const fade=el.querySelector('[data-testid=ending-fade]');
          return {art:box('full-cover-art'),glow:box('full-cover-light'), reflection:box('full-cover-reflection'),
              words:box('full-subtitles'), transport:box('full-transport'), iris:shutter?shutter.getBoundingClientRect().bottom:null,
              fade:fade?+getComputedStyle(fade).opacity:null};
        }""")
    async def touch():
        await page.wait_for_timeout(480)
        if await tag('full-transport').locator('..').get_attribute('aria-hidden')=='true':
            await page.touchscreen.tap(width//2, 119)
            await page.wait_for_timeout(280)
    try:
        if not baseline and not reduced:
            # Choose the real per-song effect via the existing picker.
            await page.get_by_label('Giao diện tối giản',exact=True).click(delay=680)
            await page.get_by_label('Tùy chỉnh và mẫu',exact=True).click()
            await tag('ending-open').click()
            await tag('ending-coverEnd').click()
            await tag('ending-coverEnd-iris').click()
            await page.get_by_text('Áp dụng · ',exact=False).last.click()
            await page.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
            effects=await page.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks")
            assert effects['global']['coverEnd']=='off' and any(
                key.startswith('song:') and row.get('coverEnd')=='iris' for key,row in effects.items()),effects
            await shot('picker-apply')
            await page.get_by_label('Đóng',exact=True).last.click()
        await enter_cover(page)
        await expect(tag('full-cover-reflection')).to_have_count(1)
        await touch()
        normal = await where()
        assert normal['art'] and normal['words'] and normal['transport']
        await shot('playing')
        if baseline:
            assert normal['iris'] is None
        elif not reduced:
            assert normal['iris'] < normal['art'][1] + 2
            factor = normal['glow'][2]*normal['glow'][3] / (normal['art'][2] ** 2)
            # No claim about device/GPU time; just the size of the surface.
            assert factor < 4.9, factor
        probe = await stage.evaluate("""async el=>{
          let mutations=0;let ob=new MutationObserver(m=>mutations+=m.length);
          ob.observe(el,{attributes:true,subtree:true,childList:true});
          const t=music.currentTime;await new Promise(r=>setTimeout(r,1300));ob.disconnect();
          return [mutations,music.currentTime-t,music===originalMusic];
        }""")
        assert probe[0]==0 and probe[1]>1 and probe[2],probe
        await page.evaluate('music.playbackRate=.25;music.currentTime=music.duration-.57')
        await page.wait_for_timeout(540)
        await touch()
        tail = await where()
        await shot('tail')
        assert tail['words']==normal['words'] and tail['transport']==normal['transport']
        if baseline or reduced:
            assert tail['iris'] is None
        else:
            assert tail['iris'] > tail['art'][1] + 24, tail
            # Pause and seek back clear a partly closed sleeve every time.
            await button('Tạm dừng').tap()
            await page.wait_for_function('music.paused')
            await page.wait_for_timeout(260)
            assert (await where())['iris'] is None
            await shot('pause')
            await page.evaluate('music.currentTime=14;music.playbackRate=1')
            await button('Phát').tap()
            await page.wait_for_function('!music.paused && music.currentTime>=14')
            await page.wait_for_timeout(480)
            rewind = await where()
            assert rewind['iris'] < rewind['art'][1]+2
            await page.set_viewport_size({'width': 568, 'height': 320})
            await page.wait_for_timeout(680)
            wide=await where()
            assert wide['art'][0]+wide['art'][2] < min(wide['words'][0],wide['transport'][0])
            await shot('wide')
        print('PASS',label,width,'normal/final art, light surface, writes, audio delta:',
             normal['art'],normal['glow'],tail['iris'],probe,flush=True)
    except BaseException:
        await shot('error')
        raise
    finally:
        await page.close()

async def run(args):
    args.out.mkdir(exist_ok=True, parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        if args.baseline: await exercise(b,args.baseline,args.out,'before',390,False,baseline=True)
        await exercise(b,args.root,args.out,'after',390,False)
        await exercise(b,args.root,args.out,'reduce',320,True)
        await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--baseline',type=Path)
    asyncio.run(run(p.parse_args()))
