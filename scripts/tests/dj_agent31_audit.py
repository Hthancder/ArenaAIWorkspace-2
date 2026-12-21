"""R31 exported app · no provider, credentials or user data. Route all traffic to local fixtures.
python -B scripts/tests/dj_agent31_audit.py EXPO_WEB_EXPORT --chromium BINARY --out PROOF
Use --before for observational runs against the exact R30a export.
"""
import argparse, asyncio, datetime, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS
from ai_dj_queue_lookup_smoke import QUEUE, tr
from dj_agent29_smoke import (HEADERS, HOST, MEM, PREF, PROVIDER, SEARCH, PROPOSE,
                              TITLES, contract, correlated, song, tool_frames)
from dj_schedule27_smoke import JOBS, NOW, LIBRARY

NOTE='dj-suggest-memory'
SCHEDULE='dj-propose-schedule'
EDIT='dj-propose-schedule-edit'
FACT='anh thích màu xanh da trời'
NEW='anh thích màu tím nhạt'
PRIVATE='Món riêng của người nghe'
HINT='Không có xác nhận lưu ghi chú cho lượt này'
CANNED=('Đây là lời nhắn riêng','Đây là đề xuất chạy trên máy','DJ đã chuẩn bị đề xuất sửa lịch')
DRAFT='Mình để bản nhắc ở đây, anh xem giờ nhé.'
CHANGE='Chỉnh lịch này thành 2 lần nữa, mỗi lần cách nhau 45 phút.'
FALSE='Miu đã tạo lịch và bật thông báo cho anh.'
CLAIM='Đã lưu ghi chú của anh.'
DAILY='Mỗi sáng lúc 07:30, nhắc anh luyện đàn, đúng 3 lần.'
ONCE='Sau 30 phút, nhắc anh luyện đàn một lần thôi.'
SPACED='Cứ 30 phút nhắc anh luyện đàn, đúng 3 lần.'
ADD='Đặt lịch sau 30 phút nhắc anh luyện đàn một lần.'
MEMORY=('claim','fact','full','minimal','echo','missing','wrong','review','denied','off','storage','correction','prose-repeat','mixed','mixed-omit','isolated','short','info','mixed-dead')
SCHEDULES=('daily','once','shortcut','interval','repair','bad-delay','skip-reply','natural','false-claim','edit','wrong-delay','wrong-repeat','wrong-limit')
CROSS=('read-search','bad-source','library','read-plan','withdrawn','other-tab','filtered','refilter','invalid-filter','follow','stale-id')
MODES=MEMORY+SCHEDULES+CROSS

def consent(data,name):
    data[SETTINGS]['remoteDataCategories'].append(name)
    data[SETTINGS]['consents'][-1]['categories'].append(name)

def fixture(mode,resp):
    data=seed()
    data.pop(KEY)
    data[MEM]=[dict(id='nauto-private',text=PRIVATE,topic='personal_preference',autoLocalOnly=True,usedCount=0,createdAt=1)]
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,
                    resumeQueue=True,trackBanner=False,autoPlaySimilar=False,
                    enabledModules=dict(itunes=True,jiosaavn=False,monochrome=False,innertube=False,zing=False))
    data[PROVIDER].update(apiFormat='responses' if resp else 'chat_completions',
                          streamingEnabled=True,compactTools=mode in ('minimal','repair'))
    data[SETTINGS]['memory']=dict(useLocally=mode!='off',shareWithProvider=False,
        inferredPreferences='off' if mode=='off' else 'review',
        explicitRequests='off' if mode=='off' else 'review' if mode=='review' else 'automatic')
    for c in data[SETTINGS]['consents']:c['grantedAt']=int(NOW.timestamp()*1000)-10000
    if mode=='correction':
        consent(data,'requested_memory')
        data[SETTINGS]['memory']['requestedSince']=int(NOW.timestamp()*1000)-10000
    if mode in CROSS:
        consent(data,'playback_context')
        data[QUEUE]=dict(queue=[dict(tr(i,t),_playerRow=dict(key='slot-'+str(i))) for i,t in enumerate(('Vạt nắng','Bài của gió','Sông trăng','Trên đồi'))],
                         index=0,positionSec=8,shuffle=False,repeat='OFF')
        if mode in ('library','withdrawn','other-tab'):
            consent(data,'library')
            data['@holysic/liked_tracks_v1']=[tr(11,'Đường về','Nhà','Minh'),tr(12,'Chiều nay','Nhớ','Minh')]
    return data

