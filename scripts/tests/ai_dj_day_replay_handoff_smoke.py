"""AI evidence -> strictly local, occurrence-preserving day replay. All traffic intercepted."""
import argparse,asyncio,json,mimetypes
from datetime import datetime,time,timedelta
from pathlib import Path
from urllib.parse import urlsplit,unquote
from zoneinfo import ZoneInfo
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
HISTORY='@holysic/history_v1'; QUEUE='@holysic/playback_session_v1'; PROVIDER='@holysic/ai/custom_provider_v1'
def fixture():
    state=seed();state.pop(KEY);state.pop('@holysic/playlists_v1',None)
    zone=ZoneInfo('Asia/Ho_Chi_Minh');day=datetime.now(zone).date()-timedelta(days=1)
    stamp=int(datetime.combine(day,time(20),tzinfo=zone).timestamp()*1000)
    def song(i):return dict(id='itunes-private-'+str(i),source='itunes',title=('Repeated melody' if i==0 else 'Beyond provider sample' if i==12 else 'Day tune '+str(i)),artist='Fixture artist',artworkUrl='',durationSec=180)
    state[HISTORY]=[dict(id='PRIVATE-EVENT-'+str(i),playedAt=stamp+i*1000,listenedSec=1 if i==14 else 50,track=song(0 if i==13 else i)) for i in reversed(range(15))]
    state[QUEUE]=dict(queue=[song(70)],index=0,positionSec=11,shuffle=False,repeat='OFF',savedAt=stamp)
    cfg=state[SETTINGS];cfg['remoteDataCategories'].append('listening_history');cfg['consents'][-1]['categories'].append('listening_history')
    # A grant for retained plays grants no access to private journal entries or drafts.
    state['@holysic/journal_v1:'+day.isoformat()]=dict(schema=1,day=day.isoformat(),version=2,
        saved=dict(text='HS_PRIVATE_E5',version=1,mood='calm',photos=[],updatedAt=stamp),
        draft=dict(text='HS_DRAFT_E5',version=2,mood=None,photos=[],base=1,updatedAt=stamp+1))
    return state,day.isoformat()

