"""Device-only Chat schedule, approval, missed-free tick and controls."""
import argparse
import asyncio
import datetime
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS

KEY = '@holysic/ai/music_schedules_v1'

async def run(root, chromium):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium)
        context = await browser.new_context(viewport={'width': 375, 'height': 812}, timezone_id='Asia/Ho_Chi_Minh')
        requests = []
        async def route(req):
            url = urlsplit(req.request.url)
            if url.hostname == 'holysic.test':
                path = (root / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if path.is_relative_to(root) and path.is_file():
                    return await req.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            if url.hostname == 'dj.invalid':
                requests.append(req.request.url)
            await req.abort()
        await context.route('**/*', route)
        state = {k:v for k,v in seed().items() if k==SETTINGS or 'custom_provider' in k}
        state['@holysic/liked_tracks_v1'] = [
            {'id':'itunes-721','source':'itunes','title':'Fixture liked song','artist':'Fixture artist',
             'durationSec':240,'artworkUrl':''}]
        playlist_song = {'id':'itunes-722','source':'itunes','title':'Only in the selected playlist',
                         'artist':'Fixture artist','durationSec':205,'artworkUrl':''}
        state['@holysic/playlists_v1'] = [{'id':'source-list','name':'Fixture Source','tracks':[playlist_song],
            'trackIds':['itunes-722'],'createdAt':1700000000000,'updatedAt':1700000000000}]
        await context.add_init_script("""if (!localStorage.getItem('schedule-fixture')) {
          localStorage.setItem('schedule-fixture','true');
          for (const [key,value] of Object.entries(""" + json.dumps(state) + """)) localStorage.setItem(key, JSON.stringify(value));
        }""")
        # Emulate separate visible windows so both runners can contend for the Web Lock.
        await context.add_init_script("""Object.defineProperties(document, {
          hidden: {get: () => false}, visibilityState: {get: () => 'visible'}
        });""")
        page = await context.new_page()
        await page.clock.install(time=datetime.datetime(2026,12,11,1,0,tzinfo=datetime.timezone.utc))
        await page.goto('https://holysic.test/')
        await page.get_by_text('Bỏ qua',exact=True).click()
        await page.get_by_label('Nói với AI DJ',exact=True).click()
        before = await page.evaluate("()=>localStorage.getItem('@holysic/playback_session_v1')")
        await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('Lên lịch soạn 15 phút nhạc')
        await page.get_by_label('Duyệt lịch',exact=True).click()
        panel = page.get_by_test_id('dj-schedules')
        await panel.wait_for()
        assert not await panel.get_by_role('button',name='Nhắc mở HolySic',exact=True).count()
        assert not await panel.get_by_role('button',name='Báo khi bản nháp sẵn sàng',exact=True).count()
        assert await page.evaluate("key=>localStorage.getItem(key)",KEY) is None
        await panel.get_by_role('button',name='Kiểu lặp khác',exact=True).click()
        await panel.get_by_role('button',name='Theo khoảng phút',exact=True).click()
        await panel.get_by_label('Khoảng phút',exact=True).fill('15')
        await panel.get_by_role('button',name='15 phút',exact=True).click()
        await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
        await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
        other = await context.new_page()
        await other.goto('https://holysic.test/')
        await other.get_by_label('Nói với AI DJ',exact=True).wait_for()
        lock_name = 'holysic.music-schedules.v1'
        await page.evaluate("""name=>new Promise(held=> {
          void navigator.locks.request(name,()=>new Promise(release=>{
            window.releaseScheduleFixture = release;
            held();
          }));
        })""",lock_name)
        for window in (page,other):
            await window.evaluate("""name=>{
              window.scheduleLockAttempts = 0;
              const request = navigator.locks.request.bind(navigator.locks);
              navigator.locks.request = (key,...args)=>{
                if(key===name) window.scheduleLockAttempts++;
                return request(key,...args);
              };
            }""",lock_name)
        await page.bring_to_front()
        await page.clock.fast_forward(16 * 60000)
        await asyncio.gather(*(window.wait_for_function("()=>window.scheduleLockAttempts===1")
                               for window in (page,other)))
        await page.evaluate("()=>window.releaseScheduleFixture()")
        await page.wait_for_function("key=>JSON.parse(localStorage.getItem(key))[0].runs===1",arg=KEY)
        await other.close()
        await panel.get_by_role('button',name='Xem bản nháp',exact=True).click()
        await panel.get_by_text('1. Fixture liked song · Fixture artist',exact=True).wait_for()
        await page.clock.fast_forward(30 * 1000)
        assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[0].runs",KEY)==1
        history = await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[0].history",KEY)
        assert len(history)==1 and history[0]['state']=='ready', history
        assert await page.evaluate("()=>localStorage.getItem('@holysic/playback_session_v1')")==before
        assert not requests
        await page.get_by_test_id('dj-header').get_by_label('Về hội thoại',exact=True).click()
        await panel.wait_for(state='detached')
        await page.get_by_test_id('dj-header').get_by_label('Đóng',exact=True).click()
        await page.get_by_test_id('schedule-home-draft').click()
        await panel.get_by_text('1. Fixture liked song · Fixture artist',exact=True).wait_for()
        await panel.get_by_role('button',name='Lưu playlist',exact=True).click()
        await panel.get_by_text('Đã lưu playlist.',exact=True).wait_for()
        assert await page.evaluate("()=>JSON.parse(localStorage.getItem('@holysic/playlists_v1')).filter(x=>x.id.startsWith('pl-dj-schedule-')).map(x=>x.trackIds)")==[['itunes-721']]
        assert not await panel.get_by_role('button',name='Lưu playlist',exact=True).count()

        await panel.get_by_role('button',name='Quản lý',exact=True).click()
        await panel.get_by_role('button',name='Tạm dừng',exact=True).click()
        await panel.get_by_role('button',name='Tiếp tục',exact=True).wait_for()
        await page.get_by_test_id('schedule-home-draft').wait_for(state='detached')
        await page.clock.fast_forward(31 * 60000)
        assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[0].runs",KEY)==1
        await panel.get_by_role('button',name='Tiếp tục',exact=True).click()
        await panel.get_by_role('button',name='Tạm dừng',exact=True).wait_for()
        await panel.get_by_role('button',name='Xoá',exact=True).click()
        await panel.get_by_role('button',name='Xác nhận xoá',exact=True).click()
        await page.wait_for_function("key=>localStorage.getItem(key)==='[]'",arg=KEY)
        await panel.get_by_role('button',name='Tạo lịch',exact=True).click()
        await panel.get_by_role('button',name='Kiểu lặp khác',exact=True).click()
        await panel.get_by_role('button',name='Theo khoảng phút',exact=True).click()
        await panel.get_by_label('Khoảng phút',exact=True).fill('15')
        await panel.get_by_role('button',name='Chọn nguồn',exact=True).click()
        await panel.get_by_role('button',name='Fixture Source',exact=True).click()
        await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
        await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
        await page.clock.fast_forward(16 * 60000)
        await panel.get_by_role('button',name='Xem bản nháp',exact=True).click()
        await panel.get_by_text('1. Only in the selected playlist · Fixture artist',exact=True).wait_for()
        await page.evaluate("""()=>{const k='@holysic/playlists_v1';const ps=JSON.parse(localStorage.getItem(k));
             ps.find(p=>p.id==='source-list').updatedAt++;localStorage.setItem(k,JSON.stringify(ps));}""")
        await page.clock.fast_forward(15 * 60000)
        await panel.get_by_text('Nguồn đã đổi · duyệt lại lịch',exact=False).wait_for()
        assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[0].paused",KEY)
        await panel.get_by_role('button',name='Quản lý',exact=True).click()
        await panel.get_by_role('button',name='Lịch sử chạy',exact=True).click()
        history=page.get_by_test_id('dj-schedule-history')
        await history.get_by_text('Chỉ lịch đã chọn',exact=True).wait_for()
        assert await history.get_by_test_id('dj-run-open').count()==2
        await history.get_by_test_id('dj-run-open').first.click()
        await history.get_by_text('Đã kiểm tra lúc',exact=False).wait_for()
        await page.get_by_role('button',name='Về lịch',exact=True).click()
        assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[0].history.map(e=>e.state)",KEY)==['ready','source_changed']
        await panel.get_by_role('button',name='Tạo lịch',exact=True).click()
        await panel.get_by_role('button',name='Kiểu lặp khác',exact=True).click()
        await panel.get_by_role('button',name='Mỗi tuần',exact=True).click()
        await panel.get_by_role('button',name='Ngày khác',exact=True).click()
        await panel.get_by_label('Ngày đầu YYYY-MM-DD',exact=True).fill('2026-12-12')
        await panel.get_by_label('Giờ HH:MM',exact=True).fill('12:00')
        await panel.get_by_role('checkbox',name='CN',exact=True).click()
        await panel.get_by_role('button',name='Tuỳ chỉnh lịch',exact=True).click()
        await panel.get_by_label('Ngày dừng YYYY-MM-DD',exact=True).fill('2026-12-13')
        await panel.get_by_text('Lần kế',exact=False).wait_for()
        await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
        await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
        assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[1].weekdays",KEY)==[6,0]
        assert await page.evaluate("key=>JSON.parse(localStorage.getItem(key))[1].endDate",KEY)=='2026-12-13'
        await page.clock.fast_forward(await page.evaluate("()=>Date.parse('2026-12-13T05:01:00Z')-Date.now()"))
        await page.get_by_test_id('schedule-home-draft').wait_for()
        assert await page.evaluate("key=>{const row=JSON.parse(localStorage.getItem(key))[1];return row.runs===1 && row.nextAt===null}",KEY)
        await page.clock.fast_forward(86400000)
        await page.get_by_test_id('schedule-home-draft').wait_for(state='detached')
        await panel.get_by_text('Bản nháp hết hạn',exact=False).wait_for()
        assert not await panel.get_by_role('button',name='Xem bản nháp',exact=True).count()
        await page.wait_for_function("key=>JSON.parse(localStorage.getItem(key))[1].receipt.trackIds.length===0",arg=KEY)
        # Reload to exercise lookup independently of the earlier composer and its open schedule form.
        await page.reload()
        await page.get_by_label('Nói với AI DJ',exact=True).click()
        chat_before = await page.evaluate("()=>localStorage.getItem('@holysic/ai/ai_dj_sessions_v1')")
        async def lookup(command):
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill(command)
            await page.get_by_label('Tra kết quả lịch',exact=True).click()
            return page.get_by_test_id('dj-schedule-history')
        history_panel = await lookup('Xem lịch sử chạy mỗi tuần 2026-12-13')
        await history_panel.get_by_role('button',name='Xem chi tiết kỳ',exact=True).click()
        await history_panel.get_by_text('Bản nháp của kỳ này hiện không còn mở được.',exact=True).wait_for()
        assert not await history_panel.get_by_text('Fixture liked song',exact=False).count()
        await page.get_by_role('button',name='Về hội thoại',exact=True).click()
        history_panel = await lookup('Xem lịch sử chạy đã soạn 2026-12-11')
        await history_panel.get_by_role('button',name='Xem chi tiết kỳ',exact=True).click()
        await history_panel.get_by_text('Bản nháp của kỳ này hiện không còn mở được.',exact=True).wait_for()
        assert not await history_panel.get_by_text('Only in the selected playlist',exact=False).count()
        await page.get_by_role('button',name='Về hội thoại',exact=True).click()
        if not await page.get_by_label('Lịch DJ',exact=True).is_visible():
            await page.get_by_test_id('dj-context-menu').click()
        await page.get_by_label('Lịch DJ',exact=True).click()
        await panel.get_by_role('button',name='Tạo lịch',exact=True).click()
        await panel.get_by_role('button',name='Kiểu lặp khác',exact=True).click()
        await panel.get_by_role('button',name='Theo khoảng phút',exact=True).click()
        await panel.get_by_label('Khoảng phút',exact=True).fill('15')
        await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
        await page.clock.fast_forward(16 * 60000)
        await panel.get_by_role('button',name='Tra kết quả lịch',exact=True).click()
        history_panel = page.get_by_test_id('dj-schedule-history')
        await history_panel.get_by_role('button',name='Hôm nay',exact=True).click()
        await history_panel.get_by_role('button',name='Xem chi tiết kỳ',exact=True).click()
        await history_panel.get_by_text('Fixture liked song · Fixture artist',exact=True).wait_for()
        editor = await context.new_page()
        await editor.goto('https://holysic.test/')
        await editor.evaluate("""()=>localStorage.setItem('@holysic/preferences_v1',JSON.stringify(
          {blacklist:{tracks:[],artists:['Fixture artist']}}))""")
        await history_panel.get_by_text('Bản nháp của kỳ này hiện không còn mở được.',exact=True).wait_for()
        assert not await history_panel.get_by_text('Fixture liked song',exact=False).count()
        await editor.evaluate("key=>localStorage.removeItem(key)",KEY)
        await history_panel.get_by_text('Không có kết quả trong khoảng đã chọn.',exact=True).wait_for()
        assert not await history_panel.get_by_role('button',name='Ẩn chi tiết',exact=True).count()
        assert await page.evaluate("()=>localStorage.getItem('@holysic/ai/ai_dj_sessions_v1')")==chat_before
        assert not requests
        await browser.close()
        print('PASS: Schedule approval, exact Home draft, two tabs, run history, weekday/end-date, local Chat lookup, exact detail and expiry/blacklist/erase fences')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium',default='/tmp/chromium')
    args=parser.parse_args()
    asyncio.run(run(args.export.resolve(),args.chromium))
