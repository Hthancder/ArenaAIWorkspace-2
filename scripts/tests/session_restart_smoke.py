"""F5, hard restart of a disposable Chromium from an isolated, synthetic account.

Linux + pidfd + Python 3.10+. Never set a real profile. The process-death scenarios
require explicit opt-in. No shell, parent browser or external site is used.
HOLYSIC_KILL_DISPOSABLE_CHROMIUM=1 python scripts/tests/session_restart_smoke.py \
  <web export> --chromium <chromium executable> [--only graceful prepared shelf published]

This observes a *browser* crash, not phone persistence, battery loss or an OS reboot.
The previous snapshot is examined on a blank origin before the app can rehydrate.
Only the three negative cases then explicitly simulate a foreign change to that snapshot.
Other --only cases: foreign-seek delete-target disable abort-paused abort-live.
"""
import asyncio
import os
import signal
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.async_api import async_playwright
from session_faults_smoke import BASE, CHROMIUM, INIT, RAW, SEED, args, context, errors, route


async def launch(pw, profile):
    ctx = await pw.chromium.launch_persistent_context(
        user_data_dir=profile, executable_path=CHROMIUM,
        args=['--mute-audio', '--disable-dev-shm-usage'],
        service_workers='block', timezone_id='Asia/Ho_Chi_Minh',
        viewport={'width':390, 'height':844},
    )
    await ctx.add_init_script(INIT)
    await ctx.route('**/*', route)
    page = ctx.pages[0]
    page.set_default_timeout(25000)
    return ctx, page


def verify_child(pid, profile):
    # Never signal a PID received as input. Check the Playwright instance's own
    # browser, exact executable and a single disposable profile, after pidfd_open.
    if pid <= 1 or pid in (os.getpid(), os.getppid()):
        raise RuntimeError('Refusing non-child target')
    argv = Path('/proc', str(pid), 'cmdline').read_bytes().decode().split('\0')
    folders = [s for s in argv if s.startswith('--user-data-dir=')]
    if folders != ['--user-data-dir=' + profile] or Path(argv[0]).resolve() != Path(CHROMIUM).resolve():
        raise RuntimeError('Refusing browser without exact disposable-profile match')


async def run(pw, mode):
    with TemporaryDirectory(prefix='holysic-restart-') as tmp:
        profile = str(Path(tmp).resolve())
        ctx, page = await launch(pw, profile)
        handle, click = None, None
        try:
            await page.goto(BASE + '/seed')
            await page.evaluate(SEED, {'raw':RAW})
            await page.goto(BASE)
            await page.get_by_text('Bỏ qua', exact=True).click()
            test = page.get_by_test_id
            await test('mini-player').get_by_text('Nhạc A', exact=True).wait_for()
            await test('home-saved-audit-b').click()
            await test('session-open').wait_for()
            # Let the first A snapshot settle; do not write any state after the kill.
            await page.wait_for_timeout(5600)
            previous = await page.evaluate('[localStorage[APP],localStorage[BOOK]]')
            if mode != 'graceful':
                cdp = await ctx.browser.new_browser_cdp_session()
                data = await cdp.send('SystemInfo.getProcessInfo')
                pid, = [proc['id'] for proc in data['processInfo'] if proc['type'] == 'browser']
                handle = os.pidfd_open(pid)
                verify_child(pid, profile)
            if mode in ('prepared', 'shelf'):
                cut = asyncio.Event()
                page.on('console', lambda m: cut.set() if m.text == 'CUT_HERE_' + mode else None)
                await page.evaluate('phase=>window.killPhase=phase', mode)
                click = asyncio.create_task(test('session-open').click())
                await asyncio.wait_for(cut.wait(), 12)
            else:
                await test('session-open').click()
                await test('session-back').wait_for(state='detached')
                await test('mini-player').get_by_text('Nhạc B', exact=True).wait_for()
                await page.wait_for_function("now().cursor==='kB'&&shelf().items[0].cursor==='x2'")
                assert not await page.evaluate('played.length')
            if mode != 'graceful':
                verify_child(pid, profile)
                signal.pidfd_send_signal(handle, signal.SIGKILL)
                await asyncio.sleep(0.4)
        finally:
            if handle is not None:
                os.close(handle)
            try:
                await ctx.close()
            except Exception:
                if mode == 'graceful':
                    raise
            if click:
                await asyncio.gather(click, return_exceptions=True)
        await asyncio.sleep(1)

        fresh, page = await launch(pw, profile)
        try:
            await page.goto(BASE + '/seed')
            prior = await page.evaluate('snap()')
            print(mode, 'prior to boot', prior['owner'], [s[2] for s in prior['shelf']], flush=True)
            if mode in ('foreign-seek','delete-target','disable'):
                # Consistent predecessor bytes even on browsers that have already
                # flushed the new localStorage pair. Keep the real IDB receipt.
                await page.evaluate("""([a,b,action])=>{
                  localStorage.setItem(APP,a);
                  localStorage.setItem(BOOK,b);
                  if(action==='foreign-seek'){
                    const state=now();
                    state.positionSec=48;
                    state.savedAt=Date.now();
                    localStorage.setItem(APP,JSON.stringify(state));
                  }else if(action==='delete-target'){
                    const book=shelf();
                    book.items=book.items.filter(item=>item.id!=='audit-b');
                    book.revision++;
                    localStorage.setItem(BOOK,JSON.stringify(book));
                  }else{
                    const prefs=JSON.parse(localStorage[PREF]);
                    prefs.resumeQueue=false;
                    localStorage.setItem(PREF,JSON.stringify(prefs));
                  }
                }""", [*previous, mode])
            await page.goto(BASE)
            mini = page.get_by_test_id('mini-player')
            if mode == 'disable':
                await page.get_by_label('Lối tắt và tuỳ chỉnh trang chủ',exact=True).wait_for()
                await page.wait_for_timeout(550)
                assert await mini.count() == 0, await page.evaluate('snap()')
                assert not await page.evaluate('played.length')
                assert not await page.evaluate("JSON.parse(localStorage[PREF]).resumeQueue")
                print('PASS disabled preference ignored old receipt',flush=True)
                return
            await mini.wait_for()
            await page.wait_for_timeout(500)
            state = await page.evaluate('snap()')
            expected = mode in ('graceful', 'published')
            print(mode, 'after boot', state['owner'], [s[2] for s in state['shelf']], flush=True)
            assert state['owner'][2] == ('kB' if expected else 'x2'), state
            position = 48 if mode=='foreign-seek' else (16 if expected else 157)
            assert abs(state['owner'][3] - position) < 1, state
            assert not state['players'], state
            order = ['x2','kD','kB'] if expected else ['kD','kC','kB']
            if mode == 'delete-target':
                order = ['kD','kC']
            assert [x[2] for x in state['shelf']] == order, state
            assert ('Nhạc B' if expected else 'Nhạc A') in await mini.inner_text()
            await page.reload()
            await mini.get_by_text('Nhạc B' if expected else 'Nhạc A', exact=True).wait_for()
            after = await page.evaluate('snap()')
            assert not after['players'] and after['owner'][2:] == state['owner'][2:], after
            assert after['shelf'] == state['shelf'], after
            print('PASS persistent profile', mode, flush=True)
        finally:
            await fresh.close()


