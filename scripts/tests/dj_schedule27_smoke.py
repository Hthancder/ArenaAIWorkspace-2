"""Synthetic provider in Chromium → proposal → review → 2 windows → relaunch.
Uses the real app and transports. No live endpoint, account, music or private data.
"""
import argparse,asyncio,datetime,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
from ai_dj_queue_lookup_smoke import tr,PREF,QUEUE

JOBS='@holysic/ai/music_schedules_v1'
HISTORY='@holysic/history_v1'
AI='@holysic/ai/custom_provider_v1'
LIBRARY='@holysic/playlists_v1'
NOW=datetime.datetime(2026,12,14,0,0,tzinfo=datetime.timezone.utc)
ASK='Mỗi sáng lúc 07:04, cho mình tổng kết 7 ngày nghe An Nhiên, xếp theo thời lượng nhé.'
TOOL='dj-propose-schedule'

async def exercise(browser,root,mode,out):
    responses=mode.endswith('responses')
    width=320 if responses else 390
    ctx=await browser.new_context(viewport=dict(width=width,height=815),timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    wire=[];errs=[]
    held,release=asyncio.Event(),asyncio.Event()
    data=seed();data.pop(KEY)
    data[AI]['apiFormat']='responses' if responses else 'chat_completions'
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,blacklist=dict(artists=[],tracks=[]))
    now=int(NOW.timestamp()*1000)
    for c in data[SETTINGS]['consents']:c['grantedAt']=now-100000
    songs=[tr(1,'Vườn mưa','Nắng mai','An Nhiên'),tr(2,'Ban mai','Trong veo','An Nhiên'),tr(3,'Không khớp','Lá','Hạ An')]
    data[HISTORY]=[dict(id='private-event-'+str(i),track=songs[n],playedAt=now-(i+1)*3600000,
                        listenedSec=seconds,playbackKind='full')
                   for i,(n,seconds) in enumerate([(0,135),(1,40),(1,40),(2,35)])]
    await ctx.add_init_script('if(!localStorage.getItem("dj27")){localStorage.setItem("dj27","1");'
        'for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));}'
        'Object.defineProperties(document,{hidden:{get:()=>false},visibilityState:{get:()=>"visible"}});')
    p=await ctx.new_page();p.set_default_timeout(12000);p.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname!='dj.invalid':
            if r.request.method=='POST':errs.append('Unexpected handoff '+str(u.hostname))
            return await r.abort()
        h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'OPTIONS,POST'}
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
        try:
            body=r.request.post_data_json;wire.append(body)
            assert u.path.endswith('/responses' if responses else '/chat/completions')
            tools=[t if responses else t['function'] for t in body.get('tools',[])]
            schema=next(t for t in tools if t['name']==TOOL)['parameters']
            assert not schema['additionalProperties']
            assert not set(['historyApproved','source','id','url','notifications'])&set(schema['properties'])
            payload=json.dumps(body,ensure_ascii=False)
            assert ASK in payload and not any(x in payload for x in ['private-event-','Vườn mưa','Ban mai','private-queue-','approved-list'])
            op=dict(kind='recap',evidence=ASK,query='An Nhiên',count=3,days=7,order='duration',exclude='',versus='',
                    timing='daily',time='07:04',interval=0,date='',limit=3)
            if mode.startswith('stop') or mode.startswith('off'):
                held.set();await release.wait()
            fn=dict(name=TOOL,arguments=json.dumps(op))
            reply=dict(status='completed',output=[dict(type='function_call',call_id='new1',**fn)]) if responses else dict(
                choices=[dict(finish_reason='tool_calls',message=dict(tool_calls=[dict(id='new1',type='function',function=fn)]))])
            return await r.fulfill(headers=h,json=reply)
        except Exception as e:
            if not held.is_set():errs.append(repr(e))
            return await r.abort()
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.wait_for_timeout(360);await p.screenshot(path=out/f'jobs-{width}-{name}.png')
    async def jobs():return await p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')",JOBS)
    await ctx.route('**/*',route)
    await p.clock.install(time=NOW)
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        box=p.get_by_label('Tin nhắn cho DJ',exact=True);await box.fill(ASK);await p.wait_for_timeout(200)
        if not await box.input_value():await box.fill(ASK)
        before=await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[QUEUE,LIBRARY])
        await p.get_by_label('Gửi',exact=True).click()
        door=p.get_by_test_id('dj-schedule-create-door')
        if mode.startswith(('stop','off')):
            await asyncio.wait_for(held.wait(),12)
            if mode.startswith('stop'):await p.get_by_test_id('dj-stop-run').click()
            else:
                other=await ctx.new_page();await other.goto('https://holysic.test/')
                await other.evaluate("k=>{const a=JSON.parse(localStorage.getItem(k));a.masterEnabled=false;localStorage.setItem(k,JSON.stringify(a))}",SETTINGS)
                await p.get_by_label('Nói với AI DJ',exact=True).wait_for(state='detached')
            release.set();await p.wait_for_timeout(500)
            assert not await jobs() and not await door.count() and len(wire)==1
        else:
            await door.wait_for();await shot('proposal')
            assert len(wire)==1 and not await jobs()
            await door.click()
            panel=p.get_by_test_id('dj-schedules')
            btn=lambda txt:panel.get_by_role('button',name=txt,exact=True)
            save=btn('Lưu lịch')
            await expect(save).to_be_disabled()
            assert await panel.get_by_test_id('dj-job-request').input_value()==ASK
            assert await panel.get_by_label('Nghệ sĩ (tuỳ chọn)',exact=True).input_value()=='An Nhiên'
            await panel.get_by_label('Số mục (1–8)',exact=True).fill('2')
            await shot('editor')
            await panel.get_by_test_id('dj-job-history-allow').click()
            await expect(save).to_be_enabled()
            await save.scroll_into_view_if_needed();await shot('review')
            assert not await jobs()
            await save.click();await p.get_by_test_id('miu-calendar-pin').wait_for()
            row,=await jobs();op=row['job']
            assert op['count']==2 and op['order']=='duration' and op['historyApproved'] and row['time']=='07:04'
            assert row['runs']==0 and 'receipt' not in row
            other=await ctx.new_page();other.set_default_timeout(12000);await other.goto('https://holysic.test/')
            await other.get_by_label('Nói với AI DJ',exact=True).wait_for()
            await p.clock.fast_forward(await p.evaluate('a=>a-Date.now()+20000',row['nextAt']))
            btn_result=btn('Xem kết quả')
            await btn_result.click()
            result=panel.get_by_test_id('dj-job-result')
            await expect(result).to_contain_text('3 lượt')
            text=await result.inner_text()
            assert text.index('Vườn mưa')<text.index('Ban mai') and 'Không khớp' not in text
            await result.scroll_into_view_if_needed();await shot('report')
            settled,=await jobs()
            assert settled['runs']==1 and len(settled['history'])==1 and settled['nextAt']==row['nextAt']+86400000
            assert not any(x in json.dumps(settled,ensure_ascii=False) for x in ['private-event','Vườn mưa','Ban mai'])
            assert before==await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[QUEUE,LIBRARY])
            await p.reload();await p.get_by_test_id('schedule-home-result').click()
            await expect(result).to_contain_text('Vườn mưa')
            assert (await jobs())==[settled]
            await other.evaluate("""k=>{localStorage.setItem(k,'[]');localStorage.setItem('@holysic/history_clear_v1','cleared-27')}""",HISTORY)
            await expect(result).to_have_count(0)
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt.state==='source_changed'",arg=JOBS)
            assert len(wire)==1
        assert not errs,errs
        print('PASS',mode,width,'POST',len(wire),flush=True)
    except Exception:
        print('FAIL',mode,len(wire),errs,(await p.locator('body').inner_text())[-1900:],flush=True)
        await shot('failure');raise
    finally:
        release.set();await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for mode in a.modes.split(','):await exercise(browser,a.root.resolve(),mode,a.out)
        await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--modes',default='chat,responses,stop-chat,off-responses');ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
