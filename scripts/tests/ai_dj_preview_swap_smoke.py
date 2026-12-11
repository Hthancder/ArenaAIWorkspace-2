"""Offline actual Expo Chat: local verified swap, independent undo, consent guard and final approved order."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

async def main(root,binary):
    data=seed();data.pop(KEY,None);data['@holysic/playlists_v1']=[]
    titles=['Track A','Track B','Track C','Track D','Track E'];calls=[];queries=[];errors=[];held=asyncio.Event();release=asyncio.Event()
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=binary,args=['--disable-dev-shm-usage'])
        try:
            page=await b.new_page(viewport={'width':430,'height':920},service_workers='block')
            await page.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
            def tool(n,name,args):
                return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':'x'+str(n),'type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}
            async def route(r):
                u=urlsplit(r.request.url);h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}
                try:
                    if u.hostname=='holysic.test':
                        f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                        if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    if u.hostname=='itunes.apple.com':
                        q=parse_qs(u.query).get('term',[''])[0];queries.append(q)
                        if q=='pending lookup':held.set();await release.wait()
                        rows=titles if q=='jazz set' else ['Extra verified'] if q=='typed blues' else []
                        return await r.fulfill(headers=h,json={'resultCount':len(rows),'results':[dict(trackId=(200+i if q=='jazz set' else 300),trackName=t,
                            artistName='Artist',trackTimeMillis=180000,previewUrl='https://media.invalid/p.m4a') for i,t in enumerate(rows)]})
                    if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
                        m=r.request.post_data_json;calls.append(m);n=len(calls)
                        if n==1:reply=tool(n,'dj-search-catalogue',{'queries':['jazz set']})
                        elif n==2:
                            ts=json.loads([v for v in m['messages'] if v['role']=='tool'][-1]['content'])['result']['tracks']
                            ids={t['title']:t['id'] for t in ts}
                            reply=tool(n,'dj-propose-queue',{'trackIds':[ids[t] for t in titles[:3]],'note':'Review mix'})
                        elif n==3:reply={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Ready for review','searched':True,'toolCallCount':2})}}]}
                        else:raise AssertionError('unexpected inference')
                        return await r.fulfill(headers=h,json=reply)
                    await r.abort()
                except Exception as e:errors.append(repr(e));await r.fulfill(status=500,headers=h,body='fixture mismatch')
            await page.route('**/*',route);await page.goto('https://holysic.test/')
            await page.get_by_text('Bỏ qua',exact=True).click();await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('Create a playlist of 3 tracks. Search jazz set.')
            await page.get_by_label('Gửi',exact=True).click()
            async def click(s):await page.get_by_label(s,exact=True).click()
            async def rows():
                return await page.evaluate("()=>Array.from(document.querySelectorAll('[role=button]')).find(e=>e.getAttribute('aria-label')==='Thay một bài trong bản xem trước')?.parentElement?.parentElement?.innerText||''")
            async def snap():
                return await page.evaluate("()=>JSON.stringify(Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue|liked_tracks|ai_dj_memory/.test(k))))")
            async def choose(index,title,alt):
                await click('Thay một bài trong bản xem trước');await click(f'{index}. {title} · Artist')
                await page.get_by_role('button',name=__import__('re').compile(r'^\d+\. '+alt+r' · Artist$')).click()
            await page.get_by_label('Thay một bài trong bản xem trước',exact=True).wait_for()
            before=await snap()
            await choose(2,'Track B','Track D')
            await page.get_by_text('Track B · Artist → Track D · Artist',exact=True).wait_for()
            assert await snap()==before
            await page.get_by_label('Xác nhận thay bài này',exact=True).evaluate('(el)=>{el.click();el.click()}')
            await page.get_by_label('Hoàn tác thay bài ở vị trí 2',exact=True).wait_for()
            await choose(1,'Track A','Track E');await click('Xác nhận thay bài này')
            await click('Hoàn tác thay bài ở vị trí 2')
            await page.get_by_label('Hoàn tác thay bài ở vị trí 2',exact=True).wait_for(state='detached')
            assert 'Track E' in await rows() and 'Track B' in await rows() and 'Track D' not in await rows()
            # Explicit typed search is the only fallback network query. Cancelling leaves preview intact.
            await click('Thay một bài trong bản xem trước');await click('3. Track C · Artist')
            await page.get_by_label('Từ khoá tìm bài thay thế',exact=True).fill('typed blues')
            await click('Tìm bài thay thế')
            await page.get_by_role('button',name=__import__('re').compile('Extra verified')).wait_for()
            await click('Huỷ thay bài')
            assert len(calls)==3 and queries[queries.index('jazz set'):]==['jazz set','typed blues'] and await snap()==before,(len(calls),queries)
            # Even a physically visible picker must refuse revocation before applying the change.
            await choose(2,'Track B','Track D')
            await page.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));window.restoreDJ=()=>localStorage.setItem(k,JSON.stringify(s));localStorage.setItem(k,JSON.stringify({...s,consents:[]}))}",SETTINGS)
            await click('Xác nhận thay bài này');await page.get_by_text('Bản xem trước đã thay đổi. Hãy chọn lại.',exact=True).wait_for()
            await click('Huỷ thay bài');await page.evaluate('window.restoreDJ()')
            assert await snap()==before and not errors,errors
            await page.get_by_text('Lưu playlist',exact=True).click()
            await page.get_by_text('Đã tạo playlist gồm 3 bài.',exact=True).wait_for()
            assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1'))[0].trackIds")==['itunes-204','itunes-201','itunes-202']
            # Remove the owner while a manually confirmed public search is pending. There
            # must be no ghost replacement, second save, or late reopened picker in the new chat.
            after=await snap();await click('Thay một bài trong bản xem trước');await click('3. Track C · Artist')
            await page.get_by_label('Từ khoá tìm bài thay thế',exact=True).fill('pending lookup');await click('Tìm bài thay thế')
            await asyncio.wait_for(held.wait(),8);await click('Cuộc trò chuyện mới');release.set()
            await page.get_by_label('Thay một bài trong bản xem trước',exact=True).wait_for(state='detached')
            assert await snap()==after and len(calls)==3
            print('PASS: verified A/B/C→A/D/C; separate A→E then scoped undo yields E/B/C, double tap safe, explicit-only fallback, revocation refused, no external writes before final Save.')
        finally:release.set();await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('--chromium');a=p.parse_args()
    asyncio.run(main(a.export.resolve(),a.chromium))
