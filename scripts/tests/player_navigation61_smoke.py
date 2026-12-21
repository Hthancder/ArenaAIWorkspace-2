"""Real menus through Player → Lyrics / Queue. Uses only generated on-device music.
python scripts/tests/player_navigation61_smoke.py WEB OUT --chromium BIN [--before]
"""
import argparse
import asyncio
import re
from pathlib import Path

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as fixture

ORIGINAL_SEED=fixture.SEED


async def exercise(browser,a,width):
    print('Open Player',width,flush=True)
    # This is a Player control fixture, not an upgrade workflow. Model a
    # library already on the exported build so a transient startup toast
    # cannot cover the first real landscape activation.
    fixture.SEED=ORIGINAL_SEED.replace(
        "  put('preferences',prefs);",
        "  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',"
        "firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});put('preferences',prefs);",1)
    ctx,p,errors=await fixture.player(browser,a.web.resolve(),width,timeout=44000)
    p.set_default_timeout(22000)
    tag=p.get_by_test_id
    label=lambda name:p.get_by_label(name,exact=True).last
    text=lambda name:p.get_by_text(name,exact=True).last

    async def shot(mark):
        await p.wait_for_timeout(250)
        await p.screenshot(path=a.out/(str(width)+'-'+mark+'.png'),animations='disabled')

    async def playing():
        assert await p.evaluate('song===original&&!song.paused&&starts===runs')
        assert not errors,errors

    async def on_screen(loc, min_size=36):
        await expect(loc).to_be_in_viewport(ratio=.85)
        rect=await loc.evaluate("""e=>{
          const r=e.getBoundingClientRect(),h=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return [r.width,r.height,e.contains(h), r.x>=0&&r.right<=innerWidth&&r.y>=0&&r.bottom<=innerHeight];
        }""")
        assert min(rect[:2])>=min_size-0.5 and all(rect[2:]),rect

    async def transport(min_size=36):
        for name in ('Thu nhỏ trình phát','Bài trước','Tạm dừng','Bài tiếp','Hàng chờ','Lời nhạc'):
            try:
                await on_screen(label(name),min_size)
            except AssertionError as error:
                raise AssertionError((name, min_size, str(error))) from error

    try:
        print('Player ready',width,flush=True)
        await p.evaluate('window.original=song;window.runs=starts')
        await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=13000)
        if not a.before:
            await transport()
            await shot('player-portrait')
            await p.set_viewport_size({'width':568,'height':320})
            await p.wait_for_timeout(410)
            await transport(44)
            await shot('player-landscape')
            await p.set_viewport_size({'width':width,'height':568 if width==320 else 844})
        await label('Lời nhạc').tap()
        print('Finder entry',width,flush=True)
        score=tag('lyrics-page')
        await score.wait_for()
        await p.evaluate("""()=>{
          const describe=e=>e?.getAttribute?.('data-testid') || e?.getAttribute?.('aria-label') || e?.tagName || null;
          window.findFocusTrace=[];
          for(const t of ['focusin','focusout','resize']){
            window.addEventListener(t,e=>window.findFocusTrace.push(
              [Math.round(performance.now()),t,describe(e.target),describe(e.relatedTarget),describe(document.activeElement),innerWidth,innerHeight]),true);
          }
        }""")
        await tag('lyrics-find-open').tap()
        term=tag('lyrics-find-input')
        # Reach the real, activated nested dialog before tapping the field.
        # A sheet that is still animating has not completed RN Web's focus handoff.
        await expect(p.get_by_role('dialog').filter(has=term)).to_be_visible()
        print('Finder active before tap? ',await term.evaluate('e=>e===document.activeElement'),width,flush=True)
        await term.tap()
        await term.fill('gio qua')
        await expect(p.get_by_text('1 kết quả',exact=True)).to_be_visible()
        await term.evaluate('e=>window.lyricField=e')
        await shot('lyrics-before-rotate')
        await expect(term).to_be_focused(timeout=5000)
        await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(560)
        await playing()
        stayed=await term.count()
        if a.before:
            print('BASE',width,'lyrics finder survives rotate?',stayed,flush=True)
            assert stayed==0
        else:
            await expect(term).to_have_value('gio qua')
            assert await term.evaluate('e=>e===lyricField')
            await expect(term).to_be_focused()
            await expect(p.get_by_text('1 kết quả',exact=True)).to_be_visible()
            await on_screen(label('Đóng tìm trong lời'))
        await shot('lyrics-after-rotate')
        if stayed:
            await label('Đóng tìm trong lời').tap()
            await expect(term).to_have_count(0)
        await p.set_viewport_size({'width':width,'height':568 if width==320 else 844})
        await label('Hàng chờ').tap()
        position=tag('queue-tracks')
        await position.wait_for()
        await tag('queue-options').tap()
        confirm_label='Xác nhận xoá 17 bài sau'
        await label('Xem trước xoá 17 bài sau').tap()
        confirm=label(confirm_label)
        await expect(confirm).to_be_visible()
        await shot('review-before-rotate')
        await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(490)
        await playing()
        review=await confirm.count()
        print('BASE' if a.before else 'ACTUAL',width,'review survives rotate?',review,flush=True)
        if a.before:
            assert not review
            await shot('review-after-rotate')
            return
        await expect(confirm).to_be_visible()
        await on_screen(confirm)
        await shot('review-after-rotate')
        if width==320:
            await tag('queue-clear-review').evaluate(SCALE)
            await confirm.scroll_into_view_if_needed()
            await on_screen(confirm,44)
            await shot('review-landscape-2x')
        await p.keyboard.press('Escape')
        await expect(confirm).to_have_count(0,timeout=5000)
        await expect(position).to_be_visible(timeout=5000)
        await expect(tag('queue-options')).to_be_focused(timeout=5000)
        print('Review cancelled and focus restored',width,flush=True)
        receipt="JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))"
        assert await p.evaluate(receipt+".queue.length===21")
        assert await p.evaluate(receipt+".queue[3].title==="+receipt+".queue[4].title")
        assert await p.evaluate(receipt+".queue[3].id!=="+receipt+".queue[4].id")
        # Verify all 21 ordered recordings, not merely the displayed count.
        all_ids=receipt+".queue.map(x=>x.id).join(',')===Array.from({length:21},(_,i)=>'itunes-nav61-'+i).join(',')"
        assert await p.evaluate(all_ids)
        # Back has layers: queue search first, queue second, then previous
        # lyrics surface. A platform back never activates a destructive action.
        await label('Tìm trong hàng chờ').tap()
        find=label('Tìm bài trong hàng chờ')
        await find.fill('nang')
        await tag('queue-find-status').wait_for()
        print('Queue search',width,flush=True)
        await p.keyboard.press('Escape')
        await expect(find).to_have_count(0,timeout=5000)
        await expect(position).to_be_visible(timeout=5000)
        await expect(label('Tìm trong hàng chờ')).to_be_focused(timeout=5000)
        await p.keyboard.press('Escape')
        await expect(score).to_be_visible()
        await expect(position).to_have_count(0)
        await expect(label('Hàng chờ')).to_be_focused()
        await playing()
        await expect(tag('lyrics-source-label')).to_have_text('Lời')
        await on_screen(tag('lyrics-source-editor'),44)
        await shot('returned-to-lyrics')
        print('PASS',width,'finder draft/focus and queue confirm retained through rotation, layered Escape, audio remains.',flush=True)
        # Play into the next identically named recording. A stale confirmation
        # must disappear without any implicit queue mutation.
        await label('Hàng chờ').tap()
        await tag('queue-options').tap()
        await label('Xem trước xoá 17 bài sau').tap()
        await expect(confirm).to_be_visible()
        await p.evaluate('song.currentTime=song.duration-.08')
        await p.wait_for_function('window.song!==original&&!song.paused&&song.currentTime>.2')
        await expect(confirm).to_have_count(0)
        await expect(position).to_be_visible()
        await p.wait_for_function(receipt+".index===4")
        assert await p.evaluate(all_ids)
        await tag('queue-options').tap()
        await expect(label('Xem trước xoá 16 bài sau')).to_be_visible()
        await shot('duplicate-next-review-cancelled')
        print('PASS',width,'natural advance to same-title next exact edition invalidates review; all 21 positions intact.',flush=True)
        await p.keyboard.press('Escape')
        await expect(tag('queue-extra-actions')).to_have_count(0,timeout=5000)
        selection=tag('queue-select-upcoming')
        await selection.tap()
        print('Bulk picks open',width,flush=True)
        picks=tag('queue-selection-pane')
        await picks.wait_for()
        field=tag('queue-selection-search')
        await tag('queue-pick-5').tap()
        await tag('queue-pick-6').tap()
        await field.fill('mua')
        rank=tag('queue-selection-review')
        await rank.tap()
        await tag('queue-down-5').tap()
        await expect(tag('queue-order-custom')).to_have_attribute('aria-checked','true')
        print('Manual order drafted',width,flush=True)
        await p.keyboard.press('Escape')
        if a.bulk_probe:
            await expect(picks).to_have_count(0,timeout=5000)
            print('REPRO',width,'order review Escape loses selected order and filter.',flush=True)
        else:
            await expect(picks).to_be_visible(timeout=5000)
            await expect(field).to_have_value('mua')
            await expect(rank).to_be_focused(timeout=5000)
            print('Bulk review Back kept search and focus',width,flush=True)
            await expect(tag('queue-pick-5')).to_have_attribute('aria-checked','true')
            await rank.press('Enter')
            await expect(tag('queue-order-custom')).to_have_attribute('aria-checked','true')
            await expect(tag('queue-pick-6')).to_have_attribute('aria-label',re.compile(r'Phát thứ 1$'))
            await p.keyboard.press('Escape')
            await expect(field).to_be_visible(timeout=5000)
            await p.keyboard.press('Escape')
            await expect(picks).to_have_count(0)
            await expect(selection).to_be_focused(timeout=5000)
            await expect(position).to_be_visible()
            assert await p.evaluate(all_ids)
            print('PASS',width,'order review Back keeps picks, filter and exact manual order without editing queue.',flush=True)
    except Exception:
        print('Focus trace',await p.evaluate('window.findFocusTrace?.slice(0,16) || []'),flush=True)
        print('FAIL',width,errors,(await p.locator('body').inner_text())[-800:],flush=True)
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,
            args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths: await exercise(b,a,width)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--bulk-probe',action='store_true')
    ap.add_argument('--widths',nargs='+',type=int,choices=(320,390),default=[320,390])
    asyncio.run(main(ap.parse_args()))
