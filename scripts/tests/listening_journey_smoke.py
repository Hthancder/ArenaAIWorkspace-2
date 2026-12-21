"""Personalization 04: one listener from quick setup to the following cold start.

Run: python scripts/tests/listening_journey_smoke.py <export> --chromium <executable>
Uses the same isolated origin, command line and WAV fixture factory as session_faults_smoke.
No real account, file, provider or device. Existing scoped styles, pinned P, duplicate A/Q,
missing B, prior plays, saved rules, date and the explicit [] clear are injected fixtures.
App UI drives onboarding, look, handedness, Signature, habits, session creation and repair,
journal, pause-only transfers, return to default and disabling habits. No DJ grant is given.
"""
import asyncio
import base64
import json
import math
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from playwright.async_api import async_playwright
from session_faults_smoke import BASE, CHROMIUM, DATA, INIT, SEED, route


def tone(hz):
    block = bytes(128 + int(43 * math.sin(i * 2 * math.pi * hz / 8000)) for i in range(8000))
    return DATA.getvalue()[:44] + block * 240


PRIOR = """() => {
  const p = JSON.parse(localStorage[PREF]);
  Object.assign(p, {
    minimalHintSeen:true, launchAnimation:'off', musicVideo:false, resumeQueue:true, autoPlaySimilar:false,
    playerLooks:{'song:itunes-audit-A':{style:'POSTER'}, 'list:Q':{style:'LIQUID'}},
    homeLayout:{doors:['playlist:P','local','liked'], habits:false}
  });
  const x = {id:'itunes-audit-A',source:'itunes',title:'Nhạc A',artist:'Minh',artworkUrl:'',durationSec:240};
  localStorage.setItem('@holysic/playlists_v1', JSON.stringify([
    {name:'Ghim này',id:'P',createdAt:11,updatedAt:22,tracks:[x],trackIds:[x.id]}
  ]));
  localStorage.setItem('@holysic/liked_tracks_v1', JSON.stringify([x]));
  localStorage.setItem(PREF, JSON.stringify(p));
}"""

NIGHT = """() => {
  const item = (id,name,visual) => ({id,name,visual,symbol:id==='night'?'moon':'sunny'});
  const rule = (id,target,start,end) => ({id,target,days:[0,1,2,3,4,5,6],start,end,all:false,enabled:true});
  const book = {version:1,revision:1,shortcut:true,manual:null,
    items:[item('night','Đêm',{tone:'oled',playerStyle:'CINEMATIC'}),item('focus','Tập trung',{tone:'ivory'})],
    rules:[rule('s1','night',1320,360),rule('s2','focus',1200,1380)]
  };
  localStorage.setItem('@holysic/spaces_v1', JSON.stringify(book));
  const s = shelf(), track = s.items[0].queue[0];
  const history = Array.from({length:20},(_,i)=>({track,id:'play'+i,
    playedAt:Date.parse('2026-12-13T21:50:00+07:00')-i*300000,listenedSec:200}));
  localStorage.setItem('@holysic/history_v1', JSON.stringify(history));
  const x=s.items.find(e=>e.name==='B');
  Object.assign(x.queue[0],{id:'lf:Old/Chieu.wav',source:'local',title:'B cũ'});
  localStorage.setItem(BOOK, JSON.stringify(s));
}"""


