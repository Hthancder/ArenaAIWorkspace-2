"""Personalization A through the real first launch and Settings entry. No live network."""
import argparse
import asyncio
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright

PREF = '@holysic/preferences_v1'
LIKES = '@holysic/liked_tracks_v1'
FIXTURE = {
    'profileName':'Minh', 'language':'vi', 'setupProgress':'look,look,tour', 'onboarded':False,
    'themeMode':'dark', 'motionFx':'off', 'videoWifiOnly':True, 'accentColor':'#5587B8',
    'musicColorMode':'theme', 'musicBase':'#192D37', 'musicInfluence':64,
    'playerStyle':'FLAGSHIP', 'playerLooks':{'global':{'style':'FLAGSHIP','tone':'warm','motion':False},
                                            'song:X':{'style':'POSTER'}},
}
X = {'id':'X','title':'Biển xanh','artist':'An','source':'local','durationSec':99,'artworkUrl':''}
INIT = """
if (!sessionStorage.first) {
    sessionStorage.first='yes';
    if (window.seed) for (const [key,value] of Object.entries(seed)) localStorage.setItem(key,JSON.stringify(value));
}
window.saves=[]; window.played=0;
const orig=Storage.prototype.setItem;
Storage.prototype.setItem=function(k,v) {
  if (k==='@holysic/preferences_v1' && window.measure) {
    saves.push(v);
    if (window.reject) throw new Error('Synthetic full disk');
  }
  return orig.call(this,k,v);
};
HTMLMediaElement.prototype.play=async function(){ played++; };
"""

