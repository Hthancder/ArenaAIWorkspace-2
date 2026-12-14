"""Held real Chat phases, keep running while away, safe Stop, and network interruption.
Run against an Expo web export. All provider, audio and catalogue networking is intercepted.
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit,parse_qs
from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

async def scenario(browser,root,out,w,h):
    ctx=await browser.new_context(viewport={'width':w,'height':h},service_workers='block')
    source_started=asyncio.Event(); source_release=asyncio.Event(); source_calls=[]; media=[]; errors=[]
    data=seed();data.pop(KEY,None);data['@holysic/playlists_v1']=[]
    await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v))')
    await ctx.add_init_script(r"""
    window.requests=[]; const orig=window.fetch;
    window.fetch=function(url,opts){if(String(url)!=='https://dj.invalid/v1/chat/completions')return orig.apply(this,arguments);
      const n=requests.length,r={aborted:false,body:JSON.parse(opts.body)};requests.push(r);
      return new Promise((resolve,reject)=>{
        opts.signal.addEventListener('abort',()=>{r.aborted=true;reject(new DOMException('Aborted','AbortError'));},{once:true});
        r.tool=(name,args)=>resolve(new Response(JSON.stringify({choices:[{index:0,finish_reason:'tool_calls',message:{tool_calls:[
          {id:'x'+n,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]}),{headers:{'Content-Type':'application/json'}}));
        r.start=()=>resolve(new Response(new ReadableStream({start(c){r.delta=(s,done=false)=>{
          c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{index:0,delta:{content:s},finish_reason:done?'stop':null}]})+'\n\n'));if(done)c.close()};
          r.cut=()=>c.close()}}),{headers:{'Content-Type':'text/event-stream'}}));
      });
    };
    """)
    async def route(r):
        u=urlsplit(r.request.url);headers={'Access-Control-Allow-Origin':'*'}
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='itunes.apple.com':
            query=parse_qs(u.query).get('term',[''])[0]
            if query=='progress-night':
                source_calls.append(query);source_started.set();await source_release.wait()
                rows=[dict(trackId=7704+i,trackName=t,artistName='Hiên',collectionName='Mây',trackTimeMillis=180000,
                    previewUrl='https://media.fixture.invalid/demo.mp3') for i,t in enumerate(['Mưa bên cửa','Thềm xưa'])]
                return await r.fulfill(headers=headers,json={'resultCount':len(rows),'results':rows})
            return await r.fulfill(headers=headers,json={'resultCount':0,'results':[]})
        if u.hostname=='media.fixture.invalid':media.append(u.path)
        await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(14000);p.on('pageerror',lambda e:errors.append(str(e)))
    try:
        await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click()
        async def enter():await p.get_by_label('Nói với AI DJ',exact=True).click()
        await enter()
        phase=p.get_by_test_id('dj-task-phase').last
        stop=p.get_by_test_id('dj-stop-run')
        async def expect_phase(text): await expect(phase).to_have_text(text,timeout=12000)
        async def send(q):await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await p.get_by_label('Gửi',exact=True).click()
        # Occupy the real conversation lock until the component displays the preflight. No transport yet.
        await p.evaluate("""()=>new Promise(ready=>{navigator.locks.request('holysic.ai.conversations.v1',
           ()=>new Promise(release=>{window.unlockDJ=release;ready()}))})""")
        await send('Gợi ý nhạc jazz dịu cho tối nay.')
        await expect_phase('Đang chuẩn bị yêu cầu…');assert not await p.evaluate('requests.length')
        await stop.wait_for();assert await stop.count()==1
        await p.evaluate('unlockDJ()');await p.wait_for_function('requests.length===1')
        await expect_phase('Đang chờ mô hình phản hồi…')
        await p.evaluate("requests[0].tool('dj-search-catalogue',{queries:['progress-night']})")
        await asyncio.wait_for(source_started.wait(),12);await expect_phase('Tra danh mục nhạc…')
        rec=p.get_by_test_id('dj-tool-receipt').last;await rec.focus();await rec.press('Enter')
        await p.get_by_text('Đang thực hiện',exact=True).wait_for();await rec.press('Enter')
        # Close and re-open the UI while catalogue search is still held.
        await p.get_by_label('Đóng',exact=True).click();await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
        await p.get_by_role('tab',name='Trang chủ',exact=True).click();await enter()
        await expect_phase('Tra danh mục nhạc…');assert await p.evaluate('requests.length')==1
        source_release.set();await p.wait_for_function('requests.length===2')
        await expect_phase('Đang chờ mô hình phản hồi…');await expect(p.get_by_test_id('dj-last-milestone')).to_have_text('Lượt tìm vừa rồi: 2 bài · kết quả một phần')
        assert not await p.get_by_text('progress-night',exact=True).count()
        if out and w==390:
            out.mkdir(parents=True,exist_ok=True);await p.screenshot(path=out/'DJ-dang-lam-390.png',animations='disabled')
        # The provider's JSON wrapper contains no user-visible answer and is not "writing".
        await p.evaluate(r"""()=>{requests[1].start();requests[1].delta('{"reply":"')}""")
        await p.wait_for_timeout(120);await expect_phase('Đang chờ mô hình phản hồi…')
        await p.evaluate("requests[1].delta('Hai bản jazz cho buổi tối.')")
        await p.get_by_test_id('dj-stream-markdown').get_by_text('Hai bản jazz cho buổi tối.',exact=True).wait_for()
        await expect_phase('DJ đang viết câu trả lời…')
        bb=await stop.bounding_box();assert bb['x']>=0 and bb['x']+bb['width']<=w+1 and bb['y']+bb['height']<=h+1,bb
        await p.evaluate(r"""requests[1].delta('","searched":true,"toolCallCount":1}',true)""")
        await p.get_by_test_id('dj-saved-markdown').get_by_text('Hai bản jazz cho buổi tối.',exact=True).wait_for()
        await stop.wait_for(state='detached')
        # A cancelled transfer is not an instruction to replay it.
        await send('Giải thích hòa âm.');await p.wait_for_function('requests.length===3')
        await stop.focus();await stop.press('Enter');await p.wait_for_function('requests[2].aborted')
        await stop.wait_for(state='detached')
        await p.get_by_text('Đã dừng chờ. Yêu cầu có thể đã tới mô hình.',exact=True).first.wait_for()
        assert await p.evaluate('requests.length')==3 and source_calls==['progress-night'] and not media
        # A later new turn with an actual interrupted prefix is distinct from the user stopping.
        await send('Kể tiếp về nhịp điệu.');await p.wait_for_function('requests.length===4')
        await p.evaluate(r"""()=>{requests[3].start();requests[3].delta('{"reply":"Một nhịp chậm')}""")
        await expect_phase('DJ đang viết câu trả lời…');await p.evaluate('requests[3].cut()')
        await p.get_by_text('Phản hồi bị ngắt · Chưa hoàn tất',exact=True).wait_for()
        await p.get_by_text('Một nhịp chậm',exact=True).wait_for()
        await stop.wait_for(state='detached');assert await p.evaluate('requests.length')==4
        assert not errors and await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length===0"), errors
        print(f'PASS {w}x{h}: preflight → waiting → real search → wait with 2 results → visible text → finished; close/return did not restart; Stop vs interrupted prefix; no playlist/media side effects.')
    except Exception:
        print('page:',(await p.locator('body').inner_text())[-2200:], 'requests',await p.evaluate('requests?.length'),'search',source_calls,'errors',errors,flush=True);raise
    finally:source_release.set();await ctx.close()
async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for w,h in [(390,844),(320,430)]:await scenario(b,a.export.resolve(),a.out,w,h)
        finally:await b.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('export',type=Path);parser.add_argument('--chromium');parser.add_argument('--out',type=Path)
    asyncio.run(main(parser.parse_args()))
