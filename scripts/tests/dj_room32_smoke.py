"""R32 music handoffs. All catalogue, audio, settings and provider data synthetic;
actual exported Chat, schedule picker, preview audio and app-owned state.
"""
import asyncio, argparse, json, mimetypes, io, math, struct, wave, base64
from pathlib import Path
from urllib.parse import parse_qs,unquote,urlsplit
from playwright.async_api import async_playwright,expect
from dj_agent31_audit import (fixture,SETTINGS,QUEUE,KEY,PREF,HOST,HEADERS,SEARCH,PROPOSE,
                              NOW,LIBRARY,JOBS,contract,correlated,song,tool_frames)

def wav():
    buf=io.BytesIO()
    with wave.open(buf,'wb') as a:
        a.setnchannels(1);a.setsampwidth(2);a.setframerate(8000)
        a.writeframes(b''.join(struct.pack('<h',int(256*math.sin(j*math.tau*220/8000))) for j in range(8000))*20)
    return buf.getvalue()
def hit(i):
    return dict(song(i),collectionName=['Studio','Giữa hè','Live','Màu chiều','Trên cao'][i],
                trackTimeMillis=20000,previewUrl='https://audio.mzstatic.com/demo-'+str(i)+'.m4a')
async def case(b,root,out,mode,resp,before,film=None,track_guard=False,proposal_back=False,order_visual=False):
    tag=mode+('-responses' if resp else '-chat')
    data=fixture('follow',resp)
    data[PREF].update(allowPreviewFallback=True)
    item=hit(2)
    rec=dict(id='itunes-9303',source='itunes',title=item['trackName'],artist=item['artistName'],
        album='Live',artistId='4303',durationSec=20,artworkUrl='')
    twin=dict(rec,id='itunes-9310',album='Studio')
    data[QUEUE]=dict(queue=[rec,twin],index=0,positionSec=7,shuffle=False,repeat='OFF')
    if mode=='isolated':
        data[SETTINGS]['remoteDataCategories'].remove('playback_context')
        data[SETTINGS]['consents'][-1]['categories'].remove('playback_context')
    ctx=await b.new_context(viewport=dict(width=320 if resp else 390,height=844),timezone_id='Asia/Ho_Chi_Minh',
        service_workers='block',reduced_motion='no-preference' if film else 'reduce')
    await ctx.add_init_script("""if(!localStorage.getItem('ready32')){
      localStorage.setItem('ready32','1');
      for(const [k,v] of Object.entries("""+json.dumps(data)+"""))localStorage.setItem(k,JSON.stringify(v));}
      window.plays=[];const play32=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){plays.push(this);return play32.apply(this,arguments);};
      Object.defineProperties(document,{hidden:{get:()=>false},visibilityState:{get:()=>'visible'}})""")
    p=await ctx.new_page();p.set_default_timeout(22000 if track_guard or proposal_back else 8000)
    if track_guard or proposal_back:p.set_default_navigation_timeout(100000)
    await p.clock.install(time=NOW)
    wire=[];queries=[];samples=[];errs=[];phases=[];audio=[]
    tid=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True)
    p.on('pageerror',lambda e:errs.append(e.stack or str(e)))
    def assert_clean():assert not errs,(tag,errs)
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=out/(tag+'-'+name+'.png'),animations='allow' if film else 'disabled')
    async def post(text):
        nonlocal message
        message=text
        f=label('Tin nhắn cho DJ')
        await f.fill(message);await p.wait_for_timeout(140)
        if not await f.input_value():await f.fill(message)
        n=len(wire);await label('Gửi').click()
        for _ in range(100):
            if len(wire)>n and not await tid('dj-stop-run').count():break
            await p.wait_for_timeout(90)
        await p.wait_for_timeout(330);assert_clean()
        assert len(wire)>n and not await tid('dj-stop-run').count(),(len(wire),errs)
    async def action(r,cid,tool,args):
        phases.append(tool)
        await r.fulfill(headers=HEADERS,content_type='text/event-stream',body=tool_frames([(cid,tool,args)],resp,True))
    async def say(r,v):
        reply=json.dumps(dict(reply=v,searched=True,toolCallCount=1),ensure_ascii=False)
        msg=dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=reply)])]) if resp else dict(
            choices=[dict(finish_reason='stop',message=dict(role='assistant',content=reply))])
        await r.fulfill(headers=HEADERS,json=msg)
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
            if u.hostname=='itunes.apple.com':
                if u.path=='/lookup':
                    samples.append(parse_qs(u.query)['id'][0]);assert samples==['9303']
                    return await r.fulfill(headers=HEADERS,json={'results':[hit(2)]})
                q=parse_qs(u.query).get('term',[''])[0]
                if q!='night jazz':return await r.abort()
                queries.append(q)
                return await r.fulfill(headers=HEADERS,json={'results':[hit(i) for i in range(5)]})
            if u.hostname=='audio.mzstatic.com':
                audio.append(u.path);assert u.path=='/demo-2.m4a'
                return await r.fulfill(headers=HEADERS,content_type='audio/wav',body=wav())
            if u.hostname!='dj.invalid':
                assert r.request.method!='POST'
                return await r.abort()
            body=r.request.post_data_json;wire.append(body)
            assert u.path==('/v1/responses' if resp else '/v1/chat/completions')
            txt=json.dumps(body,ensure_ascii=False)
            assert len(wire)<=6 and all(x not in txt for x in ['blob:cached','itunes-9303','device-','demo-2.m4a','private-queue-id-'])
            if mode in ('current','isolated'):assert rec['title'] not in txt
            names=contract(body,resp,False)
            trace=correlated(body,resp)
            if message.startswith('Sau'):
                op=dict(kind='play',evidence=message,timing='once',delayMinutes=30,limit=1,
                    reference='last' if mode=='last' else 'current',position=3 if mode=='last' else None,
                    reply='Anh muốn hẹn giờ cho bản này chứ?')
                return await action(r,'time','dj-propose-schedule',op)
            if message.startswith('Lấy'):
                if 'take' not in trace and 'dj-last-proposal' not in names:
                    assert before or mode=='reopen'
                    return await say(r,'Anh chọn giúp mình nhé.')
                if 'take' not in trace:return await action(r,'take','dj-last-proposal',dict(view='positions',positions=[3,1]))
                rows=trace['take']['result']['tracks']
                assert [t['position'] for t in rows]==[3,1] and rows[0]['album']=='Live',rows
                if 'mix' not in trace:return await action(r,'mix',PROPOSE,dict(trackIds=[t['id'] for t in rows],note=''))
                return await say(r,'Bản Live đứng trước, rồi mới đến bản phòng thu.')
            if not trace:return await action(r,'find',SEARCH,dict(queries=['night jazz']))
            assert len(trace['find']['result']['tracks'])==5,trace
            return await say(r,'Anh thử bản Live ở vị trí thứ ba nhé.')
        except Exception as e:
            import traceback
            errs.append(traceback.format_exc());await r.abort()
    async def state():
        return await p.evaluate('ks=>ks.map(k=>JSON.parse(localStorage.getItem(k)))',[QUEUE,LIBRARY,JOBS])
    async def wait(ms):
        if film:await p.wait_for_timeout(ms)
    try:
        await ctx.route('**/*',route)
        await p.goto(HOST,wait_until='commit' if track_guard or proposal_back else 'load')
        skip=p.get_by_text('Bỏ qua',exact=True)
        await skip.or_(label('Nói với AI DJ')).first.wait_for(timeout=75000 if track_guard or proposal_back else 8000)
        if await skip.is_visible():await skip.click()
        await label('Nói với AI DJ').click()
        await p.evaluate("""async ({rows,raw})=>{
            const cache=await caches.open('holysic-offline-audio-v1'),data={};
            for(const track of rows){
              const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));
              await cache.put('/__holysic_offline__/'+track.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
              data[track.id]={track,localUri:'blob:cached',sizeBytes:bytes.length,downloadedAt:Date.now()}
            }
            localStorage.setItem('@holysic/downloads_v1',JSON.stringify(data));
        }""",dict(rows=[twin,rec],raw=base64.b64encode(wav()).decode()))
        await p.reload()
        if mode=='player':
            await tid('mini-player').click()
            await label('Tuỳ chọn bài hát').click()
            await p.get_by_text('Bài hát…',exact=True).click()
            if not before: await tid('track-discover').click()
            choice=p.get_by_text('Hẹn phát bài này',exact=True)
            await choice.scroll_into_view_if_needed()
            await p.wait_for_timeout(320);await shot('menu')
            assert not await p.evaluate("plays.some(x=>x.tagName==='AUDIO')")
            await choice.click()
            await tid('dj-track-studio').wait_for()
            if track_guard:
                prior=await state()
                days=tid('dj-once-delay')
                await expect(days).to_have_value('30')
                launch=p.get_by_text('Hẹn phát bài này',exact=True)
                # A clean song proposal goes straight to the same track, not
                # a new schedule list, on the real header Back.
                await tid('dj-track-back').click()
                await expect(launch).to_be_visible()
                await launch.click()
                await days.fill('47')
                await p.keyboard.press('Escape')
                confirm=tid('dj-schedule-discard-review')
                await expect(confirm).to_be_visible()
                keep=confirm.get_by_role('button',name='Tiếp tục sửa',exact=True)
                await expect(keep).to_be_focused()
                await shot('track-editor-guard')
                await keep.press('Enter')
                await expect(days).to_have_value('47')
                await tid('dj-track-back').click()
                await confirm.get_by_role('button',name='Bỏ thay đổi',exact=True).click()
                await expect(launch).to_be_visible()
                await expect(p.get_by_role('button',name='Hẹn phát bài này',exact=True)).to_be_focused()
                await launch.click()
                await expect(days).to_have_value('30')
                assert await state()==prior and not wire
        else:
            await label('Nói với AI DJ').click()
            await label('Tin nhắn cho DJ').wait_for()
        if film:await film(p)
        initial=await state()
        message=''
        if mode=='player':
            assert len(wire)==0 and not queries
        elif mode in ('current','isolated'):
            await post('Sau 30 phút phát lại chính bài đang nghe này cho anh nhé.')
        else:
            await post('night jazz có bài gì?')
            assert queries==['night jazz'] and len(wire)==2
            await shot('answer')
            if mode in ('revisit','reopen'):
                if mode=='reopen':
                    await p.reload();await label('Nói với AI DJ').click()
                await post('Lấy bài thứ 3 rồi bài thứ 1 trong kết quả vừa tìm, đúng thứ tự ấy giúp anh.')
                await shot('second')
                if mode=='reopen' or before:
                    assert not await tid('dj-mix-card').count()
                    return
            elif mode=='last':
                await post('Sau 30 phút phát bài thứ 3 trong danh sách em vừa tìm.')
            else:
                await wait(1000);await tid('dj-tool-receipt').last.click();await p.wait_for_timeout(360)
                await tid('dj-search-detail-1').wait_for();await shot('list')
                if before:
                    assert not await tid('dj-pick-result-2').count()
                    return
                assert not samples and not audio and not await p.evaluate('plays.length')
                if mode=='sample':
                    await tid('dj-draft-sample-2').click()
                    await p.wait_for_function('plays.some(x=>!x.muted&&!x.paused&&x.currentTime>0.2)')
                    await shot('sample');await wait(1100)
                    await tid('dj-draft-sample-2').click()
                    assert samples==['9303']
                    await p.wait_for_function('plays.every(x=>x.paused||!x.src)')
                await wait(650);await tid('dj-pick-result-2').click();await shot('one')
                if mode=='alarm':
                    await tid('dj-search-alarm').click()
                else:
                    await wait(850);await tid('dj-pick-result-0').click();await shot('picks')
                    if order_visual:
                        await expect(tid('dj-result-order-2')).to_have_text('Đã chọn thứ 1')
                        await expect(tid('dj-result-order-0')).to_have_text('Đã chọn thứ 2')
                        await expect(tid('dj-search-order')).to_contain_text('3 → 1')
                        await shot('listener-order')
                        if resp:
                            from dj_receipt67_smoke import FOCUSABLE,SCALE
                            tray=tid('dj-search-tray')
                            await tray.evaluate(SCALE)
                            button=tid('dj-search-build')
                            await button.scroll_into_view_if_needed()
                            assert await button.evaluate(FOCUSABLE),await button.bounding_box()
                            assert await tray.evaluate('e=>e.scrollWidth<=e.clientWidth+2')
                            await shot('listener-order-2x')
                        await tid('dj-search-clear').focus()
                        await tid('dj-search-clear').press('Enter')
                        await expect(tid('dj-search-build')).to_have_count(0)
                        await expect(tid('dj-pick-result-2')).to_be_focused()
                        await tid('dj-pick-result-2').press('Space')
                        await tid('dj-pick-result-0').focus()
                        await tid('dj-pick-result-0').press('Enter')
                        await expect(tid('dj-search-order')).to_contain_text('3 → 1')
                        assert not audio and not samples and await state()==initial
                    if mode=='stale':
                        await p.evaluate("""k=>{const a=JSON.parse(localStorage.getItem(k));a.enabledModules.itunes=false;localStorage.setItem(k,JSON.stringify(a))}""",PREF)
                    await wait(1000);await tid('dj-search-build').click();await p.wait_for_timeout(400)
                    if mode=='stale':
                        assert not await tid('dj-mix-card').count();return
        if mode in ('current','isolated','last','alarm','player','mix'):
            if mode=='mix':
                await tid('dj-mix-options').click()
                await tid('dj-mix-later').click()
                await tid('dj-mix-later-0').click()
            if mode in ('current','isolated','last'):
                door=tid('dj-schedule-create-door')
                await door.click()
                if proposal_back:
                    # Looking at or abandoning an unsaved adjustment must
                    # not retire Miu's proposal on the originating message.
                    await p.get_by_role('button',name='Về hội thoại',exact=True).click()
                    await expect(door).to_be_visible()
                    await door.click()
                    await tid('dj-once-delay').fill('47')
                    await p.get_by_role('button',name='Về hội thoại',exact=True).click()
                    confirm=tid('dj-schedule-discard-review')
                    await expect(confirm).to_be_visible()
                    await confirm.get_by_role('button',name='Bỏ thay đổi',exact=True).click()
                    await expect(door).to_be_visible()
                    await door.click()
                    await expect(tid('dj-once-delay')).to_have_value('30')
                    assert await state()==initial
            await tid('dj-play-recordings').wait_for()
            await p.wait_for_timeout(390);await shot('hint')
            if mode=='isolated':
                assert not await tid('dj-link-exact').count()
                await tid('dj-link-unresolved').wait_for()
                return
            await tid('dj-link-exact').wait_for()
            first=tid('dj-play-song-0')
            await expect(first).to_contain_text('Live')
            assert not await tid('dj-play-selected').count()
            await first.click()
            await expect(tid('dj-play-selected')).to_contain_text('Live')
            await expect(tid('dj-once-delay')).to_have_value('30')
            await shot('review')
            assert not await p.evaluate('plays.some(a=>a.tagName==="AUDIO"&&!a.paused&&!a.muted&&a.volume>0)'),await p.evaluate('plays.length')
            if mode=='player':assert not await p.evaluate("plays.some(x=>x.tagName==='AUDIO')")
            else:assert not await p.evaluate('plays.length')
            assert await state()==initial
            await p.get_by_role('button',name='Lưu và cho phép phát',exact=True).click()
            await tid('miu-calendar-pin').wait_for()
            queue,lib,jobs=await state();job,=jobs
            assert lib==initial[1] and queue==initial[0] and job['playApproved'] and job['recording']['album']=='Live'
            assert 'reference' not in job['job'] and 'position' not in job['job']
        else:
            card=tid('dj-mix-card')
            await card.wait_for()
            value=await card.inner_text()
            assert value.index(rec['title'])<value.index(hit(0)['trackName']),value
            await shot('draft');await wait(1350)
            assert await state()==initial and queries==['night jazz']
            assert len(wire)==(5 if mode=='revisit' else 2),len(wire)
            if mode=='revisit':assert phases[-2:]==['dj-last-proposal',PROPOSE]
        if mode=='player':
            assert not wire and not queries
            await tid('dj-track-back').click()
            await p.get_by_text('Hẹn phát bài này',exact=True).wait_for()
        assert_clean()
    except Exception:
        await shot('failed');print('FAIL',tag,phases,errs,(await p.locator('body').inner_text())[-780:],flush=True);raise
    finally:await ctx.close()
async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in a.modes.split(','):
                for api in a.formats.split(','):
                    await case(b,a.root.resolve(),a.out,mode,api=='responses',a.before,track_guard=a.track_guard,proposal_back=a.proposal_back,order_visual=a.order_visual)
                    print('BASE' if a.before else 'PASS',mode,api,flush=True)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    ap.add_argument('--order-visual',action='store_true')
    ap.add_argument('--track-guard',action='store_true');ap.add_argument('--proposal-back',action='store_true')
    ap.add_argument('--before',action='store_true');ap.add_argument('--formats',default='chat,responses')
    ap.add_argument('--modes',default='pick,sample,revisit,current,last,alarm,isolated,stale,reopen,mix,player')
    asyncio.run(main(ap.parse_args()))
