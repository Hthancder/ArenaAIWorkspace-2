"""R71 work: real HolySic local schedule outcomes, no model/network effects.
python -B scripts/tests/dj_schedule71_smoke.py WEB --chromium BIN --out DIR [--baseline]
The default cases compare R70 (--baseline) to R71. --modes deep verifies page
two and exact keyboard focus; --before-page-fix reproduces that on first R71.
"""
import argparse, asyncio, datetime, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import KEY as CHAT
from schedule_runs28_smoke import fixture, KEY, PREF, LIKES, LISTS, PLAYER, WALL, SEVEN, HOUR, HOST

PRIMARY='exact-schedule'
DECOY='other-schedule'
SOURCE='pl-studio-source'
TITLE='Bộ nghe sau giờ vẽ'
WROTE='Bài gió trong bản Live'
OTHER='Playlist không liên quan'
ACTION='Chọn bản Live cho buổi vẽ'
PLAY='itunes-7718'
SETTING='@holysic/ai/settings_v1'
PROVIDER='@holysic/ai/custom_provider_v1'
BASE='2026-12-14'
TAGS=('missed','changed','empty')

def setup(mode,responses):
    d=fixture('vi')
    d[PREF].update(themeMode='light' if responses else 'dark')
    d[PROVIDER].update(apiFormat='responses' if responses else 'chat_completions',streamingEnabled=True)
    base=d[KEY][0]
    old=SEVEN-200000
    song=dict(id=PLAY,title=WROTE,artist='Tùng',source='itunes',album='Live',durationSec=260,artworkUrl='')
    rival=dict(id='itunes-7720',title='Bài gió bản Studio',artist='Tùng',source='itunes',album='Studio',durationSec=215,artworkUrl='')
    d[LIKES]=[song,rival]
    d[LISTS]=[
        dict(id=SOURCE,name=TITLE,createdAt=old-3000,updatedAt=old,trackIds=[PLAY],tracks=[song]),
        dict(id='pl-other',name=OTHER,createdAt=old,updatedAt=old,trackIds=[rival['id']],tracks=[rival]),
    ]
    mix=dict(kind='mix',instruction=ACTION,query='Live',count=1)
    if mode=='empty':mix.update(instruction='Tìm tango không có trong nguồn',query='tango')
    A={**base,'id':PRIMARY,'job':mix,'source':dict(playlistId=SOURCE,updatedAt=old-10 if mode in ('changed','deep') else old)}
    B={**base,'id':DECOY,'anchor':base['anchor']+120000,'nextAt':base['nextAt']+120000,
       'job':dict(kind='note',instruction='Câu hỏi trong lịch khác')}
    d[KEY]=[A,B]
    if mode=='deep':
        # Newer inert receipts fill page one; the live recoverable source is on page two.
        for i in range(9):
            at=SEVEN+30000+i*5000
            d[KEY].append({**A,'id':f'archival-fixture-{i}','job':dict(kind='mix',instruction='Kỳ cũ số '+str(i+1),count=1),
                'nextAt':None,'paused':True,'history':[dict(at=at,checkedAt=at+10,state='source_changed')]})
    return d

