"""Settings -> real Chat: exact inputs, local-only saves, observable history/output budget and whole-turn deadline.
All provider calls intercepted. Usage: python scripts/tests/ai_dj_exact_chat_limits_smoke.py <web-export> --chromium /usr/bin/chromium
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed, OLDER, LAST

PREF='@holysic/ai/ai_dj_preferences_v1'
APP='@holysic/preferences_v1'

async def exercise(br, root, language):
    vi=language=='vi'
    def tr(v,e):return v if vi else e
    ctx=await br.new_context(viewport={'width':320,'height':680},service_workers='block')
    data=seed()
    data[PREF]=dict(systemPrompt='Preserve my composer preference.',temperature=0.2,timeoutSeconds=241) # legacy: Chat actually used 120s
    await ctx.add_init_script("if(!localStorage.getItem('fixture.seeded')){localStorage.setItem('fixture.seeded','1');for (const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));}")
    await ctx.add_init_script("""window.sent=[];window.timers=[];window.aborts=0;
        const st=window.setTimeout;window.setTimeout=function(fn,ms,...args){if(ms===120000||ms===241000||ms===1000)window.timers.push(ms);return st.call(this,fn,ms,...args)};
        const real=window.fetch;window.fetch=async function(url,options){
          if(String(url)!=='https://dj.invalid/v1/chat/completions')return real.apply(this,arguments);
          window.sent.push(JSON.parse(options.body));
          const result=()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'Metered fixture reply '+window.sent.length,searched:false,toolCallCount:0})}}]}),{headers:{'Content-Type':'application/json'}});
          if(window.hold){options.signal.addEventListener('abort',()=>window.aborts++,{once:true});return new Promise(resolve=>window.release=()=>resolve(result()))}
          return result();
        };""")
    async def route(r):
        url=urlsplit(r.request.url)
        if url.hostname=='holysic.test':
            f=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(12000);errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def chat():
        await p.get_by_label(tr('Nói với AI DJ','Talk to AI DJ'),exact=True).click()
        await p.get_by_label(tr('Tin nhắn cho DJ','Message to the DJ'),exact=True).wait_for()
    async def send(msg):
        await p.get_by_label(tr('Tin nhắn cho DJ','Message to the DJ'),exact=True).fill(msg)
        await p.get_by_label(tr('Gửi','Send'),exact=True).click()
    async def settings(door):
        await p.get_by_test_id('dj-context-menu').click()
        await p.get_by_label(tr('Cài đặt AI & Quyền riêng tư','AI & Privacy settings'),exact=True).click()
        await p.get_by_test_id('ai-settings-door-'+door).click()
        # Wait for RN Web's outgoing Chat sheet to release its keyboard focus trap.
        await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
    async def advanced_behavior():
        button=p.get_by_role('button',name=tr('Câu lệnh riêng & thời hạn tuỳ chỉnh','Custom prompt & exact timeout'),exact=True)
        field=p.get_by_label(tr('Thời hạn chờ tính bằng giây; để trống dùng mặc định','Timeout in seconds; blank uses the default'),exact=True)
        await button.or_(field).first.wait_for()
        if not await field.is_visible():await button.click()
        await field.wait_for()
    back=p.get_by_test_id('ai-settings-detail-back')
    try:
        await p.goto('https://holysic.test/')
        intro=p.get_by_text('Bỏ qua',exact=True);home=p.get_by_label('Nói với AI DJ',exact=True)
        await intro.or_(home).first.wait_for()
        if await intro.is_visible():await intro.click()
        await home.wait_for()
        if not vi:
            await p.evaluate("k=>{const v=JSON.parse(localStorage.getItem(k)||'{}');v.language='en';localStorage.setItem(k,JSON.stringify(v))}",APP);await p.reload()
        await chat();await send('Check old limit');await p.get_by_text('Metered fixture reply 1',exact=True).wait_for()
        assert await p.evaluate('timers.includes(120000)&&!timers.includes(241000)')
        history=await p.evaluate("k=>localStorage.getItem(k)",KEY)
        await settings('memory');await p.get_by_role('button',name=tr('Tuỳ chỉnh nâng cao','Advanced options'),exact=True).click()
        window=p.get_by_test_id('ai-chat-context-window'); reserve=p.get_by_test_id('ai-chat-context-reserve');turns=p.get_by_test_id('ai-chat-context-turns')
        save=p.get_by_role('button',name=tr('Lưu ngữ cảnh','Save context'),exact=True)
        for bad in ['-1024','8192.5','2e5','2000001','']:
            await window.click();await window.fill(bad);assert await save.is_disabled() and await window.input_value()==bad, (bad,await window.input_value())
        await window.fill('12500');await reserve.fill('9999');assert await save.is_disabled()
        await reserve.fill('407');await turns.fill('41');assert await save.is_disabled()
        await turns.fill('0');assert await save.is_enabled();await save.click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).context?.contextWindowTokens===12500",arg=SETTINGS)
        assert await p.evaluate("k=>localStorage.getItem(k)",KEY)==history
        assert await p.evaluate('sent.length')==1
        await back.click(); await p.get_by_test_id('ai-settings-door-behavior').click()
        await advanced_behavior()
        exact=p.get_by_label(tr('Thời hạn chờ tính bằng giây; để trống dùng mặc định','Timeout in seconds; blank uses the default'),exact=True)
        bsave=p.get_by_role('button',name=tr('Lưu','Save'),exact=True)
        # A style-only save is not an explicit time-limit upgrade.
        await p.get_by_role('radio',name=tr('Phóng khoáng','Loose'),exact=True).click()
        await bsave.click();await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).temperature===0.9",arg=PREF)
        assert not await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).exactChatTimeout===true",PREF)
        for bad in ['-1','1e3','1.5','3601']:
            await exact.click();await exact.fill(bad);assert await bsave.is_disabled() and await exact.input_value()==bad
        await exact.fill('241');await bsave.click();await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).exactChatTimeout===true",arg=PREF)
        await p.get_by_test_id('dj-settings-return').click()
        await p.reload();await chat();await send('Check new limits');await p.get_by_text('Metered fixture reply 1',exact=True).last.wait_for()
        await p.wait_for_function('sent.length===1&&timers.includes(241000)')
        body=await p.evaluate('sent[0]')
        assert body.get('max_tokens',body.get('max_completion_tokens'))==407
        prev=[m['content'] for m in body['messages'] if m['role'] in ('user','assistant')]
        assert prev==['Check new limits'],prev
        assert OLDER in await p.evaluate("k=>localStorage.getItem(k)",KEY)
        # Short real deadline. Late, non-cooperating fixture is resolved deliberately and must not commit.
        await settings('behavior');await advanced_behavior()
        await exact.fill('1');await bsave.click();await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).timeoutSeconds===1",arg=PREF)
        await p.get_by_test_id('dj-settings-return').click()
        await p.evaluate('window.hold=true');await send('Question while offline')
        await p.wait_for_function('aborts===1')
        await p.get_by_text(tr('Đã hết thời gian chờ.', 'The wait timed out.'),exact=False).wait_for()
        await p.get_by_text(tr('Chưa xác nhận', 'Delivery unconfirmed'),exact=True).wait_for()
        assert not await p.get_by_test_id('dj-retry-failed').count()  # POST already handed off.
        await p.evaluate('window.release()')
        assert 'Metered fixture reply 2' not in await p.evaluate("k=>localStorage.getItem(k)",KEY)
        # Reset timeout by blank+Save; reset context using existing Standard preset. No transfer on either.
        await p.get_by_role('button',name=tr('Mở cài đặt','Open settings'),exact=True).click()
        await p.get_by_test_id('ai-settings-detail-behavior').wait_for()
        await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
        await advanced_behavior()
        assert await exact.input_value() == '1'
        await exact.click();await exact.fill('');await bsave.click();await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).timeoutSeconds===30",arg=PREF)
        await back.click();await p.get_by_test_id('ai-settings-door-memory').click()
        await p.get_by_role('radio',name=tr('Vừa phải · mặc định','Standard · default'),exact=True).click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).context?.contextWindowTokens===8192",arg=SETTINGS)
        assert await p.evaluate('sent.length===2&&document.documentElement.scrollWidth<=320')
        assert not errors,errors
        print('PASS',language,'320px: 12500 / reserve 407 / zero old messages; legacy 241→120s until edited; explicit 241s whole-run timer, 1s abort and no late commit, resets/no calls',flush=True)
    finally:await ctx.close()

async def main(root,exe):
    async with async_playwright() as pw:
        br=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
        try:
            for lang in ('vi','en'):await exercise(br,root.resolve(),lang)
        finally:await br.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');v=a.parse_args();asyncio.run(main(v.export,v.chromium))