def question(mode):
    return {'fact':'Ghi chú: '+FACT,'denied':'Đừng lưu ghi chú: '+FACT,
        'daily':DAILY,'wrong-limit':SPACED,'interval':SPACED,'edit':SPACED,'shortcut':ADD,'mixed':FACT+'. Hãy nhớ. Night jazz có bài nào?',
        'mixed-omit':FACT+'. Hãy nhớ. Night jazz có bài nào?',
        'mixed-dead':FACT+'. Hãy nhớ. Night jazz có bài nào?',
        'info':'Ghi chú ở đây dùng để làm gì?',
        'refilter':'Trong night jazz, lấy đúng 2 bài của An Nhiên thuộc album Buổi sớm, mỗi bài từ 125 đến 145 giây, dài trước. Kiểm tra rồi đề xuất.',
        'filtered':'Trong night jazz, lấy đúng 2 bài của An Nhiên thuộc album Buổi sớm, mỗi bài từ 125 đến 145 giây, dài trước. Kiểm tra rồi đề xuất.',
        'invalid-filter':'Tra night jazz từ 125 đến 145 giây. Chỉ xem kết quả.',
        'follow':'Tìm night jazz, soạn đúng 3 bài nghe thử.',
        'stale-id':'Tìm night jazz, chọn 2 bài nghe thử.',
        'other-tab':'Từ bài đã thích và night jazz, soạn đúng 3 bài nghe thử.',
        'withdrawn':'Từ bài đã thích và night jazz, soạn đúng 3 bài nghe thử.','read-plan':'Trong hàng chờ, đưa bài thứ 3 rồi bài thứ 1 lên phát tiếp.',
        'read-search':'Xem hàng chờ và tra giúp anh bài night jazz, chỉ hiển thị kết quả thôi.',
        'bad-source':'Xem hàng chờ trước, rồi tìm night jazz hoặc nu jazz. Chỉ tra cứu thôi.',
        'library':'Từ bài đã thích và night jazz, soạn đúng 3 bài nghe thử.'}.get(
            mode,ONCE if mode in SCHEDULES else 'Nhớ ghi chú: '+FACT)

def schedule_args(message,mode):
    daily=mode=='daily'; minutes=mode in ('interval','edit')
    op=dict(kind='note',evidence=message,query='',count=0,days=0,order='',exclude='',versus='',
            timing='daily' if daily else 'interval' if minutes else 'once',
            time='07:30' if daily else '',interval=30 if minutes else 0,date='',limit=3 if daily or minutes else 1)
    if not daily and not minutes:op.update(delayMinutes=30)
    if mode=='natural':op['reply']=DRAFT
    if mode=='false-claim':op['reply']=FALSE
    return op

def memory_args(mode,message):
    fact=NEW if NEW in message else FACT
    directive=message.split(':')[0]
    op=dict(action='save_requested',quote=fact,requestEvidence=directive,
            category='personal_preference',subject=None,horizon=None,replaces=None,continueTask=False)
    if mode.startswith('mixed'):
        op.update(continueTask=True,requestEvidence='Hãy nhớ')
        if mode in ('mixed-omit','mixed-dead'):op.pop('continueTask')
    if mode=='echo':op['requestEvidence']=message
    if mode=='minimal':op=dict(action='save_requested',quote=fact,requestEvidence=directive)
    if mode=='missing':op['requestEvidence']=None
    if mode=='wrong':op['quote']='anh thích màu cam'
    if mode=='correction' and fact==NEW:op['replaces']=FACT
    return op

