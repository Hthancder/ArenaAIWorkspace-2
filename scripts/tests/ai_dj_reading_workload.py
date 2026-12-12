"""Offline UI workload; run --baseline against R4 or normally against the release.
Counts distinct visible Markdown DOM changes, NOT React renders or frame rate.
"""
import argparse,asyncio,json,mimetypes,time
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
async def run(root,exe,baseline):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox']);ctx=await b.new_context(viewport={'width':320,'height':700},service_workers='block')
        data=seed();s=data[KEY][0];s.update(title='Long local thread');s['turns']=[dict(role='assistant' if i%2 else 'user',text=('Message '+str(i)+' · '+('Quiet words for reading. '*8)),scopeVersion=1) for i in range(36)]
        await ctx.add_init_script("if(!sessionStorage.seeded){for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));sessionStorage.seeded='1'}")
        await ctx.add_init_script("""const old=window.fetch;window.fetch=async function(u,o){if(!String(u).startsWith('https://dj.invalid/'))return old.apply(this,arguments);
          window.streamCalls=(window.streamCalls||0)+1;return new Response(new ReadableStream({start(c){window.pushDelta=(content,done=false)=>{try{const j={choices:[{delta:{content},finish_reason:done?'stop':null}]};c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(j)+'\\n\\n'));if(done)c.close();}catch{}};}}),{headers:{'Content-Type':'text/event-stream'}})};""")
        async def route(r):
            u=urlsplit(r.request.url);f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if u.hostname=='holysic.test' and f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.abort()
        await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(10000)
        await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_label('Nói với AI DJ',exact=True).click()
        inp=p.get_by_label('Tin nhắn cho DJ',exact=True);await p.get_by_text('Message 35 ·',exact=False).wait_for();await inp.click();await inp.fill('Nhạc Việt')
        if baseline: await p.get_by_label('Gửi',exact=True).click()
        else:
            # The desktop shortcut hint stays in the overflow menu, not in the narrow composer.
            assert not await p.get_by_text('Ctrl/⌘ + Enter để gửi',exact=True).count()
            await inp.press('End');await inp.press('Enter');await inp.press_sequentially('second line')
            assert await inp.input_value()=='Nhạc Việt\nsecond line', repr(await inp.input_value())
            for flags in [{'isComposing':True},{'keyCode':229},{'repeat':True}]:
                await inp.dispatch_event('keydown',{'key':'Enter','ctrlKey':True,**flags})
            assert not await p.evaluate('window.streamCalls||0')
            await inp.press('Control+Enter')
        await p.wait_for_function("typeof window.pushDelta==='function'")
        await p.evaluate("""()=>{window.pushDelta('{"reply":"');let value='';window.patchCount=0;new MutationObserver(()=>{let s=document.querySelector('[data-testid=dj-stream-markdown]')?.textContent||'';if(s&&s!==value){value=s;window.patchCount++}}).observe(document.body,{subtree:true,childList:true,characterData:true});}""")
        await p.evaluate("""async()=>{for(let i=0;i<96;i++){window.pushDelta('abc ');await new Promise(r=>setTimeout(r,10))}}""")
        await p.get_by_test_id('dj-stream-markdown').wait_for()
        await p.evaluate("""()=>{let e=document.querySelector('[data-testid=dj-stream-markdown]');while(e&&!(e.scrollHeight>e.clientHeight+100&&['auto','scroll'].includes(getComputedStyle(e).overflowY)))e=e.parentElement;if(!e)throw Error('Transcript not scrollable');window.transcript=e;e.scrollTop=120;e.dispatchEvent(new Event('scroll'));}""")
        await p.wait_for_timeout(200)
        before=await p.evaluate('transcript.scrollTop');observed=await p.evaluate('patchCount')
        if not baseline:
            await p.get_by_test_id('dj-latest').wait_for()
            stop=p.get_by_role('button',name='Dừng',exact=True);assert await stop.count()==1
            rect=await stop.bounding_box();assert rect and rect['y']+rect['height']<=701
        await p.evaluate("""()=>window.pushDelta('**done**","searched":false,"toolCallCount":0}',true)""")
        await p.get_by_test_id('dj-saved-markdown').get_by_text('done',exact=True).wait_for()
        await p.wait_for_timeout(900);after=await p.evaluate('transcript.scrollTop')
        print(f'36 history turns; 96 timed body deltas at 10ms; live DOM text changes={observed}; reader offset before={before}, after={after}; calls='+str(await p.evaluate('window.streamCalls')),flush=True)
        if not baseline:
            assert await p.evaluate("([k,t])=>JSON.parse(localStorage.getItem(k)).some(s=>s.turns.some(x=>x.text===t))",[KEY,'abc '*96+'**done**'])
            assert observed<=35 and abs(after-before)<=3
            await p.get_by_test_id('dj-latest').click();await p.wait_for_function('transcript.scrollHeight-transcript.clientHeight-transcript.scrollTop<55')
            await p.get_by_label('Danh sách cuộc trò chuyện',exact=True).click();await p.get_by_test_id('dj-history-panel').wait_for()
            await p.get_by_label('Về hội thoại',exact=True).click();await p.get_by_test_id("dj-context-menu").click(); await p.get_by_label('Điều DJ nhớ',exact=True).click();await p.get_by_test_id('dj-memory-panel').wait_for();assert not await p.get_by_test_id('dj-history-panel').count()
            note=p.get_by_label('Nội dung ghi chú',exact=True);await note.fill('Unsaved local test note')
            await p.set_viewport_size({'width':320,'height':430});await p.add_style_tag(content='[data-testid="dj-memory-panel"] div,[data-testid="dj-memory-panel"] input {font-size:20px!important;}')
            await p.get_by_label('Về hội thoại',exact=True).click();await p.get_by_label('Danh sách cuộc trò chuyện',exact=True).click();assert not await p.get_by_test_id('dj-memory-panel').count()
            await p.get_by_label('Về hội thoại',exact=True).click();await p.get_by_test_id("dj-context-menu").click(); await p.get_by_label('Điều DJ nhớ',exact=True).click();assert await note.input_value()=='Unsaved local test note'
            assert await p.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1')
            await p.get_by_label('Về hội thoại',exact=True).click();await inp.fill('Second question');await inp.press('Meta+Enter')
            await p.wait_for_function('window.streamCalls===2');await p.evaluate("""()=>window.pushDelta('{"reply":"NEVER_COMMIT')""");await stop.click()
            await p.wait_for_function("!document.querySelector('[data-testid=dj-stream-markdown]')");await p.evaluate("""()=>window.pushDelta('LATE","searched":false,"toolCallCount":0}',true)""")
            await p.wait_for_timeout(250);assert not await p.get_by_text('NEVER_COMMIT',exact=False).count() and not await p.get_by_text('NEVER_COMMITLATE',exact=False).count()
        await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--baseline',action='store_true');o=a.parse_args();asyncio.run(run(o.export.resolve(),o.chromium,o.baseline))