async def run(browser):
    context = await browser.new_context(viewport={'width':390, 'height':844}, service_workers='block',
                                        timezone_id='Asia/Ho_Chi_Minh')
    errors, hits = [], []

    async def guard(req):
        if urlsplit(req.request.url).hostname not in (urlsplit(BASE).hostname, None):
            hits.append((req.request.url, req.request.post_data))
        await route(req)

    await context.add_init_script(INIT)
    await context.route('**/*', guard)
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(18000)
    tid = page.get_by_test_id
    label = lambda s: page.get_by_label(s, exact=True).last
    txt = lambda s: page.get_by_text(s, exact=True).last
    tap = lambda s: page.get_by_role('button', name=s, exact=True).last.click()
    tab = lambda s: page.get_by_role('tab', name=s, exact=True).first.click()
    prefs = lambda: page.evaluate('JSON.parse(localStorage[PREF])')
    hand = lambda: page.evaluate("JSON.parse(localStorage.getItem('@holysic/handedness_v1'))")
    mini = tid('mini-player')
    space = tid('home-space')

    async def home(reload=True):
        if reload:
            await page.reload()
        await space.wait_for()

    def clock(hour, minute):
        return datetime(2026, 12, 14, hour, minute, tzinfo=timezone(timedelta(hours=7)))

    try:
        await page.clock.set_fixed_time(clock(21,59))
        await page.goto(BASE)
        await label('Tên của bạn').fill('  Minh  ')
        await tap('Tiếp tục')
        await txt('Chào Minh!').wait_for()
        await tap('Bắt đầu nghe')
        await page.wait_for_function("JSON.parse(localStorage[PREF])?.onboarded===true")
        assert (await prefs())['profileName'] == 'Minh'
        await page.evaluate(PRIOR)
        await page.reload()
        await tab('HolySic')
        await tap('Tiếp tục thiết lập')
        await tap('Tiếp tục')
        await tap('Điện ảnh')
        await tap('Trình phát')
        await txt('Bài này đang dùng kiểu riêng.').wait_for()
        await page.get_by_role('switch',name='Áp dụng cả kiểu trình phát',exact=True).click()
        await tap('Tiếp tục')
        await tap('Bắt đầu nghe')
        await page.wait_for_function("!JSON.parse(localStorage[PREF]).setupProgress")
        look = (await prefs())['playerLooks']
        assert look['global']['style'] == 'CINEMATIC'
        assert look['song:itunes-audit-A']['style'] == 'POSTER' and look['list:Q']['style'] == 'LIQUID'
        assert await page.evaluate("!played.length && !(JSON.parse(localStorage.getItem('@holysic/history_v1'))||[]).length")
        print('PASS J1 Quick onboarding, resume, Cinematic, scopes retained', flush=True)

        await page.reload()
        await tab('HolySic')
        await txt('Điều khiển & tiện ích').click()
        hs = lambda s: tid('hs-personal-' + s)
        await hs('hand').click()
        await hs('hand-right').click()
        await hs('save').click()
        await hs('save').wait_for(state='detached')
        toolbar = await hand()
        assert toolbar['toolbar']['hand'] == 'right' and toolbar['toolbar']['order'][-1] == 'queue'
        await page.reload()
        await tab('HolySic')
        await txt('Giao diện & màu sắc').click()
        await tap('Phong cách')
        await tap('Tất cả')
        await tap('Midnight Blue')
        await tap('Dùng phong cách này')
        await page.wait_for_function("!!JSON.parse(localStorage[PREF])?.signatureVisual")
        assert json.loads((await prefs())['signatureVisual'])['background'] == '#0B1525'

        # Simulate existing data at rest, not a write racing a running player.
        await page.goto(BASE + '/seed')
        await page.evaluate(SEED, {'raw':base64.b64encode(tone(330)).decode()})
        await page.evaluate(NIGHT)
        await page.goto(BASE)
        await home(False)
        await label('Lối tắt và tuỳ chỉnh trang chủ').click()
        await label('Theo thói quen').click()
        await txt('Xong').click()
        await page.wait_for_function('JSON.parse(localStorage[PREF]).homeLayout.habits')
        a = await prefs()
        assert a['homeLayout']['doors'][0] == 'playlist:P' and a['playerLooks'] == look
        assert not await txt('Bạn hay nghe buổi tối').count()
        print('PASS J2 Right queue, Midnight Blue, pinned P, short history', flush=True)

        await mini.get_by_text('Nhạc A',exact=True).click()
        await label('Hàng chờ').click()
        await tid('sessions-queue').click()
        await label('Tên phiên').fill('Duet A')
        await tid('session-save').click()
        await tid('session-save').wait_for(state='detached')
        s = await page.evaluate("shelf().items.find(x=>x.name==='Duet A')")
        assert [s['cursor'],s['index'],s['positionSec'],s['queue'][2]['_playerRow']['playlist']] == ['x2',2,157,'Q']
        await home()
        await tid('home-saved-audit-b').wait_for()
        assert not await tid('home-saved-' + s['id']).count()
        print('PASS J3 Exact 2nd A/Q at 02:37, no duplicate Home card', flush=True)

        await tab('Thư viện')
        await txt('Lịch sử nghe').click()
        await tid('library-day-replay').click()
        await tid('journal-write').click()
        await tid('journal-note').fill('HS_PRIVATE_E5')
        await tid('journal-save').click()
        await tid('journal-saved').wait_for()
        key = '@holysic/journal_v1:2026-12-14'
        assert await page.evaluate("k=>JSON.parse(localStorage[k]).saved.text",key) == 'HS_PRIVATE_E5'
        await context.set_offline(True)
        await home()
        await tid('home-saved-audit-b').click()
        await tid('session-locate').wait_for()
        assert not await tid('session-open').count() and not await tid('session-play').count()
        assert await page.evaluate("now().cursor==='x2'&&now().positionSec===157&&!played.length")
        print('PASS J4 Private journal; no substitution for missing B offline', flush=True)

        await tid('session-locate').click()
        async with page.expect_file_chooser() as chooser:
            await tid('session-import').click()
        await (await chooser.value).set_files({'name':'Về đêm.wav','mimeType':'audio/wav','buffer':tone(770)})
        await txt('Về đêm.wav').click()
        await tid('session-link').click()
        await tid('session-link').wait_for(state='detached')
        await page.clock.set_fixed_time(clock(22,1))
        await page.evaluate("window.dispatchEvent(new Event('focus'))")
        await page.wait_for_timeout(480)
        assert 'Tập trung' in await space.text_content()
        await tid('session-open').click()
        await tid('session-back').wait_for(state='detached')
        await space.get_by_text('Đêm',exact=True).wait_for()
        assert await page.evaluate("!played.length&&now().queue[now().index].id==='lf:Về đêm.wav'")
        await tid('home-saved-' + s['id']).click()
        await tid('session-open').click()
        await tid('session-back').wait_for(state='detached')
        await mini.get_by_text('Nhạc A',exact=True).wait_for()
        assert await page.evaluate("""now().cursor==='x2'&&now().positionSec===157&&
            now().queue[2]._playerRow.playlist==='Q'&&now().shuffle&&now().repeat==='ONE'&&!played.length""")
        print('PASS J5 Relink B, 22:00 rule held, return A paused; repeat + shuffle', flush=True)

        await page.goto(BASE + '/seed')
        await page.evaluate("localStorage.setItem('@holysic/history_v1','[]')")
        await page.goto(BASE)
        await home(False)
        await space.click()
        await tid('pick-common').click()
        await tid('pick-common').wait_for(state='detached')
        await label('Lối tắt và tuỳ chỉnh trang chủ').click()
        await label('Theo thói quen').click()
        await txt('Xong').click()
        await page.wait_for_function('!JSON.parse(localStorage[PREF]).homeLayout.habits')
        await home()
        final = await prefs()
        assert not final['homeLayout'].get('habits') and final['homeLayout']['doors'][0] == 'playlist:P'
        assert final['playerLooks'] == look and toolbar == await hand()
        assert json.loads(final['signatureVisual'])['background'] == '#0B1525'
        assert await page.evaluate("""k=>!JSON.parse(localStorage.getItem('@holysic/history_v1')).length&&
            JSON.parse(localStorage[k]).saved.text==='HS_PRIVATE_E5'&&!played.length""",key)
        assert 'Đêm' not in await space.text_content()
        assert 'HS_PRIVATE_E5' not in str(hits) and not errors, errors
        print('PASS J6 Journal and preferences survive history clear, default and cold start', flush=True)
    finally:
        await context.close()


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=CHROMIUM,
            args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage','--mute-audio'])
        try:
            await run(browser)
        finally:
            await browser.close()


if __name__ == '__main__':
    asyncio.run(main())
