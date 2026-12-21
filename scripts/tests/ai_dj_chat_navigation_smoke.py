"""Offline production chat: a running turn belongs to its conversation, not to the open sheet."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY

async def run(root,bin,wrong_count):
    root=root.resolve(); fixture=seed();fixture.pop(KEY,None)
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=bin,args=['--disable-dev-shm-usage'])
        try:
            ctx=await browser.new_context(viewport={'width':420,'height':900},service_workers='block')
            await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(fixture)+"))localStorage.setItem(k,JSON.stringify(v));")
            # Check both paths. A valid short invitation is preserved. A wrong
            # track count must be replaced with the verified 2/2 summary.
            expected='Đã chuẩn bị 2/2 bài' if wrong_count else 'Hidden result completed'
            await ctx.add_init_script('window.wrongCount='+json.dumps(wrong_count))
            await ctx.add_init_script(r"""
             window.runs=[];window.nobody=0;const original=window.fetch;
             window.fetch=async function(url,opts){if(String(url)!=='https://dj.invalid/v1/chat/completions')return original.apply(this,arguments);
               const body=JSON.parse(opts.body);const q=[...body.messages].reverse().find(m=>m.role==='user')?.content;
               const item={q,aborted:false,roles:body.messages.map(x=>x.role),tool:body.messages.filter(x=>x.role==='tool').map(x=>x.content)};window.runs.push(item);
               opts.signal.addEventListener('abort',()=>{item.aborted=true;});
               // A held real SSE body; the existing provider adapter parses each event.
               if(q!=='Create a playlist of 2 tracks. Search jazz study.'||!body.messages.some(m=>m.role==='tool')){
                 const out=new ReadableStream({start(c){item.finish=(text)=>{if(item.aborted)return;
                   const delta={choices:[{delta:{content:text},finish_reason:'stop'}]};
                   c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(delta)+'\n\n'));c.close();};
                   item.chunk=(text)=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason:null}]})+'\n\n'));
                   item.search=()=>{const call={index:0,id:'q1',type:'function',function:{name:'dj-search-catalogue',arguments:JSON.stringify({queries:['jazz study']})}};
                     c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{delta:{tool_calls:[call]},finish_reason:'tool_calls'}]})+'\n\n'));c.close();};
                 }});return new Response(out,{headers:{'Content-Type':'text/event-stream'}});
               }
               const tools=body.messages.filter(m=>m.role==='tool');
               const payload=tools.length===1?{choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'q2',type:'function',function:{
                 name:'dj-propose-queue',arguments:JSON.stringify({trackIds:JSON.parse(tools[0].content).result.tracks.map(r=>r.id),note:'Hidden preview'})}}]}}]}:
                 {choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:window.wrongCount?'I prepared 7 tracks for you.':'Hidden result completed',searched:true,toolCallCount:2})}}]};
               return new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json'}});
             };""")
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='holysic.test':
                    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                if u.hostname=='itunes.apple.com':
                    h={'Access-Control-Allow-Origin':'*'}
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    if 'jazz+study' in u.query or 'jazz%20study' in u.query:return await r.fulfill(headers=h,json={'resultCount':2,'results':[dict(trackId=i,trackName='Nav Track '+str(i),artistName='Tester',trackTimeMillis=180000,previewUrl='https://media.invalid/audio') for i in [8001,8002]]})
                    return await r.fulfill(headers=h,json={'resultCount':0,'results':[]})
                await r.abort()
            await ctx.route('**/*',route);pg=await ctx.new_page();pg.set_default_timeout(12000);errors=[]
            pg.on('pageerror',lambda e:errors.append(str(e)))
            await pg.goto('https://holysic.test/');await pg.get_by_text('Bỏ qua',exact=True).click()
            async def home():await pg.get_by_role('tab',name='Trang chủ',exact=True).click()
            async def enter():await pg.get_by_label('Nói với AI DJ',exact=True).click()
            async def away():
                await pg.get_by_label('Đóng',exact=True).click()
                await pg.get_by_role('tab',name='Tìm kiếm',exact=True).click();await pg.wait_for_timeout(500)
            async def send(q):
                await pg.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await pg.get_by_label('Gửi',exact=True).click()
                await pg.wait_for_function('q=>window.runs.at(-1)?.q===q',arg=q)
            async def disk():return await pg.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')",KEY)
            await enter();await send('Explain swing')
            await pg.evaluate("""window.runs.at(-1).chunk('{"reply":"Working melody')""")
            await pg.get_by_test_id('dj-stream-markdown').get_by_text('Working melody',exact=True).wait_for()
            await away();await home();await pg.get_by_text('DJ đang trả lời…',exact=True).wait_for();await enter()
            await pg.get_by_test_id('dj-stream-markdown').get_by_text('Working melody',exact=True).wait_for()
            await pg.get_by_label('Cuộc trò chuyện mới',exact=True).click();await pg.get_by_text('DJ đang làm việc trong hội thoại này.',exact=False).wait_for()
            assert await pg.evaluate('window.runs.length===1 && !window.runs[0].aborted')
            await pg.evaluate("""window.runs[0].finish(' completed","searched":false,"toolCallCount":0}')""")
            await pg.get_by_text('Working melody completed',exact=True).wait_for()
            origin=(await disk())[0]['id']
            music=await pg.evaluate("JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue|memory_v1/.test(k))))")
            await send('Create a playlist of 2 tracks. Search jazz study.');await away()
            await pg.evaluate('window.runs.at(-1).search()')
            await pg.wait_for_function("""([k,expected])=>JSON.parse(localStorage.getItem(k))[0].turns.some(t=>t.text.includes(expected)&&t.localActivity?.steps.some(s=>s.tool==='dj-propose-queue'&&s.count===2))""",arg=[KEY,expected])
            assert music==await pg.evaluate("JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue|memory_v1/.test(k))))")
            await home();await enter();await pg.get_by_text(expected,exact=False).wait_for();await pg.get_by_text('Nav Track 8001',exact=True).wait_for()
            assert len(await disk())==1 and (await disk())[0]['id']==origin and await pg.evaluate('window.runs.length')==4
            await send('Try stopping me');await away();await home();await enter()
            await pg.get_by_label('Dừng',exact=True).click();await pg.wait_for_function('window.runs.at(-1).aborted')
            # Stop cancels the HTTP reader but cannot retract a request already handed off.
            await pg.get_by_text('Đã dừng chờ. Yêu cầu có thể đã tới mô hình.',exact=True).wait_for()
            assert [t.get('delivery') for t in (await disk())[0]['turns'] if t['text']=='Try stopping me']==['unconfirmed']
            await send('Private pending response');await away()
            # Second same-origin page changes persisted grants while the originating Home scene is frozen.
            other=await ctx.new_page();await other.goto('https://holysic.test/')
            await other.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));s.consents=[];localStorage.setItem(k,JSON.stringify(s));}",SETTINGS)
            await pg.wait_for_function('window.runs.at(-1).aborted');await home();await enter()
            await pg.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].turns.some(t=>t.text==='Private pending response'&&t.delivery==='unconfirmed')",arg=KEY)
            assert (await disk())[0]['turns'][-1].get('role')=='user'
            assert len(await disk())==1 and await pg.evaluate('window.runs.length')==6 and not errors,errors
            # Resetting the source transcript while a second run is hidden revokes its write lease.
            await other.evaluate('([key,cfg])=>localStorage.setItem(key,JSON.stringify(cfg))',[SETTINGS,fixture[SETTINGS]])
            await pg.get_by_label('Đóng',exact=True).click();await enter()
            await send('Erased while away');await away()
            await other.evaluate('k=>localStorage.removeItem(k)',KEY)
            await pg.wait_for_function('window.runs.at(-1).aborted')
            assert not await disk() and await pg.evaluate('window.runs.length')==7
            await home();await enter();await send('Do not send to a different endpoint');await away()
            await other.evaluate("""()=>{const k='@holysic/ai/custom_provider_v1',cfg=JSON.parse(localStorage.getItem(k));cfg.baseUrl='https://new.invalid/v1';localStorage.setItem(k,JSON.stringify(cfg));}""")
            await pg.wait_for_function('window.runs.at(-1).aborted')
            assert await pg.evaluate('window.runs.length')==8 and not errors,errors
            print('PASS: one live SSE turn survives hide/tab/return; held goal completes in hidden original thread with inert preview; no duplicate requests; Stop and external grant revocation, recipient switch and erasure abort correctly.')
        except Exception:
            if 'pg' in locals():
                print('Runs',await pg.evaluate("window.runs?.map(({q,aborted,roles,tool})=>({q,aborted,roles,tool}))"),'stored',await disk(),'errors',errors,flush=True)
            raise
        finally:await browser.close()
if __name__=='__main__':
    pa=argparse.ArgumentParser();pa.add_argument('export',type=Path);pa.add_argument('--chromium');pa.add_argument('--wrong-count',action='store_true');a=pa.parse_args();asyncio.run(run(a.export,a.chromium,a.wrong_count))