async def scenario(browser,args,mode,responses):
    tag=mode+('-responses' if responses else '-chat')
    data=setup(mode,responses)
    ctx=await browser.new_context(viewport=dict(width=320 if responses else 390,height=740 if responses else 844),
        timezone_id='Asia/Ho_Chi_Minh',service_workers='block',reduced_motion='reduce')
    await ctx.add_init_script('''if(!sessionStorage.schedule71){sessionStorage.schedule71='1';
      for(const [k,v] of Object.entries('''+json.dumps(data)+'''))localStorage.setItem(k,JSON.stringify(v))}
      window.schedule71Hidden=false;
      Object.defineProperties(document,{hidden:{get:()=>schedule71Hidden},
        visibilityState:{get:()=>schedule71Hidden?'hidden':'visible'}});
      window.media71=0; const p71=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){window.media71++;return p71.apply(this,arguments)};''')
    p=await ctx.new_page()
    p.set_default_timeout(15000)
    await p.clock.install(time=WALL-datetime.timedelta(minutes=4))
    errors,posts=[],[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(args.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if r.request.method=='POST' or u.hostname=='dj.invalid': posts.append((u.hostname,u.path))
        await r.abort()
    await ctx.route('**/*',route)
    lid=lambda s:p.get_by_label(s,exact=True)
    tid=p.get_by_test_id
    btn=lambda s:p.get_by_role('button',name=s,exact=True)
    async def state(k=KEY):return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',k)
    async def forward(ms):await p.clock.fast_forward(await p.evaluate('x=>x-Date.now()',ms))
    async def shot(name):
        if args.out:await p.screenshot(path=args.out/f'{tag}-{name}.png',animations='disabled')
    try:
        await p.goto(HOST)
        await p.get_by_text('Bỏ qua',exact=True).click()
        if mode=='missed':
            await p.evaluate("()=>{schedule71Hidden=true;document.dispatchEvent(new Event('visibilitychange'));}")
            await forward(SEVEN+90000)
            await p.evaluate("()=>{schedule71Hidden=false;document.dispatchEvent(new Event('visibilitychange'));}")
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.state==='missed'",arg=KEY)
        else:
            await forward(SEVEN+20000)
            await p.wait_for_function("([k,v])=>JSON.parse(localStorage.getItem(k))[0].receipt?.state===v",
                arg=[KEY,'source_changed' if mode in ('changed','deep') else 'empty'])
        await forward(SEVEN+141000)
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[1].receipt?.state==='ready'",arg=KEY)
        primary,other,*padding=await state()
        assert primary['runs']==(1 if mode=='empty' else 0),primary
        assert primary['paused']==(mode in ('changed','deep'))
        assert other['runs']==1 and other['receipt']['result']['kind']=='note'
        original_music=await state(LISTS)
        original_audio=await state(PLAYER)
        original_chat=await state(CHAT)
        await lid('Nói với AI DJ').click()
        panel=tid('dj-schedules')
        direct=(mode=='changed' and responses and not args.baseline) or mode=='deep'
        if direct:
            await lid('Tin nhắn cho DJ').fill('Xem lịch DJ nguồn đã đổi')
            await lid('Tra kết quả lịch').click()
        else:
            await tid('dj-context-menu').click()
            await lid('Lịch DJ').click()
            await panel.wait_for()
            # Choose the exact owner's Manage/History, not the global Runs tab.
            rule=panel.get_by_test_id('dj-schedule-item').filter(has_text=data[KEY][0]['job']['instruction'])
            await expect(rule).to_have_count(1)
            await rule.get_by_role('button',name='Quản lý',exact=True).click()
            await rule.get_by_role('button',name='Lịch sử chạy',exact=True).click()
        history=tid('dj-schedule-history')
        if mode=='deep':
            await expect(history.get_by_test_id('dj-run-row')).to_have_count(8)
            await history.get_by_role('button',name='Xem thêm',exact=True).click()
            await expect(history.get_by_test_id('dj-run-row')).to_have_count(10)
            exact=history.get_by_test_id('dj-run-open').nth(9)
            await exact.click()
            await expect(tid('dj-run-repair')).to_have_text('Duyệt lại nguồn')
            await shot('expanded')
            await tid('dj-run-repair').click()
            await expect(tid('dj-run-edit-context')).to_be_visible()
            await expect(tid('dj-job-request')).to_have_value(ACTION)
            await p.keyboard.press('Escape')
            await expect(history).to_be_visible()
            if args.before_page_fix:
                await expect(history.get_by_test_id('dj-run-row')).to_have_count(8)
                await expect(tid('dj-run-repair')).to_have_count(0)
            else:
                await expect(history.get_by_test_id('dj-run-row')).to_have_count(10)
                await expect(tid('dj-run-repair')).to_be_visible()
                await expect(exact).to_be_focused()
                box=await exact.bounding_box()
                assert box['y']+1>=0 and box['y']<p.viewport_size['height'],box
            await shot('returned')
            assert [primary,other,*padding]==await state() and original_audio==await state(PLAYER)
            assert not posts and not errors and not await p.evaluate('window.media71'),(posts,errors)
            print(('R71 before focus fix' if args.before_page_fix else 'R71 PASS'),tag,'page two and exact focus on back',flush=True)
            return
        await expect(history.get_by_test_id('dj-run-row')).to_have_count(1)
        if not direct:await expect(history.get_by_text('Chỉ lịch đã chọn',exact=True)).to_be_visible()
        await tid('dj-run-open').click()
        await shot('initial')
        if mode=='missed':
            await tid('dj-run-recover').click()
            await tid('dj-run-save').wait_for()
            matches=await history.get_by_test_id('dj-run-row').count()
            assert matches==(3 if args.baseline else 2),matches
            await expect(history.get_by_text('Chỉ lịch đã chọn',exact=True)).to_have_count(0 if args.baseline else 1)
            assert WROTE in await tid('dj-run-detail').inner_text()
            after,unchanged=await state()
            assert unchanged==other and primary['runs']==after['runs'] and primary['nextAt']==after['nextAt']
            assert after['receipt']['recoveredFrom']==primary['history'][0]['at']
            await shot('recovered')
        elif args.baseline:
            await expect(history.get_by_test_id('dj-run-repair')).to_have_count(0)
            if mode=='changed':
                await expect(history.get_by_text('Duyệt lại nguồn trong lịch trước lần tiếp theo.',exact=True)).to_be_visible()
            else:
                await expect(history.get_by_text('Không tìm thấy dữ liệu phù hợp khi kiểm tra.',exact=True)).to_be_visible()
            assert [primary,other]==await state()
        else:
            detail=tid('dj-run-follow-up')
            repair=tid('dj-run-repair')
            await expect(repair).to_have_text('Duyệt lại nguồn' if mode=='changed' else 'Sửa lịch này')
            await expect(detail).to_contain_text('không tính lượt' if mode=='changed' else 'đã tính lượt')
            await expect(tid('dj-run-next')).to_contain_text('Lịch hiện tạm dừng.' if mode=='changed' else 'Lần tới ·')
            await shot('follow-up')
            if mode=='changed':
                # Deliver no storage event: Review must not open from the
                # version the row happened to be displaying.
                await p.evaluate("""k=>{const all=JSON.parse(localStorage.getItem(k));
                  all[0].rev+=1;localStorage.setItem(k,JSON.stringify(all))}""",KEY)
                primary,other=await state()
                await repair.click()
                await expect(history.get_by_text('Lịch hoặc lần chạy vừa đổi. Xem lại trước khi sửa.',exact=True)).to_be_visible()
                await expect(panel).to_have_count(0)
                assert [primary,other]==await state()
            await repair.click()
            await expect(tid('dj-run-edit-context')).to_be_visible()
            await expect(tid('dj-job-request')).to_have_value(data[KEY][0]['job']['instruction'])
            assert [primary,other]==await state()
            await shot('editor')
            # Back from a read-only preview returns to the very same run.
            await p.keyboard.press('Escape')
            await expect(history).to_be_visible()
            await expect(tid('dj-run-follow-up')).to_be_visible()
            assert await history.get_by_test_id('dj-run-row').count()==1
            assert [primary,other]==await state()
            await repair.click()
            await expect(tid('dj-run-edit-context')).to_be_visible()
            store=panel.get_by_role('button',name='Lưu lịch',exact=True)
            if mode=='changed':
                await expect(store).to_be_disabled()
                await panel.get_by_role('button',name=TITLE,exact=True).click()
            else:
                await lid('Tìm đủ các từ (tuỳ chọn)').fill('Live')
            await expect(store).to_be_enabled()
            assert [primary,other]==await state()
            await store.click()
            await expect(panel.get_by_text('Đã cập nhật chính lịch này.'+(' Lịch vẫn tạm dừng.' if mode=='changed' else ''),exact=True)).to_be_visible()
            revised,b=await state()
            assert b==other and revised['id']==primary['id'] and revised['anchor']==primary['anchor']
            assert revised['history']==primary['history'] and revised['runs']==primary['runs']
            assert revised['paused']==(mode=='changed') and revised['nextAt']>await p.evaluate('Date.now()')
            assert revised['source']==data[KEY][0]['source'] or (mode=='changed' and revised['source']['updatedAt']==data[LISTS][0]['updatedAt'])
            assert not revised.get('receipt')
            await shot('saved')
            if mode=='changed':
                await panel.get_by_role('button',name='Tiếp tục',exact=True).click()
                await panel.get_by_text('Đã tiếp tục từ lần tới.',exact=True).wait_for()
                revised,b=await state()
                assert b==other and not revised['paused'] and revised['runs']==primary['runs']
                assert revised['history']==primary['history']
            await forward(revised['nextAt']+20000)
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.state==='ready'",arg=KEY)
            after,b=await state()
            assert after['receipt']['trackIds']==[PLAY] and b['runs']==other['runs']
            assert after['runs']==primary['runs']+1 and len(after['history'])==len(primary['history'])+1
            assert original_music==await state(LISTS) and original_audio==await state(PLAYER) and original_chat==await state(CHAT)
            assert not posts and not errors and not await p.evaluate('window.media71'),(posts,errors)
            print('R71 PASS',tag,'exact edit only; next occurrence produces verified Live source without an extra attempt',flush=True)
        if mode=='missed' or args.baseline:
            assert original_music==await state(LISTS) and original_audio==await state(PLAYER) and original_chat==await state(CHAT)
            assert not posts and not errors and not await p.evaluate('window.media71'),(posts,errors)
            print(('R70 REPRO' if args.baseline else 'R71 PASS'),tag,flush=True)
    finally:await ctx.close()

async def main(args):
    args.web=args.web.resolve()
    if args.out:args.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in args.modes.split(','):
                for resp in (False,True):
                    if ('responses' if resp else 'chat') in args.formats.split(','):
                        await scenario(b,args,mode,resp)
        finally:await b.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('web',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--before-page-fix',action='store_true')
    parser.add_argument('--modes',default=','.join(TAGS))
    parser.add_argument('--formats',default='chat,responses')
    asyncio.run(main(parser.parse_args()))
