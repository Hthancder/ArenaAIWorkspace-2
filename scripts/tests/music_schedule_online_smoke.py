"""Offline → missed → explicit recovery → ordinary next occurrence. Local Expo export and synthetic music only."""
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
LIBRARY = '@holysic/playlists_v1'
PLAYBACK = '@holysic/playback_session_v1'
LOCK = 'holysic.music-schedules.v1'


async def run(root, width, chromium, evidence):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium, args=['--disable-dev-shm-usage'])
        ctx = await browser.new_context(viewport={'width':width, 'height':700 if width==320 else 844},
                                        timezone_id='Asia/Ho_Chi_Minh', service_workers='block')
        network, errors = [], []

        async def route(request):
            url = urlsplit(request.request.url)
            if url.hostname=='holysic.test':
                path=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if path.is_relative_to(root) and path.is_file():
                    return await request.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
                return await request.fulfill(status=404,body='')
            if request.request.method=='POST' or url.hostname=='dj.invalid':
                network.append((request.request.method,url.hostname))
            await request.abort()

        await ctx.route('**/*', route)
        data={k:v for k,v in seed().items() if k==SETTINGS or 'custom_provider' in k}
        data['@holysic/liked_tracks_v1']=[
            dict(id='demo-'+str(i),source='itunes',title=title,artist=artist,durationSec=234+i,artworkUrl='')
            for i,(title,artist) in enumerate([('Vườn mưa','An Nhiên'),('Ban mai','Phù Sa'),('Ngày trong veo','Lâm An')])]
        await ctx.add_init_script('if (!localStorage.getItem("schedule-fixture")) {localStorage.setItem("schedule-fixture","1");'
                                  'for (const [k,v] of Object.entries('+json.dumps(data)+')) localStorage.setItem(k, JSON.stringify(v));}')
        page=await ctx.new_page()
        page.set_default_timeout(11000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.clock.install(time=datetime.datetime(2026,12,31,16,58,tzinfo=datetime.timezone.utc))
        await page.goto('https://holysic.test/')
        await page.get_by_text('Bỏ qua',exact=True).click()
        panel=page.get_by_test_id('dj-schedules')
        open_dj=page.get_by_label('Nói với AI DJ',exact=True)
        pin=page.get_by_test_id('miu-calendar-pin')
        delivery=page.get_by_test_id('miu-calendar-draft')
        btn=lambda s:panel.get_by_role('button',name=s,exact=True)
        label=lambda s:panel.get_by_label(s,exact=True)

        async def shot(name):
            if evidence:
                evidence.mkdir(parents=True,exist_ok=True)
                await page.screenshot(path=evidence/f'schedule-{name}-{width}.png')

        async def rows():
            return await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')",KEY)

        async def open_schedule():
            await open_dj.click()
            await page.get_by_test_id('dj-context-menu').click()
            await page.get_by_label('Lịch DJ',exact=True).click()
            await btn('Quản lý').wait_for()

        async def offline():
            await ctx.set_offline(True)
            await panel.wait_for(state='detached')
            await expect(open_dj).to_have_count(0)
            await expect(pin).to_have_count(0)
            await expect(delivery).to_have_count(0)
            await expect(page.get_by_test_id('schedule-home-draft')).to_have_count(0)

        async def online():
            await ctx.set_offline(False)
            await open_dj.wait_for()
            await expect(panel).to_have_count(0)

        async def stamp(target,day):
            await target.wait_for()
            dates=await target.locator('svg text').all_text_contents()
            assert dates==['T1',day],dates
            assert await target.evaluate('e=>getComputedStyle(e).pointerEvents==="none"')

        async def large():
            # A CSS stress probe, not a claim of device Dynamic Type support.
            await panel.evaluate("""panel=>{
              const raw=[...panel.querySelectorAll('div,input')].filter(e=>e.matches('input') ||
                 [...e.childNodes].some(n=>n.nodeType===3 && n.textContent.trim()));
              const styles=raw.map(e=>{const s=getComputedStyle(e);
                 return [e,parseFloat(s.fontSize),parseFloat(s.lineHeight)];});
              for(const [el,f,h] of styles) {
                 el.style.setProperty('font-size',2*f+'px','important');
                 if(h)el.style.setProperty('line-height',2*h+'px','important');
              }
            }""")
            failures=await panel.evaluate("""p=>[...p.querySelectorAll('div,[role=button],input')].flatMap(e=>{
              const b=e.getBoundingClientRect();
              if(!b.width||!b.height||e.closest('svg'))return [];
              return b.right>innerWidth+1||b.left< -1||
               (e.getAttribute('role')==='button' && (b.width<43.5||b.height<43.5))||
               (!e.matches('input') && e.scrollWidth>e.clientWidth+2)
               ? [[(e.innerText||'').slice(0,55),b.left,b.width,b.height,e.clientWidth,e.scrollWidth]] : [];
            })""")
            assert not failures,failures[:5]

        try:
            before=await page.evaluate('k=>localStorage.getItem(k)',PLAYBACK)
            await open_dj.click()
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('Lên lịch soạn 15 phút nhạc mỗi ngày từ sáng mai 00:01')
            await page.get_by_label('Duyệt lịch',exact=True).click()
            await btn('Lưu lịch').wait_for()
            assert not await rows() and not await pin.count()
            await btn('Lưu lịch').click()
            await stamp(pin,'01')
            await page.wait_for_timeout(700)
            await shot('pinned')
            created,=await rows()
            expected=datetime.datetime(2026,12,31,17,1,tzinfo=datetime.timezone.utc)
            assert created['date']=='2027-01-01' and created['nextAt']==int(expected.timestamp()*1000)
            # Repeating the exact creation does not silently duplicate a schedule.
            await btn('Tạo lịch').click()
            await btn('Mỗi ngày').click()
            await btn('Ngày mai').click()
            await btn('15 phút').click()
            await label('Giờ HH:MM').fill('00:01')
            await expect(btn('Lưu lịch')).to_be_disabled()
            await panel.get_by_text('Đã có lịch này.',exact=False).wait_for()
            await btn('Huỷ').click()
            # Edit a paused schedule to an equivalent time in a different zone.
            await btn('Quản lý').click()
            await btn('Tạm dừng').click()
            await btn('Tiếp tục').wait_for()
            await btn('Sửa').click()
            await btn('Tuỳ chỉnh lịch').click()
            await label('Múi giờ IANA').fill('Asia/Tokyo')
            await label('Giờ HH:MM').fill('02:01')
            await expect(panel.get_by_test_id('dj-schedule-preview')).to_contain_text('Lịch vẫn tạm dừng.')
            await btn('Lưu lịch').click()
            await stamp(pin,'01')
            revised,=await rows()
            for key in ['id','runs','anchor','expires','nextAt','limit']:
                assert created[key]==revised[key],key
            assert revised['paused'] and revised['zone']=='Asia/Tokyo' and revised['rev']==3
            await btn('Quản lý').click()
            await btn('Tiếp tục').click()
            await btn('Tạm dừng').wait_for()
            active,=await rows()
            assert not active['paused'] and active['nextAt']==created['nextAt']
            await offline()
            await page.clock.fast_forward(4*60000)
            assert await rows()==[active]
            await online()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.state==='missed'",arg=KEY)
            missed,=await rows()
            assert missed['runs']==0 and missed['receipt']['trackIds']==[] and len(missed['history'])==1
            assert missed['nextAt']==active['nextAt']+86400000
            await open_schedule()
            await expect(pin).to_have_count(0)
            await expect(delivery).to_have_count(0)
            await btn('Soạn bù ngay').click()
            await stamp(delivery,'01')
            await panel.get_by_text('1. Vườn mưa · An Nhiên',exact=True).wait_for()
            recovered,=await rows()
            assert recovered['receipt']['recoveredFrom']==created['nextAt'] and recovered['runs']==0
            assert len(recovered['receipt']['trackIds'])==3 and len(recovered['history'])==2
            await page.wait_for_timeout(850)
            await shot('manual')
            # A tap already queued on a Web Lock cannot migrate to a new connection.
            await btn('Quản lý').click()
            await page.evaluate("""name=>new Promise(acquired=>{
                void navigator.locks.request(name,()=>new Promise(release=>{
                  window.releaseScheduleLock=release;acquired();
                }));
            })""",LOCK)
            await btn('Tạm dừng').click()
            await page.wait_for_function("()=>navigator.locks.query().then(s=>s.pending.some(l=>l.name==='holysic.music-schedules.v1'))")
            await offline()
            await online()
            await page.evaluate('()=>window.releaseScheduleLock()')
            await page.evaluate('name=>navigator.locks.request(name,()=>true)',LOCK)
            assert await rows()==[recovered]
            await open_schedule()
            await btn('Xem bản nháp').wait_for()
            assert not await pin.count() and not await delivery.count()
            # A normal *future* run can produce one verified draft; no playlist or queue write.
            await page.clock.fast_forward(await page.evaluate('at=>at-Date.now()+22000',missed['nextAt']))
            await stamp(delivery,'02')
            await page.wait_for_timeout(850)
            await shot('next')
            await page.clock.fast_forward(31000)
            final,=await rows()
            assert final['runs']==1 and final['receipt']['at']==missed['nextAt'] and len(final['history'])==3
            assert len(final['receipt']['trackIds'])==3
            assert await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]').length",LIBRARY)==0
            assert await page.evaluate("k=>localStorage.getItem(k)",PLAYBACK)==before
            assert not network and not errors,(network,errors)
            await btn('Quản lý').click()
            await large()
            await shot('large')
            print('PASS',width,'New Year • exact calendar tile • duplicate prevention • paused Tokyo edit • offline+reconnect inside grace • explicit recovery • stale locked tap rejected • future draft once • 200% CSS • no autoplay/playlist/provider')
        except BaseException:
            print('Snapshot:',(await page.locator('body').inner_text())[-1700:],errors)
            await shot('error')
            raise
        finally:
            await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--width',type=int,default=390)
    parser.add_argument('--chromium',default='/tmp/chromium')
    parser.add_argument('--evidence',type=Path)
    args=parser.parse_args()
    asyncio.run(run(args.root.resolve(),args.width,args.chromium,args.evidence))
