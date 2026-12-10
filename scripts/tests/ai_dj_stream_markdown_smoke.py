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
          const realFetch=window.fetch;window.fetch=async function(url,opts){
            if(String(url)!=='https://dj.invalid/v1/chat/completions')return realFetch.apply(this,arguments);
            if(JSON.parse(opts.body).stream!==true)throw Error('not a streaming request');
            return new Response(new ReadableStream({start(c){window.sendDjChunk=(content,last=false)=>{
              const item={choices:[{delta:{content},finish_reason:last?'stop':null}]};
              c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(item)+'\\n\\n'));if(last)c.close();};}}),
              {headers:{'Content-Type':'text/event-stream'}});};''')
        page=await ctx.new_page(); errors=[];page.on('pageerror',lambda err:errors.append(str(err)));page.set_default_timeout(10000)
        try:
            await page.goto('https://holysic.test/');await page.get_by_text('Bỏ qua',exact=True).click()
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_text('Mở AI & Quyền riêng tư để đồng ý',exact=True).click();await page.get_by_text('Xem và xác nhận',exact=True).click()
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
            print('PASS: production chat, 4 controlled SSE chunks, styled incomplete bold + list, code and safe link before terminal event; stable final Markdown, unsafe literal text inert.')
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium');args=ap.parse_args();asyncio.run(main(args.root,args.chromium))
