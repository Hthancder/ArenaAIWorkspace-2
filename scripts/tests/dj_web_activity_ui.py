"""Chromium exercise for the Chat activity line and expiring web sources.
Run with WEB_EXPORT --chromium PATH [--out FOLDER]. All responses are fixtures;
no AI, search engine, article or private data is contacted.
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

async def audit(browser,args,width):
    root=args.export.resolve()
    vi=width==390
    t=lambda v,e:v if vi else e
    ctx=await browser.new_context(viewport=dict(width=width,height=844 if vi else 660),
        reduced_motion='reduce' if not vi else 'no-preference',service_workers='block',timezone_id='Asia/Ho_Chi_Minh')
    data=seed()
    data.pop(KEY)
    data['@holysic/preferences_v1']=dict(language=t('vi','en'),themeMode=t('dark','light'),motionFx=t('full','off'),launchAnimation='off')
    data[SETTINGS]['remoteDataCategories'].append('local_preference')
    data[SETTINGS]['consents'][-1]['categories'].append('local_preference')
    await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v))')
    await ctx.add_init_script(r"""
      window.lookups=[];window.calls=[];window.visits=[];
      const original=window.fetch;
      window.open=(...args)=>{visits.push(args);return null};
      window.fetch=function(url,opts){
        const body=()=>JSON.parse(opts.body);
        if(String(url).startsWith('https://api.tavily.com/')){
          const request={url,body:body()};lookups.push(request);
          return new Promise(resolve=>{request.end=results=>resolve(Response.json({results}))});
        }
        if(!String(url).startsWith('https://dj.invalid/'))return original.apply(this,arguments);
        const r={body:body()};calls.push(r);
        return new Promise(resolve=>{
          const finish=(message,finish_reason='stop')=>resolve(Response.json({choices:[{index:0,message,finish_reason}]}));
          r.call=(name,args)=>finish({role:'assistant',tool_calls:[{id:'turn'+calls.length,type:'function',function:{name,arguments:JSON.stringify(args)}}]},'tool_calls');
          r.reply=content=>finish({role:'assistant',content});
        });
      };
    """)
    errors=[];unexpected=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            path=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(root) and path.is_file():
                return await r.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname in ['api.tavily.com','dj.invalid','vi.wikipedia.org','vnexpress.net','content.invalid']:
            unexpected.append(r.request.url)
        await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page()
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(13500)
    p.set_default_navigation_timeout(35000)
    by=p.get_by_test_id
    txt=lambda v,e:p.get_by_text(t(v,e),exact=True)
    label=lambda v,e:p.get_by_label(t(v,e),exact=True)
    async def snap(name):
        if args.out:
            args.out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=args.out/f'chat-{name}-{width}.png',animations='disabled')
    async def phase(v,e):await expect(by('dj-task-phase').last).to_have_text(t(v,e))
    async def keyboard(el):
        await el.scroll_into_view_if_needed()
        await el.focus()
        await el.press('Enter')
    async def size():
        rect=await by('dj-composer').bounding_box()
        assert rect and rect['y']+rect['height']<=p.viewport_size['height']+1 and rect['x']>=0
        assert await p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    try:
        await p.goto('https://holysic.test/')
        await txt('Bỏ qua','Skip').click()
        await label('Nói với AI DJ','Talk to AI DJ').click()
        await by('dj-context-menu').click()
        await label('Cài đặt AI & Quyền riêng tư','AI & Privacy settings').click()
        await by('ai-settings-door-privacy').click()
        await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
        await txt('Thiết lập Tavily','Set up Tavily').click()
        await by('dj-web-key').fill('tvly-test-offline-ui')
        await by('dj-web-read-toggle').click()
        await txt('Bật cho phiên này','Enable for this session').click()
        await txt('Tắt và xóa khóa','Turn off and clear key').wait_for()
        await by('dj-settings-return').click()
        field=label('Tin nhắn cho DJ','Message to the DJ')
        await field.fill(t('Tra giúp mình về hình ảnh mưa trong nhạc Trịnh Công Sơn.','Look up the imagery of rain in Trịnh Công Sơn’s music.'))
        await field.press('Control+Enter')
        await p.wait_for_function('calls.length===1')
        wire=await p.evaluate('JSON.stringify(calls[0].body)')
        assert 'Device local time now:' in wire and '+07:00' in wire
        assert 'dj-web-search' in wire
        await p.evaluate("calls[0].call('dj-web-search',{query:'Trinh Cong Son'})")
        await by('dj-web-allow').wait_for()
        await phase('Chờ bạn cho phép tìm trên web','Waiting for web search approval')
        assert await p.evaluate('lookups.length')==0
        await size()
        await snap('ask')
        await keyboard(by('dj-web-allow'))
        await p.wait_for_function('lookups.length===1')
        await phase('Tìm trên web…','Search the web…')
        assert await p.evaluate('lookups[0].body.query')=='Trịnh Công Sơn'
        if not vi:
            mark=by('dj-task-phase').last.locator('../..')
            transform="n=>Array.from(n.querySelectorAll('*')).map(x=>getComputedStyle(x).transform).filter(x=>x!=='none')"
            start=await mark.evaluate(transform)
            await p.wait_for_timeout(370)
            assert start and start==await mark.evaluate(transform),start
        await snap('search')
        url='https://vi.wikipedia.org/wiki/Trinh_Cong_Son'
        source=t('Trịnh Công Sơn · Âm nhạc','Trịnh Công Sơn · Music')
        excerpt=t('Cơn mưa đi qua nhiều ca khúc của Trịnh Công Sơn, từ Diễm xưa đến Mưa hồng.',
                  'Rain features in several of Trịnh Công Sơn’s songs, from Diễm xưa to Mưa hồng.')
        rows=[dict(url=url,title=source,content=excerpt),
              dict(url='https://vnexpress.net/music/trinh-cong-son',title=t('Những mùa mưa trong nhạc Trịnh','The rainy seasons in Trịnh’s music'),
                   content=t('Một ký ức từ những con đường ở Huế.','A memory of the streets of Huế.'))]
        await p.evaluate('rows=>lookups[0].end(rows)',rows)
        await p.wait_for_function('calls.length===2')
        await p.evaluate("calls[1].call('dj-web-read',{sourceId:'w1'})")
        await p.wait_for_function('lookups.length===2')
        await phase('Đọc trang web…','Read a web page…')
        receipt=by('dj-tool-receipt').last
        await receipt.click()
        await by('dj-web-source-w2').wait_for()
        await size()
        await snap('live')
        await receipt.click()
        await p.evaluate('row=>lookups[1].end([row])',dict(url=url,raw_content=excerpt+' '+t('Mỗi bài kể một câu chuyện khác nhau.','Each song tells a different story.')))
        await p.wait_for_function('calls.length===3')
        reply=t('Thử nghe **Diễm xưa** rồi đến **Mưa hồng**. Cùng là mưa, nhưng nỗi nhớ trong hai bài rất khác nhau. [w1]',
            'Try **Diễm xưa** followed by **Mưa hồng**. They both evoke rain, but the longing feels different. [w1]')
        await p.evaluate("text=>calls[2].reply(text+' https://content.invalid/forged')",reply)
        await by('dj-stop-run').wait_for(state='detached')
        await by('dj-saved-markdown').last.wait_for()
        assert not await by('dj-saved-markdown').last.get_by_role('link').count()
        assert 'content.invalid' not in await by('dj-saved-markdown').last.inner_text()
        await phase('2 nguồn web · 2 bước','2 web sources · 2 steps')
        assert '[1]' in await by('dj-saved-markdown').last.inner_text()
        await snap('done')
        await receipt.click()
        await by('dj-web-excerpt-w1').last.wait_for()
        await p.wait_for_timeout(100)
        await size()
        await snap('sources')
        source2=by('dj-web-source-w2')
        await keyboard(source2.get_by_role('button').first)
        await by('dj-web-snippet-w2').wait_for()
        assert await p.evaluate('visits.length')==0
        await keyboard(by('dj-web-open-w2'))
        assert await p.evaluate('visits')==[[rows[1]['url'],'_blank','noopener,noreferrer']]
        if width==320:
            await receipt.locator('..').evaluate("""root=>root.querySelectorAll('[dir=auto]').forEach(node=>{
              const s=getComputedStyle(node),h=parseFloat(s.lineHeight),z=parseFloat(s.fontSize);
              node.style.fontSize=2*z+'px';node.style.lineHeight=(h||z*1.4)*2+'px'})""")
            await source2.evaluate("node=>node.scrollIntoView({block:'start'})")
            await size()
            assert await source2.evaluate("node=>node.scrollWidth<=node.clientWidth+1")
            await snap('large')
        assert not unexpected and not errors,(unexpected,errors)
        assert await p.evaluate('lookups.length===2&&calls.length===3')
        store=await p.evaluate("JSON.stringify(localStorage)")
        assert all(v not in store for v in [url,source,excerpt,'tvly-test-offline','content.invalid'])
        # A real storage event from a second tab revokes the grant while details are open.
        tab=await ctx.new_page()
        await tab.goto('https://holysic.test/')
        await tab.evaluate("key=>{const next=JSON.parse(localStorage.getItem(key));next.masterEnabled=false;localStorage.setItem(key,JSON.stringify(next))}",SETTINGS)
        await by('dj-web-open-w2').wait_for(state='detached')
        assert not await by('dj-web-source-w1').count()
        assert source not in await p.locator('body').inner_text()
        assert await p.evaluate('lookups.length===2&&calls.length===3&&visits.length===1')
        assert not unexpected and not errors,(unexpected,errors)
        print('PASS',width,t('VI','EN'),'clock + search approval, search → read live → reply, keyboard excerpt and verified link, revoked in second tab, no provider links or extra network')
    except Exception:
        await snap('error')
        print('FAIL',width,errors,unexpected,(await p.locator('body').inner_text())[-1000:])
        print(await p.evaluate('[calls.length,lookups.length,visits.length]'))
        raise
    finally:
        await ctx.close()

async def main():
    a=argparse.ArgumentParser()
    a.add_argument('export',type=Path)
    a.add_argument('--chromium',required=True)
    a.add_argument('--width',type=int)
    a.add_argument('--out',type=Path)
    args=a.parse_args()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for width in [args.width] if args.width else [390,320]:
                await audit(browser,args,width)
        finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
