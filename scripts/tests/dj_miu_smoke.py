"""Exercise the actual Chat, not a standalone demo. All providers, music
services and HTTP requests intercepted; only made-up text and songs.
python scripts/tests/dj_miu_smoke.py WEB --chromium PATH --out DIR
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_queue_lookup_smoke import PREF
from dj_context22_smoke import END
APPEARANCE='@holysic/dj_appearance_v1'
COMPLETE='⟪dj:curious⟫Bắt đầu từ một bản **jazz** nhé? ⟪dj:happy⟫Tiếng piano ấm, nhịp chậm và một chút ngẫu hứng. ⟪dj:warm⟫Nếu anh muốn, mình có thể tìm thêm vài bản cho buổi tối.'
async def test(browser,args,mode):
    root=args.root.resolve()
    w=320 if mode in ['reduced','hide','settings'] else 390
    ctx=await browser.new_context(viewport={'width':w,'height':844},device_scale_factor=2,
        reduced_motion='reduce' if mode=='reduced' else 'no-preference',
        locale='vi-VN',timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    d=seed();d.pop(KEY)
    d[APPEARANCE]={'mascot':mode!='hide','reveal':mode!='instant'}
    d[PREF]=dict(enabledModules={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False},
                 language='vi',launchAnimation='off',minimalHintSeen=True)
    d[END]['streamingEnabled']=mode in ('stream','cut')
    if mode=='hide':d[END]['apiFormat']='responses'
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for (const [k,v] of Object.entries("+json.dumps(d)+"))localStorage.setItem(k,JSON.stringify(v))")
    await ctx.add_init_script(r"""
        window.sent=[]; window.leaks=[];const old=window.fetch;
        window.fetch=function(url,opts){
          if(!String(url).startsWith('https://dj.invalid/'))return old.apply(this,arguments);
          const r={body:JSON.parse(opts.body)}, responses=String(url).endsWith('/responses');sent.push(r);
          return new Promise((resolve,reject)=>{
            const complete=d=>resolve(new Response(JSON.stringify(d),{headers:{'Content-Type':'application/json'}}));
            r.reply=text=>{const msg=JSON.stringify({reply:text,searched:false,toolCallCount:0});
              complete(responses?{status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:msg}]}]}:
                {choices:[{finish_reason:'stop',message:{content:msg}}]})};
            r.search=()=>complete({choices:[{finish_reason:'tool_calls',message:{tool_calls:[
              {id:'c1',type:'function',function:{name:'dj-search-catalogue',arguments:JSON.stringify({queries:['jazz']})}}]}}]});
            r.stream=()=>resolve(new Response(new ReadableStream({start(c){
              r.send=(text,last=false)=>{
                const data=JSON.stringify({choices:[{index:0,delta:{content:text},finish_reason:last?'stop':null}]});
                c.enqueue(new TextEncoder().encode('data: '+data+'\n\n'));if(last)c.close()};
              r.cut=()=>c.close();}}),{headers:{'Content-Type':'text/event-stream'}}));
            opts.signal?.addEventListener('abort',()=>reject(new DOMException('cancelled','AbortError')));
          });
        };
        new MutationObserver(()=>{const text=document.body?.innerText||'';
          if(/[⟪⟫]|dj:/.test(text)) leaks.push(text)
        }).observe(document,{subtree:true,childList:true,characterData:true});
    """)
    release=asyncio.Event();started=asyncio.Event()
    errors=[];remote=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname=='itunes.apple.com' and mode=='search':
            started.set();await release.wait()
            return await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'resultCount':1,'results':[
                dict(trackId=5201,trackName='Bên thềm',artistName='Hiên',collectionName='Đêm',trackTimeMillis=180000,previewUrl='https://media.invalid/demo.m4a')]})
        if u.hostname=='dj.invalid':remote.append(u.path)
        await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(12500);p.set_default_navigation_timeout(30000)
    async def probe(phase,moving,ms=790):
        # Measure the actual app, not simulated animation frames. A slow
        # CI worker may deliver fewer frames; key is that the playhead is
        # moving on those frames, WITHOUT touching any of the SVG artwork.
        head=p.get_by_test_id('dj-miu-'+phase).get_by_test_id('miu-head')
        count,unique,redraws=await head.evaluate("""(node,ms)=>new Promise(resolve=>{
          const samples=new Set();
          let n=0,redraws=0;
          const paint=new MutationObserver(list=>{redraws+=list.length});
          node.querySelectorAll('svg').forEach(svg=>paint.observe(svg,{subtree:true,childList:true,attributes:true}));
          const t=performance.now();
          function sample(){
            if(node.isConnected)samples.add(getComputedStyle(node).transform);
            if(++n<10||performance.now()-t<ms)return requestAnimationFrame(sample);
            paint.disconnect();
            resolve([n,samples.size,redraws]);
          }
          requestAnimationFrame(sample);
        })""",ms)
        print('Miu',phase, 'active' if moving else 'still', unique,'poses /',count,'frames;',redraws,'SVG changes')
        assert not redraws and (unique>=count*.55 if moving else unique==1),(phase,count,unique,redraws)
    async def snap(name):
        if args.out:
            args.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=args.out/f'{mode}-{name}.png')
    async def sent(count=1):
        await p.wait_for_function('n=>sent.length===n',arg=count)
        return await p.evaluate('sent.at(-1).body')
    async def send(text):
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(text)
        await p.get_by_label('Gửi',exact=True).click()
    try:
        await p.goto('https://holysic.test/')
        home=p.get_by_label('Nói với AI DJ',exact=True);skip=p.get_by_text('Bỏ qua',exact=True)
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.click()
        await p.get_by_test_id('dj-listening-room').wait_for()
        if mode!='hide': await p.get_by_test_id('dj-miu-idle').wait_for()
        await p.wait_for_timeout(460)
        if mode in ('normal','hide','reduced'):await snap('welcome')
        if mode=='motion':
            # The room deliberately parks. Player/legacy entry shots keep
            # their own behavior when this test runs before shell integration.
            room=await p.get_by_test_id('dj-miu-idle').get_by_test_id('miu-room-eyes').count()>0
            await p.wait_for_timeout(880)
            await probe('idle',not room)
            for hidden in (True,False):
                await p.evaluate("""hidden=>{
                  Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
                  document.dispatchEvent(new Event('visibilitychange'));
                }""",hidden)
                await p.wait_for_timeout(360)
                await probe('idle',not hidden and not room)
        if mode=='normal':
            # iOS does not necessarily shrink window dimensions when the
            # keyboard appears. Focus alone must keep Miu out of the input.
            field=p.get_by_label('Tin nhắn cho DJ',exact=True)
            await field.focus()
            await p.get_by_test_id('dj-header').get_by_test_id('dj-miu-listening').wait_for()
            assert await p.locator('[data-testid^="dj-miu-"]').count()==1
            assert await field.evaluate('e=>document.activeElement===e')
            await snap('focus')
        if mode=='settings':
            await p.get_by_test_id('dj-context-menu').click()
            await p.get_by_label('Cài đặt AI & Quyền riêng tư',exact=True).click()
            await p.get_by_test_id('ai-settings-door-connection').click()
            await p.wait_for_timeout(550)
            before=await p.evaluate('k=>localStorage.getItem(k)',END)
            for name in ('dj-mascot','dj-progressive-reveal'):
                switch=p.get_by_test_id(name)
                await switch.evaluate("e=>e.scrollIntoView({block:'center'})")
                await switch.click()
            await p.wait_for_function('k=>{const s=JSON.parse(localStorage.getItem(k));return !s.mascot&&!s.reveal}',arg=APPEARANCE)
            await snap('disabled')
            assert before==await p.evaluate('k=>localStorage.getItem(k)',END)
            assert not await p.evaluate('sent.length')
            await p.reload();await home.click()
            await p.get_by_test_id('dj-listening-room').wait_for()
            assert not await p.locator('[data-testid^="dj-miu-"]').count()
            return
        await send('Tìm giúp mình một bản jazz nhẹ nhé.' if mode=='search' else 'Gợi ý cách nghe jazz vào buổi tối?')
        body=await sent()
        assert '⟪dj:happy⟫' in json.dumps(body,ensure_ascii=False)
        assert bool(body.get('stream'))==d[END]['streamingEnabled']
        stop=p.get_by_test_id('dj-stop-run')
        now=p.get_by_test_id('dj-reveal-now')
        speaking=p.get_by_test_id('dj-miu-speaking')
        if mode!='hide':await p.get_by_test_id('dj-miu-waiting').wait_for()
        if mode=='motion':
            await probe('waiting',True,320)
            await p.wait_for_timeout(570)
            await probe('waiting',False,300)
            assert not errors and not remote
            assert await p.evaluate('sent.length')==1
            await stop.click()
            await stop.wait_for(state='detached')
            return
        if mode=='graphemes':
            await p.evaluate("""()=>{
              Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>{window.copied=t}}});
              window.reveals=[];window.live=false;
              new MutationObserver(()=>{
                const el=document.querySelector('[data-testid="dj-stream-markdown"]');
                if(!el)return;
                if(el.closest('[aria-live]')||el.querySelector('[aria-live]'))live=true;
                if(!reveals.includes(el.textContent))reveals.push(el.textContent);
              }).observe(document.body,{childList:true,characterData:true,subtree:true});
            }""")
            clean='Ha\u0302\u0301t 👩🏽‍🎤 nhé'
            await p.evaluate("t=>sent[0].reply(t)",'H⟪dj:curious⟫a\u0302\u0301t 👩🏽‍🎤⟪dj:love⟫ nhé')
            await stop.wait_for(state='detached')
            await p.get_by_test_id('dj-saved-markdown').wait_for()
            seen=await p.evaluate('reveals')
            prefixes=['H','Ha\u0302\u0301','Ha\u0302\u0301t','Ha\u0302\u0301t ','Ha\u0302\u0301t 👩🏽‍🎤','Ha\u0302\u0301t 👩🏽‍🎤 ','Ha\u0302\u0301t 👩🏽‍🎤 n','Ha\u0302\u0301t 👩🏽‍🎤 nh']
            assert seen and all(s in prefixes for s in seen),(seen,prefixes)
            assert not await p.evaluate('live')
            await p.get_by_test_id('dj-miu-complete').locator('[fill="#FC8178" i]').wait_for(state='attached')
            await p.wait_for_timeout(310);await snap('clean')
            await p.get_by_label('Tuỳ chọn câu trả lời',exact=True).click()
            await p.get_by_label('Sao chép văn bản',exact=True).click()
            assert await p.evaluate('window.copied')==clean
            assert await p.evaluate('sent.length')==1
            print('Clean grapheme prefixes:',repr(seen))
            return
        if mode=='search':
            await p.evaluate('sent[0].search()')
            await asyncio.wait_for(started.wait(),10)
            await p.get_by_test_id('dj-miu-search').wait_for()
            await p.wait_for_timeout(450);await snap('tool')
            opener=p.get_by_test_id('dj-tool-receipt')
            await opener.click();await p.wait_for_timeout(220)
            assert await opener.get_attribute('aria-expanded')=='true'
            assert await p.get_by_test_id('dj-miu-search').is_visible()
            assert await p.evaluate('sent.length')==1
            await snap('activity')
            await opener.click()
            release.set();await sent(2)
        if mode=='stop':
            await stop.click()
            await stop.wait_for(state='detached')
            await p.get_by_test_id('dj-miu-stopped').wait_for();await snap('stopped')
            assert not await now.count()
            return
        if mode in ('stream','cut'):
            await p.evaluate('sent[0].stream()')
            async def chunk(s,end=False):
                await p.evaluate('([s,end])=>sent[0].send(s,end)',[s,end])
                await p.wait_for_timeout(108)
            await chunk('{"reply":"⟪dj:ha')
            assert not await speaking.count()
            await chunk('ppy⟫Bản **jazz** dịu ')
            await speaking.wait_for()
            await p.get_by_test_id('dj-md-bold').wait_for()
            await p.wait_for_timeout(380);await snap('happy')
            if mode=='stream':
                # Exercise the actual rendered mouth layer in the released app. The
                # expression may stay happy but it must not chatter during
                # a stalled stream, then must articulate the next syllable.
                tongue=speaking.get_by_test_id('miu-jaw')
                await tongue.evaluate('''e=>{
                  window.jaw=[];window.stopJaw=false;
                  let prior=new DOMMatrixReadOnly(getComputedStyle(e).transform).m22;
                  function read(){
                    if(stopJaw||!e.isConnected)return;
                    const height=new DOMMatrixReadOnly(getComputedStyle(e).transform).m22;
                    if(prior!==height){jaw.push(height);prior=height;}
                    requestAnimationFrame(read);
                  }
                  requestAnimationFrame(read);
                }''')
                await p.wait_for_timeout(350)
                assert not await p.evaluate('jaw.length'), 'mouth continued on a stalled stream'
                await chunk('dà')
                await p.wait_for_function('jaw.length>1')
                await p.wait_for_timeout(410)
                samples=await p.evaluate('jaw')
                assert max(samples)-min(samples)>.22,samples
                await p.wait_for_timeout(310)
                assert samples==await p.evaluate('jaw')
                await p.evaluate('stopJaw=true')
                print('SSE gap, resume, settle: %d articulation samples'%len(samples))
                await chunk('ng. ⟪dj:s')
            else:
                await chunk('dàng. ⟪dj:s')
            if mode=='cut':
                await p.evaluate('sent[0].cut()')
                await stop.wait_for(state='detached');await snap('cut')
                saved=await p.evaluate('k=>localStorage.getItem(k)',KEY)
                assert '⟪' not in saved and not await now.count()
                return
            await chunk('ad⟫Tiếng đàn hơi buồn. ')
            await p.wait_for_timeout(470);await snap('sad')
            await chunk('⟪dj:curious⟫Anh thấy sao?","searched":false,"toolCallCount":0}',True)
        else:await p.evaluate('text=>sent.at(-1).reply(text)',COMPLETE)
        await stop.wait_for(state='detached')
        if mode in ('reduced','instant','stream'):
            assert not await now.count()
            await p.get_by_test_id('dj-saved-markdown').last.wait_for()
            await snap('instant')
            if mode=='reduced':
                miu=p.locator('[data-testid^="dj-miu-"]')
                initial=await miu.inner_html()
                await p.wait_for_timeout(360)
                assert initial==await miu.inner_html()
        else:
            await now.wait_for()
            if mode!='hide':await speaking.wait_for()
            else:assert not await p.locator('[data-testid^="dj-miu-"]').count()
            saved=await p.evaluate('k=>localStorage.getItem(k)',KEY)
            assert 'buổi tối.' in saved and '⟪' not in saved
            await p.wait_for_timeout(620);await snap('revealing')
            if mode=='normal':
                await p.wait_for_timeout(1160);await snap('happy')
                await now.wait_for(state='detached')
                await p.get_by_test_id('dj-miu-complete').wait_for()
                await p.wait_for_timeout(450);await snap('done')
            elif mode=='close':
                await p.get_by_label('Đóng',exact=True).last.click()
                await home.click()
                assert not await now.count()
                await p.get_by_text('buổi tối.',exact=False).first.wait_for()
            else:await now.click()
        await p.get_by_test_id('dj-saved-markdown').last.wait_for()
        assert not await now.count()
        assert not await p.evaluate('leaks.length') and not errors and not remote,(errors,remote)
        assert await p.evaluate('sent.length')==(2 if mode=='search' else 1)
        assert '⟪' not in await p.evaluate('k=>localStorage.getItem(k)',KEY)
        if mode in ('normal','stream'):
            await send('Nói thêm được không?')
            body=await sent(2)
            assert '⟪' not in json.dumps([m for m in body['messages'] if m.get('role')=='assistant'],ensure_ascii=False)
            await stop.click()
    except Exception:
        print('FAIL',mode,errors,(await p.locator('body').inner_text())[-700:])
        await snap('fail');raise
    finally:
        release.set()
        assert not await p.evaluate('leaks.length'), 'control exposed to listener'
        await ctx.close()
async def main(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,headless=True)
        for mode in args.modes.split(','):
            await test(b,args,mode);print('PASS',mode)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    ap.add_argument('--modes',default='normal,stream,instant,reduced,hide,close,search,stop,cut,graphemes,settings,motion')
    asyncio.run(main(ap.parse_args()))
