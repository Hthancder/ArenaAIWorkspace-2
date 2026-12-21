"""Play a local track, size, switch, idle and close the cover stage in an exported build.
python scripts/tests/full_cover38_smoke.py WEB_EXPORT OUT --chromium /path/to/chromium
Chromium + ffmpeg; no network, device sensors, provider calls or native timing claims.
"""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from liquid_smoke import open_player
from lyrics_reading37_smoke import lyrics

async def enter_cover(page):
    await page.get_by_label('Tuỳ chọn bài hát', exact=True).last.tap()
    await page.get_by_text('Toàn màn hình', exact=True).last.tap()
    await page.get_by_test_id('full-cover-art').wait_for()
    await page.wait_for_timeout(450)

async def play(browser, root, out, width, variant):
    page, errors = await open_player(browser,root,out,width,variant,sidecar=lyrics(),
        preferences={'playerStyle': 'LIQUID' if width == 320 else 'FLAGSHIP',
                     'fullCoverDepth': variant == 'reduce'},has_touch=True)
    page.set_default_timeout(7000)
    tag = page.get_by_test_id
    button = lambda n: page.get_by_label(n,exact=True).last
    light = tag('full-cover-light')
    reflection = tag('full-cover-reflection')
    wait = page.wait_for_timeout

    async def shot(name):
        await wait(310)
        await page.screenshot(path=out / f'{variant}-{name}.png')
        assert not errors, errors

    async def layout(wide):
        boxes = [await tag(n).bounding_box() for n in ('full-cover-art','full-subtitles','full-transport')]
        a,l,t = boxes
        assert a and l and t, boxes
        assert l['y'] + l['height'] <= t['y']+1, boxes
        if wide:
            assert a['x'] + a['width'] < min(t['x'],l['x']), boxes
        else:
            assert a['y'] + a['height'] < l['y'], boxes
        assert not await tag('full-video-status').count()
        assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    try:
        await enter_cover(page)
        await layout(False)
        # A setting restored from iOS must not create a fake depth effect in web builds.
        assert not await tag('full-cover-accent').count()
        await shot('portrait')
        if variant == 'level':
            assert not await light.count() and not await reflection.count()
        else:
            assert await light.count() == 1
            assert await reflection.count() == int(variant != 'missing')
        if variant == 'missing':
            assert not await tag('full-cover-art').locator('img').count()
        else:
            await expect(tag('full-cover-art').locator('img')).to_have_count(1)
        if variant in ('reduce','quiet'):
            assert not await light.evaluate('el=>el.getAnimations().length')
        if variant in ('day','reduce'):
            await button('Hiệu ứng bìa').tap()
            assert not await tag('full-depth').count()
            for mode in ('off','light','mirror','both'):
                choice = tag('full-option-'+mode)
                await choice.tap()
                await expect(choice).to_have_attribute('aria-checked','true')
                assert await light.count() == int(mode in ('light','both'))
                assert await reflection.count() == int(mode in ('mirror','both'))
                await shot(mode)
            # The foreground image remains stable while the compositor scales the wash.
            probe = await tag('full-cover-stage').evaluate("""async el=>{
              let writes=0,observer=new MutationObserver(changes=>{writes+=changes.length});
              const light=el.querySelector('[data-testid=full-cover-light]');
              const image=el.querySelector('[data-testid=full-cover-art] img');
              observer.observe(el,{attributes:true,childList:true,subtree:true});
              let transforms=new Set(),start=music.currentTime;
              for(let i=0;i<20;++i){await new Promise(r=>setTimeout(r,100));
                transforms.add(getComputedStyle(light).transform)}
              observer.disconnect();
              return [writes,transforms.size,music.currentTime-start,image.isConnected];
            }""")
            print('sample',variant,'stage DOM changes, transforms, audio seconds, sleeve attached:',probe,flush=True)
            assert probe[0] == 0 and probe[2] > 1.5 and probe[3]
            assert (probe[1] > 4 if variant=='day' else probe[1]==1)
            await tag('full-cover-effects').get_by_text('Xong',exact=True).tap()
            await button('Tạm dừng').tap()
            await page.wait_for_function('music.paused')
            await wait(340)
            assert not await light.evaluate('el=>el.getAnimations().length')
            await button('Phát').tap()
            await page.wait_for_function('!music.paused')
            await button('Hiệu ứng bìa').tap()
            await page.set_viewport_size(dict(width=844 if width==390 else 568,height=width))
            await shot('rotating')
            await tag('full-cover-effects').get_by_text('Xong',exact=True).tap()
            await wait(460)
            await layout(True)
            await shot('wide')
            await button('Phụ đề lời bài hát').tap()
            await expect(tag('full-subtitles')).to_have_count(0)
            await button('Phụ đề lời bài hát').tap()
            await expect(tag('full-subtitles')).to_have_count(1)
            await button('Hiệu ứng bìa').tap()
            await tag('full-option-mirror').tap()
            await tag('full-cover-effects').get_by_text('Xong',exact=True).tap()
            await page.wait_for_function("""JSON.parse(localStorage.getItem('@holysic/preferences_v1')).fullCoverEffect==='mirror'""")
            await button('Thu nhỏ').tap()
            await expect(tag('full-cover-stage')).to_have_count(0)
            await page.set_viewport_size(dict(width=width,height=844 if width==390 else 568))
            await wait(610)
            await enter_cover(page)
            assert not await light.count() and await reflection.count() == 1
            await page.touchscreen.tap(width//2,135)
            await wait(400)
            await expect(tag('full-transport').locator('..')).to_have_attribute('aria-hidden','true')
            await page.touchscreen.tap(width//2,135)
            await wait(280)
            await button('Thu nhỏ').tap()
            await expect(tag('full-cover-stage')).to_have_count(0)
        assert await page.evaluate('music===originalMusic && !music.paused && starts <= startCount+1')
        assert not errors,errors
        print('PASS',variant,await page.evaluate('[music.currentTime,starts]'),flush=True)
    except Exception:
        await page.screenshot(path=out / f'{variant}-failure.png')
        raise
    finally:
        await page.close()

async def main(args):
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=[
            '--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        for pair in [('day','reduce'),('quiet','missing'),('level','bright')]:
            await asyncio.gather(*(play(b,args.root.resolve(),args.out,390 if i==0 else 320,v)
                                    for i,v in enumerate(pair)))
        await b.close()

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',required=True)
    asyncio.run(main(parser.parse_args()))
