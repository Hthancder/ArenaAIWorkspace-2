"""320px keyboard settings and cross-tab revoke of a hidden, live SSE turn. All traffic isolated."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
async def run(root,exe,case):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        ctx=await browser.new_context(viewport={'width':320,'height':720},service_workers='block')
        settings=seed();settings.pop(KEY,None)
        await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(settings)+"))localStorage.setItem(k,JSON.stringify(v));")
        await ctx.add_init_script(r"""window.calls=0;window.aborted=false;const orig=window.fetch;
         window.fetch=async function(url,o){if(String(url)!=='https://dj.invalid/v1/chat/completions')return orig.apply(this,arguments);
         window.calls++;window.lastBody=JSON.parse(o.body);o.signal.addEventListener('abort',()=>window.aborted=true);
         return new Response(new ReadableStream({start(c){window.emit=(text,end=false)=>{try{c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:end?'stop':null}]})+'\n\n'));if(end)c.close()}catch{}}}}),{headers:{'Content-Type':'text/event-stream'}})};""")
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            await r.abort()
        await ctx.route('**/*',route);errors=[]
        async def chat():
            p=await ctx.new_page();p.set_default_timeout(9000);p.on('pageerror',lambda e:errors.append(str(e)))
            await p.goto('https://holysic.test/');s=p.get_by_text('Bỏ qua',exact=True);dj=p.get_by_label('Nói với AI DJ',exact=True);await s.or_(dj).first.wait_for()
            if await s.is_visible():await s.click()
            await dj.click();return p
        async def door(p,key):
            await p.get_by_text('Cài đặt AI & Quyền riêng tư',exact=True).click();await p.get_by_test_id('ai-settings-door-'+key).click()
        try:
            p=await chat()
            if case=='compact':
                await door(p,'behavior')
                # Wait out the exiting conversation Modal's focus trap (RN Web).
                await p.wait_for_timeout(550)
                loose=p.get_by_role('radio',name='Phóng khoáng',exact=True)
                advanced=p.get_by_role('button',name='Câu lệnh riêng & thời hạn tuỳ chỉnh')
                # User stylesheet simulates enlarged control text; not native OS dynamic-type measurement.
                await p.add_style_tag(content='[role="radio"] > [dir="auto"] {font-size: 18px !important; line-height: 23px !important;}')
                for radio in await p.get_by_role('radio').all():
                    box=await radio.bounding_box()
                    assert box and box['x']>=0 and box['x']+box['width']<=321,box
                assert await loose.get_attribute('aria-checked')=='false'
                assert await advanced.get_attribute('aria-expanded')=='false'
                for button in [loose,advanced]:
                    await button.scroll_into_view_if_needed();await button.focus()
                    assert await button.evaluate('e=>e===document.activeElement')
                    await p.keyboard.press('Enter')
                    await p.wait_for_timeout(120)
                assert await loose.get_attribute('aria-checked')=='true'
                assert await p.get_by_role('button',name='Ẩn câu lệnh & thời hạn').get_attribute('aria-expanded')=='true'
                field=p.get_by_label('Thời hạn chờ tính bằng giây; để trống dùng mặc định')
                # Focusing near the end scrolls the Settings pane: this must not dismiss keyboard focus.
                await field.scroll_into_view_if_needed();await field.focus();await p.wait_for_timeout(180)
                assert await field.evaluate('e=>e===document.activeElement'),'timeout lost focus while scrolled into view'
                await p.keyboard.press('Home');await p.keyboard.press('Shift+End')
                await p.keyboard.type('47',delay=55);assert await field.input_value()=='47'
                save=p.get_by_role('button',name='Lưu',exact=True);await save.focus();await p.keyboard.press('Enter')
                await p.wait_for_function("()=>{const x=JSON.parse(localStorage.getItem('@holysic/ai/ai_dj_preferences_v1')||'{}');return x.timeoutSeconds===47&&x.temperature===0.9}")
                assert await p.evaluate('document.documentElement.scrollWidth<=320')
                await p.get_by_test_id('dj-settings-return').click()
                await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Describe a waltz');await p.get_by_label('Gửi',exact=True).click()
                await p.wait_for_function('window.calls===1')
                assert await p.evaluate('window.lastBody.temperature')==0.9
                await p.evaluate("""window.emit('{"reply":"Three beats per bar","searched":false,"toolCallCount":0}',true)""")
                await p.get_by_text('Three beats per bar',exact=True).wait_for()
                print('PASS 320px + enlarged radio labels: keyboard changed style, entered 47s without focus loss. Returning to Chat sent temperature=0.9 and rendered one reply.')
            else:
                music_before=await p.evaluate("localStorage.getItem('@holysic/playlists_v1')")
                q='Explain the musical cadence';await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await p.get_by_label('Gửi',exact=True).click()
                await p.wait_for_function('window.calls===1');await p.evaluate("""window.emit('{"reply":"Initial phrase')""")
                await p.get_by_test_id('dj-stream-markdown').get_by_text('Initial phrase',exact=True).wait_for()
                await p.get_by_label('Đóng',exact=True).click();await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
                other=await chat();await door(other,'privacy');await other.get_by_text('Thu hồi',exact=True).click()
                await other.wait_for_function("k=>!JSON.parse(localStorage.getItem(k)).consents.length",arg=SETTINGS)
                await p.wait_for_function('window.aborted');await p.evaluate("""window.emit(' ERASED_LATE","searched":false,"toolCallCount":0}',true)""")
                await p.get_by_role('tab',name='Trang chủ',exact=True).click();await p.get_by_label('Nói với AI DJ',exact=True).click()
                await p.wait_for_timeout(350);assert 'ERASED_LATE' not in await p.locator('body').inner_text()
                state=await p.evaluate("k=>({sessions:JSON.parse(localStorage.getItem(k)||'[]'),calls:window.calls})",KEY)
                assert state['calls']==1 and 'ERASED_LATE' not in str(state) and sum(t.get('text')==q for s in state['sessions'] for t in s['turns'])<=1,state
                assert await p.evaluate("localStorage.getItem('@holysic/playlists_v1')")==music_before
                print('PASS 320px: hidden live SSE aborted on actual other-tab revoke, late packet ignored, one call, no duplicate user turn.')
            assert not errors,errors
        finally:await ctx.close();await browser.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--case',choices=['compact','revoke']);v=a.parse_args()
    for case in ([v.case] if v.case else ['compact','revoke']):asyncio.run(run(v.export.resolve(),v.chromium,case))
