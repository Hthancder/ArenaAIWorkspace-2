"""Home's existing mix entry is read-only; verify actual App interactions with offline mock recipients.
Run: python scripts/tests/ai_dj_home_mix_status_smoke.py <Expo web export> [--chromium <binary>]
"""
import argparse, asyncio, json, time
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture, WS, LIB, SETTINGS, CONFIG, open_bench, begin, job, read

async def run(browser,root):
    ctx=await browser.new_context(viewport={'width':320,'height':740},service_workers='block')
    try:
        f=Fixture(root,ctx);await f.start();p=await f.home()
        row=p.get_by_test_id('ai-dj-workbench-open')
        await row.get_by_text('Công thức & bản mix nháp',exact=True).wait_for()
        assert await row.count()==1 and not await row.get_by_test_id('mix-home-status').count()
        errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
        lib=await read(p,LIB)
        await open_bench(p);assert f.calls()==(0,0,0)
        # Explicit generation, then close only the sheet. Home sees the real process owner.
        f.hold=True;f.fail=True;await begin(p);await asyncio.wait_for(f.held.wait(),10)
        await p.get_by_label('Đóng',exact=True).last.click()
        await row.get_by_text('Đang xếp bài',exact=True).wait_for()
        counts=f.calls();assert counts==(1,1,0)
        f.release.set()
        await row.get_by_text('Có bản nháp chưa xong',exact=True).wait_for()
        assert (await job(p))['stage']=='ranking'
        await open_bench(p);await p.get_by_test_id('mix-job-ranking').wait_for()
        assert f.calls()==counts  # opening didn't resume the failed ranking
        f.hold=False;f.fail=False;await p.get_by_test_id('mix-resume').click()
        await p.get_by_test_id('mix-job-ready').wait_for()
        ready=await job(p);await p.get_by_label('Đóng',exact=True).last.click()
        await row.get_by_text('Sẵn sàng để duyệt',exact=True).wait_for()
        assert f.calls()==(1,2,0)
        assert 'Public take' not in await row.inner_text() and 'dj.invalid' not in await row.inner_text()
        assert await read(p,LIB)==lib and await p.evaluate('window.recipePlaybackStarts')==0
        await open_bench(p);await p.get_by_test_id('mix-job-ready').wait_for();assert f.calls()==(1,2,0)
        await p.get_by_label('Đóng',exact=True).last.click()
        # Reload and keyboard-open the same accessible, already-existing row, never re-running the job.
        await p.reload();await row.get_by_text('Sẵn sàng để duyệt',exact=True).wait_for()
        assert await p.get_by_role('button',name='Công thức & bản mix nháp. Sẵn sàng để duyệt',exact=True).count()==1
        box=await row.bounding_box()
        assert box and box['height']>=44 and box['x']+box['width']<=321,box
        await row.focus();await p.keyboard.press('Enter')
        await p.get_by_test_id('mix-job-ready').wait_for()
        await p.get_by_label('Đóng',exact=True).last.click()
        assert f.calls()==(1,2,0) and await read(p,LIB)==lib
        # Real browser storage events from a plain other tab; the control page does not mount its own app.
        url='https://holysic.test/fixture-writer'
        await ctx.route(url,lambda route:route.fulfill(body='<title>fixture</title>',content_type='text/html'))
        other=await ctx.new_page();await other.goto(url)
        raw=await other.evaluate('k=>localStorage.getItem(k)',WS);now=int(time.time()*1000)
        parked={**ready,'busyUntil':now+1800};lease=json.dumps(dict(version=1,recipes=[],job=parked))
        await other.evaluate('([k,v])=>localStorage.setItem(k,v)',[WS,lease])
        await row.get_by_text('Bản nháp đang khoá',exact=True).wait_for()
        await row.get_by_text('Sẵn sàng để duyệt',exact=True).wait_for(timeout=6000)
        assert await p.evaluate('k=>localStorage.getItem(k)',WS)==lease
        receipt={**ready,'stage':'saving'};receipt.pop('busyUntil',None)
        await other.evaluate('([k,v])=>localStorage.setItem(k,v)',[WS,json.dumps(dict(version=1,recipes=[],job=receipt))])
        await row.get_by_text('Kiểm tra lần lưu cuối',exact=True).wait_for()
        await other.evaluate('([k,v])=>localStorage.setItem(k,v)',[WS,raw])
        await row.get_by_text('Sẵn sàng để duyệt',exact=True).wait_for()
        # A raw Home check must not restore an old valid settings/config/blacklist
        # backup over damaged primary bytes, not even to decide what status to show.
        for key in (SETTINGS,CONFIG,'@holysic/preferences_v1'):
            original=await other.evaluate('k=>localStorage.getItem(k)',key)
            if original is None:original='{}'
            await other.evaluate('([k,v])=>{localStorage.setItem(k+"::bak",v);localStorage.setItem(k,"{damaged");}',[key,original])
            await row.get_by_text('Bản nháp đang ẩn',exact=True).wait_for()
            assert await p.evaluate('k=>localStorage.getItem(k)',key)=='{damaged'
            assert (await row.get_attribute('aria-label') or '').endswith('Bản nháp đang ẩn')
            await open_bench(p);await p.get_by_test_id('mix-withheld').wait_for()
            assert not await p.get_by_test_id('mix-job-ready').count()
            shown=await p.get_by_test_id('mix-workbench').inner_text()
            assert all(track['title'] not in shown for track in ready['candidates'])
            assert await p.evaluate('k=>localStorage.getItem(k)',key)=='{damaged'
            await p.get_by_label('Đóng',exact=True).last.click()
            await other.evaluate('([k,v])=>localStorage.setItem(k,v)',[key,original])
            await row.get_by_text('Sẵn sàng để duyệt',exact=True).wait_for()
        await other.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.consents=[];localStorage.setItem(k,JSON.stringify(s));}""",SETTINGS)
        await row.get_by_text('Bản nháp đang ẩn',exact=True).wait_for()
        for tr in ready['candidates']:assert tr['title'] not in await row.inner_text()
        await open_bench(p);await p.get_by_test_id('mix-withheld').wait_for()
        await p.get_by_label('Đóng',exact=True).last.click()
        # Park just before expiry, then leave Home open. Home alone must not clean a stale job.
        soon=int(time.time()*1000)+2500
        ready.update(createdAt=soon-60000,expiresAt=soon)
        raw=json.dumps(dict(version=1,recipes=[],job=ready))
        await other.evaluate('([k,v])=>localStorage.setItem(k,v)',[WS,raw])
        await row.get_by_test_id('mix-home-status').wait_for(state='detached',timeout=8000)
        assert await p.evaluate('k=>localStorage.getItem(k)',WS)==raw
        assert f.calls()==(1,2,0) and await read(p,LIB)==lib and not f.errors and not errors,(f.calls(),f.errors,errors)
        # Same existing Home door in English, without changing the saved mix or granting anything.
        await other.evaluate("k=>{const d=JSON.parse(localStorage.getItem(k)||'{}');localStorage.setItem(k,JSON.stringify({...d,language:'en'}))}",'@holysic/preferences_v1')
        await p.reload();await row.get_by_text('Mix recipes & drafts',exact=True).wait_for()
        await other.evaluate('([k,v])=>localStorage.setItem(k,v)',[WS,json.dumps(dict(version=1,recipes=[],job={**ready,'createdAt':soon-60000,'expiresAt':soon+200000}))])
        await row.get_by_text('Draft details hidden',exact=True).wait_for()
        assert await p.get_by_role('button',name='Mix recipes & drafts. Draft details hidden',exact=True).count()==1
        assert await p.evaluate('window.recipePlaybackStarts')==0 and f.calls()==(1,2,0) and not f.errors and not errors
        print('PASS: one VI/EN accessible Home entry at 320px; real ranking, interrupted draft, explicit-only resume, ready after reload, foreign lease, uncertain save, corrupt primaries stay untouched, revoke and expiry; no extra AI, auto-play or Save.')
    finally:
        await ctx.close()

async def main():
    parser=argparse.ArgumentParser();parser.add_argument('web',type=Path);parser.add_argument('--chromium');args=parser.parse_args()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
        try:await run(b,args.web.resolve())
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