async def run(root, chromium, shots):
    import json
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium)
        errors = []
        async def new(initial=None, size=(390,844)):
            page = await browser.new_page(viewport={'width':size[0], 'height':size[1]}, service_workers='block')
            page.set_default_timeout(30000)
            page.on('pageerror', lambda err: errors.append(str(err)))
            async def handle(route):
                u = urlsplit(route.request.url)
                if u.hostname == 'holysic.test':
                    f = (root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():
                        return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                await route.abort()
            await page.route('**/*',handle)
            await page.add_init_script('window.seed=' + json.dumps(initial) + ';\n' + INIT)
            await page.goto('https://holysic.test/')
            return page
        def button(name): return page.get_by_role('button',name=name,exact=True).last
        async def tap(name): await button(name).click()
        async def prefs(): return await page.evaluate('JSON.parse(localStorage.getItem("'+PREF+'"))')
        async def saved(cursor):
            await page.wait_for_function('cursor=>JSON.parse(localStorage.getItem("'+PREF+'")).setupProgress===cursor',arg=cursor)
            return await prefs()
        async def screenshot(name):
            if shots:
                shots.mkdir(exist_ok=True, parents=True)
                await page.wait_for_timeout(240)
                await page.screenshot(path=shots/(name+'.png'))
        async def setup():
            await page.get_by_role('tab',name='HolySic',exact=True).click()
            await tap('Tiếp tục thiết lập')
        async def show():
            await button('Điện ảnh').wait_for()
            await page.wait_for_timeout(180)
            await page.evaluate('window.measure=true; saves=[];')
        def switch(): return page.get_by_role('switch',name='Áp dụng cả kiểu trình phát',exact=True)
        async def unchanged():
            assert await page.evaluate('!played && saves.length===0 && !(JSON.parse(localStorage.getItem("@holysic/history_v1")) || []).length')
        try:
            page = await new()
            await page.get_by_label('Tên của bạn',exact=True).fill('  Minh  ')
            await tap('Tiếp tục')
            await page.get_by_text('Chào Minh!',exact=True).wait_for()
            await tap('Bắt đầu nghe')
            await button('Bắt đầu nghe').wait_for(state='hidden')
            a = await saved('sources,look,tour')
            assert a['profileName']=='Minh' and a['onboarded']
            await page.reload()
            await setup()
            await tap('Tiếp tục')
            await show()
            await screenshot('A1-fresh')
            await page.get_by_text('Bản xem thử',exact=True).wait_for()
            await tap('Thanh lịch')
            await tap('Cổ điển')
            await unchanged()
            await tap('Bỏ qua bước này')
            await saved('tour,look,tour')
            for _ in range(3): await tap('Quay lại')
            await tap('Bắt đầu nghe')
            await button('Bắt đầu nghe').wait_for(state='hidden')
            assert (await saved('look,tour'))['onboarded']
            await page.reload()
            await setup()
            await show()
            await tap('Tiếp tục')
            await tap('Bắt đầu nghe')
            assert (await saved(''))['onboarded']
            await page.close()
            page = await new()
            await tap('English')
            await tap('Continue')
            await page.get_by_text('Listening basics',exact=True).wait_for()
            await tap('Start listening')
            assert (await saved('sources,look,tour'))['profileName']==''
            await page.reload()
            await page.get_by_role('tab',name='HolySic',exact=True).wait_for()
            assert not await button('Start listening').count()
            await page.close()
            print('PASS A1 quick VI/EN + A2 completed sources/skip/back/quick/resume', flush=True)

            for action, cursor in [('Bỏ qua bước này','tour,look,tour'),('Quay lại','sources,look,tour,+sources')]:
                page = await new({PREF:FIXTURE})
                await show()
                await page.get_by_text('Đang dùng · Tùy chỉnh',exact=True).wait_for()
                assert await button('Tự chỉnh').get_attribute('aria-selected')!='true'
                await tap('Thanh lịch')
                await tap('Điện ảnh')
                await switch().click()
                await tap('Sống động')
                await page.get_by_text('Đang thử · Sống động',exact=True).wait_for()
                await page.get_by_text('Áp dụng cả kiểu trình phát · Liquid',exact=True).wait_for()
                assert await switch().get_attribute('aria-checked')=='true'
                await tap('Sáng')
                assert not await switch().count()
                await tap('Tối giản')
                await tap('Tự chỉnh')
                assert await button('Tự chỉnh').get_attribute('aria-selected')=='true'
                assert await button('Sáng').get_attribute('aria-selected')=='true'
                await unchanged()
                await tap(action)
                await saved(cursor)
                await page.reload()
                await button('Bắt đầu nghe' if action.startswith('Bỏ') else 'Tiếp tục').wait_for()
                p = await prefs()
                for k,v in FIXTURE.items():
                    if k!='setupProgress': assert p[k]==v, (k,p[k],v)
                await page.close()
            print('PASS A2 skip/back custom colour, manual restore and scoped changes',flush=True)

            for enabled in [False, True]:
                page = await new({PREF:FIXTURE,LIKES:[X]})
                await show()
                await tap('Điện ảnh')
                await tap('Trình phát')
                await page.get_by_text('Bài này đang dùng kiểu riêng.',exact=True).wait_for()
                assert await switch().get_attribute('aria-checked')=='false'
                await switch().click()
                if not enabled: await switch().click()
                await screenshot('A3-on' if enabled else 'A3-off')
                await unchanged()
                # Simulate a newer unrelated edit after the modal took its snapshot.
                await page.evaluate("""k=>{const p=JSON.parse(localStorage[k]); p.playerLooks.global.text='poetry';
                    p.rememberSources=false; p.playerLooks['list:Q']={style:'LIQUID'}; localStorage[k]=JSON.stringify(p)}""", PREF)
                await tap('Tiếp tục')
                await saved('tour,tour')
                assert await page.evaluate('saves.length===1')
                await page.reload()
                await button('Bắt đầu nghe').wait_for()
                p = await prefs()
                assert (p['accentColor'],p['musicColorMode'],p['musicInfluence'],p['musicBase'])==('dynamic','art',64,'#192D37')
                expected='CINEMATIC' if enabled else 'FLAGSHIP'
                assert p['playerStyle']==expected
                assert p['playerLooks']=={'global':{'style':expected,'tone':'warm','motion':False,'text':'poetry'},
                                          'song:X':{'style':'POSTER'}, 'list:Q':{'style':'LIQUID'}}
                assert p['videoWifiOnly'] and p['motionFx']=='off' and not p['rememberSources']
                await page.close()
            print('PASS A3 opt-in and opt-out, X scope, concurrent settings preserved after reload',flush=True)

            page = await new({PREF:{**FIXTURE,'profileName':'Mèo Trăng 🐾 · Hà Nội'}}, (320,568))
            await show()
            await screenshot('A4-small')
            # Keep all six rows readable as a set at 320 and 2× simulated text.
            zoom=await page.add_style_tag(content='[dir=auto]{font-size:30px!important;line-height:1.2!important}')
            await page.wait_for_function("""()=>[...document.querySelectorAll('[role=button]')].some(
                el=>el.ariaLabel==='Điện ảnh' && el.getBoundingClientRect().width>240)""")
            await button('Điện ảnh').evaluate("el=>el.scrollIntoView({block:'center'})")
            for title in ['Thanh lịch','Tối giản','Điện ảnh','Cổ điển','Sống động','Tự chỉnh']:
                assert await button(title).evaluate("""el=>{
                    const r=el.getBoundingClientRect();
                    return r.top>=44 && r.bottom<=innerHeight && r.width>240 &&
                      [el,...el.querySelectorAll('[dir=auto]')].every(n=>n.scrollWidth<=n.clientWidth+1);
                }"""),title
            await screenshot('A4-large-choice-labels')
            await zoom.evaluate('el=>el.remove()')
            await page.reload()
            await show()
            for _ in range(4):
                for item in ('Thanh lịch','Tối giản','Điện ảnh','Cổ điển','Sống động'): await tap(item)
            assert await button('Sống động').get_attribute('aria-selected')=='true'
            await page.set_viewport_size({'width':844,'height':390})
            await screenshot('A4-landscape')
            await page.set_viewport_size({'width':430,'height':870})
            assert await button('Sống động').get_attribute('aria-selected')=='true'
            await screenshot('A4-wide')
            await tap('Sáng')
            await tap('Trang chủ')
            await screenshot('A4-light')
            await unchanged()
            await page.reload()
            await show()
            assert (await prefs())['accentColor']==FIXTURE['accentColor']
            await tap('Tiếp tục')
            await saved('tour,tour')
            await page.reload()
            await tap('Bắt đầu nghe')
            assert (await saved(''))['onboarded']
            await page.reload()
            await page.get_by_role('tab',name='HolySic',exact=True).wait_for()
            assert not await button('Bắt đầu nghe').count()
            await unchanged()
            await page.close()
            print('PASS A4 20 previews, rotate, reload v71 look/tour and finished',flush=True)

            page = await new({PREF:FIXTURE,LIKES:[X]})
            await show()
            await tap('Điện ảnh')
            await switch().click()
            await page.evaluate('window.reject=true')
            await button('Lưu và thoát').evaluate('el=>{el.click();el.click()}')
            await button('Thử lại').wait_for()
            await screenshot('A5-retry')
            assert await page.evaluate('saves.length===2 && new Set(saves).size===1')  # one transaction + durable retry
            assert await button('Thử lại').evaluate('el=>document.activeElement===el')
            assert await button('Điện ảnh').get_attribute('aria-selected')=='true'
            assert await switch().get_attribute('aria-checked')=='true'
            assert (await prefs())['accentColor']==FIXTURE['accentColor']
            await page.evaluate('window.reject=false')
            await tap('Thử lại')
            await button('Điện ảnh').wait_for(state='hidden')
            assert await page.evaluate('saves.length===3')
            await page.reload()
            await setup()
            await show()
            assert await button('Điện ảnh').get_attribute('aria-selected')=='true'
            assert await switch().get_attribute('aria-checked')=='false'
            assert (await prefs())['playerLooks']['global']['style']=='CINEMATIC'
            await page.close()
            print('PASS A5 double save while rejected, draft remains, single retry, resume',flush=True)
            page = await new({PREF:FIXTURE}, (320,568))
            await show()
            await tap('Điện ảnh')
            await page.evaluate("""k=>{const p=JSON.parse(localStorage[k]); p.accentColor='#331133';
                localStorage[k]=JSON.stringify(p)}""", PREF)
            await tap('Tiếp tục')
            await button('Giữ bản mới: #331133').wait_for()
            await unchanged()
            await tap('Giữ bản mới: #331133')
            await tap('Thử lại')
            assert (await saved('tour,tour'))['accentColor']=='#331133'
            await page.close()
            print('PASS same-field conflict, no silent overwrite',flush=True)
            assert not errors,errors
        except Exception:
            print('UI', (await page.locator('body').inner_text())[-700:], errors)
            await screenshot('failure')
            raise
        finally:
            await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--shots',type=Path)
    args=parser.parse_args()
    asyncio.run(run(args.root.resolve(),args.chromium,args.shots))
