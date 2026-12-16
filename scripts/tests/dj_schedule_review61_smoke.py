"""Production Expo: Chat/Settings schedule review; local synthetic dates/rows only.
No provider, catalogue or native APIs. See --baseline for the R60 repro.
"""
import argparse
import asyncio
import datetime
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote

from playwright.async_api import async_playwright, expect

expect.set_options(timeout=10000)
from schedule_runs28_smoke import HOST, KEY, SEVEN, HOUR, fixture

DRAFT = 'Câu đang soạn, chưa gửi.'
READY = 'SẮP TỚI'
KEEP = 'Đã giữ nguyên vì lịch vừa thay đổi. Kiểm tra lại trước khi xác nhận.'
KEEP_RUN = 'Đã giữ nguyên vì lần chạy vừa thay đổi. Kiểm tra lại trước khi xác nhận.'

def row():
    base, = fixture('vi')[KEY]
    return dict(base, anchor=SEVEN-3*HOUR, nextAt=SEVEN+3*HOUR, expires=SEVEN+5*24*HOUR,
        runs=2, history=[
            dict(at=SEVEN-2*HOUR, checkedAt=SEVEN-2*HOUR+61000, state='missed'),
            dict(at=SEVEN-HOUR, checkedAt=SEVEN-HOUR+61000, state='empty'),
        ])

