"""Synthetic device tasks, runs and edits on a local Expo export. No provider or outside network."""
import argparse
import asyncio
import datetime
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import SETTINGS, seed

KEY = '@holysic/ai/music_schedules_v1'
PLAYS = '@holysic/history_v1'
LIKED = '@holysic/liked_tracks_v1'
PLAYBACK = '@holysic/playback_session_v1'
LIBRARY = '@holysic/playlists_v1'


async def test(root, width, chromium, evidence):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium, args=['--disable-dev-shm-usage'])
        ctx = await browser.new_context(viewport={'width':width, 'height':700 if width==320 else 844},
                                        timezone_id='Asia/Ho_Chi_Minh', service_workers='block')
        errors, calls = [], []

        async def route(req):
            u=urlsplit(req.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await req.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await req.fulfill(status=404,body='')
            if req.request.method=='POST' or u.hostname=='dj.invalid':
                calls.append((u.hostname,u.path))
            await req.abort()

        await ctx.route('**/*',route)
        state={k:v for k,v in seed().items() if k==SETTINGS or 'custom_provider' in k}
        midnight=datetime.datetime(2026,12,14,0,0,tzinfo=datetime.timezone.utc)
        state[LIKED]=[dict(id='demo-'+str(i),source='itunes',title=title,artist=artist,durationSec=221+60*i,artworkUrl='')
          for i,(title,artist) in enumerate([('Vườn mưa','An Nhiên'),('Ban mai','Phù Sa'),('Vườn mưa (Live)','An Nhiên')])]
        state[PLAYS]=[dict(id='play-'+str(i),track=state[LIKED][item],playbackKind='full',listenedSec=90,
                           playedAt=int(midnight.timestamp()*1000)-3600000*(1+i))
                      for i,item in enumerate([0,1,0,2,0])]
        await ctx.add_init_script('if (!localStorage.getItem("job-seeded")) {localStorage.setItem("job-seeded","1");'
                                  'for (const [k,v] of Object.entries('+json.dumps(state)+')) localStorage.setItem(k, JSON.stringify(v));}')
        pg=await ctx.new_page()
        pg.set_default_timeout(11000)
        pg.on('pageerror',lambda e:errors.append(str(e)))
        await pg.clock.install(time=midnight)
        # Isolated test double instead of writing the machine's real clipboard.
        await pg.add_init_script('Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.noteCopy=text}}})')
        await pg.goto('https://holysic.test/')
        await pg.get_by_text('Bỏ qua',exact=True).click()
        panel=pg.get_by_test_id('dj-schedules')
        history=pg.get_by_test_id('dj-schedule-history')
        item=panel.get_by_test_id('dj-schedule-item').first
        btn=lambda label:panel.get_by_role('button',name=label,exact=True)
        label=lambda text:panel.get_by_label(text,exact=True)
        job=lambda part:panel.get_by_test_id('dj-job-'+part)
        save=btn('Lưu lịch')
        pin=pg.get_by_test_id('miu-calendar-pin')
        letter=pg.get_by_test_id('miu-calendar-letter')
        review=panel.get_by_test_id('dj-schedule-preview')

        async def shot(name):
            if evidence:
                evidence.mkdir(parents=True,exist_ok=True)
                await pg.screenshot(path=evidence/f'{name}-{width}.png')

        async def rows():
            return await pg.evaluate('k=>JSON.parse(localStorage.getItem(k)||"[]")',KEY)

        async def check_player_and_library():
            # Opening a second app tab or reloading can persist the idle
            # player. Check every playback field, not the checkpoint time.
            session,library=await pg.evaluate('ks=>ks.map(k=>localStorage.getItem(k))',[PLAYBACK,LIBRARY])
            if session is not None:
                current=json.loads(session)
                current.pop('savedAt',None)
                assert current==dict(queue=[],index=0,positionSec=0,shuffle=False,repeat='OFF'),current
            assert library is None,library

        async def due(at):
            await pg.clock.fast_forward(await pg.evaluate('at=>at-Date.now()+19000',at))

        async def stress(name):
            # Stress text (not SVG or icons); no assumption of native Dynamic Type.
            faults=await panel.evaluate("""p=>{
              const raw=[...p.querySelectorAll('div,textarea,input')].filter(e=>e.matches('input,textarea') ||
                [...e.childNodes].some(n=>n.nodeType===3 && n.textContent.trim()));
              const styles=raw.map(e=>{ const c=getComputedStyle(e);
                return [e,parseFloat(c.fontSize),parseFloat(c.lineHeight),e.getAttribute('style')]; });
              window.resumeLayout=()=>{for(const [e,,,style] of styles){
                if(style===null)e.removeAttribute('style');else e.setAttribute('style',style);
              }};
              for(const [e,f,h] of styles){
                e.style.setProperty('font-size',2*f+'px','important');
                if(h)e.style.setProperty('line-height',2*h+'px','important');
              }
              return [...p.querySelectorAll('div,[role=button],[role=checkbox],textarea,input')].flatMap(e=>{
                const b=e.getBoundingClientRect();
                if(!b.width||!b.height||e.closest('svg'))return [];
                return b.right>innerWidth+1||b.left< -1||
                  (e.matches('[role=button],[role=checkbox]') && (b.width<43.5||b.height<43.5))||
                  (!e.matches('input,textarea') && e.scrollWidth>e.clientWidth+2)
                  ? [[(e.innerText||'').slice(0,55),b.left,b.width,b.height,e.clientWidth,e.scrollWidth]] : [];
              });
            }""")
            await shot(name+'-large')
            await pg.evaluate("()=>window.resumeLayout()")
            assert not faults,faults[:5]

        try:
            await check_player_and_library()
            await pg.get_by_label('Nói với AI DJ',exact=True).click()
            await pg.get_by_label('Tin nhắn cho DJ',exact=True).fill('Lên lịch tổng kết 7 ngày, 3 bài nghe nhiều mỗi ngày 07:04')
            await pg.get_by_label('Duyệt lịch',exact=True).click()
            await job('history-allow').wait_for()
            await expect(save).to_be_disabled()
            assert not await rows() and not await pin.count()
            assert not await btn('Chọn nguồn').count()
            await job('history-allow').click()
            await expect(save).to_be_enabled()
            await label('Số ngày (1–90)').fill('12')
            await expect(save).to_be_disabled()
            await label('Số ngày (1–90)').fill('7')
            await job('history-allow').focus()
            await pg.keyboard.press('Space')
            await expect(save).to_be_enabled()
            await panel.evaluate('e=>e.scrollTop=0')
            await pg.wait_for_timeout(120)
            await shot('01-recap')
            await stress('01-recap')
            await save.scroll_into_view_if_needed()
            await shot('02-review')
            await save.click()
            await pin.wait_for()
            saved,=await rows()
            assert saved['job']['kind']=='recap' and saved['job']['historyApproved'] is True and saved['job']['count']==3
            assert not saved.get('receipt') and 'source' not in saved
            await due(saved['nextAt'])
            await letter.wait_for()
            assert await letter.locator('svg text').all_text_contents()==['T12','14']
            assert await letter.evaluate('e=>getComputedStyle(e).pointerEvents==="none"')
            await pg.wait_for_timeout(650)
            await shot('03-letter')
            await btn('Xem kết quả').click()
            await expect(job('result')).to_contain_text('5 lượt')
            await expect(job('result')).to_contain_text('3 lượt')
            await expect(job('result')).to_contain_text('Vườn mưa')
            assert not await btn('Lưu playlist').count()
            await job('result').scroll_into_view_if_needed()
            await shot('04-result')
            await stress('04-result')
            current,=await rows()
            assert current['runs']==1 and 'Vườn mưa' not in json.dumps(current,ensure_ascii=False)
            await btn('Tra kết quả lịch').click()
            await history.get_by_role('button',name='Xem chi tiết kỳ',exact=True).click()
            await expect(history.get_by_test_id('dj-job-result')).to_contain_text('Vườn mưa')
            if width==320:
                # A different tab clears the recording history. Old text must
                # be withdrawn in this open panel and never be replayed.
                other=await ctx.new_page()
                await other.goto('https://holysic.test/')
                await other.evaluate('k=>{localStorage.removeItem(k);localStorage.setItem("@holysic/history_clear_v1","cut")}',PLAYS)
                await expect(history.get_by_test_id('dj-job-result')).to_have_count(0)
                await pg.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt.state==='source_changed'",arg=KEY)
                await other.close()
            await history.get_by_role('button',name='Về Lịch DJ',exact=True).click()
            await btn('Quản lý').click()
            await btn('Tạm dừng').click()
            await btn('Tiếp tục').wait_for()
            await btn('Sửa').click()
            await job('choose').click()
            await shot('05-change')
            await stress('05-change')
            await job('compare').click()
            await job('request').fill('So sánh hai bản mình chọn, không tự phát.')
            await label('Bản thứ nhất').fill('Vườn mưa Live')
            await label('Bản thứ hai').fill('Vườn mưa Live')
            await expect(save).to_be_disabled()
            await label('Bản thứ hai').fill('Ban mai')
            await label('Giờ HH:MM').fill('07:20')
            await expect(review).to_contain_text('Lịch vẫn tạm dừng.')
            await expect(job('before')).to_contain_text('Tổng kết')
            await expect(review).to_contain_text('So sánh hai bản')
            await review.scroll_into_view_if_needed()
            await shot('06-before-after')
            await save.click()
            await btn('Quản lý').click()
            revised,=await rows()
            for field in ['id','anchor','expires','runs','history']:
                assert current[field]==revised[field],field
            assert revised['paused'] and 'historyApproved' not in revised['job'] and not revised.get('receipt')
            await btn('Tiếp tục').click()
            await btn('Tạm dừng').wait_for()
            await due(revised['nextAt'])
            await btn('Xem kết quả').click()
            await expect(job('result')).to_contain_text('Ban mai')
            await expect(job('result')).to_contain_text('Vườn mưa (Live)')
            await expect(job('result')).to_contain_text('Chênh lệch')
            await job('result').scroll_into_view_if_needed()
            await shot('07-compare')
            await btn('Tạo lịch').click()
            await job('choose').click()
            await job('mix').click()
            await job('request').fill('Bản phòng thu của An Nhiên')
            await label('Số bài (1–50)').fill('3')
            await label('Tìm đủ các từ (tuỳ chọn)').fill('An Nhiên')
            await label('Bỏ qua cụm từ (tuỳ chọn)').fill('live')
            await label('Giờ HH:MM').fill('07:30')
            await save.click()
            await pg.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).length===2',arg=KEY)
            mix=(await rows())[1]
            await due(mix['nextAt'])
            await btn('Xem bản nháp').click()
            await expect(item).to_contain_text('1. Vườn mưa · An Nhiên')
            assert (await rows())[1]['receipt']['trackIds']==['demo-0']
            await btn('Tạo lịch').click()
            await job('choose').click()
            await job('note').click()
            await job('request').fill('Hỏi DJ cách tập cello sau giờ học.')
            await label('Giờ HH:MM').fill('07:35')
            await save.click()
            await pg.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).length===3',arg=KEY)
            note=(await rows())[2]
            await due(note['nextAt'])
            await letter.wait_for()
            await item.get_by_role('button',name='Xem kết quả',exact=True).click()
            await expect(job('result')).to_contain_text('tập cello')
            await job('transfer').wait_for()
            await job('result').scroll_into_view_if_needed()
            await shot('08-note')
            # A non-empty draft is never replaced: copy only on request.
            expected=note['job']['instruction']
            await expect(job('transfer')).to_contain_text('Sao chép')
            await job('transfer').click()
            await pg.wait_for_function('text=>window.noteCopy===text',arg=expected)
            header=pg.get_by_test_id('dj-header')
            await header.get_by_label('Về hội thoại',exact=True).click()
            composer=pg.get_by_label('Tin nhắn cho DJ',exact=True)
            assert (await composer.input_value()).startswith('Lên lịch tổng kết')
            await composer.fill('')
            await header.get_by_label('Đóng',exact=True).click()
            await pg.get_by_test_id('schedule-home-result').click()
            await expect(job('result')).to_contain_text(expected)
            assert not await panel.get_by_text('Kết quả bạn mở đã thay đổi.',exact=False).count()
            await check_player_and_library()
            await pg.reload()
            await pg.get_by_label('Nói với AI DJ',exact=True).click()
            await check_player_and_library()
            await pg.get_by_test_id('dj-context-menu').click()
            await pg.get_by_label('Lịch DJ',exact=True).click()
            saved_note=panel.get_by_test_id('dj-schedule-item').filter(has_text='Lời nhắn riêng')
            await saved_note.get_by_role('button',name='Xem kết quả',exact=True).click()
            await expect(job('transfer')).to_contain_text('Đưa vào ô chat')
            await job('transfer').click()
            await expect(composer).to_have_value(expected)
            await shot('09-composer')
            assert not calls and not errors,(calls,errors)
            await check_player_and_library()
            await ctx.set_offline(True)
            await panel.wait_for(state='detached')
            await expect(letter).to_have_count(0)
            await expect(composer).to_have_count(0)
            assert not calls and not errors,(calls,errors)
            print('PASS',width,'scope • keyboard • derived receipt • history • paused task change • distinct compare • custom source filters • private prompt + copy • Home • composer (unsent) • offline • 2× text • no provider/playlist/playback')
        except BaseException:
            print('Snapshot:',(await pg.locator('body').inner_text())[-2100:],errors,await rows())
            await shot('error')
            raise
        finally:
            await browser.close()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('--width',type=int,default=390)
    p.add_argument('--chromium',default='/tmp/chromium')
    p.add_argument('--evidence',type=Path)
    a=p.parse_args()
    asyncio.run(test(a.root.resolve(),a.width,a.chromium,a.evidence))
