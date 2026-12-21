"""Player → Lyrics and Queue on one real paused/advancing local decoder; offline only.
python scripts/tests/player_find64_smoke.py WEB OUT --chromium PATH [--before]
"""
import argparse
import asyncio
from playwright.async_api import async_playwright, expect
from pathlib import Path
from library_download_continuity_smoke import SCALE
from lyrics_reading62_smoke import seed
import player_fixture61 as fixture


async def run(browser, args, width):
    short=width==320
    fixture.SEED=seed(False).replace("themeMode:'dark'", "themeMode:'dark'" if short else "themeMode:'light'",1).replace(
        "  put('preferences',prefs);",
        "  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',"
        "firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});put('preferences',prefs);",1)
    ctx,p,errors=await fixture.player(browser,args.web.resolve(),width,timeout=39000)
    p.set_default_timeout(10000)
    label=lambda name:p.get_by_label(name,exact=True).last
    tag=p.get_by_test_id
    async def shot(name):
        await p.wait_for_timeout(180)
        await p.screenshot(path=args.out/(str(width)+'-'+name+'.png'),animations='disabled')
    async def target(el):
        await el.scroll_into_view_if_needed()
        rect=await el.evaluate("""el=>{
          const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
          return [r.width,r.height,el.contains(document.elementFromPoint(x,y)),r.left>=0&&r.right<=innerWidth+0.5];
        }""")
        assert min(rect[:2])>=43.5 and all(rect[2:]),rect
    async def same():
        assert await p.evaluate('song===held&&song.paused===wasPaused&&starts===initialStarts')
        if not args.before:
            assert await p.evaluate('song.currentSrc===initialSrc&&song.hasAttribute("src")')
        assert not errors,errors
    async def open_lyrics():
        await tag('lyrics-find-open').tap()
        field=tag('lyrics-find-input')
        await expect(p.get_by_role('dialog').filter(has=field)).to_be_visible()
        await field.tap()
        await field.fill('diep khuc')
        await expect(p.get_by_text('3 kết quả',exact=True)).to_be_visible()
        return field
    try:
        if not short:
            await label('Tạm dừng').press('Enter')
            await p.wait_for_function('song.paused')
        t=await p.evaluate("""()=>{
          window.held=song;window.wasPaused=song.paused;window.initialStarts=starts;
          window.initialSrc=song.currentSrc;window.seeks=0; song.addEventListener('seeking',()=>{seeks+=1});
          return [song.currentTime,song.paused,song.duration];
        }""")
        print(width,'initial local clock',t,flush=True)
        assert t[1]==(not short) and t[0]>.1 and t[2]==120,t
        await label('Lời nhạc').tap()
        field=await open_lyrics()
        await shot('finder')
        if short:
            await p.set_viewport_size({'width':568,'height':320})
            dlg=p.get_by_role('dialog').last
            await dlg.evaluate(SCALE)
            for item in [tag('lyrics-read-hit-14'),tag('lyrics-hit-14')]:
                await target(item)
            await shot('finder-wide-2x')
        await tag('lyrics-read-hit-14').press('Enter')
        await expect(tag('lyrics-reading-line')).to_be_visible()
        await same()
        assert await p.evaluate('seeks')==0
        if short:
            await p.set_viewport_size({'width':320,'height':568})
        else:
            # The old local-source watchdog fired at 7s even after a valid pause.
            await p.wait_for_timeout(7400)
            status=await p.evaluate('[song.paused,song.readyState,song.currentTime,seeks,starts,song===held,song.hasAttribute("src")]')
            print(width,'after local startup timer',status,flush=True)
            if not args.before:
                assert status[0] and status[1]>=2 and status[2]==t[0] and status[3]==0 and status[5] and status[6],status
        await open_lyrics()
        await tag('lyrics-hit-9').tap()
        await expect(field).to_have_count(0)
        await p.wait_for_timeout(400)
        now=await p.evaluate('[song.currentTime,seeks,song.paused]')
        print(width,'selected lyric 63.6',now,flush=True)
        if not args.before:
            assert now[1]==1 and 63.45<=now[0]<66,now
            if not short:
                await label('Tiến độ bài hát').press('ArrowLeft')
                await p.wait_for_function('song.currentTime>53.5 && song.currentTime<53.7 && seeks===2')
                print('PASS early Pause survives local timer; exact paused lyrics seek 63.6 then keyboard 53.6',flush=True)
            await same()
        await label('Hàng chờ').tap()
        await label('Tìm trong hàng chờ').tap()
        search=label('Tìm bài trong hàng chờ')
        await search.fill('mua qua pho')
        await expect(tag('queue-find-status')).to_have_text('Kết quả 1/2')
        await shot('queue-search')
        if not args.before:
            await target(tag('queue-remove-5'))
            await target(tag('queue-grip-5'))
            await expect(tag('queue-focused-match')).to_have_attribute('aria-label','Mưa qua phố · Ngân Hà · Studio · Cần mạng')
        await label('Kết quả tiếp theo').tap()
        await expect(tag('queue-match-details')).to_contain_text('Mộc')
        if not args.before:
            clear=tag('queue-find-clear')
            await target(clear)
            await target(tag('queue-find-select'))
            await clear.press('Enter')
            await expect(search).to_be_focused()
            await expect(search).to_have_value('')
            await expect(tag('queue-match-details')).to_have_count(0)
        await search.fill('nothing-to-find')
        await expect(tag('queue-find-status')).to_have_text('Không có bài khớp')
        await shot('queue-empty')
        if not args.before:
            await expect(label('Kết quả tiếp theo')).to_be_disabled()
            await tag('queue-find-clear').tap()
            await expect(search).to_be_focused()
            await search.fill('mưa qua phố')
            await expect(tag('queue-match-details')).to_contain_text('Studio')
            await label('Đóng tìm trong hàng chờ').press('Enter')
            await expect(label('Tìm trong hàng chờ')).to_be_focused()
            await same()
            print(width,'PASS read, seek and queue filter, clear/refocus, duplicate cursor reset, return; same decoder',flush=True)
        if not args.before:
            await label('Tìm trong hàng chờ').tap()
        await search.fill('mua qua pho')
        await expect(tag('queue-match-details')).to_contain_text('Studio')
        at=await p.evaluate('song.currentTime')
        await tag('queue-focused-match').tap()
        if not args.before:
            await expect(p.get_by_text('Cần mạng để phát bài này.',exact=True).last).to_be_visible()
        await p.wait_for_timeout(450)
        await shot('offline-tap')
        hist="JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(e=>e.track?.id)"
        state=await p.evaluate("[song===held,song.paused,song.currentSrc===initialSrc,song.hasAttribute('src'),song.currentTime,starts,"+hist+"]")
        print(width,'offline row tap',state,flush=True)
        if not args.before:
            await same()
            assert (state[4]>at if short else state[4]==at) and state[6]==['itunes-nav61-3'],state
            # Manipulate that very offline row, undo, then choose a downloaded
            # occurrence sharing its title with the current track.
            await tag('queue-remove-5').press('Enter')
            await expect(tag('queue-find-status')).to_have_text('Kết quả 1/1')
            await tag('queue-row-undo').press('Enter')
            await expect(tag('queue-find-status')).to_have_text('Kết quả 1/2')
            await same()
            await search.fill('nang cuoi ngay')
            await expect(tag('queue-find-status')).to_have_text('Kết quả 1/2')
            await label('Kết quả tiếp theo').tap()
            await expect(tag('queue-match-details')).to_contain_text('5. Nắng cuối ngày')
            await tag('queue-focused-match').tap()
            await p.wait_for_function('song!==held && !song.paused && song.currentTime>0.7')
            await p.wait_for_function("("+hist+")[0]==='itunes-nav61-4'")
            assert await p.evaluate(hist)==['itunes-nav61-4','itunes-nav61-3']
            assert not errors,errors
            print(width,'PASS offline guard, remove+undo, same-title downloaded replacement, history once per edition',flush=True)
    except Exception:
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        try:
            for width in a.widths: await run(b,a,width)
        finally:await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true')
    ap.add_argument('--widths',nargs='+',type=int,choices=[320,390],default=[390,320])
    asyncio.run(main(ap.parse_args()))