async def exercise(browser, args, width=320):
    ctx=await browser.new_context(viewport={'width':width,'height':740 if width==320 else 844},
        timezone_id='Asia/Ho_Chi_Minh',service_workers='block',reduced_motion='reduce')
    posts=[]; errs=[]
    async def intercept(route):
        u=urlsplit(route.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/fixture': return await route.fulfill(content_type='text/html',body='fixture')
            f=(args.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.root) and f.is_file():
                return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await route.fulfill(status=404)
        if route.request.method=='POST' or u.hostname=='dj.invalid':posts.append((u.hostname,u.path))
        await route.abort()
    await ctx.route('**/*',intercept)
    writer=await ctx.new_page();await writer.goto(HOST+'/fixture')
    async def put(key, value):
        await writer.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[key,value])
    for key,value in dict(fixture('vi'), **{KEY:[row()]}).items():
        await put(key,value)
    p=await ctx.new_page()
    p.on('pageerror',lambda e:errs.append(str(e)))
    p.set_default_timeout(15000)
    p.set_default_navigation_timeout(100000)
    await p.clock.install(time=datetime.datetime.fromtimestamp(SEVEN/1000,datetime.timezone.utc))
    await p.add_init_script("""window.hold61=false;
        addEventListener('storage',e=>{if(window.hold61)e.stopImmediatePropagation();},true);
    """)
    await p.goto(HOST+'/',wait_until='domcontentloaded')
    tid=p.get_by_test_id
    async def stress(container, controls):
        measurement=await container.evaluate("""e=>{
          const nodes=[...e.querySelectorAll('div,input,textarea,h1,h2,h3,h4,h5,h6,[role=heading]')].filter(n=>!n.closest('svg') &&
              (n.matches('input,textarea')||[...n.childNodes].some(c=>c.nodeType===3&&c.textContent.trim())));
          for(const n of nodes){
            const s=getComputedStyle(n), f=parseFloat(s.fontSize), l=parseFloat(s.lineHeight);
            n.style.setProperty('font-size',2*f+'px','important');
            if(l)n.style.setProperty('line-height',2*l+'px','important');
          }
          return Math.max(e.scrollWidth,e.clientWidth)-e.clientWidth;
        }""")
        assert measurement<=1,measurement
        for control in controls:
            await control.scroll_into_view_if_needed()
            box=await control.bounding_box()
            assert box and box['x']>=-1 and box['x']+box['width']<=width+1,box
            assert min(box['width'],box['height'])>=43.5,box
            assert 0<=box['y'] and box['y']+box['height']<=p.viewport_size['height']+1,box
    async def shot(stage):
        if args.out:
            args.out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=args.out/f'{stage}-{width}.png',animations='disabled')
    def btn(label,within=p):return within.get_by_role('button',name=label,exact=True)
    async def stored():
        return await writer.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY)
    async def enter(multiple=False):
        await tid('dj-context-menu').click()
        await btn('Lịch DJ').click()
        await expect(tid('dj-schedule-item').first if multiple else tid('dj-schedule-item')).to_contain_text(READY)
    async def updated(next):
        await put(KEY,[next])
        await expect(tid('dj-schedule-item')).to_contain_text(f"{next['interval']} phút")
    menu=tid('dj-context-menu')
    composer=p.get_by_label('Tin nhắn cho DJ',exact=True)
    panel=tid('dj-schedules')
    item=tid('dj-schedule-item')
    runs=tid('dj-schedule-history')
    manage=lambda:btn('Quản lý',item)
    try:
        skip=p.get_by_text('Bỏ qua',exact=True)
        dj=p.get_by_label('Nói với AI DJ',exact=True)
        await skip.or_(dj).first.wait_for(timeout=45000)
        if await skip.is_visible():await skip.click()
        await dj.click()
        await composer.fill(DRAFT)
        await enter()
        await manage().click()
        await btn('Lịch sử chạy',item).click()
        await expect(runs).to_have_count(0 if args.baseline else 1)
        if args.baseline:
            await expect(btn('Quản lý các lần chạy',item)).to_be_visible()
            await shot('baseline-two-routes')
            await btn('Quản lý các lần chạy',item).click()
        await expect(runs).to_be_visible()
        await expect(tid('dj-run-open')).to_have_count(2)
        await shot('filtered-runs')
        if args.baseline:
            # The header bypasses the parent schedule list, unlike the tab.
            await btn('Về hội thoại').click()
            await expect(runs).to_have_count(0)
            await expect(panel).to_have_count(0)
            await expect(composer).to_have_value(DRAFT)
            print('REPRO R60: redundant per-card history; header skips schedule list.',flush=True)
            await enter()
            await manage().click()
        else:
            await expect(btn('Về lịch',p)).to_be_visible()
            await btn('Về lịch',p).press('Enter')
            await expect(panel).to_be_visible()
            await expect(btn('Lịch sử chạy',item)).to_be_focused()
            await expect(btn('Quản lý các lần chạy',item)).to_have_count(0)
        await btn('Xoá',item).click()
        await expect(btn('Xác nhận xoá',item)).to_be_visible()
        # An actual second browser document modifies the schedule. Not a
        # same-page stub, and driven to a verified new revision repaint.
        next=dict(row(),rev=2,interval=65,nextAt=SEVEN+3*HOUR+15*60000)
        await updated(next)
        if args.baseline:
            await expect(btn('Xác nhận xoá',item)).to_be_visible()
            await shot('baseline-delete-retargeted')
            await btn('Xác nhận xoá',item).click()
            await expect(item).to_have_count(0)
            assert await stored()==[]
            print('REPRO R60: old confirmation deletes revised schedule.',flush=True)
            await put(KEY,[next])
            await expect(item).to_be_visible()
        else:
            await expect(btn('Xác nhận xoá',item)).to_have_count(0)
            await expect(p.get_by_text(KEEP,exact=True)).to_be_visible()
            assert await stored()==[next]
            await shot('schedule-review-invalidated')
            await btn('Xoá',item).click()
            await btn('Giữ lịch',item).click()
            await expect(btn('Xác nhận xoá',item)).to_have_count(0)
            assert await stored()==[next]
        await tid('dj-tab-runs').click()
        await tid('dj-run-open').first.click()
        await tid('dj-run-delete').click()
        await expect(tid('dj-run-confirm')).to_be_visible()
        # Keep the run key but change its result, exactly the case which used
        # to reuse confirmation with the newly painted object.
        modified=dict(next,rev=3,history=[next['history'][0],dict(next['history'][-1],state='source_changed')])
        await put(KEY,[modified])
        await expect(tid('dj-run-row').first).to_contain_text('Nguồn đã đổi')
        if args.baseline:
            await expect(tid('dj-run-confirm')).to_be_visible()
            await shot('baseline-run-retargeted')
            await tid('dj-run-confirm').click()
            await expect(tid('dj-run-open')).to_have_count(1)
            assert len((await stored())[0]['history'])==1
            assert not posts and not errs,(posts,errs)
            print('REPRO R60: old confirmation deletes changed run.',flush=True)
            return
        await expect(tid('dj-run-confirm')).to_have_count(0)
        await expect(p.get_by_text(KEEP_RUN,exact=True)).to_be_visible()
        assert await stored()==[modified]
        await shot('run-review-invalidated')
        await tid('dj-run-delete').click()
        await btn('Giữ lại',runs).click()
        await expect(tid('dj-run-confirm')).to_have_count(0)
        await tid('dj-run-delete').click()
        await tid('dj-run-confirm').evaluate('el=>{el.click();el.click();}')
        await expect(tid('dj-run-open')).to_have_count(1)
        after,=await stored()
        assert after['rev']==4 and after['nextAt']==modified['nextAt'] and after['history']==modified['history'][:1]
        await btn('Về lịch',p).click()
        await expect(tid('dj-tab-runs')).to_be_focused()
        # A stale rendered confirmation cannot bypass the primary snapshot
        # when an app in a second tab holds the same production write lock.
        await btn('Xoá',item).click()
        await p.evaluate('window.hold61=true')
        await writer.evaluate("""()=>{navigator.locks.request('holysic.music-schedules.v1',()=>new Promise(resolve=>{
          window.release61=resolve;}));}""")
        await writer.wait_for_function('!!window.release61')
        await btn('Xác nhận xoá',item).click()
        late=dict(after,rev=5,interval=70,nextAt=SEVEN+3*HOUR+1800000)
        await put(KEY,[late])
        await writer.evaluate('window.release61()')
        await expect(panel.get_by_text('Chưa xác nhận thay đổi. Kiểm tra lịch mới nhất rồi thử lại.',exact=True)).to_be_visible()
        assert await stored()==[late]
        await p.evaluate('window.hold61=false')
        await expect(item).to_contain_text('70 phút')
        # Escape/keyboard back and the in-app navigation use the same stack.
        await tid('dj-tab-runs').click()
        await p.keyboard.press('Escape')
        await expect(panel).to_be_visible()
        await expect(tid('dj-tab-runs')).to_be_focused()
        # Do not throw away typed schedule fields merely because the listener
        # hit Back instead of the explicit Cancel button.
        await btn('Tạo lịch',panel).click()
        await btn('Sau vài phút',panel).click()
        minutes=p.get_by_label('Số phút sau khi lưu',exact=True)
        await minutes.fill('47')
        await btn('Về lịch').press('Enter')
        discard=tid('dj-schedule-discard-review')
        await expect(discard).to_be_visible()
        keep=btn('Tiếp tục sửa',discard)
        throw=btn('Bỏ thay đổi',discard)
        await expect(keep).to_be_focused()
        await stress(discard,[keep,throw])
        await shot('discard-2x')
        await keep.press('Enter')
        await expect(minutes).to_have_value('47')
        await btn('Về lịch').click()
        await btn('Bỏ thay đổi',discard).click()
        await expect(panel).to_be_visible()
        assert await stored()==[late]
        await btn('Về hội thoại').click()
        await expect(composer).to_have_value(DRAFT)
        await expect(menu).to_be_focused()
        # The same hierarchy is accessible from the real Settings door.
        await menu.press('Enter')
        await p.get_by_label('Cài đặt AI & Quyền riêng tư',exact=True).click()
        door=tid('ai-settings-schedule-door')
        all_settings=tid('ai-settings-detail-back')
        await door.or_(all_settings).first.wait_for()
        if await all_settings.is_visible():await all_settings.click()
        await door.click()
        await tid('dj-tab-runs').click()
        await expect(runs).to_be_visible()
        await btn('Về lịch').click()
        await expect(panel).to_be_visible()
        await expect(tid('dj-tab-runs')).to_be_focused()
        await btn('Đóng').last.click()
        await expect(door).to_be_focused()
        await tid('dj-settings-return').click()
        await expect(composer).to_have_value(DRAFT)
        assert await stored()==[late] and not posts and not errs,(posts,errs)
        if width==390:
            # Six real rows scroll; return to the specific history launcher,
            # not the top, another schedule, or the Chat behind the sheet.
            collection=[late,*(dict(late,id=f'second-{i}',interval=80+i*5,
                nextAt=late['nextAt']+i*360000) for i in range(1,6))]
            await put(KEY,collection)
            await enter(multiple=True)
            last=item.filter(has_text='105 phút')
            await btn('Quản lý',last).click()
            origin=btn('Lịch sử chạy',last)
            await origin.scroll_into_view_if_needed()
            offset=await panel.evaluate('el=>el.scrollTop')
            assert offset>300,offset
            await origin.click()
            await expect(tid('dj-run-row')).to_have_count(1)
            await tid('dj-tab-rules').click()
            await expect(origin).to_be_focused()
            restored=await panel.evaluate('el=>el.scrollTop')
            assert abs(restored-offset)<3,(offset,restored)
            print('PASS 390 near-bottom return preserves exact schedule launcher and scroll position:',round(offset),'→',round(restored),flush=True)
        print('PASS',width,'single filtered Runs route; keyboard and Settings back; stale schedule/run reviews and lock race blocked; exact run removed once; 2x discard preserves draft; no provider posts.',flush=True)
    except Exception:
        await shot('failure')
        print('FAIL',width,errs,(await p.locator('body').inner_text())[-1450:],flush=True)
        raise
    finally:await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--widths',default='320,390')
    ap.add_argument('--baseline',action='store_true')
    ap.add_argument('--out',type=Path)
    args=ap.parse_args()
    args.root=args.root.resolve()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,headless=True,args=['--disable-dev-shm-usage'])
        try:
            for width in args.widths.split(','):
                await exercise(browser,args,int(width))
        finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
