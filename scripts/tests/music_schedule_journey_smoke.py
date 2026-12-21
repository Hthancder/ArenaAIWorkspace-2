"""A real mobile journey with a synthetic library. Local UI only; no remote provider or notifications."""
import argparse, asyncio, datetime, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS

KEY='@holysic/ai/music_schedules_v1'
async def exercise(root,width,evidence,chromium,before=False,withheld=False,landscape=False):
    root=root.resolve()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium)
        ctx=await browser.new_context(viewport={'width':width,'height':320 if landscape else 700 if width==320 else 844},timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
        outbound=[]; failures=[]
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            if r.request.method=='POST' or u.hostname=='dj.invalid':outbound.append((u.hostname,u.path))
            await r.abort()
        await ctx.route('**/*',route)
        state={k:v for k,v in seed().items() if k==SETTINGS or 'custom_provider' in k}
        state['@holysic/liked_tracks_v1']=[
          {'id':'demo-'+str(i),'source':'itunes','title':title,'artist':artist,'durationSec':220+i,'artworkUrl':''}
          for i,(title,artist) in enumerate([('Vườn mưa','An Nhiên'),('Ban mai','Phù Sa'),('Ngày trong veo','Lâm An')])]
        await ctx.add_init_script("if (!localStorage.getItem('plan-ui-seeded')) {localStorage.setItem('plan-ui-seeded','1');for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v));}")
        pg=await ctx.new_page(); pg.set_default_timeout(8000);pg.on('pageerror',lambda e: failures.append(str(e)))
        await pg.clock.install(time=datetime.datetime(2026,12,11,0,0,tzinfo=datetime.timezone.utc))
        await pg.goto('https://holysic.test/');await pg.get_by_text('Bỏ qua',exact=True).click();await pg.get_by_label('Nói với AI DJ',exact=True).click()
        await pg.get_by_label('Tin nhắn cho DJ',exact=True).fill('Lên lịch soạn 15 phút nhạc mỗi ngày từ sáng mai 07:15')
        await pg.get_by_label('Duyệt lịch',exact=True).click()
        panel=pg.get_by_test_id('dj-schedules');await panel.wait_for()
        async def dismiss_chat_schedule():
            await pg.get_by_test_id('dj-header').get_by_label('Về hội thoại',exact=True).click()
            await panel.wait_for(state='detached')
            await pg.get_by_test_id('dj-header').get_by_label('Đóng',exact=True).click()
        if landscape:
            mode=panel.get_by_role('button',name='Mỗi ngày',exact=True)
            task=panel.get_by_role('button',name='Tác vụ',exact=False).first
            if not before:
                task=panel.get_by_test_id('dj-schedule-task-card')
                time=panel.get_by_test_id('dj-schedule-time-card')
                aa,bb=await task.bounding_box(),await time.bounding_box()
                assert abs(aa['y']-bb['y'])<=1 and bb['x']>aa['x']+150,(aa,bb)
                print('SCHEDULE_WIDE_TWO_COLUMNS',aa,bb,flush=True)
            await mode.wait_for()
            if evidence:
                evidence.mkdir(parents=True,exist_ok=True)
                await pg.screenshot(path=evidence/f'{"before" if before else "review"}-wide.png')
            if not before:
                field=panel.get_by_label('Giờ HH:MM')
                await field.fill('07:20')
                await pg.set_viewport_size({'width':320,'height':700})
                await field.wait_for()
                assert await field.input_value()=='07:20'
                await panel.get_by_test_id('dj-run-count').fill('3')
                assert await pg.evaluate('(k)=>localStorage.getItem(k)',KEY) is None
                await panel.get_by_role('button',name='Lưu lịch',exact=True).press('Enter')
                await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
                rows=await pg.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
                assert len(rows)==1 and rows[0]['time']=='07:20' and rows[0]['limit']==3,rows
                assert not outbound and not failures,(outbound,failures)
                print('PASS retains time & run count across rotation, one scheduled rule, zero outbound',flush=True)
            await browser.close()
            return
        if evidence:
            evidence.mkdir(parents=True,exist_ok=True)
            await pg.screenshot(path=str(evidence/f'{"before" if before else "review"}-{width}.png'))
        if before:await browser.close();return
        assert await panel.get_by_role('button',name='Ngày mai',exact=True).get_attribute('aria-pressed')=='true'
        assert not await panel.get_by_label('Ngày đầu YYYY-MM-DD').count()
        assert await panel.get_by_label('Giờ HH:MM').input_value()=='07:15'
        assert not await panel.get_by_label('Múi giờ IANA').count()
        assert not await panel.get_by_text('Nhắc mở HolySic',exact=True).count()
        assert await pg.evaluate('(k)=>localStorage.getItem(k)',KEY) is None
        await panel.get_by_label('Giờ HH:MM').fill('07:20')
        await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
        await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
        assert not await panel.get_by_label('Giờ HH:MM').count()
        stored=await pg.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
        assert len(stored)==1 and stored[0]['time']=='07:20' and stored[0]['goal']==15 and stored[0]['timing']=='daily' and not stored[0].get('receipt')
        if evidence:await pg.screenshot(path=str(evidence/f'upcoming-{width}.png'))
        await pg.clock.fast_forward(await pg.evaluate("Date.parse('2026-12-12T00:20:25Z')-Date.now()"))
        await panel.get_by_role('button',name='Xem bản nháp',exact=True).click()
        await panel.get_by_text('1. Vườn mưa · An Nhiên',exact=True).wait_for()
        if evidence:await pg.screenshot(path=str(evidence/f'draft-{width}.png'))
        if withheld:
            # Same-origin storage in the same document gives NO storage event to this UI;
            # it still holds the old React likes. Only the canonical action-time read can stop it.
            await pg.evaluate("()=>localStorage.setItem('@holysic/liked_tracks_v1','[]')")
            await panel.get_by_role('button',name='Lưu playlist',exact=True).click()
            await panel.get_by_text('Nguồn nhạc đã đổi. Không lưu playlist.',exact=True).wait_for()
            assert not await panel.get_by_text('1. Vườn mưa · An Nhiên',exact=True).count()
            assert not await panel.get_by_text('3 bài đã soạn',exact=True).count()
            assert not await panel.get_by_role('button',name='Lưu playlist',exact=True).count()
            await pg.wait_for_function("(k)=>JSON.parse(localStorage.getItem(k))[0].receipt.state==='source_changed'",arg=KEY)
            # Restoring the same ids cannot restore the old occurrence. New music still belongs to the listener.
            await pg.evaluate("v=>localStorage.setItem('@holysic/liked_tracks_v1',JSON.stringify(v))",state['@holysic/liked_tracks_v1'])
            await dismiss_chat_schedule()
            assert not await pg.get_by_test_id('schedule-home-draft').count()
            assert not await pg.evaluate('(k)=>JSON.parse(localStorage.getItem(k))[0].receipt.saveState',KEY)
            assert not await pg.evaluate("()=>JSON.parse(localStorage.getItem('@holysic/playlists_v1')||'[]').some(p=>p.id.startsWith('pl-dj-schedule'))")
            assert not outbound and not failures,(outbound,failures)
            await browser.close();print('PASS withheld storage event: stale Save removed 3 titles/count/actions and made no playlist claims/writes/provider requests; restored source did not revive the old draft');return
        await panel.get_by_role('button',name='Lưu playlist',exact=True).click()
        await panel.get_by_text('Đã lưu playlist.',exact=True).wait_for()
        assert await pg.evaluate("()=>JSON.parse(localStorage.getItem('@holysic/playlists_v1')).filter(p=>p.id.startsWith('pl-dj-schedule')).length")==1
        assert await pg.evaluate('()=>document.documentElement.scrollWidth<=window.innerWidth')
        await dismiss_chat_schedule()
        await pg.get_by_role('tab',name='HolySic',exact=True).click()
        await pg.get_by_text('AI & Quyền riêng tư',exact=True).last.click()
        door=pg.get_by_test_id('ai-settings-schedule-door');await door.click();await panel.wait_for()
        await panel.get_by_role('button',name='Tra kết quả lịch',exact=True).click()
        await pg.get_by_test_id('dj-schedule-history').get_by_role('button',name='Về Lịch DJ',exact=True).click()
        await panel.get_by_role('button',name='Tạo lịch',exact=True).click()
        await panel.get_by_role('button',name='Ngày mai',exact=True).click();await panel.get_by_label('Giờ HH:MM',exact=True).fill('09:00')
        assert not await panel.get_by_label('Múi giờ IANA',exact=True).count()
        await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
        await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
        rows=await pg.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
        assert len(rows)==2 and rows[1]['timing']=='once' and rows[1]['limit']==1
        assert not any(x.get('reminderLanguage') or x.get('readyAlertLanguage') for x in rows)
        await pg.get_by_role('dialog').filter(has=panel).get_by_label('Đóng',exact=True).click()
        # A remote OFF closes the settings path; re-enabling does not open the schedule panel for the user.
        editor=await ctx.new_page();await editor.goto('https://holysic.test/')
        await editor.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;localStorage.setItem(k,JSON.stringify(s))}",SETTINGS)
        await door.wait_for(state='detached');assert not await pg.get_by_test_id('dj-schedules').count()
        assert not outbound and not failures,(outbound,failures)
        await browser.close(); print(f'PASS {width}: Chat → editable daily draft → next date → three real fixture tracks → playlist once; 0 provider requests')
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('--width',type=int,default=390);p.add_argument('--evidence',type=Path);p.add_argument('--chromium',default='/tmp/chromium');p.add_argument('--before',action='store_true');p.add_argument('--withheld',action='store_true');p.add_argument('--landscape',action='store_true');a=p.parse_args();asyncio.run(exercise(a.root,a.width,a.evidence,a.chromium,a.before,a.withheld,a.landscape))
