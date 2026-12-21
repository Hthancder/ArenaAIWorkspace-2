"""Regression: tool attempts, verified music, and the final answer are distinct.
Real exported app, intercepted HTTP only, synthetic Chat/Responses and catalogue.
Run python -B scripts/tests/dj_agent29_smoke.py WEB_EXPORT --chromium CHROMIUM
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS

SEARCH='dj-search-catalogue'
PROPOSE='dj-propose-queue'
MEM='@holysic/ai/ai_dj_memory_v1'
MEMORY=('remember','recall','no-evidence','save-then-break')
ONE_READ=('single','single-sse','no-final','empty-final','no-draft','repeat')
FULL=('source','badargs','handles','reuse','parallel','partial')
BROKEN=('failed','truncated','interrupted','collision')
# Each request exercises one read, without a proposed mix or preceding failure.
LOCAL={
    'now':('Mình đang nghe gì?','dj-now-playing',{}),
    'queue':('Hàng chờ còn những bài nào?','dj-read-queue',dict(view='tracks',query='')),
    'patterns':('Cho mình biết thói quen nghe nhạc trong 7 ngày qua.','dj-listening-patterns',
        dict(order='frequent',days=7,endDaysAgo=0,week='',artist='',album='',title='')),
    'likes':('Kiểm tra nhạc đã thích của mình.','dj-find-saved-tracks',
        dict(collection='liked',playlistName='',query='',artist='',album='',minSeconds=0,maxSeconds=0,order='original')),
}
FACT='anh thích màu xanh da trời'
OLD='Tôi thích màu đỏ.'
MESSAGE='Soạn cho mình đúng 5 bài jazz của 5 nghệ sĩ khác nhau, night jazz hoặc nu jazz.'
HOST='https://holysic.test/'
PREF='@holysic/preferences_v1'
PROVIDER='@holysic/ai/custom_provider_v1'
HEADERS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}
TITLES=['Mưa trên hiên','Ngõ nhỏ','Góc trời','Màu chiều','Vườn mây']
ARTISTS=['An Nhiên','Khánh Linh','Quế','Phù Sa','Tùng']
PLAYBACK="""() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>
            /playlists_v1|queue|playback_session|listening_history|liked_tracks|ai_dj_memory/.test(k)))"""

def song(i):
    return dict(wrapperType='track',kind='song',trackId=9301+i,trackName=TITLES[i],
                artistName=ARTISTS[i],artistId=4301+i,trackTimeMillis=120000+i*7000)

def contract(payload,resp,compact):
    """Verify the advertised contract, not just an isolated local schema builder."""
    def strict(schema):
        if schema.get('type')=='object' or 'properties' in schema:
            assert schema.get('additionalProperties') is False,schema
            props=schema.get('properties',{})
            assert set(schema.get('required',[]))==set(props),schema
            for child in props.values():strict(child)
        if 'items' in schema:strict(schema['items'])
        for child in schema.get('anyOf',[]):strict(child)
    names=[]
    tools=payload.get('tools',[])
    if tools and not compact:assert payload.get('parallel_tool_calls') is False
    for entry in tools:
        assert entry['type']=='function'
        fn=entry if resp else entry['function']
        names.append(fn['name'])
        assert fn['description'].strip() and fn['parameters']['type']=='object'
        if not compact:
            assert fn['strict'] is True
            strict(fn['parameters'])
    assert len(set(names))==len(names)
    return names

def memory_call(mode):
    # Strict providers can fill unused optional strings with null. These are
    # real, complete user instructions; neither needs an additional request.
    if mode=='recall':
        return ('dj-recall-personal-notes',dict(continueTask=False,topic='personal_preference',phrase=None))
    return ('dj-suggest-memory',dict(action='save_requested',requestEvidence=None if mode=='no-evidence' else 'Hãy nhớ',
        category='personal_preference',continueTask=mode=='save-then-break',quote=FACT,subject=None,horizon=None,replaces=None))

def correlated(payload,resp,allow_reuse=False):
    """Each completed assistant batch must be answered exactly once per call ID."""
    items=payload['input'] if resp else payload['messages']
    pending={};answers={}
    for item in items:
        t=item.get('type') if resp else item.get('role')
        if t in ('tool','function_call_output'):
            key=item['call_id' if resp else 'tool_call_id']
            assert key in pending,('orphan/duplicate output',key)
            body=json.loads(item['output' if resp else 'content'])
            assert body['tool']==pending.pop(key) and ('error' in body)!=('result' in body),body
            # A gateway may reuse a wire ID in a later batch. Do not collapse
            # independent receipts or permit a collision inside an unresolved batch.
            answers['reused' if key in answers else key]=body
        elif t=='function_call' or (t=='assistant' and item.get('tool_calls')):
            if not resp:assert not pending,('missing prior tool results',pending)
            for call in ([item] if resp else item['tool_calls']):
                key=call['call_id' if resp else 'id']
                assert key not in pending and (key not in answers or allow_reuse),key
                pending[key]=(call if resp else call['function'])['name']
        else:
            assert not pending or t=='reasoning',('dangling tool call',pending,t)
    assert not pending,pending
    return answers

def tool_frames(calls,resp,terminal=True):
    """Partial arguments from two calls can arrive interleaved. No result before completion."""
    events=[]
    def emit(obj):events.append('data: '+json.dumps(obj,ensure_ascii=False)+'\n\n')
    if resp:
        emit(dict(type='response.created',response=dict(id='resp_1',status='in_progress')))
        outputs=[]
        for i,(cid,name,args) in enumerate(calls):
            item=dict(type='function_call',id='fc_'+cid,call_id=cid,name=name,arguments=json.dumps(args),status='completed')
            emit(dict(type='response.output_item.added',output_index=i,item=dict(item,arguments='',status='in_progress')))
            outputs.append(item)
        for half in (0,1):
            for i,item in enumerate(outputs):
                a=item['arguments']
                emit(dict(type='response.function_call_arguments.delta',output_index=i,item_id=item['id'],
                          delta=a[10:] if half else a[:10]))
        for i,item in enumerate(outputs):
            emit(dict(type='response.function_call_arguments.done',output_index=i,item_id=item['id'],arguments=item['arguments']))
            emit(dict(type='response.output_item.done',output_index=i,item=item))
        if terminal:emit(dict(type='response.completed',response=dict(id='resp_1',status='completed',output=outputs)))
    else:
        for half in (0,1):
            for i,(cid,name,args) in enumerate(calls):
                a=json.dumps(args)
                tc=dict(index=i,function=dict(arguments=a[10:])) if half else dict(index=i,id=cid,type='function',function=dict(name=name,arguments=a[:10]))
                emit(dict(choices=[dict(index=0,delta=dict(tool_calls=[tc]),finish_reason=None)]))
        if terminal:emit(dict(choices=[dict(index=0,delta={},finish_reason='tool_calls')]))
        events.append('data: [DONE]\n\n')
    return ''.join(events)

async def scenario(browser,root,mode,resp,out,baseline):
    assert mode in MEMORY+ONE_READ+tuple(LOCAL)+FULL+BROKEN,mode
    message={'remember':'Hãy nhớ “'+FACT+'”','recall':'Anh thích màu gì nhỉ?',
             'no-evidence':'Hãy nhớ “'+FACT+'”',
             'save-then-break':FACT+'. Hãy nhớ. Night jazz có bài nào?',
             'no-draft':'Tra danh mục: night jazz. Chỉ tra cứu thôi, không tạo danh sách.'}.get(mode,
        'night jazz có bài gì?' if mode in ONE_READ else MESSAGE)
    width=320 if resp else 390
    fmt='responses' if resp else 'chat_completions'
    tag=mode+'-'+fmt
    ctx=await browser.new_context(viewport={'width':width,'height':844},service_workers='block',reduced_motion='reduce')
    if mode in LOCAL:
        from ai_dj_queue_lookup_smoke import QUEUE,tr as queue_row
        from dj_music23_smoke import fixture
        message,_,_=LOCAL[mode]
        data=fixture(mode)
        data[SETTINGS]['remoteDataCategories'].append('playback_context')
        data[SETTINGS]['consents'][-1]['categories'].append('playback_context')
        data[QUEUE]=dict(queue=[queue_row(0,'Tối đến'),queue_row(1,'Mây tan')],index=0,positionSec=17,shuffle=False,repeat='OFF')
    else:
        data=seed();data.pop(KEY)
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,
        enabledModules={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False})
    if mode in MEMORY:
        data[SETTINGS]['memory']=dict(useLocally=True,shareWithProvider=False,inferredPreferences='review',explicitRequests='automatic')
        data[MEM]=[dict(id='nauto-old',text=OLD,autoLocalOnly=True,topic='personal_preference',usedCount=0,createdAt=1)]
    compact=mode in ('parallel','collision')
    data[PROVIDER].update(apiFormat=fmt,streamingEnabled=True,compactTools=compact)
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    bodies=[];queries=[];errors=[];outputs=[]
    def model_call(cid,name,args):
        fn=dict(name=name,arguments=json.dumps(args))
        if resp:return dict(status='completed',output=[dict(type='function_call',call_id=cid,**fn)])
        return dict(choices=[dict(finish_reason='tool_calls',message=dict(role='assistant',
            tool_calls=[dict(type='function',id=cid,function=fn)]))])
    def answer():
        text=json.dumps(dict(reply='Đã thực hiện.' if mode in MEMORY else 'Đã phản hồi.',searched=False,toolCallCount=0))
        if resp:return dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=text)])])
        return dict(choices=[dict(finish_reason='stop',message=dict(role='assistant',content=text))])
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query).get('term',[''])[0]
                if q not in ['night jazz','nu jazz']:return await r.abort()
                queries.append(q)
                if mode in ('source','failed') and q=='night jazz':
                    return await r.fulfill(status=503,headers=HEADERS,json={'error':'catalogue busy'})
                ids=range(5)
                if mode=='parallel':ids=range(2) if q=='night jazz' else range(2,5)
                if mode=='partial':ids=range(3)
                return await r.fulfill(headers=HEADERS,json=dict(resultCount=len(ids),results=[song(i) for i in ids]))
            if u.hostname!='dj.invalid':return await r.abort()
            assert u.path==('/v1/responses' if resp else '/v1/chat/completions'),u.path
            payload=r.request.post_data_json;bodies.append(payload)
            assert len(bodies)<=9
            receipts=correlated(payload,resp,mode in ('reuse','repeat'));outputs.append(receipts)
            if mode in MEMORY:
                assert OLD not in json.dumps(payload,ensure_ascii=False)
            names=[] if baseline and mode in MEMORY else contract(payload,resp,compact)
            if mode in LOCAL:
                _,name,args=LOCAL[mode]
                if len(bodies)==1:
                    assert name in names
                    return await r.fulfill(headers=HEADERS,json=model_call('first',name,args))
                return await r.fulfill(headers=HEADERS,json=answer())
            if mode in MEMORY:
                name,args=memory_call(mode)
                if len(bodies)==1:
                    assert baseline or name in names
                    return await r.fulfill(headers=HEADERS,json=model_call('first',name,args))
                if mode=='save-then-break':
                    if len(bodies)==2:return await r.fulfill(headers=HEADERS,status=502,body='bad gateway')
                    assert FACT not in json.dumps(payload,ensure_ascii=False),'resurrected a local note'
                return await r.fulfill(headers=HEADERS,json=answer())
            if len(bodies)==1:
                assert SEARCH in names
                if mode in ('parallel','truncated','collision','single-sse'):
                    calls=[('left',SEARCH,{'queries':['night jazz']}),('right',SEARCH,{'queries':['nu jazz']})]
                    if mode=='collision':calls[1]=('left',SEARCH,{'queries':['nu jazz']})
                    body=tool_frames(calls if compact else calls[:1],resp,mode!='truncated')
                    return await r.fulfill(headers=HEADERS,content_type='text/event-stream',body=body)
                result=model_call('first',SEARCH,dict(queries=[] if mode=='badargs' else ['night jazz']))
            elif mode=='repeat' and len(bodies)==2:
                result=model_call('first',SEARCH,dict(queries=['night jazz']))
            elif mode in ONE_READ:
                if mode=='no-final':return await r.fulfill(headers=HEADERS,content_type='text/event-stream',body='data: [DONE]\n\n')
                result=answer()
                if mode=='empty-final':
                    if resp:result['output'][0]['content'][0]['text']=''
                    else:result['choices'][0]['message']['content']=''
            elif mode=='interrupted':
                # A complete search, then a new tool item, but no provider terminal.
                body=tool_frames([('late',PROPOSE,dict(trackIds=['t1'],note=''))],resp,False)
                return await r.fulfill(headers=HEADERS,content_type='text/event-stream',body=body)
            elif mode in ('badargs','source') and len(bodies)==2:
                result=model_call('second',SEARCH,dict(queries=['nu jazz']))
            elif mode=='handles' and len(bodies)==2:
                result=model_call('stale',PROPOSE,dict(trackIds=['t999'],note=''))
            elif mode not in ('failed','truncated') and not any(v.get('result',{}).get('accepted') is True for v in receipts.values()) and PROPOSE in names:
                ids=[track['id'] for v in receipts.values() for track in v.get('result',{}).get('tracks',[])]
                assert ids and len(ids)==len(set(ids)),ids
                result=model_call('first' if mode=='reuse' else 'valid',PROPOSE,dict(trackIds=ids,note=''))
            else:result=answer()
            return await r.fulfill(headers=HEADERS,json=result)
        except Exception as e:
            errors.append(repr(e));return await r.fulfill(status=500,headers=HEADERS,body='fixture mismatch')
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(15000);p.on('pageerror',lambda e:errors.append(str(e)))
    tid=p.get_by_test_id
    try:
        await p.goto(HOST)
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(message)
        before=await p.evaluate(PLAYBACK)
        await p.get_by_label('Gửi',exact=True).click()
        if mode not in FULL:
            for _ in range(120):
                if bodies and not await tid('dj-stop-run').count():break
                await p.wait_for_timeout(120)
            assert bodies and not await tid('dj-stop-run').count() and not await tid('dj-mix-card').count()
            if mode=='truncated':assert not queries
        else:
            await tid('dj-mix-card').wait_for()
            await tid('dj-stop-run').wait_for(state='detached')
        await p.wait_for_timeout(340)
        after=await p.evaluate(PLAYBACK)
        assert not errors,errors
        if mode in MEMORY:
            before.pop(MEM,None)
            rows=[r['text'] for r in json.loads(after.pop(MEM))]
            print(tag,'saved:',rows.count(FACT),'provider requests:',len(bodies),flush=True)
        assert before==after,'Unexpected app write'
        phase=await tid('dj-task-phase').all_text_contents()
        label=phase[-1] if phase else ''
        traces=[(k,v.get('result',{}).get('status'),v.get('result',{}).get('accepted'),bool(v.get('error'))) for k,v in outputs[-1].items()]
        print(tag,repr(label),queries,traces,flush=True)
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=out/(tag+'.png'),animations='disabled')
        if mode in MEMORY:
            if baseline:
                assert rows==[OLD],rows
                if mode!='save-then-break':assert 'Có bước chưa xong · 1 bước' in label,label
                return
            if mode=='save-then-break':
                # Two different outcomes: a committed local note and an interrupted
                # remote continuation. Reopening must not replay or disclose the write.
                assert rows==[FACT,OLD] and len(bodies)==2 and not queries
                assert 'Đã nhớ' in await tid('dj-auto-memory-receipt').inner_text()
                assert 'Chưa nhận được câu trả lời cuối' in await p.locator('body').inner_text()
                await p.reload()
                await p.get_by_label('Nói với AI DJ',exact=True).click()
                await p.get_by_text(message,exact=True).wait_for()
                assert len(bodies)==2 and not await tid('dj-auto-memory-receipt').count()
                await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Chào Miu')
                await p.get_by_label('Gửi',exact=True).click()
                await p.get_by_text('Đã thực hiện.',exact=True).wait_for()
                remaining=await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).map(r=>r.text)',MEM)
                assert len(bodies)==3 and remaining==[FACT,OLD] and not errors,errors
                return
            if mode=='no-evidence':
                text=await p.locator('body').inner_text()
                assert rows==[OLD] and 'Miu chưa lưu ghi chú này' in text,text[-420:]
                assert 'Đã thực hiện.' not in text and 'Có bước chưa xong' not in label,label
                return
            assert len(bodies)==1 and not queries and 'Có bước chưa xong' not in label,label
            if mode=='remember':
                assert rows==[FACT,OLD]
                assert 'Đã nhớ' in await tid('dj-auto-memory-receipt').inner_text()
                await p.get_by_label('Hoàn tác lưu ghi chú',exact=True).click()
                await p.get_by_text('Đã hoàn tác lưu ghi chú.',exact=True).wait_for()
                remaining=await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).map(r=>r.text)',MEM)
                assert remaining==[OLD] and len(bodies)==1,remaining
            else:
                assert rows==[OLD] and 'Ghi chú liên quan trên máy' in await p.locator('body').inner_text()
            return
        if mode in ('truncated','collision'):
            assert not queries and not phase,(queries,phase)
            return
        assert len(phase)==1,phase
        if mode in LOCAL:
            assert label=='Hoạt động · 1 bước' and len(bodies)==2 and not queries,label
            assert outputs[-1]['first']['tool']==LOCAL[mode][1]
            result=outputs[-1]['first']['result']
            if mode=='now':assert result['title']=='Tối đến'
            if mode=='queue':assert [t['title'] for t in result['tracks']]==['Mây tan']
            if mode in ('likes','patterns'):assert result['status']=='ok'
            assert 'Đã phản hồi.' in await p.locator('body').inner_text()
            return
        if mode in ('single','single-sse','repeat','no-draft'):
            if baseline and mode in ('repeat','no-draft'):return
            assert queries==['night jazz'] and label=='Xem 5 bài · 1 bước',label
            assert len(bodies)==(3 if mode=='repeat' else 2)
            if mode=='repeat':
                assert not bodies[-1].get('tools')
                assert outputs[-1]['first']==outputs[-1]['reused']
            assert len(outputs[1])==1 and len(next(iter(outputs[1].values()))['result']['tracks'])==5
            assert 'Đã phản hồi.' in await p.locator('body').inner_text()
            return
        if mode in ('interrupted','empty-final','no-final'):
            assert len(bodies)==2 and queries==['night jazz'],queries
            assert 'Lời đáp bị ngắt · Xem 5 bài' in label,label
            return
        if mode=='failed':
            assert not await tid('dj-mix-card').count() and 'Đã xác minh 5/5' not in await p.locator('body').inner_text()
            if not baseline:assert 'Nguồn chưa sẵn sàng' in label or 'Không thực hiện được' in label,label
            return
        if mode=='parallel':
            assert [q for q in sorted(queries)]==['night jazz','nu jazz']
            assert set(outputs[1])=={'left','right'}
            assert [len(outputs[1][k]['result']['tracks']) for k in ('left','right')]==[2,3]
        if mode=='source':assert outputs[1]['first']['result']['status']=='unavailable'
        if mode=='handles':assert not outputs[2]['stale'].get('result',{}).get('accepted')
        if mode=='badargs':assert outputs[1]['first'].get('error') and queries==['nu jazz']
        if mode=='reuse':
            assert len(outputs[-1])==2 and len(bodies)==3
            assert [v['tool'] for v in outputs[-1].values()]==[SEARCH,PROPOSE]
        receipt=list(outputs[-1].values())[-1]['result']
        assert receipt['accepted'] is True,outputs[-1]
        want=3 if mode=='partial' else 5
        assert receipt['trackCount']==want
        await p.get_by_text(f'Đã xác minh {want}/5 bài',exact=False).wait_for()
        if mode=='partial':assert 'Bản mix còn thiếu bài' in label,label
        elif not baseline:
            assert label.startswith(('Xem 5 bài','Xem các lượt tìm','Sẵn sàng để xem')),label
            assert 'Có bước chưa xong' not in label,label
        await tid('dj-tool-receipt').click()
        detail=await tid('dj-tool-receipt').locator('..').inner_text()
        print('detail:',detail[:380].replace('\n',' | '),flush=True)
        assert f'Đã chuẩn bị {want} bài' in detail,detail
        if mode=='source':assert 'Nguồn chưa sẵn sàng' in detail,detail
        if mode=='handles':assert 'Chưa tạo được đề xuất' in detail,detail
        if mode=='badargs':assert 'Chưa thực hiện' in detail,detail
        if mode=='parallel':assert '2 kết quả' in detail and '3 kết quả' in detail,detail
        if out:await p.screenshot(path=out/(tag+'-detail.png'),animations='disabled')
        if mode=='source':
            # Restoring an old chat must not restart the turn or re-fetch the music.
            count=(len(bodies),len(queries))
            await p.reload()
            await p.get_by_label('Nói với AI DJ',exact=True).click()
            await p.get_by_text(MESSAGE,exact=True).wait_for()
            await p.wait_for_timeout(350)
            assert count==(len(bodies),len(queries)) and not errors,errors
            if not baseline:assert 'Có bước chưa xong' not in await p.locator('body').inner_text()
    except BaseException:
        print('FAIL',tag,len(bodies),queries,errors,(await p.locator('body').inner_text())[-730:])
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=out/(tag+'-failed.png'),animations='disabled')
        raise
    finally:await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            count=0
            for mode in a.modes.split(','):
                for fmt in a.formats.split(','):
                    assert fmt in ('chat','responses'),fmt
                    await scenario(browser,a.root.resolve(),mode,fmt=='responses',a.out,a.observe_baseline)
                    count+=1
            print('OBSERVED' if a.observe_baseline else 'PASS',count,'Chromium scenarios')
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    ap.add_argument('--modes',default=','.join(MEMORY+ONE_READ+tuple(LOCAL)+FULL+BROKEN))
    ap.add_argument('--formats',default='chat,responses')
    ap.add_argument('--observe-baseline',action='store_true',help='Collect R28 comparison with known sticky headline')
    asyncio.run(main(ap.parse_args()))
