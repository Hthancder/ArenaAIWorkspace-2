"""Queue row edit and one-step Undo. No provider/network; actual app media, synthetic tracks."""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from queue_continuity45_smoke import player

async def review(browser, a, width):
    ctx, p, errors = await player(browser, a.root.resolve(), width)
    tag = p.get_by_test_id
    label = lambda text:p.get_by_label(text, exact=True).last
    queue = tag('queue-tracks')
    undo = tag('queue-row-undo')
    fill = tag('queue-return-now')
    async def photo(name):
        await p.screenshot(path=a.out/f'{width}-{name}.png')
    async def same():
        assert await p.evaluate('song===original && !song.paused && starts===beforeStarts')
    async def top():
        return await queue.evaluate('el=>el.scrollTop')
    async def go(index):
        await queue.evaluate('(el, i)=>el.scrollTop=i*60', index)
        await p.wait_for_timeout(280)
    try:
        await p.evaluate('window.original=song;window.beforeStarts=starts;song.playbackRate=.25')
        await label('Hàng chờ').tap()
        await queue.wait_for()
        await p.wait_for_timeout(450)
        await go(16)
        await expect(fill).to_contain_text('Nắng cuối ngày')
        await go(16)
        initial = await top()
        # A tall pane may hit its physical scroll limit before row 17.
        maximum=await queue.evaluate('el=>el.scrollHeight-el.clientHeight')
        assert abs(initial-min(16*60,maximum))<2 and initial>700,(initial,maximum)
        await expect(tag('queue-row-16')).to_be_in_viewport(ratio=.9)
        await photo('before')
        await label('Xoá Khoảng trời riêng khỏi hàng chờ, vị trí 17').tap()
        await p.wait_for_timeout(440)
        await photo('removed')
        after = await top()
        if a.baseline:
            assert after < initial - 400, (initial,after)
            await expect(undo).to_have_count(0)
            print('R55 jumps from',initial,'to',after,flush=True)
            return
        assert abs(initial-after) < 2,(initial,after)
        await expect(undo).to_have_accessible_name('Hoàn tác xoá · Khoảng trời riêng · #17')
        await expect(tag('queue-row-16')).to_contain_text('Buổi chiều mùa hạ')
        await expect(fill).to_contain_text('4/20')
        await same()
        # Rotation preserves the receipt; an Undo must not reinstall transport state.
        await p.set_viewport_size({'width':844,'height':390})
        await expect(undo).to_be_visible()
        await undo.tap()
        await expect(undo).to_have_count(0)
        await expect(tag('queue-row-16')).to_contain_text('Khoảng trời riêng')
        await same()
        await p.set_viewport_size({'width':width,'height':568 if width==320 else 844})
        await p.wait_for_timeout(400)
        await go(16)
        await expect(tag('queue-row-16')).to_be_in_viewport(ratio=.75)
        # Keyboard arrows follow the exact occurrence across remounted cells.
        await tag('queue-grip-16').press('ArrowUp')
        await expect(tag('queue-grip-15')).to_be_focused()
        await expect(tag('queue-row-15')).to_contain_text('Khoảng trời riêng')
        await expect(tag('queue-grip-15')).to_be_in_viewport(ratio=.85)
        await p.keyboard.press('ArrowUp')
        await expect(tag('queue-grip-14')).to_be_focused()
        await expect(tag('queue-grip-14')).to_be_in_viewport(ratio=.85)
        await expect(tag('queue-row-14')).to_contain_text('Khoảng trời riêng')
        await photo('moved')
        await undo.press('Enter')
        await expect(tag('queue-row-15')).to_contain_text('Khoảng trời riêng')
        await expect(tag('queue-grip-15')).to_be_focused()
        await expect(undo).to_have_count(0)
        await same()
        # Two consecutive deletes retain the newest receipt only.
        await go(15)
        await tag('queue-remove-15').tap()
        await expect(undo).to_have_accessible_name('Hoàn tác xoá · Khoảng trời riêng · #16')
        await tag('queue-remove-15').press('Enter')
        await expect(undo).to_have_accessible_name('Hoàn tác xoá · Hiên cũ · #16')
        await expect(undo).to_be_focused()
        await undo.press('Enter')
        await expect(tag('queue-row-15')).to_contain_text('Hiên cũ')
        await expect(tag('queue-row-16')).to_contain_text('Buổi chiều mùa hạ')
        await expect(fill).to_contain_text('4/20')
        await same()
        # Queue Find: two rows with the same title but different recordings.
        await label('Tìm trong hàng chờ').tap()
        await label('Tìm bài trong hàng chờ').fill('mua qua pho')
        await label('Kết quả tiếp theo').tap()
        await expect(tag('queue-match-details')).to_contain_text('Mộc')
        await label('Xoá Mưa qua phố khỏi hàng chờ, vị trí 9').tap()
        await expect(tag('queue-match-details')).to_contain_text('Studio')
        await expect(undo).to_have_accessible_name('Hoàn tác xoá · Mưa qua phố · #9')
        await undo.tap()
        await expect(tag('queue-match-details')).to_contain_text('Mộc')
        await label('Đóng tìm trong hàng chờ').tap()
        await same()
        await go(0)
        await tag('queue-remove-0').tap()
        await expect(undo).to_be_visible()
        await same()
        # A natural advance invalidates any earlier action; no previous queue replay.
        await p.evaluate('song.playbackRate=1;song.currentTime=song.duration-.08')
        await p.wait_for_function('song!==original && !song.paused')
        await expect(undo).to_have_count(0)
        assert not errors,errors
        print('PASS',width, initial,'→',after,'rotate/undo, arrows, two deletes, duplicate search, natural expiry',flush=True)
    except:
        print('ERROR',errors,await top(),await p.evaluate('document.activeElement.outerHTML.slice(0,300)'),flush=True)
        await photo('failure')
        raise
    finally:
        await ctx.close()