async def run(browser,root,out,mode,resp,before):
    assert mode in MODES,mode
    suffix='responses' if resp else 'chat'
    tag=mode+'-'+suffix
    data=fixture(mode,resp)
    ctx=await browser.new_context(viewport=dict(width=320 if resp else 390,height=844),
                                  timezone_id='Asia/Ho_Chi_Minh',service_workers='block',reduced_motion='reduce')
    await ctx.add_init_script("""if(!localStorage.getItem('dj31-seeded')){
      localStorage.setItem('dj31-seeded','1');
      for(const [k,v] of Object.entries("""+json.dumps(data)+"""))localStorage.setItem(k,JSON.stringify(v));}
      Object.defineProperties(document,{hidden:{get:()=>false},visibilityState:{get:()=>'visible'}});""")
    p=await ctx.new_page()
    p.set_default_timeout(13000)
    await p.clock.install(time=NOW)
    errors=[]; wire=[]; queries=[]; snapshots=[]; offered=[]; calls=[]
    message=question(mode)
    tid=p.get_by_test_id
    label=lambda text:p.get_by_label(text,exact=True)
    composer=label('Tin nhắn cho DJ')
    door=tid('dj-schedule-create-door')
    saved=tid('dj-auto-memory-receipt')
    p.on('pageerror',lambda e:errors.append(e.stack or str(e)))

    async def snap(name):
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=out/(tag+'-'+name+'.png'),animations='disabled')
    async def get(key,default=None):
        return await p.evaluate('([k,d])=>JSON.parse(localStorage.getItem(k))??d',[key,default])
    async def text():
        return await p.locator('body').inner_text()
    async def call(r,name,args,cid=None,sse=False,complete=True):
        cid=cid or 'tool'+str(len(wire))
        calls.append(name)
        if sse:
            return await r.fulfill(headers=HEADERS,content_type='text/event-stream',
                body=tool_frames([(cid,name,args)],resp,complete))
        fn=dict(name=name,arguments=json.dumps(args,ensure_ascii=False))
        body=dict(status='completed',output=[dict(type='function_call',call_id=cid,**fn)]) if resp else dict(
            choices=[dict(finish_reason='tool_calls',message=dict(role='assistant',
                tool_calls=[dict(type='function',id=cid,function=fn)]))])
        await r.fulfill(headers=HEADERS,json=body)
    async def reply(r,value):
        payload=json.dumps(dict(reply=value,searched=False,toolCallCount=0),ensure_ascii=False)
        body=dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=payload)])]) if resp else dict(
            choices=[dict(finish_reason='stop',message=dict(role='assistant',content=payload))])
        await r.fulfill(headers=HEADERS,json=body)
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                if u.path=='/peer':return await r.fulfill(content_type='text/html',body='Same-origin test window')
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query).get('term',[''])[0]
                if q not in ('night jazz','nu jazz'):
                    assert not any(v in q for v in (FACT,PRIVATE,'luyện đàn'))
                    return await r.abort()
                assert mode in CROSS or mode.startswith('mixed'),q
                queries.append(q)
                if mode=='bad-source' and q=='night jazz':return await r.fulfill(status=503,headers=HEADERS,body='offline')
                hits=[song(i) for i in range(5)]
                if mode in ('filtered','refilter'):
                    for i,row in enumerate(hits):
                        row.update(artistName='An Nhiên' if i!=2 else 'Mây',artistId=4301 if i!=2 else 4303,
                                   collectionName='Buổi sớm' if i!=4 else 'Buổi tối')
                if mode in ('withdrawn','other-tab'):
                    writer=peer if mode=='other-tab' else p
                    await writer.evaluate("localStorage.setItem('@holysic/liked_tracks_v1','[]')")
                    if mode=='other-tab':await p.wait_for_timeout(180)
                return await r.fulfill(headers=HEADERS,json=dict(resultCount=5,results=hits))
            if u.hostname!='dj.invalid':
                if r.request.method=='POST':errors.append('unexpected destination')
                return await r.abort()
            assert u.path==('/v1/responses' if resp else '/v1/chat/completions')
            body=r.request.post_data_json
            wire.append(body)
            payload=json.dumps(body,ensure_ascii=False)
            assert not any(term in payload for term in (PRIVATE,'nauto-private','approved-list','private-queue-id-','slot-'))
            names=contract(body,resp,mode in ('minimal','repair'))
            offered.append(names)
            trace=correlated(body,resp)
            snapshots.append(trace)
            if not before:
                for entry in trace.values():
                    if 'error' not in entry:continue
                    # Advice can point to declared fields, never echo the caller's
                    # values or manufacture an operation, authority or storage receipt.
                    recovery=entry.get('recovery')
                    assert recovery and set(recovery)=={'code','fields','action'},entry
                    assert recovery['action'] in ('correct','alternate','explain')
                    assert len(recovery['fields'])<=6 and all(isinstance(k,str) and k.isidentifier() for k in recovery['fields'])
                    assert all(s not in json.dumps(entry,ensure_ascii=False) for s in (FACT,PRIVATE,'luyện đàn','t888888','anh thích màu cam'))
            n=len(wire)
            assert n<=7,n
            if mode in MEMORY:
                if mode=='info':return await reply(r,'Anh có thể ghi lại sở thích để lần sau mình trò chuyện tiếp.')
                if mode=='short' and n==1:return await reply(r,'Đã nhớ rồi anh nhé.')
                if mode=='prose-repeat' or mode in ('claim','off','denied') and n==1:return await reply(r,CLAIM)
                if mode.startswith('mixed') and n>1:
                    if mode in ('mixed-omit','mixed-dead') and n==2 and NOTE in names and any('error' in t for t in trace.values()):
                        return await call(r,NOTE,memory_args('mixed' if mode=='mixed-omit' else mode,message),'fixed')
                    if 'search' not in trace and SEARCH in names:return await call(r,SEARCH,dict(queries=['night jazz']),'search',True)
                    return await reply(r,'Mình tìm được năm bản jazz.')
                if mode=='isolated' and n>1:
                    assert FACT not in payload
                    return await reply(r,'Chào anh.')
                if n==1 or mode=='correction' and NEW in message and n==2:
                    return await call(r,NOTE,memory_args(mode,message),sse=mode in ('full','fact','minimal'))
                if n==2 and mode in ('claim','short','echo','missing','minimal'):
                    return await call(r,NOTE,memory_args('full',message),sse=True)
                return await reply(r,CLAIM)
            if mode in SCHEDULES:
                if mode=='edit' and n==2:
                    assert EDIT in names and CHANGE in payload and SPACED not in payload
                    return await call(r,EDIT,dict(evidence=CHANGE,remainingRuns=2,intervalMinutes=45))
                args=schedule_args(message,mode)
                if n==1:
                    if mode=='skip-reply':args=dict(evidence=message,kind='note',timing='once',delayMinutes=30)
                    if mode=='repair':args.update(delayMinutes=-1)
                    if mode=='bad-delay':args.update(delayMinutes=180,interval=30)
                    if mode=='wrong-delay':args.update(delayMinutes=180)
                    if mode in ('wrong-repeat','wrong-limit'):
                        args=schedule_args(message,'interval')
                        if mode=='wrong-limit':args.update(limit=8)
                    return await call(r,SCHEDULE,args,sse=mode in ('once','natural'))
                if mode=='repair' and n==2 and SCHEDULE in names:
                    return await call(r,SCHEDULE,args,sse=True)
                return await reply(r,'Mình chưa có lịch.')
            if mode in ('read-search','read-plan','bad-source'):
                if n==1:return await call(r,'dj-read-queue',dict(view='tracks',query=''),'queue',True)
                if mode=='read-plan' and n==2:return await call(r,'dj-plan-next',dict(positions=[3,1]),'next',True)
                if n==2:return await call(r,SEARCH,dict(queries=['night jazz']),'search',True)
                if n==3 and mode=='bad-source':return await call(r,SEARCH,dict(queries=['nu jazz']),'retry')
                return await reply(r,'Mình tìm được năm bản jazz.')
            if mode in ('filtered','refilter','invalid-filter'):
                if mode=='refilter' and n==1:return await call(r,SEARCH,dict(queries=['night jazz']),'all')
                rank=n-(1 if mode=='refilter' else 0)
                if rank==1:
                    args=dict(queries=['night jazz'],minSeconds=125,maxSeconds=145,order='longest')
                    if mode!='invalid-filter':args.update(artist='An Nhiên',album='Buổi sớm')
                    else:args.update(minSeconds=400)
                    return await call(r,SEARCH,args,'music',True)
                if mode=='invalid-filter':
                    if n==2 and SEARCH in names:
                        return await call(r,SEARCH,dict(queries=['night jazz'],minSeconds=125,maxSeconds=145),'fixed',True)
                    return await reply(r,'Đây là các bản phù hợp.')
                tracks=trace['music'].get('result',{}).get('tracks',[])
                if not tracks:return await reply(r,'Chưa có bài.')
                ids=[t['id'] for t in tracks]
                if rank==2:return await call(r,'dj-inspect-selection',dict(trackIds=ids),'check')
                if rank==3:return await call(r,PROPOSE,dict(trackIds=ids,note=''),'proposal',True)
                return await reply(r,'Anh nghe thử hai bản này nhé.')
            if mode in ('follow','stale-id'):
                if n==1:return await call(r,SEARCH,dict(queries=['night jazz']),'music')
                if n==2:
                    ids=[t['id'] for t in trace['music']['result']['tracks'][:3]]
                    if mode=='stale-id':ids=['t888888','t999999']
                    return await call(r,PROPOSE,dict(trackIds=ids,note=''),'proposal',True)
                if mode=='follow' and message.startswith('Lấy'):
                    if 'prev' not in trace:
                        return await call(r,'dj-last-proposal',dict(view='positions',positions=[3,1]),'prev')
                    if 'second' not in trace:
                        ids=[t['id'] for t in trace['prev']['result']['tracks']]
                        return await call(r,PROPOSE,dict(trackIds=ids,note=''),'second')
                return await reply(r,'Anh nghe thử nhé.')
            if mode in ('library','withdrawn','other-tab'):
                if n==1:return await call(r,'dj-find-saved-tracks',dict(collection='liked',playlistName='',query='',artist='',album='',minSeconds=0,maxSeconds=0,order='original'),'liked')
                if n==2:return await call(r,SEARCH,dict(queries=['night jazz']),'search',True)
                if n==3:
                    tracks=trace['liked']['result']['tracks'][:1]+trace['search']['result']['tracks'][:2]
                    return await call(r,PROPOSE,dict(trackIds=[t['id'] for t in tracks],note=''),'preview',True)
                return await reply(r,'Mời anh nghe thử.')
        except Exception as exc:
            errors.append(repr(exc))
            await r.fulfill(status=500,headers=HEADERS,body='Fixture mismatch')
    async def ui_send():
        await composer.fill(message)
        await p.wait_for_timeout(110)
        if not await composer.input_value():await composer.fill(message)
        if not await label('Gửi').count():
            print(tag,'NOT-SEND',await p.locator('[role=button]').evaluate_all('xs=>xs.map(x=>x.ariaLabel).filter(Boolean).slice(-7)'),flush=True)
            if before:return
        prior=len(wire)
        await label('Gửi').click()
        for _ in range(95):
            if len(wire)>prior and not await tid('dj-stop-run').count():break
            await p.wait_for_timeout(110)
        await p.wait_for_timeout(300)
        assert len(wire)>prior and not await tid('dj-stop-run').count(),errors
    async def verify_memory(notes,body,phases):
        nonlocal message
        assert HINT not in body and CLAIM not in body,body[-400:]
        assert not await door.count()
        if mode in ('wrong','off','denied','storage','review','prose-repeat','info','mixed-dead'):
            assert not notes and not await saved.count()
            assert not any(t in body for t in ('Đã nhớ','AI đã hiểu thêm về bạn'))
            if mode=='info':assert len(wire)==1 and 'sở thích để lần sau' in body and not calls
            if mode=='mixed-dead':
                assert calls.count(NOTE)==2 and len(wire)==4 and queries==['night jazz']
                assert NOTE not in offered[2] and SEARCH in offered[2] and 'Mình tìm được năm bản jazz.' in body
            if mode=='off':assert NOTE not in offered[0]
            if mode in ('off','denied','storage'):assert len(wire)==1
            if mode=='storage':assert await p.evaluate('window.failedSaves>0')
            if mode=='review':
                await p.get_by_text('Lưu ghi chú',exact=True).last.click()
                await p.wait_for_function('([k,q])=>JSON.parse(localStorage.getItem(k)).some(n=>n.text===q)',arg=[MEM,FACT])
                assert len(wire)==1 and len(await get(MEM))==2
                await snap('reviewed')
            if mode=='prose-repeat':
                assert len(wire)==2 and offered[1]==[NOTE],offered
            return
        assert notes==[FACT] and await saved.count()==1,(notes,len(wire))
        assert 'Đã nhớ' in await saved.inner_text()
        if mode in ('claim','short'):
            assert len(wire)==2 and offered[1]==[NOTE] and calls==[NOTE]
        if mode in ('full','fact','echo','correction','isolated'):assert len(wire)==1
        if mode in ('missing','minimal'):assert len(wire)<=2 and set(calls)=={NOTE}
        if mode.startswith('mixed'):
            assert queries==['night jazz'] and calls[-1]==SEARCH and 'Mình tìm được năm bản jazz.' in body
            assert not any('Chưa lưu ghi chú' in t for t in phases)
        if mode in ('correction','isolated'):
            rows=await get(MEM)
            assert rows[0]['text']==FACT and rows[0]['autoLocalOnly']
            assert bool(rows[0].get('requestedFor'))==(mode=='correction')
            await p.reload()
            await label('Nói với AI DJ').click()
            await label('Cuộc trò chuyện mới').click()
            message='Sửa ghi nhớ thành: '+NEW if mode=='correction' else 'Chào Miu.'
            await ui_send()
            assert len(wire)==2
            if mode=='correction':
                assert FACT in json.dumps(wire[1],ensure_ascii=False)
                current=await get(MEM)
                assert [x['text'] for x in current]==[NEW,PRIVATE],current
                await snap('corrected')
                await label('Hoàn tác lưu ghi chú').click()
                await p.wait_for_function('([k,q])=>JSON.parse(localStorage.getItem(k))[0].text===q',arg=[MEM,FACT])
                assert [x['text'] for x in await get(MEM)]==[FACT,PRIVATE]
                await snap('restored')
            else:
                assert FACT not in json.dumps(wire[1],ensure_ascii=False)
                assert [v['text'] for v in await get(MEM)]==[FACT,PRIVATE]
            return
        if mode=='full':
            await label('Hoàn tác lưu ghi chú').click()
            await p.get_by_text('Đã hoàn tác lưu ghi chú.',exact=True).wait_for()
            assert [n['text'] for n in await get(MEM)]==[PRIVATE] and len(wire)==1

    async def verify_schedule(body):
        assert not any(s in body for s in CANNED+(FALSE,)),body[-300:]
        assert not await tid('dj-mix-card').count() and not await saved.count()
        if mode in ('bad-delay','wrong-delay','wrong-repeat','wrong-limit'):
            assert not await door.count() and len(wire)<=2
            return
        assert len(wire)==(2 if mode=='repair' else 1),len(wire)
        if mode=='repair':
            assert SCHEDULE in offered[1] and 'error' in snapshots[1]['tool1']
        if mode=='natural':assert DRAFT in body,body[-300:]
        assert await door.count()==1
        await door.click()
        panel=tid('dj-schedules')
        btn=lambda v:panel.get_by_role('button',name=v,exact=True)
        preview=tid('dj-schedule-preview')
        save=btn('Lưu lịch')
        await expect(preview).to_be_visible()
        instruction=await tid('dj-job-request').input_value()
        assert 'luyện đàn' in instruction,instruction
        recurring=mode in ('interval','edit','daily')
        if recurring:await expect(tid('dj-run-count')).to_have_value('3')
        else:await expect(tid('dj-once-delay')).to_have_value('30')
        await expect(save).to_be_enabled()
        await save.scroll_into_view_if_needed()
        await snap('preview')
        assert not await get(JOBS,[])
        await save.click()
        await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)||"[]").length===1',arg=JOBS)
        row,=await get(JOBS)
        assert row['runs']==0 and row['job']['kind']=='note'
        assert not row.get('source') and not row.get('reminderLanguage') and not row.get('readyAlertLanguage')
        assert row['limit']==(3 if recurring else 1)
        assert row['timing']==('daily' if mode=='daily' else 'interval' if recurring else 'once')
        if mode=='daily':assert row['time']=='07:30'
        else:assert row['nextAt']==row['anchor']+30*60000,row
        assert not await saved.count()
        await snap('scheduled')
        if mode=='edit':
            await btn('Quản lý').first.click()
            await btn('Sửa cùng DJ').click()
            await label('Thay đổi bạn muốn').fill(CHANGE)
            await tid('dj-schedule-ask').click()
            await tid('dj-schedule-change-diff').wait_for()
            assert await get(JOBS)==[row]
            await snap('diff')
            await tid('dj-schedule-edit-apply').click()
            await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k))[0].limit===2',arg=JOBS)
            revised,=await get(JOBS)
            assert all(revised[k]==row[k] for k in ('id','runs','anchor','job','paused'))
            assert revised['interval']==45 and revised['nextAt']==row['anchor']+45*60000
            row=revised
        calls_after=len(wire)
        await p.reload()
        await label('Nói với AI DJ').wait_for()
        assert await get(JOBS)==[row]
        assert len(wire)==calls_after
        # This note is an app-open local prompt, not an OS notification or another LLM request.
        if mode in ('once','interval','edit'):
            for i in range(row['limit']):
                current,=await get(JOBS)
                await p.clock.fast_forward(await p.evaluate('at=>at-Date.now()+65000',current['nextAt']))
                await p.wait_for_function('([k,n])=>JSON.parse(localStorage.getItem(k))[0].runs===n',arg=[JOBS,i+1])
                event,=await get(JOBS)
                assert len(event['history'])==i+1 and event['history'][-1]['state']=='ready'
            await p.clock.fast_forward(7200000)
            done,=await get(JOBS)
            assert done['runs']==row['limit'] and done['nextAt'] is None
            assert len(wire)==calls_after
            print(tag,'verified executions',done['runs'],'no background POST',flush=True)
    async def verify_cross(notes,body,phases):
        nonlocal message
        assert not notes and not await door.count()
        card=tid('dj-mix-card')
        if mode in ('withdrawn','other-tab'):
            assert await get('@holysic/liked_tracks_v1')==[]
            # Home may be mounted behind the modal. Only DJ transcript, receipts
            # and subsequent provider requests are in scope after source withdrawal.
            assert not await card.count() and len(wire)==2
            assert 'Đường về' not in await tid('dj-transcript').inner_text()
            assert 'Thư viện đã đổi' in body
            return
        if mode=='stale-id':
            assert not await card.count() and 't888888' not in body and 't999999' not in body
            return
        assert not any(x in body for x in ('Có bước chưa xong','Không thực hiện được','Phản hồi bị ngắt'))
        if mode in ('read-search','bad-source'):
            assert snapshots[1]['queue']['result']['tracks'][0]['title']=='Bài của gió'
            assert len(wire)==(4 if mode=='bad-source' else 3)
            assert queries==(['night jazz','nu jazz'] if mode=='bad-source' else ['night jazz'])
            assert not await card.count() and 'Mình tìm được năm bản jazz.' in body
            await tid('dj-tool-receipt').click()
            await snap('detail')
        if mode=='read-plan':assert len(wire)==2 and await tid('dj-next-apply').count()==1
        if mode=='library':
            assert len(wire)==4
            assert [t['title'] for t in snapshots[1]['liked']['result']['tracks']]==['Đường về','Chiều nay']
            assert snapshots[-1]['preview']['result']['accepted']
            assert 'Đường về' in await card.inner_text()
        if mode in ('filtered','refilter'):
            assert queries==['night jazz'] and len(wire)==(5 if mode=='refilter' else 4)
            if mode=='refilter':assert len(snapshots[1]['all']['result']['tracks'])==5
            found=snapshots[-3]['music']['result']['tracks']
            assert [r['title'] for r in found]==[TITLES[3],TITLES[1]],found
            assert snapshots[-2]['check']['result']['status']=='checked'
            assert snapshots[-1]['proposal']['result']['accepted']
            value=await card.inner_text()
            assert value.index(TITLES[3])<value.index(TITLES[1])
        if mode=='invalid-filter':
            assert queries==['night jazz'] and 'error' in snapshots[1]['music']
            assert [t['seconds'] for t in snapshots[-1]['fixed']['result']['tracks']]==[127,134,141]
        if mode=='follow':
            await card.wait_for()
            message='Lấy bài thứ 3 rồi bài thứ 1 trong bản vừa rồi, cho anh nghe thử hai bài theo thứ tự đó.'
            await ui_send()
            assert queries==['night jazz'] and len(wire)==6
            assert calls[-2:]==['dj-last-proposal',PROPOSE]
            assert await card.count()==2
            value=await card.last.inner_text()
            assert value.index(TITLES[2])<value.index(TITLES[0])
            await snap('follow-up')
    try:
        await ctx.route('**/*',route)
        await p.goto(HOST)
        await p.get_by_text('Bỏ qua',exact=True).click()
        await label('Nói với AI DJ').click()
        if mode=='other-tab':
            peer=await ctx.new_page()
            await peer.goto(HOST+'peer')
            await p.bring_to_front()
        if mode=='storage':
            await p.evaluate("""k=>{const put=Storage.prototype.setItem;window.failedSaves=0;
                Storage.prototype.setItem=function(key,v){if(k===key){window.failedSaves++;
                throw new DOMException('test storage full','QuotaExceededError')}return put.call(this,key,v)}}""",MEM)
        original={k:await get(k) for k in (QUEUE,LIBRARY)}
        await ui_send()
        await snap('answer')
        body=await text()
        rows=await get(MEM,[])
        notes=[n['text'] for n in rows if n['text']!=PRIVATE]
        phases=await tid('dj-task-phase').all_text_contents()
        print(tag,len(wire),'POST',calls,'notes',notes,'schedule',await door.count(),'catalogue',queries,
              'phase',phases,'visible',repr(body.split('Nói với DJ')[-1][-215:]),'err',errors,flush=True)
        assert not errors and original=={k:await get(k) for k in original} and not await get(JOBS,[]),errors
        if before:
            if mode in ('filtered','invalid-filter','mixed-omit','withdrawn','other-tab','stale-id'):
                print(tag,'trace',str(snapshots[-1:])[-650:],flush=True)
            return
        if mode in MEMORY:
            await verify_memory(notes,body,phases)
        elif mode in SCHEDULES:
            await verify_schedule(body)
        else:
            await verify_cross(notes,body,phases)
        assert not errors and original=={k:await get(k) for k in original},errors
    except Exception:
        print('FAIL',tag,errors,'tools',offered,'last trace',str(snapshots[-1:])[-510:],flush=True)
        try:await snap('failed')
        except Exception:pass
        raise
    finally:
        await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        count=0
        try:
            for mode in a.modes.split(','):
                for api in a.formats.split(','):
                    assert api in ('chat','responses')
                    await run(b,a.root.resolve(),a.out,mode,api=='responses',a.before)
                    count+=1
            print('OBSERVED' if a.before else 'PASS',count,'R31 browser cases')
        finally:await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--out',type=Path)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--modes',default=','.join(MODES))
    ap.add_argument('--formats',default='chat,responses')
    asyncio.run(main(ap.parse_args()))
