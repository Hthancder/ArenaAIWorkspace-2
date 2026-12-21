"""Real settings and Chat, fake providers; all browser traffic intercepted.
python scripts/tests/dj_web_research_smoke.py WEB_EXPORT --chromium /path/to/chromium [--out /path/to/output]
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

async def test(browser,a,width):
    root=a.export.resolve()
    context=await browser.new_context(viewport={'width':width,'height':844 if width==390 else 568},
        service_workers='block',timezone_id='Asia/Ho_Chi_Minh')
    rows=seed();rows.pop(KEY)
    if width==390:
        rows[SETTINGS]['remoteDataCategories'].append('local_preference')
        rows[SETTINGS]['consents'][-1]['categories'].append('local_preference')
    if width==320:
        rows['@holysic/ai/custom_provider_v1']['apiFormat']='responses'
        rows[SETTINGS]['remoteDataCategories']=['prompt']
        for consent in rows[SETTINGS]['consents']:consent['categories']=['prompt']
    await context.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(rows)+'))localStorage.setItem(k,JSON.stringify(v))')
    await context.add_init_script(r"""
    window.requests=[];window.web=[];window.visits=[];window.testMode='normal';
    const orig=window.fetch;
    window.open=(...args)=>{visits.push(args);return null;};
    window.fetch=function(url,o){
      if(String(url).startsWith('https://api.tavily.com/')){
        web.push({url,body:JSON.parse(o.body),headers:o.headers,credentials:o.credentials,redirect:o.redirect,referrerPolicy:o.referrerPolicy});
        const link='https://vi.wikipedia.org/wiki/Trinh_Cong_Son';
        const datum=url.endsWith('/search')?[
          {url:'https://127.0.0.1/private',content:'PRIVATE_URL'},
          {url:'http://billboard.com/private',content:'BAD_PROTOCOL'},
          {title:'Trịnh Công Sơn · Tiểu sử',url:link,content:'Nhạc sĩ Việt Nam. <i>Dấu chân</i> [đọc](https://example.org/evil)'},
          {url:'https://billboard.com.evil.example/',content:'FAKE_DOMAIN'}
        ]:[{url:link,raw_content:'Một trích đoạn âm nhạc từ trang đã đọc.'}];
        if(testMode==='delay')return new Promise((resolve,reject)=>{
          o.signal.addEventListener('abort',()=>{window.didAbort=true;reject(new DOMException('Aborted','AbortError'))});
        });
        return Promise.resolve(Response.json({results:datum},{status:testMode==='quota'?429:200}));
      }
      if(!String(url).startsWith('https://dj.invalid/v1/'))return orig.apply(this,arguments);
      const r={body:JSON.parse(o.body)};requests.push(r);
      return Promise.resolve(new Response(new ReadableStream({start(c){
        const send=v=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(v)+'\n\n'));
        if(String(url).endsWith('/responses')){
          const done=item=>{send({type:'response.completed',response:{status:'completed',output:[item]}});c.close()};
          r.done=s=>done({type:'message',role:'assistant',content:[{type:'output_text',text:s}]});
          r.tool=(name,args)=>done({type:'function_call',call_id:'t'+requests.length,name,arguments:JSON.stringify(args)});
          return;
        }
        r.done=s=>{send({choices:[{index:0,delta:{content:s},finish_reason:'stop'}]});c.close()};
        r.tool=(name,args)=>{send({choices:[{index:0,delta:{tool_calls:[{index:0,id:'t'+requests.length,type:'function',function:{name,arguments:JSON.stringify(args)}}]},finish_reason:'tool_calls'}]});c.close()};
      }}),{headers:{'Content-Type':'text/event-stream'}}));
    };
    """)
    unexpected=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            path=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(root) and path.is_file():return await r.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname in ['api.tavily.com','dj.invalid','vi.wikipedia.org','127.0.0.1']:unexpected.append(r.request.url)
        await r.abort()
    await context.route('**/*',route)
    p=await context.new_page();errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(10_000);p.set_default_navigation_timeout(35_000)
    text=lambda s:p.get_by_text(s,exact=True)
    by=p.get_by_test_id
    async def snap(name):
        if a.out:
            a.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=a.out/(name+'-'+str(width)+'.png'),animations='disabled')
    async def send(q):
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q)
        n=await p.evaluate('requests.length')
        await p.get_by_label('Gửi',exact=True).click()
        await p.wait_for_function(f'requests.length==={n+1}')
        return await p.evaluate("requests.at(-1).body.tools?.map(t=>t.name??t.function.name)||[]")
    async def begin():
        names=await send('Tra cứu về nhạc sĩ Trịnh Công Sơn')
        assert 'dj-web-search' in names and 'dj-web-read' not in names,names
        await p.evaluate("requests.at(-1).tool('dj-web-search',{query:'Trinh Cong Son'})")
        await by('dj-web-allow').wait_for()
    async def idle():
        await by('dj-stop-run').wait_for(state='hidden')
    try:
        await p.goto('https://holysic.test/');await text('Bỏ qua').click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        assert 'dj-web-search' not in await send('Mình nghe bolero vào tối mưa')
        await p.evaluate("requests[0].done('Tối mưa, thử nghe một bản bolero thật chậm nhé.')");await text('Tối mưa, thử nghe một bản bolero thật chậm nhé.').wait_for()
        await by('dj-context-menu').click()
        await p.get_by_label('Cài đặt AI & Quyền riêng tư',exact=True).click()
        await by('ai-settings-door-privacy').click()
        await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
        await text('Thiết lập Tavily').click()
        await by('dj-web-key').fill('tvly-test-holysic-fake')
        await by('dj-web-read-toggle').click()
        await text('Bật cho phiên này').scroll_into_view_if_needed()
        await snap('web-config')
        await text('Bật cho phiên này').click()
        await text('Tắt và xóa khóa').wait_for()
        await by('dj-settings-return').click()
        await begin()
        original=await p.evaluate('JSON.stringify(requests[1].body)')
        if not a.no_clock:
            assert ('Device local time now:' if width==390 else 'Current UTC') in original
            assert ('Asia/' in original)==(width==390)
        assert await by('dj-web-request').get_by_text('“Trịnh Công Sơn”',exact=True).count()==1
        assert await p.evaluate('web.length')==0
        await snap('web-approval')
        await by('dj-web-allow').click()
        await p.wait_for_function('requests.length===3')
        post=await p.evaluate("requests[2].body")
        assert [t.get('function',t)['name'] for t in post['tools']]==['dj-web-read']
        wire=json.dumps(post,ensure_ascii=False)
        assert 'Trịnh Công Sơn · Tiểu sử' in wire and 'w1' in wire
        assert all(x not in wire for x in ['bolero','html','https://','PRIVATE_URL','BAD_PROTOCOL','FAKE_DOMAIN','tvly-','receipt']),wire
        await p.evaluate("requests[2].tool('dj-web-read',{sourceId:'w1'})")
        await p.wait_for_function('requests.length===4')
        post=await p.evaluate("requests[3].body")
        assert not post.get('tools') and 'Một trích đoạn' in json.dumps(post,ensure_ascii=False)
        web=await p.evaluate('web')
        assert [r['url'] for r in web]==['https://api.tavily.com/search','https://api.tavily.com/extract']
        assert web[0]['body']['query']=='Trịnh Công Sơn' and web[1]['body']['urls']==['https://vi.wikipedia.org/wiki/Trinh_Cong_Son']
        assert all(w['headers']=={'Content-Type':'application/json','Authorization':'Bearer tvly-test-holysic-fake'} and
            (w['credentials'],w['redirect'],w['referrerPolicy'])==('omit','error','no-referrer') for w in web)
        all_outgoing=wire+json.dumps(post)+json.dumps(web)
        assert all(k not in all_outgoing for k in ['Device local time','Current UTC','Asia/','+07:00','bolero'])
        await p.evaluate("requests[3].done('Trịnh Công Sơn là nhạc sĩ Việt Nam. [w1] https://example.org/forged')")
        await idle()
        await by('dj-tool-receipt').last.click()
        await by('dj-web-excerpt-w1').last.wait_for()
        await by('dj-web-excerpt-w1').last.scroll_into_view_if_needed()
        await snap('web-sources')
        await by('dj-web-open-w1').last.click()
        assert await p.evaluate('visits')==[['https://vi.wikipedia.org/wiki/Trinh_Cong_Son','_blank','noopener,noreferrer']]
        stored=await p.evaluate('JSON.stringify(localStorage)')
        assert all(k not in stored for k in ['tvly-test','wiki/Trinh','Một trích đoạn','example.org/forged','dj-web-search','dj-web-read'])
        print('PASS',width,'off > settings > exact approval > search > read > answer > sources; redaction',flush=True)
        await begin()
        if not a.no_clock:assert 'là nhạc sĩ Việt Nam' not in await p.evaluate('JSON.stringify(requests.at(-1).body)')
        await by('dj-web-deny').click();await idle()
        assert await p.evaluate('web.length')==2
        await send('Cho biết thêm về nghệ sĩ')
        await p.evaluate("requests.at(-1).tool('dj-web-search',{query:'bolero'})");await idle()
        assert await p.evaluate('web.length')==2
        await begin();await p.evaluate("testMode='quota'");await by('dj-web-allow').click();await idle()
        assert await p.evaluate('web.length')==3 and 'Tavily đã giới hạn' in await p.locator('body').inner_text()
        await begin();await p.evaluate("testMode='delay'");await by('dj-web-allow').click()
        await p.wait_for_function('web.length===4')
        await by('dj-stop-run').click();await p.wait_for_function('window.didAbort===true')
        await idle()
        await p.evaluate("testMode='normal'")
        await begin()
        n=await p.evaluate('requests.length')
        await by('dj-web-allow').click()
        await p.wait_for_function(f'requests.length==={n+1}')
        await p.evaluate("requests.at(-1).tool('dj-web-read',{sourceId:'w4'})")
        await idle()
        assert await p.evaluate('web.length')==5
        # A response to a web result cannot issue an app action, even by ignoring
        # the declared tool list. It cannot continue as a public partial either.
        await begin()
        n=await p.evaluate('requests.length')
        await by('dj-web-allow').click()
        await p.wait_for_function(f'requests.length==={n+1}')
        await p.evaluate("requests.at(-1).tool('dj-propose-queue',{trackIds:['w1']})")
        await idle()
        assert await p.evaluate('web.length')==6 and await p.evaluate('requests.length')==n+1
        assert not await by('dj-continue-text').count()
        print('PASS',width,'deny, unrelated phrases blocked, quota, stop, unknown ID, untrusted writes blocked; no real network',flush=True)
        assert not errors and not unexpected,(errors,unexpected)
    except Exception:
        print('FAIL',width,errors,unexpected,(await p.locator('body').inner_text())[-1300:])
        print('requests',await p.evaluate('[requests.length,web.length]'))
        await snap('web-error')
        raise
    finally:
        await context.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('export',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path);ap.add_argument('--width',type=int)
    ap.add_argument('--no-clock',action='store_true',help='Only when testing the standalone web delta without the clock delta')
    a=ap.parse_args()
    async with async_playwright() as playwright:
        browser=await playwright.chromium.launch(executable_path=a.chromium,headless=True,args=['--no-sandbox'])
        try:
            for width in ([a.width] if a.width else [390,320]):await test(browser,a,width)
        finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