async def repeated(browser,a):
    ctx,p,errors = await player(browser, a.root.resolve(),320,duplicate=True)
    tag=p.get_by_test_id
    try:
        await p.evaluate('window.original=song;window.beforeStarts=starts;song.playbackRate=.25')
        await p.get_by_label('Hàng chờ',exact=True).last.tap()
        q=tag('queue-tracks')
        await q.wait_for()
        await p.wait_for_timeout(440)
        await q.evaluate('el=>el.scrollTop=960')
        await p.wait_for_timeout(450)
        target=p.get_by_label('Xoá Nắng cuối ngày khỏi hàng chờ, vị trí 17',exact=True)
        await target.tap()
        undo=tag('queue-row-undo')
        await expect(undo).to_have_accessible_name('Hoàn tác xoá · Nắng cuối ngày · #17')
        await expect(tag('queue-return-now')).to_contain_text('4/20')
        await undo.evaluate("""el=>{
          for (const n of el.parentElement.querySelectorAll('[dir=auto]')) {
            const s=getComputedStyle(n);
            if (!s.fontFamily.includes('Ionicons')) n.style.fontSize=parseFloat(s.fontSize)*2+'px'
          }
        }""")
        await expect(undo).to_be_in_viewport(ratio=.95)
        assert await undo.evaluate("""el=>{
          const b=el.getBoundingClientRect();
          return b.left>=0 && b.right<=320 && b.height>=44 &&
            el.contains(document.elementFromPoint((b.left+b.right)/2,(b.top+b.bottom)/2))
        }""")
        await p.screenshot(path=a.out/'duplicate-summary.png')
        await undo.tap()
        await expect(tag('queue-return-now')).to_contain_text('4/21')
        await expect(target).to_be_visible()
        assert await p.evaluate('song===original && !song.paused && starts===beforeStarts')
        assert not errors,errors
        print('PASS same ID #4 playing and #17 restored at 320px, 2× summary',flush=True)
    finally:
        await ctx.close()

async def run(a):
    a.out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=a.chromium,
            args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths:
            await review(b,a,width)
        if not a.baseline: await repeated(b,a)
        await b.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--widths',type=int,nargs='*',default=[390,320])
    asyncio.run(run(parser.parse_args()))
