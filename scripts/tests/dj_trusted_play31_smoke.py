"""Miu DJ scheduled exact-pick: real foreground Chromium media, fixture WAV,
intercepted model and public-song routes. No live service, no external credentials."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit,parse_qs
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
from ai_dj_queue_lookup_smoke import PREF
from dj_schedule31_smoke import JOBS,AI,NOW,TOOL
from ordinary_search_browser_smoke import wav

async def exercise(browser,root,mode,out):
    responses=mode.endswith('responses')
    width=320 if responses else 390
    ctx=await browser.new_context(viewport=dict(width=width,height=844),timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    wire=[];errs=[];hits=[];lookups=[];yt=mode.startswith('video')
    ask='Đặt lịch sau 30 phút phát cho anh bài Đường về của An Nhiên đúng một lần.'
    data=seed();data.pop(KEY,None)
    data[AI]['apiFormat']='responses' if responses else 'chat_completions'
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,autoPlaySimilar=True,
                    blacklist=dict(artists=[],tracks=[]))
    for grant in data[SETTINGS]['consents']:grant['grantedAt']=int(NOW.timestamp()*1000)-100000
    await ctx.add_init_script('if(!localStorage.getItem("dj31")){localStorage.setItem("dj31","1");'
        'for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));}'
        'window.miuMedia=[];window.Audio=class extends Audio{constructor(...args){super(...args);window.miuMedia.push(this)}}')
    p=await ctx.new_page();p.set_default_timeout(10000);p.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'OPTIONS,POST,GET'}
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
        if yt and u.path=='/search' and 'Đường về' in parse_qs(u.query).get('q',[''])[0]:
            lookups.append('video')
            return await r.fulfill(headers=h,json={'items':[dict(url='/watch?v='+code,title='Đường về',
                uploaderName='An Nhiên',duration=sec) for code,sec in [('studio00000',212),('live0000000',215)]]})
        if yt and u.path.startswith('/streams/'):
            assert u.path=='/streams/live0000000',u
            return await r.fulfill(headers=h,json={'audioStreams':[dict(mimeType='audio/mp4',url='https://fixture.invalid/tracks/live/stream')]})
        if yt and u.hostname=='fixture.invalid':
            hits.append(u.path)
            return await r.fulfill(content_type='audio/wav',headers=h,body=wav())
        if u.hostname=='api.audius.co':
            if u.path=='/':return await r.fulfill(headers=h,json={'data':['https://api.audius.co']})
            if u.path.endswith('/tracks/search'):
                q=parse_qs(u.query).get('query',[''])[0]
                if 'Đường về' not in q:return await r.fulfill(headers=h,json={'data':[]})
                lookups.append(q)
                return await r.fulfill(headers=h,json={'data':[
                  dict(id='studio',title='Đường về',user=dict(name='An Nhiên'),duration=212),
                  dict(id='live',title='Đường về',user=dict(name='An Nhiên'),duration=215),
                  dict(id='other',title='Đường về qua ngõ nhỏ',user=dict(name='Nắng'),duration=120)]})
            if u.path.endswith('/stream'):
                hits.append(u.path)
                if (mode.startswith('down') and len(hits)>=2 or
                        mode.startswith(('flap','drop')) and len(hits)==2):
                    return await r.fulfill(status=503,headers=h,body='')
                if (mode.startswith('withdraw') and len(hits)==2 or mode.startswith('drop') and len(hits)==3):
                    await p.evaluate('k=>localStorage.setItem(k,"[]")',JOBS)
                return await r.fulfill(content_type='audio/wav',headers=h,body=wav())
        if u.hostname!='dj.invalid':return await r.abort()
        try:
            body=r.request.post_data_json;wire.append(body)
            assert u.path.endswith('/responses' if responses else '/chat/completions')
            tools=[t if responses else t['function'] for t in body.get('tools',[])]
            schema=next(t for t in tools if t['name']==TOOL)['parameters']
            assert not schema['additionalProperties'] and 'play' in schema['properties']['kind']['enum']
            assert ask in json.dumps(body,ensure_ascii=False)
            if mode.startswith('claim') and len(wire)==1:
                text='Miu đã đặt lịch phát bài này cho anh.'
                return await r.fulfill(headers=h,json=dict(status='completed',output=[dict(type='message',role='assistant',
                    content=[dict(type='output_text',text=text)])]) if responses else dict(
                    choices=[dict(finish_reason='stop',message=dict(role='assistant',content=text))]))
            bad=mode.startswith('repair') and len(wire)==1
            op=dict(kind='mix' if bad else 'play',query='Đường về của An Nhiên',count=1,
                evidence=ask,timing='once',delayMinutes=30,limit=1,reply='Anh chọn bản thu mình muốn nghe nhé.')
            fn=dict(name=TOOL,arguments=json.dumps(op))
            cid='new'+str(len(wire))
            reply=dict(status='completed',output=[dict(type='function_call',call_id=cid,**fn)]) if responses else dict(
                choices=[dict(finish_reason='tool_calls',message=dict(tool_calls=[dict(id=cid,type='function',function=fn)]))])
            return await r.fulfill(headers=h,json=reply)
        except Exception as e:
            errs.append(repr(e))
            return await r.abort()
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.wait_for_timeout(200);await p.screenshot(path=out/f'play-{mode}-{name}.png')
    async def jobs():return await p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')",JOBS)
    async def active():
        return await p.evaluate("()=>miuMedia.filter(a=>!a.muted&&!a.paused&&a.currentTime>0).map(a=>a.src)")
    await ctx.route('**/*',route)
    await p.clock.install(time=NOW)
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        box=p.get_by_label('Tin nhắn cho DJ',exact=True)
        await box.fill(ask);await p.wait_for_timeout(200)
        if not await box.input_value():await box.fill(ask)
        tid=p.get_by_test_id
        await p.get_by_label('Gửi',exact=True).click()
        await tid('dj-schedule-create-door').click()
        save=tid('dj-schedules').get_by_role('button',name='Lưu và cho phép phát',exact=True)
        await expect(save).to_be_disabled()
        assert not lookups and not hits and not await jobs()
        await tid('dj-play-search-innertube' if yt else 'dj-play-search-audius').click()
        pick=tid('dj-play-song-1')
        await expect(pick).to_contain_text('3:35')
        await pick.scroll_into_view_if_needed();await shot('choose')
        assert len(lookups)==1 and not hits and not await active()
        await pick.click()
        await expect(tid('dj-play-selected')).to_contain_text('3:35')
        if mode.startswith('sample'):
            await tid('dj-play-listen').click()
            await p.wait_for_function("()=>miuMedia.some(a=>!a.muted&&!a.paused&&a.currentTime>0.05)")
            assert not await jobs()
            await tid('dj-play-listen').click()
            await p.wait_for_function("()=>miuMedia.every(a=>a.paused||a.ended)")
        await expect(save).to_be_enabled()
        await save.scroll_into_view_if_needed();await shot('review')
        assert hits and not await active() and not await jobs()
        await save.click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===1",arg=JOBS)
        row,=await jobs()
        assert row['job']['kind']=='play' and row['playApproved'] and row['recording']['id']==('yt-live0000000' if yt else 'audius-live')
        assert '://' not in json.dumps(row['recording']) and not await active()
        assert row['nextAt']==row['anchor']+30*60000
        await p.clock.fast_forward(30*60000+2500)
        if mode.startswith(('withdraw','drop')):
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).length===0",arg=JOBS)
            await p.wait_for_timeout(1300)
            assert not await active() and not await jobs()
        else:
            await p.wait_for_function("k=>{const r=JSON.parse(localStorage.getItem(k))[0]?.receipt;return !!r&&r.playback!=='pending'}",arg=JOBS)
            result,=await jobs()
            status=result['receipt']['playback']
            if mode.startswith('down'):
                assert status=='unavailable' and len(hits)==3 and not await active(),(status,hits)
            else:
                assert status=='started' and len(await active())==1,(status,await active())
                assert '/tracks/live/' in (await active())[0]
                if mode.startswith('flap'):
                    assert len(hits)==3,hits # one silent preflight, one 503, one exact re-try
                    assert result['recording']['id']=='audius-live' and result['nextAt'] is None
                    assert result['receipt']['state']=='playback' and result['runs']==1
                    assert len(result['history'])==1 and result['history'][0]['playback']=='started'
                await shot('started')
                await p.wait_for_timeout(4300)
                assert not await active()
        if mode.startswith('drop'):
            assert len(hits)==3,hits
        assert len(lookups)==1 and len(hits)>=2 and all('/tracks/live/' in h for h in hits),(lookups,hits)
        assert len(wire)==(2 if mode.startswith(('repair','claim')) else 1) and not errs,(len(wire),errs)
        print('PASS',mode,'one search, preview, exact ID',hits,'no extra model request',flush=True)
    except Exception:
        print('FAIL',mode,errs,lookups,hits,len(wire),str(await jobs())[-1000:],(await p.locator('body').inner_text())[-640:],flush=True)
        await shot('failed')
        raise
    finally:await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for mode in a.modes.split(','):await exercise(browser,a.root.resolve(),mode,a.out)
        await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--modes',default='claim-chat,claim-responses,sample-chat,video-responses,clean-chat,repair-responses,withdraw-chat,flap-chat,flap-responses,down-responses,drop-chat')
    ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