async def scenario(browser,root,mode):
    state,day=fixture();calls=[];errors=[];egress=[]
    ctx=await browser.new_context(timezone_id='Asia/Ho_Chi_Minh',viewport={'width':320,'height':780},service_workers='block')
    await ctx.add_init_script("window.addEventListener('storage',e=>{if(window.delayEvents)e.stopImmediatePropagation()},true)")
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v));")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            b=r.request.post_data_json;calls.append(b)
            if len(calls)==1:
                msg={'tool_calls':[{'id':'c1','type':'function','function':{'name':'dj-recall-listening-day','arguments':'{}'}}]}
            else: msg={'content':json.dumps(dict(reply='Fixture answer',searched=False,toolCallCount=1))}
            return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'tool_calls' if len(calls)==1 else 'stop','message':msg}]})
        egress.append(r.request.url);await r.abort()
    await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(10000)
    p.on('pageerror',lambda e:errors.append(str(e)));await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click()
    await p.get_by_label('Nói với AI DJ',exact=True).click()
    await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Hôm qua mình đã nghe những bài gì?');await p.get_by_label('Gửi',exact=True).click()
    opener=p.get_by_label('Xem ngày nghe trên máy',exact=True);await opener.wait_for()
    assert not await p.get_by_test_id('replay-panel').count() and len(calls)==2
    wire=json.dumps(calls);assert 'Beyond provider sample' not in wire and 'PRIVATE-EVENT-' not in wire and 'itunes-private-' not in wire
    res=json.loads(next(m['content'] for m in calls[-1]['messages'] if m['role']=='tool'))['result']
    assert res['date']==day and res['playCount']==14 and 0<len(res['tracks'])<=12
    assert all(marker not in wire for marker in ('HS_PRIVATE_E5','HS_DRAFT_E5'))
    before=len(egress);await opener.click();await p.get_by_test_id('replay-pick-13').wait_for()
    assert await p.get_by_role('checkbox').count()==14
    assert not await p.get_by_test_id('journal-day').count()
    for marker in ('HS_PRIVATE_E5','HS_DRAFT_E5'):
        assert marker not in await p.locator('body').inner_text()
    for i,title in [(0,'Repeated melody'),(12,'Beyond provider sample'),(13,'Repeated melody')]:
        sel=p.get_by_test_id('replay-pick-'+str(i));assert title in await sel.get_attribute('aria-label');await sel.click()
    await p.get_by_test_id('replay-review').click();await p.get_by_test_id('replay-add').wait_for()
    disk=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',QUEUE);assert [x['id'] for x in disk['queue']]==['itunes-private-70']
    chat=await p.evaluate('k=>localStorage.getItem(k)',KEY);assert 'Beyond provider sample' not in chat and 'PRIVATE-EVENT-' not in chat
    if mode=='approve':
        await p.get_by_test_id('replay-add').click();await p.get_by_test_id('replay-done').wait_for()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).queue.length===4",arg=QUEUE)
        disk=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',QUEUE)
        assert [x['id'] for x in disk['queue']]==['itunes-private-70','itunes-private-0','itunes-private-12','itunes-private-0'] and disk['index']==0
    elif mode=='rewind':
        await p.get_by_test_id('replay-close').click()
        await p.get_by_label('Tuỳ chọn tin nhắn',exact=True).click()
        await p.get_by_role('button',name='Quay lại trước tin nhắn',exact=True).click()
        await p.get_by_test_id('dj-confirm-cut').click()
        await opener.wait_for(state='detached');assert not await p.get_by_test_id('replay-panel').count()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].turns.length===0",arg=KEY)
    else:
        other=await ctx.new_page();await other.goto('https://holysic.test/missing')
        # Hold the genuine durable-chat guard while an explicit add is already in flight.
        # A late guard completion must not append anything or reopen a retired evidence panel.
        await other.evaluate("""()=>{navigator.locks.request('holysic.ai.conversations.v1',async()=>{window.held=true;await new Promise(r=>window.release=r)});}""")
        await other.wait_for_function('window.held');await p.get_by_test_id('replay-add').click()
        await other.wait_for_function("async()=> (await navigator.locks.query()).pending.some(x=>x.name==='holysic.ai.conversations.v1')")
        if mode=='missed':await p.evaluate('window.delayEvents=true')
        if mode=='switch':await p.get_by_label('Cuộc trò chuyện mới',exact=True).click()
        elif mode=='erase':await other.evaluate("k=>localStorage.removeItem(k)",KEY)
        elif mode in ('revoke','missed'):await other.evaluate("k=>{const o=JSON.parse(localStorage.getItem(k));o.consents=[];localStorage.setItem(k,JSON.stringify(o))}",SETTINGS)
        elif mode=='history':await other.evaluate("k=>localStorage.removeItem(k)",HISTORY)
        else:await other.evaluate("k=>{const o=JSON.parse(localStorage.getItem(k));o.baseUrl='https://different.invalid/v1';localStorage.setItem(k,JSON.stringify(o))}",PROVIDER)
        await other.evaluate('window.release()');
        await p.get_by_test_id('replay-panel').wait_for(state='detached');await opener.wait_for(state='detached')
        assert await p.get_by_test_id('replay-add').count()==0
        assert len((await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',QUEUE))['queue'])==1
        if mode=='history':assert not await p.get_by_text('Repeated melody · Fixture artist',exact=True).count()
    assert len(calls)==2 and not errors,errors
    assert not egress[before:],egress[before:]
    print('PASS:',mode,'14 local occurrences,',len(res['tracks']),'wire labels, no extra transfers; 320px.',flush=True)
    await ctx.close()
async def run(root,exe,modes):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        try:
            for mode in modes:await scenario(b,root.resolve(),mode)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--case',choices=['approve','revoke','erase','recipient','history','missed','switch','rewind']);v=a.parse_args()
    asyncio.run(run(v.export,v.chromium,[v.case] if v.case else ['approve','revoke','erase','recipient','history','missed','switch','rewind']))
