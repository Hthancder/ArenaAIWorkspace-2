"""Offline Playwright + Chromium: assert live Markdown before the SSE terminal event, then finalized chat.
python scripts/tests/ai_dj_stream_markdown_smoke.py /path/to/expo-export [--chromium /path/to/chromium]
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright

async def main(root, binary):
    root=root.resolve()
    async with async_playwright() as p:
        browser=await p.chromium.launch(**({'executable_path':binary} if binary else {}))
        ctx=await browser.new_context(service_workers='block',viewport={'width':390,'height':840})
        async def route(r):
            u=urlsplit(r.request.url)
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if u.hostname=='holysic.test' and f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.abort()
        await ctx.route('**/*',route)
        await ctx.add_init_script('''
          if(!sessionStorage.seeded){localStorage.setItem('@holysic/ai/settings_v1',JSON.stringify({version:1,masterEnabled:true,providerProfileId:'custom-openai-compatible',modelId:'test',enabledFeatureIds:['ai-dj','ai-dj-search','ai-dj-agent'],remoteDataCategories:[],consents:[]}));
            localStorage.setItem('@holysic/ai/custom_provider_v1',JSON.stringify({version:1,label:'test',baseUrl:'https://dj.invalid/v1',modelId:'test',modelMode:'manual',apiFormat:'chat_completions',models:[],customHeaderNames:[],allowInsecureHttp:false}));sessionStorage.seeded='1'}
          window.djBodies=[];const realFetch=window.fetch;window.fetch=async function(url,opts){
            if(String(url)!=='https://dj.invalid/v1/chat/completions')return realFetch.apply(this,arguments);
            if(JSON.parse(opts.body).stream!==true)throw Error('not a streaming request');
            window.djBodies.push(JSON.parse(opts.body));
            return new Response(new ReadableStream({start(c){window.sendDjChunk=(content,last=false)=>{
              const item={choices:[{delta:{content},finish_reason:last?'stop':null}]};
              c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(item)+'\\n\\n'));if(last)c.close();};
              window.interruptDj=()=>c.close();}}),
              {headers:{'Content-Type':'text/event-stream'}});};''')
        page=await ctx.new_page(); errors=[];page.on('pageerror',lambda err:errors.append(str(err)));page.set_default_timeout(10000)
        try:
            await page.goto('https://holysic.test/');await page.get_by_text('Bỏ qua',exact=True).click()
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_text('Cài đặt AI & Quyền riêng tư',exact=True).click();await page.get_by_text('Xem và xác nhận',exact=True).click()
            await page.get_by_text('Cho phép và lưu',exact=True).click();await page.get_by_text('Cho phép và lưu',exact=True).wait_for(state='hidden')
            await page.get_by_role('tab',name='Trang chủ',exact=True).click();await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('What does swing mean?');await page.get_by_label('Gửi',exact=True).click()
            await page.wait_for_function('typeof window.sendDjChunk==="function"');draft=page.get_by_test_id('dj-stream-markdown')
            async def send(s,final=False):await page.evaluate('([s,last])=>window.sendDjChunk(s,last)',[s,final])
            def escaped(s):return json.dumps(s,ensure_ascii=False)[1:-1]
            await send('{"reply":"'+escaped('# Swing\n- **Groo'));await draft.get_by_test_id('dj-md-bold').get_by_text('Groo',exact=True).wait_for()
            await send(escaped('ve** and `beat`\n- [Read more](https://music.'));await draft.get_by_test_id('dj-md-code').wait_for();assert await draft.get_by_role('link').count()==0
            await send(escaped('example/guide)\n```txt\n1 & 2'));await draft.get_by_role('link',name='Read more').wait_for();await draft.get_by_test_id('dj-md-fence').get_by_text('1 & 2',exact=True).wait_for()
            await send(escaped('\n```\n[bad](javascript:alert(1)) <img src=x onerror=alert(1)>')+'","searched":false,"toolCallCount":0}',True)
            saved=page.get_by_test_id('dj-saved-markdown');await saved.get_by_role('heading',name='Swing').wait_for();await draft.wait_for(state='hidden')
            assert await saved.get_by_role('link').count()==1 and await saved.locator('img,script').count()==0
            assert await saved.get_by_test_id('dj-md-bold').text_content()=='Groove' and await saved.get_by_test_id('dj-md-fence').text_content()=='1 & 2'
            assert 'javascript:alert(1)' in (await saved.text_content());assert not errors,errors
            box=page.get_by_label('Tin nhắn cho DJ',exact=True)
            await box.fill('Explain a rhythm pattern')
            await page.get_by_label('Gửi',exact=True).click()
            await page.wait_for_function('window.djBodies.length===2')
            await send('{"reply":"Visible rhythm prefix')
            await draft.get_by_text('Visible rhythm prefix',exact=True).wait_for()
            await page.evaluate('()=>window.interruptDj()')
            partial=page.get_by_text('Lời đáp bị ngắt',exact=True)
            await partial.wait_for()
            assert await page.get_by_text('Explain a rhythm pattern',exact=True).count()==1
            assert await box.input_value()==''
            assert await page.evaluate('window.djBodies.length')==2
            await page.reload()
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            await partial.wait_for()
            await page.get_by_text('Visible rhythm prefix',exact=True).wait_for()
            assert await page.evaluate('window.djBodies.length')==0
            await box.fill('Now explain the second beat')
            await page.get_by_label('Gửi',exact=True).click()
            await page.wait_for_function('window.djBodies.length===1')
            sent=await page.evaluate('window.djBodies[0].messages')
            assert any(m['role']=='assistant' and '[Interrupted reply; incomplete and unverified]\nVisible rhythm prefix' in m['content'] for m in sent)
            await send('{"reply":"Second beat explained","searched":false,"toolCallCount":0}',True)
            await page.get_by_text('Second beat explained',exact=True).wait_for()
            uncertain='A request without a reply'
            await box.fill(uncertain)
            await page.get_by_label('Gửi',exact=True).click()
            await page.wait_for_function('window.djBodies.length===2')
            await page.evaluate('()=>window.interruptDj()')
            delivery=page.get_by_text('Chưa xác nhận',exact=True)
            await delivery.wait_for()
            assert await box.input_value()==''
            assert await page.evaluate('window.djBodies.length')==2
            assert await page.get_by_text(uncertain,exact=True).count()==1
            await page.reload()
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            # After reopening, a persisted unconfirmed turn carries a warning
            # against replaying an action, not the transient transport label.
            delivery=page.get_by_text('Chưa xác nhận được lời đáp cuối. Kiểm tra kết quả trước khi gửi lại.',exact=True)
            await delivery.wait_for()
            # The visible label is fixed; RN Web can append its safety hint to the role name.
            await page.locator('[aria-label="Soạn lượt mới với câu này"]').last.click()
            assert await box.input_value()==uncertain
            assert await page.evaluate('window.djBodies.length')==0
            await page.get_by_label('Gửi',exact=True).click()
            await page.wait_for_function('window.djBodies.length===1')
            assert await page.evaluate("text=>djBodies[0].messages.filter(m=>m.role==='user'&&m.content===text).length",uncertain)==1
            # Reload with the second transport still open. The durable checkpoint precedes the POST.
            await page.reload()
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            await delivery.first.wait_for()
            assert await delivery.count()==2
            assert await page.evaluate('window.djBodies.length')==0
            print('PASS: live Markdown, retained partial and explicit continuation, unconfirmed before first output and after reload during transfer')
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium');args=ap.parse_args();asyncio.run(main(args.root,args.chromium))