async def abort_receipt(pw, live):
    # Fail a receipt write only. No changes to app commit, audio or shelf code.
    browser = await pw.chromium.launch(executable_path=CHROMIUM,
        args=['--mute-audio','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
    try:
        ctx, page = await context(browser)
        page.set_default_timeout(18000)
        test = page.get_by_test_id
        if live:
            await test('mini-player').get_by_label('Phát',exact=True).click()
            await page.wait_for_function('played.length && !played[0].paused && played[0].currentTime>156')
        await test('home-saved-audit-b').click()
        await test('session-open').wait_for()
        await page.evaluate("""()=>{
          const put=IDBObjectStore.prototype.put;
          window.receiptBlocked=true;
          IDBObjectStore.prototype.put=function(val,key){
            const req=put.apply(this,arguments);
            if(window.receiptBlocked&&key==='latest'&&this.transaction.db.name==='holysic-session-receipt-v1'){
              window.receiptFault=true;
              this.transaction.abort();
            }
            return req;
          }
        }""")
        action = test('session-play' if live else 'session-open')
        await action.click()
        await page.wait_for_function("window.receiptFault&&now().phase==='restored'&&!shelf().pendingRotation")
        await page.wait_for_timeout(370)
        before = await page.evaluate('snap()')
        assert before['owner'][2]=='x2' and before['owner'][3]>=155, before
        assert [x[2] for x in before['shelf']]==['kD','kC','kB'], before
        assert sum(not row[0] and not row[1] for row in before['players'])==int(live), before
        await page.evaluate("window.receiptBlocked=false")
        await action.click()
        await page.wait_for_function("now().cursor==='kB'&&!shelf().pendingRotation")
        after = await page.evaluate('snap()')
        assert after['owner'][2]=='kB' and [x[2] for x in after['shelf']]==['x2','kD','kB'], after
        assert not errors, errors
        print('PASS strict abort + retry, A was', 'playing' if live else 'paused', flush=True)
        await ctx.close()
    finally:
        await browser.close()


async def main():
    crash = ('prepared','shelf','published','foreign-seek','delete-target','disable')
    modes = ('graceful',) + crash + ('abort-paused','abort-live')
    chosen = args.only or modes
    if not set(chosen).issubset(modes):
        raise SystemExit('Unknown test mode')
    if set(chosen).intersection(crash) and not (
        sys.platform == 'linux' and hasattr(signal,'pidfd_send_signal') and hasattr(os,'pidfd_open')
        and os.environ.get('HOLYSIC_KILL_DISPOSABLE_CHROMIUM') == '1'
    ):
        raise SystemExit('SKIP: need Linux pidfd and HOLYSIC_KILL_DISPOSABLE_CHROMIUM=1, or --only graceful')
    async with async_playwright() as pw:
        for mode in chosen:
            if mode.startswith('abort-'):
                await abort_receipt(pw, mode == 'abort-live')
            else:
                await run(pw, mode)


if __name__ == '__main__':
    asyncio.run(main())
