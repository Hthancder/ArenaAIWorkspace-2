"""Actual web Chat → CC/Responses mocks → reviewed queue & player actions.
No external requests. Supply Expo web output directory and --chromium PATH.
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from dj_agent30_audit import fixture, tr, READ, PLAN, HOST, KEY, QUEUE, PREF, SETTINGS, HEADERS, correlated, contract, tool_frames

TITLE = 'Bên hiên vắng'
EDITION = 'Live 2024'
ASK = 'Trong hàng chờ, tìm Bên hiên vắng rồi đưa bản Live 2024 lên phát tiếp.'
CUE = 'dj-plan-player'
MODES = ['page','lean','edition','stale','cancel','deny','offline','malformed','scope','tail','lyric','missing']

async def run(browser, args, mode, resp):
    root=args.root.resolve()
    ctx=await browser.new_context(viewport=dict(width=320 if resp else 390,height=812),service_workers='block',reduced_motion='reduce')
    data=fixture('rank',resp,False)
    rows=[dict(tr(i,name,album),_playerRow=dict(key='slot-'+str(i))) for i,(name,album) in enumerate([
        ('Đã qua',''), ('Gió trên đồi',''), ('Không liên quan',''), (TITLE,'Studio'),
        ('Một',''), (TITLE,'Acoustic'), ('Hai',''), (TITLE,'Remaster'), ('Ba',''),
        (TITLE,'Private blocked'), (TITLE,EDITION), ('Bốn',''), (TITLE,'Demo'), ('Ngoài phạm vi',''),
        (TITLE,'Phòng thu 2019' if mode=='lean' else 'Ngoài phạm vi'), ('Ngoài phạm vi','')])]
    rows[9]['artist']='Bị ẩn'
    data[QUEUE]['queue']=rows
    data[PREF]['blacklist']=dict(artists=['Bị ẩn'],tracks=[])
    cue=mode in ('tail','lyric','missing')
    request=ASK
    if cue:
        data[SETTINGS]['remoteDataCategories'].append('playback_status')
        data[SETTINGS]['consents'][-1]['categories'].append('playback_status')
        request='Tua đến 30 giây cuối bài.'
        if mode!='tail':
            request='Tua tới câu «mây về» lần thứ '+('7' if mode=='lyric' else '8')+'.'
            k=rows[1]['id']
            data[PREF]['lyricsOffsets']={k:1500}
            data['@holysic/lyrics_index_v1']={k:dict(kind='override',provider='User',fp='internal',synced=True,lines=7,savedAt=1)}
            data['@holysic/lyrics_v1/'+k]=dict(trackId=k,provider='User',synced=True,wordSynced=False,
                lines=[dict(id=str(i),startSec=6.5+i*20,text='Không gửi lời riêng mây về') for i in range(7)])
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    inbox,errors,posts=asyncio.Queue(),[],[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if r.request.method=='OPTIONS':
            return await r.fulfill(status=204,headers=HEADERS)
        if u.hostname=='dj.invalid':
            posts.append(r.request.post_data_json)
            return inbox.put_nowait(r)
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page()
    p.set_default_navigation_timeout(35000)
    p.set_default_timeout(15000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    tid=p.get_by_test_id
    async def take():
        r=await asyncio.wait_for(inbox.get(),15)
        body=r.request.post_data_json
        labels=json.dumps(body,ensure_ascii=False)
        assert urlsplit(r.request.url).path==('/v1/responses' if resp else '/v1/chat/completions')
        assert not any(x in labels for x in ('Không gửi lời riêng','private-queue-id','slot-', 'Ngoài phạm vi','Private blocked','Không liên quan','Bị ẩn'))
        return r,contract(body,resp,False),correlated(body,resp)
    async def call(r,key,name,payload):
        await r.fulfill(body=tool_frames([(key,name,payload)],resp),headers=HEADERS,content_type='text/event-stream')
    async def prose(r):
        s=json.dumps(dict(reply='Bạn muốn chọn bản nào?',searched=False,toolCallCount=len(posts)-1))
        body=dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=s)])]) if resp else dict(choices=[dict(finish_reason='stop',message=dict(role='assistant',content=s))])
        await r.fulfill(json=body,headers=HEADERS)
    async def state():
        return await p.evaluate("q=>JSON.parse(localStorage.getItem(q))",QUEUE)
    async def receipt():
        return await p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]').flatMap(s=>s.turns).map(t=>t.localAction).filter(Boolean)",KEY)
    async def shot():
        if args.out:
            args.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=args.out/(mode+('-responses' if resp else '-chat')+'.png'),animations='disabled')
    try:
        await p.goto(HOST)
        home=p.get_by_label('Nói với AI DJ',exact=True)
        skip=p.get_by_text('Bỏ qua',exact=True)
        await home.or_(skip).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.click()
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(request)
        initial=await state()
        await p.get_by_label('Gửi',exact=True).click()
        r,names,_=await take()
        assert PLAN not in names and CUE not in names and READ in names
        stop=tid('dj-stop-run')
        if cue:
            await call(r,'now','dj-now-playing',{})
            r,names,outputs=await take()
            assert CUE in names and outputs['now']['result']['durationSec']==180
            payload=dict(action='from_end',amount=30,phrase=None,occurrence=None,reply=None)
            if mode!='tail':
                payload.update(action='lyric',amount=0,phrase='mây về',occurrence=7 if mode=='lyric' else 8)
            await call(r,'preview',CUE,payload)
            await stop.wait_for(state='detached')
            assert initial==await state()
            target=tid('dj-lyric-target')
            if mode=='missing':
                assert not await target.count() and not await tid('dj-cue-apply').count()
                assert 'Không xác định được lần này' in await p.locator('body').inner_text()
                return
            if mode=='lyric':
                assert await target.all_inner_texts()==['2:08'],await target.all_inner_texts()
            else:
                target=tid('dj-cue-apply')
                assert '2:30' in await target.inner_text()
            await target.scroll_into_view_if_needed()
            await shot()
            await target.evaluate('e=>{e.click();e.click()}')
            await p.wait_for_function('([k,t])=>JSON.parse(localStorage.getItem(k)).positionSec===t',arg=[QUEUE,150 if mode=='tail' else 128])
            assert len(posts)==2 and 'Đã gửi tới trình phát' in await tid('dj-cue').inner_text()
            return
        params=dict(view='find',query=TITLE,edition=EDITION if mode=='edition' else None,afterPosition=None,includeNext=False if mode=='lean' else None)
        await call(r,'find',READ,dict(view='find',query=TITLE) if args.baseline else params)
        r,names,outputs=await take()
        first=outputs['find']['result']['lookup']
        if args.baseline:
            assert len(first['matches'])==3 and first['matchCount']==6 and 'nextAfterPosition' not in first
            print('R65: 6 matches, only', [x['position'] for x in first['matches']], 'no cursor, Live #8 absent',flush=True)
            await prose(r)
            await stop.wait_for(state='detached')
            assert initial==await state()
            return
        if mode=='edition':
            assert [v['position'] for v in first['matches']]==[8],first
            match=first['matches'][0]
        else:
            assert first['matchCount']==6 and [v['position'] for v in first['matches']]==[2,4,6],first
            assert 'Live' not in json.dumps(first,ensure_ascii=False)
            after=first['nextAfterPosition']
            assert after==6
            if mode=='cancel':
                await stop.click()
                await r.abort()
                await stop.wait_for(state='detached')
                assert not await tid('dj-next-plan').count() and initial==await state() and len(posts)==2
                return
            params.update(afterPosition=after)
            if mode=='malformed':params.update(edition=EDITION)
            await call(r,'more',READ,params)
            r,names,outputs=await take()
            second=outputs['more']['result']['lookup']
            if mode=='malformed':
                assert second==dict(status='cursor_required'),second
                await prose(r)
                await stop.wait_for(state='detached')
                assert not await tid('dj-next-plan').count() and initial==await state()
                return
            if mode=='lean':
                assert [v['position'] for v in second['matches']]==[8,10,12],second
                assert all(v['next'] is None for v in first['matches']+second['matches'])
                assert 'limited' not in second and 'nextAfterPosition' not in second
            else:
                assert [v['position'] for v in second['matches']]==[8,10],second
                assert 'nextAfterPosition' not in second and second['limited']
            match=second['matches'][0]
            if mode=='scope':
                await call(r,'denied',READ,dict(params,afterPosition=0,edition=EDITION))
                r,names,outputs=await take()
                assert outputs['denied']['result']['lookup']==dict(status='scope_limit')
                await prose(r)
                await stop.wait_for(state='detached')
                assert not await tid('dj-next-plan').count() and initial==await state()
                return
        assert PLAN in names and match['position']==8 and match['track']['album']==EDITION
        await call(r,'plan',PLAN,dict(positions=[match['position']],reply=None))
        await stop.wait_for(state='detached')
        apply=tid('dj-next-apply')
        await apply.wait_for()
        preview=await tid('dj-next-plan').inner_text()
        assert EDITION in preview and '#8' in preview and 'Studio' not in preview
        assert not await receipt() and initial==await state()
        await apply.scroll_into_view_if_needed()
        await shot()
        before=len(posts)
        if mode=='offline':
            await ctx.set_offline(True)
            await p.evaluate("dispatchEvent(new Event('offline'))")
            await apply.wait_for(state='detached')
            assert initial==await state() and not await receipt()
            return
        if mode=='deny':
            await p.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));s.remoteDataCategories=s.remoteDataCategories.filter(c=>c!=='playback_context');localStorage.setItem(k,JSON.stringify(s))}",SETTINGS)
        if mode=='stale':
            initial['queue'][10]['album']='Studio mới'
            await p.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))",[QUEUE,initial])
        await apply.evaluate('el=>{el.click();el.click()}')
        if mode in ('deny','stale'):
            await p.wait_for_timeout(800)
            assert initial==await state() and not await tid('dj-next-undo').count()
            assert not any(x['state']=='applied' for x in await receipt())
            return
        undo=tid('dj-next-undo')
        await undo.wait_for()
        applied=await state()
        assert applied['index']==initial['index']==1 and applied['positionSec']==initial['positionSec']==12
        assert [t['_playerRow']['key'] for t in applied['queue']]==['slot-'+str(i) for i in [0,1,10,*range(2,10),*range(11,16)]]
        assert applied['queue'][2]['album']==EDITION
        assert await receipt()==[dict(kind='order',count=1,state='applied')]
        await undo.click()
        await undo.wait_for(state='detached')
        restored=await state()
        assert [t['_playerRow']['key'] for t in restored['queue']]==[t['_playerRow']['key'] for t in initial['queue']]
        assert await receipt()==[dict(kind='order',count=1,state='undone')]
        assert len(posts)==before
    except Exception:
        print('FAIL',mode,resp,len(posts),errors,(await p.locator('body').inner_text())[-600:],flush=True)
        raise
    finally:
        await ctx.close()
        assert not errors,errors

async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in (['page'] if a.baseline else a.modes):
                for resp in (False,True):
                    await run(browser,a,mode,resp)
                    print('PASS',mode,'Responses' if resp else 'CC',flush=True)
        finally:
            await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path)
    ap.add_argument('--baseline',action='store_true')
    ap.add_argument('--modes',nargs='+',choices=MODES,default=MODES)
    asyncio.run(main(ap.parse_args()))
