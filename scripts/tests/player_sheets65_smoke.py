"""R65 listening tools • actual offline Player, same local media throughout.
Usage: python scripts/tests/player_sheets65_smoke.py EXPO_WEB OUT --chromium BIN [--before]
--before measures R64; a blocked baseline control may be invoked by keyboard to inspect its sheet.
"""
import argparse
import asyncio
import re
from pathlib import Path
from playwright.async_api import async_playwright, expect
import player_fixture61 as fixture
from player_rail65_smoke import seed, SCALE

BOX="""el=>{
  const {x,y,width,height}=el.getBoundingClientRect();
  const reach=el.contains(document.elementFromPoint(x+width/2,y+height/2));
  const ok=x>=-.5&&y>=-.5&&x+width<=innerWidth+.5&&y+height<=innerHeight+.5;
  return [Math.round(x),Math.round(y),Math.round(width),Math.round(height),reach&&ok];
}"""


async def check(b,a,case):
    day=case in ('day','large')
    seed('light' if day else 'dark')
    ctx,p,errors=await fixture.player(b,a.web.resolve(),390 if day else 320,timeout=30000)
    p.set_default_timeout(12000)
    d=p.get_by_role('dialog').last
    label=lambda s:d.get_by_label(s,exact=True).last
    tag=p.get_by_test_id
    text=lambda s:d.get_by_text(s,exact=True).last
    sleep=tag('hs-personal-deck-sleep')
    custom=label('Tuỳ chỉnh giờ và phút')
    tools=label('Tuỳ chọn bài hát')
    close=label('Đóng')
    diag=label('Đường phát · Bản tải về')
    more=label('Thêm 1 phút')
    less=label('Bớt 1 giờ')
    start=d.get_by_text(re.compile('^Bắt đầu ·')).last
    extend=label('Thêm 10 phút')
    stop=text('Tắt hẹn giờ') if a.before else label('Tắt hẹn giờ')
    async def shot(name,controls):
        await p.wait_for_timeout(375)
        if case=='large':
            await d.evaluate(SCALE)
            await p.wait_for_timeout(260)
            # Include the one-line title if the stage compacted.
            await d.evaluate(SCALE)
            await p.wait_for_timeout(180)
        await p.screenshot(path=a.out/f'{case}-{name}.png',animations='disabled')
        boxes=[await el.evaluate(BOX) for el in controls]
        print(case,name,boxes,flush=True)
        assert await p.evaluate('song===original&&!song.paused&&starts===initialStarts')
        if not a.before:
            await expect(tag('listening-sheet')).to_be_visible()
            await check_hit(label('Xong') if name=='tools' else close)
            issues=await tag('listening-sheet').evaluate("""d=>Array.from(d.querySelectorAll('[role=button]')).flatMap(e=>{
              const r=e.getBoundingClientRect();
              const overlap=[...e.querySelectorAll('[dir=auto]')].some(t=>t.scrollWidth>t.clientWidth+1);
              if (r.width<43.5||r.height<43.5||overlap) return [[e.innerText,r.width,r.height,overlap]];
              return [];
            })""")
            assert not issues,(case,name,issues)
            if name in ('presets','custom','active'):
                assert all(box[-1] for box in boxes),(case,name,boxes)

    async def check_hit(el):
        await el.scroll_into_view_if_needed()
        x,y,w,h,hit=await el.evaluate(BOX)
        assert min(w,h)>=44 and hit,(el,x,y,w,h,hit)

    async def tap(el):
        if a.before and not (await el.evaluate(BOX))[-1]:
            await el.press('Enter')
        else:
            if not a.before:
                await check_hit(el)
            await el.tap()

    async def open_pane(el):
        if case=='day':
            await el.press('Enter')
        else:
            await el.tap()

    async def leave():
        await p.keyboard.press('Escape')
        await p.wait_for_timeout(200)

    try:
        if case=='wide':
            await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(600)
        await p.evaluate('window.original=song;window.initialStarts=starts')
        await open_pane(tools)
        await shot('tools',[text('Xong'),text('Tối giản'),text('Toàn màn hình')])
        await leave()
        await open_pane(diag)
        await shot('quality',[text('Chẩn đoán luồng phát'),text('Chép')])
        if case=='day':
            # Explicit denial on both web paths: Expo Clipboard may
            # resolve false (not reject). Never display a success then.
            await p.evaluate("""() => {
              Object.defineProperty(navigator, 'clipboard', {configurable:true,value:{
                writeText:async()=>{throw new Error('Simulated clipboard denial')}
              }});
              document.execCommand=()=>{throw new Error('Simulated fallback denial')};
            }""")
            await text('Chép').tap()
            status='Đã chép chẩn đoán' if a.before else 'Không thể sao chép. Kiểm tra quyền bộ nhớ tạm.'
            await expect(p.get_by_text(status,exact=True).last).to_be_visible()
            print(case,'denied copy:',status,flush=True)
            await p.wait_for_timeout(3150)
        await leave()
        await open_pane(sleep)
        await shot('presets',[close,text('5 phút'),custom])
        await tap(custom)
        await shot('custom',[close,less,more,start])
        if a.before:
            await leave()
            await sleep.press('Enter')
            await p.wait_for_timeout(250)
            if case=='large':
                await d.evaluate(SCALE)
            # Only use keyboard on the old build to open an obscured state.
            await text('5 phút').locator('..').press('Enter')
            await expect(custom).to_have_count(0)
        else:
            await tap(less)
            await tap(more)
            await expect(start).to_have_text('Bắt đầu · 31 phút')
            if case=='day':
                await more.press('Enter')
                await expect(start).to_have_text('Bắt đầu · 32 phút')
                bounds=await more.bounding_box()
                await p.mouse.move(bounds['x']+22,bounds['y']+22)
                await p.mouse.down()
                await p.wait_for_timeout(1070)
                await p.mouse.up()
                await p.wait_for_timeout(200)
                held=await start.inner_text()
                assert int(re.search(r'\d+',held).group())>=34,held
                await p.wait_for_timeout(450)
                assert held==await start.inner_text()
                print('PASS keyboard, hold and release',held,flush=True)
                for interruption in ('tab','blur'):
                    await more.focus()
                    await p.keyboard.down('Space')
                    await p.wait_for_timeout(670)
                    if interruption=='tab':
                        await p.keyboard.press('Tab')
                    else:
                        await p.evaluate("window.dispatchEvent(new Event('blur'))")
                    stopped=await start.inner_text()
                    await p.wait_for_timeout(1100)
                    await p.keyboard.up('Space')
                    await p.wait_for_timeout(250)
                    assert await start.inner_text()==stopped,(interruption,stopped,await start.inner_text())
                    print('PASS held Space stopped by',interruption,stopped,flush=True)
            await leave()
            assert await custom.evaluate('el=>document.activeElement===el')
            await tap(label('5 phút'))
        await p.wait_for_timeout(4200)
        await open_pane(sleep)
        await shot('active',[close,extend,custom,stop])

        def seconds(clock):
            mins,sec=clock.split(':')
            return int(mins)*60+int(sec)

        timer=d.get_by_text(re.compile(r'^\d{1,2}:\d{2}$')).first if a.before else tag('sleep-left')
        before=seconds(await timer.inner_text())
        assert 270<before<300,before
        await tap(extend)
        await p.wait_for_timeout(250)
        after=seconds(await timer.inner_text())
        print(case,'extension',before,'→',after,'delta',after-before,flush=True)
        if not a.before:
            assert 599<=after-before<=600
            await tap(stop)
            await expect(extend).to_have_count(0)
            await leave()
            assert await sleep.evaluate('el=>document.activeElement===el')
            await sleep.press('Enter')
            await tap(custom)
            await tap(less)
            await tap(more)
            await tap(start.locator('..'))
            await expect(tag('listening-sheet')).to_have_count(0)
            await sleep.press('Enter')
            assert 1850<=seconds(await tag('sleep-left').inner_text())<=1860
            await tap(stop)
            if case=='wide':
                # Check once the confirmation has moved into place, not only
                # on the first frame when the close button may still be clear.
                await p.wait_for_timeout(450)
                await p.screenshot(path=a.out/f'{case}-cancel.png')
            await tap(close)
        assert await p.evaluate('song===original&&!song.paused&&starts===initialStarts')
        assert not errors,errors
        print('PASS',case,flush=True)
    except Exception:
        await p.screenshot(path=a.out/f'{case}-failed.png')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=[
            '--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in a.cases:
            await check(b,a,case)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--cases',nargs='+',choices=['compact','wide','day','large'],default=['compact','wide','day','large'])
    asyncio.run(main(ap.parse_args()))
