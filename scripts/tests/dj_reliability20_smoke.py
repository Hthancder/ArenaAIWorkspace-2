"""DJ public interrupted answers and schedule consistency. All network traffic is intercepted.
python scripts/tests/dj_reliability20_smoke.py WEB_EXPORT --chromium /usr/bin/chromium
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

SCHEDULE='@holysic/ai/music_schedules_v1'
LIKED='@holysic/liked_tracks_v1'
PLAYLIST='@holysic/playlists_v1'
GUARD='@holysic/preferences_v1'
CFG='@holysic/ai/custom_provider_v1'
PREFIX='Điệp khúc có **hai** bè.'
BLUE='Đây là một đoạn điệp khúc.'


async def run(b,root,a,w,mode):
    ctx=await b.new_context(viewport={'width':w,'height':844 if w==390 else 568},service_workers='block',timezone_id='Asia/Ho_Chi_Minh')
    rows=seed();rows.pop(KEY);rows[PLAYLIST]=[]
    rows[LIKED]=[dict(id='itunes-'+str(i),title=t,artist='Artist '+str(i),source='itunes',durationSec=154,artworkUrl='') for i,t in [(1,'Rạng đông'),(2,'Họa mi')]]
    rows.setdefault(GUARD,{})['enabledModules']={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False}
    if mode in ('progress','silent','slow-tool','reload-tool','off-tool','stop-tool','partial-tool'):
        rows['@holysic/ai/ai_dj_preferences_v1']=dict(systemPrompt='',timeoutSeconds=2,temperature=0.2,exactChatTimeout=True)
    if mode=='responses':rows[CFG]['apiFormat']='responses'
    if mode in ('granted','private','continue','stale','checkpoint-private'):
        for k in ['playback_context','library','listening_history']:
            rows[SETTINGS]['remoteDataCategories'].append(k);rows[SETTINGS]['consents'][-1]['categories'].append(k)
    await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(rows)+'))localStorage.setItem(k,JSON.stringify(v))')
    await ctx.add_init_script(r"""
    window.requests=[];const orig=window.fetch;
    window.fetch=function(url,o){
      if(!String(url).startsWith('https://dj.invalid/v1/'))return orig.apply(this,arguments);
      const r={body:JSON.parse(o.body)};requests.push(r);
      const resp=String(url).endsWith('/responses');
      return Promise.resolve(new Response(new ReadableStream({start(c){
        const send=v=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(v)+'\n\n'));
        r.push=s=>send(resp?{type:'response.output_text.delta',delta:s}:{choices:[{index:0,delta:{content:s},finish_reason:null}]});
        r.fail=()=>c.error(new TypeError('socket closed synthetic secret'));
        r.done=s=>{send(resp?{type:'response.completed',response:{status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:s}]}]}}:{choices:[{index:0,delta:{content:s},finish_reason:'stop'}]});c.close()};
        r.keepalive=()=>c.enqueue(new TextEncoder().encode(': heartbeat\n\n'));
        r.close=()=>c.close();
        r.tool=(name='dj-search-catalogue',args={queries:['piano']})=>{send({choices:[{index:0,delta:{tool_calls:[{index:0,id:'tool-1',type:'function',function:{name,arguments:JSON.stringify(args)}}]},finish_reason:'tool_calls'}]});c.close()};
      }}),{headers:{'Content-Type':'text/event-stream'}}));
    };
    const old=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(window.blockCounts && k==='@holysic/ai/ai_dj_sessions_v1' && String(v).includes('localActivity'))throw new DOMException('Out of space','QuotaExceededError');
      if(window.blockPlaylist && k==='@holysic/playlists_v1' && String(v).includes('pl-dj-schedule-'))throw new DOMException('Out of space','QuotaExceededError');
      return old.call(this,k,v);
    };
    """)
    errors=[];remote=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname=='itunes.apple.com':
            if '/search' in u.path and 'piano' in u.query:remote.append(u.path)
            if mode=='partial-tool' and 'term=cellolong' in u.query:
                remote.append(u.path)
                await asyncio.sleep(33)
            if mode in ('slow-tool','off-tool','stop-tool','reload-tool') and 'piano' in u.query:
                await asyncio.sleep(2.6)
            records=[dict(trackId=7920+i,trackName=t,artistName='Vân',collectionName='Bến',trackTimeMillis=180000,previewUrl='https://media.invalid/demo.mp3') for i,t in enumerate(['Thu qua','Nắng mới'])]
            return await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'resultCount':len(records),'results':records})
        await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
    # Each scenario boots a fresh copy of the full Expo bundle. Do not conflate
    # a busy CI machine's navigation budget with the held-stream assertions below.
    p.set_default_timeout(20_000);p.set_default_navigation_timeout(45_000)
    async def read(k): return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',k)
    async def write(k,v): await p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[k,v])
    async def visible(): return await p.locator('body').inner_text()
    async def snap(name):
        if a.out and w==390:
            a.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=a.out/(name+'.png'),animations='disabled')
    async def send(q):
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q)
        await p.get_by_label('Gửi',exact=True).click()
        await p.wait_for_function('requests.length===1')
    async def enter():await p.get_by_label('Nói với AI DJ',exact=True).click()
    try:
        await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click()
        await enter()
        if mode in ('progress','silent','slow-tool','reload-tool','off-tool','stop-tool'):
            await send('Giải thích điệp khúc piano')
            if mode=='silent':
                for _ in range(4):
                    await p.wait_for_timeout(425)
                    await p.evaluate('requests[0].keepalive();requests[0].push(" ")')
                await p.get_by_test_id('dj-stop-run').wait_for(state='detached',timeout=1150)
                assert await p.evaluate('requests.length')==1 and not await p.get_by_test_id('dj-continue-text').count()
                assert (await read(KEY))[0]['turns'][-1]['delivery']=='unconfirmed'
            else:
                if mode=='progress': await p.wait_for_timeout(800)
                await p.evaluate('requests[0].tool()')
                if mode in ('off-tool','stop-tool','reload-tool'):
                    for _ in range(40):
                        if remote:break
                        await p.wait_for_timeout(25)
                    assert remote
                    if mode=='stop-tool': await p.get_by_test_id('dj-stop-run').click()
                    if mode=='off-tool':
                        await write(SETTINGS,{**await read(SETTINGS),'masterEnabled':False})
                        await p.evaluate("k=>dispatchEvent(new StorageEvent('storage',{key:k,newValue:localStorage.getItem(k)}))",SETTINGS)
                    if mode=='reload-tool': await p.reload()
                    await p.wait_for_timeout(3150)
                    assert await p.evaluate('requests.length')==(0 if mode=='reload-tool' else 1)
                    assert len(remote)==1 and not await read(PLAYLIST)
                    assert not await p.get_by_test_id('dj-stop-run').count()
                    assert not any(t['role']=='assistant' for t in (await read(KEY))[0]['turns'])
                else:
                    await p.wait_for_function('requests.length===2',timeout=5000)
                    assert 'Nắng mới' in await p.evaluate('JSON.stringify(requests[1].body.messages)')
                    await p.evaluate('s=>requests[1].push(s)','{"reply":"Điệp khúc')
                    await p.get_by_test_id('dj-header').get_by_label('Đóng',exact=True).click()
                    for fragment in [' có',' hai',' bè']:
                        await p.wait_for_timeout(820)
                        await p.evaluate('s=>requests[1].push(s)', fragment)
                    await enter()
                    assert await p.get_by_test_id('dj-stop-run').count()==1
                    await p.evaluate('s=>requests[1].done(s)','."}')
                    await p.get_by_test_id('dj-stop-run').wait_for(state='detached',timeout=3000)
                    await p.get_by_text('Điệp khúc có hai bè.',exact=True).first.wait_for(timeout=2500)
                    data=await read(KEY)
                    assert data[0]['turns'][-1]['text']=='Điệp khúc có hai bè.' and not data[0]['turns'][-1].get('interrupted')
                    assert await p.evaluate('requests.length')==2 and len(remote)==1 and not await read(PLAYLIST)
        elif mode=='partial-tool':
            # Real-time 30s. One catalogue job succeeds, one never answers. The outer
            # agent must see the partial result, not discard everything at second 20.
            await send('Giải thích điệp khúc piano cellolong')
            await p.evaluate("requests[0].tool('dj-search-catalogue',{queries:['piano','cellolong']})")
            await p.wait_for_function('requests.length===2',timeout=35800)
            tool=await p.evaluate("requests[1].body.messages.find(m=>m.role==='tool')")
            result=json.loads(tool['content'])
            assert result.get('result',{}).get('status')=='partial',result
            assert 'Nắng mới' in str(result) and len(remote)==2
            await p.evaluate("requests[1].done('Mới tìm được một phần.')")
            await p.get_by_text('Mới tìm được một phần.',exact=True).first.wait_for(timeout=3500)
            assert await p.evaluate('requests.length')==2 and not await read(PLAYLIST)
        elif mode in ('checkpoint','checkpoint-private','checkpoint-disk'):
            await send('Giải thích điệp khúc piano')
            if mode=='checkpoint-disk': await p.evaluate('window.blockCounts=true')
            if mode=='checkpoint-private': await p.evaluate("requests[0].tool('dj-now-playing',{})")
            else: await p.evaluate('requests[0].tool()')
            await p.wait_for_function('requests.length===2',timeout=4200)
            before=await read(KEY)
            assert before[0]['turns'][-1]['delivery']=='unconfirmed'
            if mode=='checkpoint':
                assert before[0]['turns'][-1]['localActivity']==dict(total=1,steps=[dict(ordinal=1,tool='dj-search-catalogue',phase='done',count=2)])
            else: assert 'localActivity' not in str(before)
            assert not any(t in str(before) for t in ['Nắng mới','Thu qua','media.invalid','tool-1'])
            if mode=='checkpoint-disk':
                await p.evaluate("window.blockCounts=false;requests[1].done('Mạng đã ổn định.')")
                await p.get_by_text('Mạng đã ổn định.',exact=True).first.wait_for(timeout=3200)
            else:
                await p.reload(); await enter()
                await p.get_by_text('Giải thích điệp khúc piano',exact=True).first.wait_for()
                assert not await p.get_by_test_id('dj-stop-run').count() and await p.evaluate('requests.length')==0
                if mode=='checkpoint':
                    await p.get_by_test_id('dj-tool-receipt').last.click()
                    await p.get_by_test_id('dj-counts-only').wait_for()
                else: assert not await p.get_by_test_id('dj-tool-receipt').count()
                await send('Hãy mô tả dòng nhạc jazz')
                payload=await p.evaluate('JSON.stringify(requests[0].body.messages)')
                assert 'điệp khúc piano' not in payload and 'localActivity' not in payload
                await p.evaluate("requests[0].done('Jazz có nhiều trường phái.')")
                await p.get_by_text('Jazz có nhiều trường phái.',exact=True).first.wait_for(timeout=3200)
            assert len(remote)==(0 if mode=='checkpoint-private' else 1) and not await read(PLAYLIST)
        elif mode in ('plain','read','granted','responses','nested','catalogue','stop','route','private','continue','stale'):
            await send('Giải thích điệp khúc piano')
            if mode=='private':
                await p.evaluate("requests[0].tool('dj-now-playing',{})")
                await p.wait_for_function('requests.length===2')
                await p.evaluate('s=>requests[1].push(s)','{"reply":"'+PREFIX)
                await p.get_by_test_id('dj-stream-markdown').get_by_text('hai',exact=False).first.wait_for()
                await p.evaluate('requests[1].fail()');await p.get_by_test_id('dj-stop-run').wait_for(state='detached')
                assert PREFIX not in str(await read(KEY)) and not await p.get_by_test_id('dj-continue-text').count()
                assert await p.evaluate('requests.length')==2
            elif mode=='catalogue':
                await p.evaluate('requests[0].tool()');await p.wait_for_function('requests.length===2')
                await p.evaluate('requests[1].fail()');await p.get_by_test_id('dj-stop-run').wait_for(state='detached')
                await p.get_by_test_id('dj-tool-receipt').last.click()
                await p.get_by_test_id('dj-search-results-1').click(timeout=2500)
                await p.get_by_test_id('dj-search-detail-1').get_by_text('Nắng mới',exact=True).wait_for()
                await snap('dj-catalogue-after-interruption')
                assert await p.evaluate('requests.length')==2 and len(remote)==1 and not await read(PLAYLIST)
            elif mode=='nested':
                await p.evaluate('s=>requests[0].push(s)','{"arguments":{"reply":"NEVER-SHOW-TOOL-ARGUMENT')
                await p.wait_for_timeout(330);assert 'NEVER-SHOW' not in await visible()
                await p.evaluate('requests[0].fail()');await p.get_by_test_id('dj-stop-run').wait_for(state='detached')
                assert 'NEVER-SHOW' not in str(await read(KEY))
            else:
                chunk=PREFIX if mode in ('plain','responses') else '{"reply":"'+PREFIX
                await p.evaluate('s=>requests[0].push(s)',chunk)
                await p.get_by_test_id('dj-stream-markdown').get_by_text('hai',exact=False).first.wait_for(timeout=2700)
                if mode=='stop':
                    await p.get_by_test_id('dj-stop-run').click()
                    await p.get_by_test_id('dj-stop-run').wait_for(state='detached')
                    assert PREFIX not in str(await read(KEY))
                else:
                    await p.evaluate('requests[0].close()' if mode=='granted' else 'requests[0].fail()')
                    await p.get_by_test_id('dj-stop-run').wait_for(state='detached')
                    await p.get_by_text('Phản hồi bị ngắt · Chưa hoàn tất',exact=True).wait_for(timeout=2200)
                    assert '**' not in await p.get_by_test_id('dj-saved-markdown').inner_text()
                    assert 'synthetic secret' not in await visible()
                    assert await p.evaluate('requests.length')==1
                    data=await read(KEY);assert data[0]['turns'][-1]['text']==PREFIX and data[0]['turns'][-1]['interrupted']
                    if mode=='continue':
                        await p.get_by_test_id('dj-continue-text').wait_for()
                        await snap('dj-after-cut')
                    if mode=='route':
                        config=await read(CFG); config['modelId']='other';await write(CFG,config)
                        settings=await read(SETTINGS);settings['modelId']='other';await write(SETTINGS,settings)
                    await p.reload();await enter();await p.get_by_text('Phản hồi bị ngắt · Chưa hoàn tất',exact=True).wait_for()
                    assert await p.evaluate('requests.length')==0
                    cont=p.get_by_test_id('dj-continue-text')
                    box=p.get_by_label('Tin nhắn cho DJ',exact=True)
                    if mode in ('continue','stale'):
                        await cont.wait_for()
                        await box.fill('Giữ bản nháp');await cont.wait_for(state='detached')
                        assert await p.evaluate('requests.length')==0
                        await box.fill('');await cont.wait_for()
                        if mode=='stale':
                            config=await read(CFG);config['modelId']='other';await write(CFG,config)
                            settings=await read(SETTINGS);settings['modelId']='other';await write(SETTINGS,settings)
                            await cont.click()
                            await p.get_by_text('Nơi nhận hoặc ngữ cảnh đã đổi. Chưa gửi yêu cầu viết tiếp.',exact=True).wait_for()
                            assert not await p.evaluate('requests.length') and not errors
                            print('PASS',mode,w,flush=True)
                            return True
                        await cont.click();await p.wait_for_function('requests.length===1')
                        msg=await p.evaluate('requests[0].body')
                        assert not msg.get('tools') and [v['role'] for v in msg['messages']]==['system','user','assistant','user']
                        assert msg['messages'][1]['content']=='Giải thích điệp khúc piano'
                        assert 'Keep instrumental picks' not in str(msg)
                    else:
                        if mode=='route':assert not await cont.count()
                        await send('Giải thích tiếp nhé')
                    posted=json.dumps(await p.evaluate('requests[0].body'),ensure_ascii=False)
                    assert posted.count(PREFIX)==(0 if mode=='route' else 1),posted[-1100:]
                    if mode!='route':assert '[Interrupted reply; incomplete and unverified]' in posted
                    await p.evaluate('s=>requests[0].done(s)',BLUE);await p.get_by_text(BLUE,exact=True).wait_for()
                    assert await p.evaluate('requests.length')==1 and not await read(PLAYLIST)
        else:
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Lên lịch soạn 5 bài mỗi ngày từ sáng mai 07:15')
            await p.get_by_label('Duyệt lịch',exact=True).click()
            panel=p.get_by_test_id('dj-schedules');await panel.wait_for()
            def btn(name):return panel.get_by_role('button',name=name,exact=True)
            if mode=='zone':
                await btn('Ngày khác').click();await panel.get_by_label('Ngày đầu YYYY-MM-DD').fill('20')
                await btn('Tuỳ chỉnh lịch').click();await panel.get_by_label('Múi giờ IANA').fill('Asia/')
                await btn('Kiểu lặp khác').click();await btn('Theo khoảng phút').click()
                await btn('Dùng múi giờ của máy').click()
                await btn('Lưu lịch').click();await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
                data=await read(SCHEDULE);assert len(data)==1 and data[0]['timing']=='interval'
                assert data[0]['zone']==await p.evaluate('Intl.DateTimeFormat().resolvedOptions().timeZone')
            elif mode in ('weekday','minutes'):
                await btn('Kiểu lặp khác').click()
                if mode=='weekday':
                    await btn('Mỗi tuần').click()
                    day=await p.evaluate("()=>'T'+(new Date(Date.now()+86400000).getDay()+1)")
                    await panel.get_by_text('CN' if day=='T1' else day,exact=True).click()
                    await panel.get_by_text('Chọn ít nhất một ngày trong tuần.',exact=True).wait_for()
                else:
                    await btn('Theo khoảng phút').click()
                    await panel.get_by_label('Khoảng phút').fill('0')
                    await panel.get_by_text('Nhập khoảng lặp từ 15 đến 1440 phút.',exact=True).wait_for()
                await btn('Một lần').click();await btn('Lưu lịch').click(timeout=2600)
                await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
                data=await read(SCHEDULE);assert len(data)==1 and data[0]['timing']=='once' and not data[0].get('weekdays')
            else:
                await btn('Lưu lịch').click();await panel.get_by_text('Đã lưu lịch trên máy.',exact=True).wait_for()
                data=await read(SCHEDULE);row=data[0]; now=await p.evaluate('Date.now()')
                ids=[r['id'] for r in rows[LIKED]]
                row.update(nextAt=None,runs=1,receipt=dict(at=now,state='ready',trackIds=ids))
                plid='pl-dj-schedule-'+row['id']+'-'+str(now)
                if mode in ('collision','pending'):
                    row['receipt']['saveState']='pending'
                    tr=rows[LIKED][:1] if mode=='collision' else rows[LIKED]
                    await write(PLAYLIST,[dict(id=plid,trackIds=[t['id'] for t in tr],tracks=tr,name='Witness',createdAt=now,updatedAt=now)])
                if mode=='blocked':
                    row.pop('receipt');row.update(nextAt=now-300,runs=0)
                    await write(GUARD,{**(await read(GUARD) or {}),'blacklist':dict(artists=['Artist 1'],tracks=[])})
                await write(SCHEDULE,data)
                await p.evaluate("k=>window.dispatchEvent(new StorageEvent('storage',{key:k}))",SCHEDULE)
                if mode=='blocked':
                    await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k))[0].runs===1',arg=SCHEDULE)
                    data=await read(SCHEDULE);assert data[0]['receipt']['trackIds']==['itunes-2'],data
                else:
                    await btn('Xem bản nháp').click();await panel.get_by_text('1. Rạng đông · Artist 1',exact=True).wait_for()
                    if mode=='disk':
                        await p.evaluate('window.blockPlaylist=true');await btn('Lưu playlist').click()
                        await p.wait_for_timeout(810)
                        data=await read(SCHEDULE);assert not data[0]['receipt'].get('saveState'),data
                        await btn('Lưu playlist').wait_for();assert not await read(PLAYLIST)
                        await snap('dj-schedule-retry');await p.evaluate('window.blockPlaylist=false')
                        await btn('Lưu playlist').click()
                        await panel.get_by_text('Đã lưu playlist.',exact=True).wait_for()
                        ps=await read(PLAYLIST);assert len(ps)==1 and ps[0]['trackIds']==ids
                    elif mode=='collision':
                        await btn('Kiểm tra đã lưu').click()
                        await p.wait_for_timeout(470)
                        data=await read(SCHEDULE);assert data[0]['receipt']['saveState']=='pending',data
                        assert (await read(PLAYLIST))[0]['trackIds']==ids[:1] and 'Đã lưu playlist' not in await panel.inner_text()
                    else:
                        await btn('Kiểm tra đã lưu').click();await panel.get_by_text('Đã lưu playlist.',exact=True).wait_for()
                        assert (await read(SCHEDULE))[0]['receipt']['saveState']=='saved' and len(await read(PLAYLIST))==1
            assert await p.evaluate('requests.length')==0
        assert not errors,errors
        print('PASS',mode,w,flush=True)
    except Exception as exc:
        try: screen=await p.locator('body').inner_text(timeout=1_000)
        except Exception: screen='(initial render unavailable)'
        print('FAIL',mode,w,str(exc)[:480],screen[-740:],errors,flush=True)
        return False
    finally:await ctx.close()
    return True

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        result=[]
        for w in a.width:
            for mode in a.modes:result.append(await run(b,a.web.resolve(),a,w,mode))
        await b.close()
        assert all(result),sum(result)
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('web',type=Path);ap.add_argument('--chromium',default='/usr/bin/chromium')
    ap.add_argument('--out',type=Path);ap.add_argument('--width',type=int,nargs='+',default=[390,320])
    ap.add_argument('--modes',nargs='+',default='zone continue stale private read plain responses granted nested route stop catalogue weekday minutes collision pending disk blocked'.split())
    asyncio.run(main(ap.parse_args()))
