"""Offline Chromium, connected real UI flows: focused Ask → ordinary timed preview → two swaps → single-slot undo → Save once."""
import argparse,asyncio,json,mimetypes,re
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

async def main(root,binary,queue_check=False,check=None):
    data=seed();data.pop(KEY,None);data['@holysic/playlists_v1'][0]['name']='Private Set Zeta'
    if check:check.prepare(data)
    lib='@holysic/playlists_v1'; scoped_reply='Scoped observation marker'; question='What does this name suggest?'
    titles=['Track A','Track B','Track C','Track D','Track E'];calls=[];queries=[];errors=[]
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
                        assert all(x not in unquote(r.request.url) for x in ['Private Set Zeta',scoped_reply,'approved-track'])
                        q=parse_qs(u.query).get('term',[''])[0];queries.append(q)
                        rows=titles if q=='jazz set' else []
                        return await r.fulfill(headers=h,json={'resultCount':len(rows),'results':[dict(trackId=200+i,trackName=t,
                            artistName='Artist',trackTimeMillis=[3,4,5,6,9][i]*60000,previewUrl='https://media.invalid/p.m4a') for i,t in enumerate(rows)]})
                    if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
                        m=r.request.post_data_json;calls.append(m);n=len(calls)
                        if n==1:
                            assert not m.get('tools') and json.loads(m['messages'][-1]['content'])=={'question':question,'selectedItem':{'kind':'playlist','title':'Private Set Zeta'}}
                            assert 'approved-track' not in json.dumps(m)
                            reply={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':scoped_reply,'searched':False,'toolCallCount':0})}}]}
                        else:
                            assert all(v not in json.dumps(m) for v in ['Private Set Zeta',scoped_reply,'approved-track']),'Scoped material leaked into a subsequent normal request'
                        if n==2:reply=tool(n,'dj-search-catalogue',{'queries':['jazz set']})
                        elif n==3:
                            ts=json.loads([v for v in m['messages'] if v['role']=='tool'][-1]['content'])['result']['tracks']
                            ids={t['title']:t['id'] for t in ts}
                            reply=tool(n,'dj-propose-queue',{'trackIds':[ids[t] for t in titles[:3]],'note':'Review mix'})
                        elif n==4:reply={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Ready for review','searched':True,'toolCallCount':2})}}]}
                        elif n!=1:raise AssertionError('unexpected inference')
                        return await r.fulfill(headers=h,json=reply)
                    await r.abort()
                except Exception as e:errors.append(repr(e));await r.fulfill(status=500,headers=h,body='fixture mismatch')
            await page.route('**/*',route);await page.goto('https://holysic.test/')
            await page.get_by_text('Bỏ qua',exact=True).click()
            await page.get_by_text('Thư viện',exact=True).last.click()
            await page.get_by_label(re.compile('^Private Set Zeta,')).first.click()
            original_playlist=await page.evaluate('k=>localStorage.getItem(k)',lib)
            await page.get_by_label('Tuỳ chọn',exact=True).last.click(); await page.get_by_text('Hỏi DJ về playlist này',exact=True).click()
            await page.get_by_test_id('ai-dj-picked-chip').get_by_text(re.compile('https://dj.invalid/v1')).wait_for()
            assert not calls and 'jazz set' not in queries and 'Private Set Zeta' not in queries,(len(calls),queries)
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill(question)
            await page.get_by_label('Gửi câu hỏi kèm mục này',exact=True).click()
            await page.get_by_text(scoped_reply,exact=True).wait_for()
            assert len(calls)==1 and 'jazz set' not in queries and 'Private Set Zeta' not in queries
            await page.get_by_test_id('ai-dj-picked-chip').wait_for(state='hidden')
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('Create a playlist of 3 tracks. Search jazz set.')
            await page.get_by_label('Gửi',exact=True).click()
            async def click(s):await page.get_by_label(s,exact=True).click()
            async def snapshot():
                return await page.evaluate("()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue|liked_tracks|ai_dj_memory/.test(k)))")
            async def verify_time(total,delta):
                await page.get_by_text(re.compile(f'Mục tiêu 12:00–12:00.*{total}:00 đã biết.*{delta}',re.S)).wait_for()
                await page.get_by_text(re.compile('Bài kết đã ghim: Track C')).wait_for()
            async def choose(pos,source,alt):
                await click('Thay một bài trong bản xem trước')
                assert await page.get_by_label('3. Track C · Artist',exact=True).is_disabled(),'verified closing occurrence is not locked'
                await click(f'{pos}. {source} · Artist')
                await page.get_by_role('button',name=re.compile(r'^\d+\. '+alt+' · Artist$')).click()
                await page.get_by_text(source+' · Artist → '+alt+' · Artist',exact=True).wait_for()
                await click('Xác nhận thay bài này')
            await page.get_by_test_id('dj-mix-options').click()
            await page.get_by_label('Chỉnh thời lượng và bài kết',exact=True).wait_for()
            assert len(calls)==4 and queries.count('jazz set')==1 and 'Private Set Zeta' not in queries and not errors,(len(calls),queries,errors)
            if queue_check:
                add=page.get_by_test_id('dj-mix-queue')
                if check:
                    await check.exercise(page,add)
                    assert len(calls)==4 and not errors,errors
                    return
                await add.click()
                receipt=page.get_by_test_id('dj-queue-receipt')
                await receipt.get_by_text('Đã thêm 3 bài vào hàng chờ.',exact=True).wait_for()
                assert await page.get_by_role('button',name='Đã thêm',exact=True).is_disabled()
                playback='@holysic/playback_session_v1'
                await page.wait_for_function("key=>JSON.parse(localStorage.getItem(key))?.queue?.map(t=>t.id).join(',')==='itunes-200,itunes-201,itunes-202'",arg=playback)
                mini=page.get_by_test_id('mini-player')
                await mini.get_by_text('Track A',exact=True).wait_for(state='attached')
                await mini.get_by_label('Phát',exact=True).wait_for(state='attached')
                confirmed_queue=await page.evaluate('key=>localStorage.getItem(key)',playback)
                await page.evaluate("""key=>{
                  const sessions=JSON.parse(localStorage.getItem(key));
                  sessions[0].turns.push({role:'assistant',text:'Queue receipt',messageOnly:true,
                    queueReceipt:{id:'lost-operation',count:3,status:'unknown'}});
                  localStorage.setItem(key,JSON.stringify(sessions));
                }""",KEY)
                await page.reload()
                await page.get_by_label('Nói với AI DJ',exact=True).click()
                confirmed=receipt.filter(has_text='Đã thêm 3 bài vào hàng chờ.')
                await confirmed.wait_for()
                unknown=receipt.filter(has_text='Chưa xác nhận đã xếp.')
                await unknown.get_by_role('button',name='Kiểm tra lại',exact=True).click()
                await unknown.wait_for()
                assert await page.evaluate('key=>JSON.parse(localStorage.getItem(key)).queue',playback)==json.loads(confirmed_queue)['queue']
                await unknown.get_by_role('button',name='Mở hàng chờ',exact=True).click()
                await page.get_by_text('Hàng chờ phát',exact=True).wait_for()
                assert len(calls)==4 and not errors
                print('PASS: queue owner append, exact order, persistent receipt, unknown despite matching queue after restart, read-only inspection')
                return
            before=await snapshot(); saved_before=json.loads(before[lib]); edit_queries=list(queries)
            assert original_playlist==before[lib],'scoped or ordinary inference changed an existing playlist'
            await click('Chỉnh thời lượng và bài kết')
            await page.get_by_label('Số phút tối thiểu',exact=True).fill('12')
            await page.get_by_label('Số phút tối đa',exact=True).fill('12')
            await click('Bài kết 3: Track C · Artist');await click('Lập bản xem trước theo thời lượng')
            await verify_time(12,'trong khoảng')
            await choose(2,'Track B','Track D');await verify_time(14,'2:00 trên khoảng')
            await choose(1,'Track A','Track E');await verify_time(20,'8:00 trên khoảng')
            await click('Hoàn tác thay bài ở vị trí 2');await verify_time(18,'6:00 trên khoảng')
            assert await snapshot()==before and len(calls)==4 and queries==edit_queries,'a local edit or undo changed external state'
            await page.get_by_text('Lưu playlist',exact=True).click()
            await page.get_by_text('Đã tạo playlist gồm 3 bài.',exact=True).wait_for()
            await page.reload(); await page.get_by_label('Nói với AI DJ',exact=True).wait_for()
            after=await snapshot();saved_after=json.loads(after.pop(lib));before.pop(lib)
            assert all(k in after and after[k]==v for k,v in before.items())
            assert saved_before[0] in saved_after and len(saved_after)==len(saved_before)+1
            added=next(x for x in saved_after if x['id']!=saved_before[0]['id'])
            assert added['trackIds']==['itunes-204','itunes-201','itunes-202'],added['trackIds']
            assert len(calls)==4 and queries.count('jazz set')==1 and 'Private Set Zeta' not in queries and not errors,errors
            print('PASS: one-shot private Ask → ordinary public discovery → timed A/B/C → A/D/C → E/D/C → undo middle to E/B/C. Totals 12/14/20/18 minutes with C last; no requests or writes during editing; only final Save creates the exact playlist.')
        finally:await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('--chromium');p.add_argument('--queue',action='store_true');a=p.parse_args()
    asyncio.run(main(a.export.resolve(),a.chromium,a.queue))
