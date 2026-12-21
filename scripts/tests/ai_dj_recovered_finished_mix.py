"""Real Chat: recover a finished musical task even if the final provider response never arrives.
No private data, real network, sign-in, autoplay, or native device. No fresh model request after reload.
python3 scripts/tests/ai_dj_recovered_finished_mix.py <web-export> --chromium /tmp/chromium
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote,parse_qs
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
from ai_dj_continue_goal_smoke import SEARCH,PROPOSE,row
NAMES=['Sớm trên ban công','Cơn mưa cuối phố','Một nhịp thở','Qua ô cửa nhỏ','Tháng tư dịu dàng']
ARTISTS=['Đỗ Hạ','Ban công','Hoài An','Bờ Đông','Mai Chi']
def fixture_track(i):
    return {**row(i),'trackName':NAMES[i-1],'artistName':ARTISTS[i-1]}
async def run(browser,root,case,out=None):
    ctx=await browser.new_context(viewport={'width':390,'height':844},service_workers='block')
    data=seed();data.pop(KEY,None)
    await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v))')
    bodies=[];gets=[];signals=[];errors=[]
    headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'}
    def invoke(tool,args):
        return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':str(len(bodies)),'type':'function','function':{'name':tool,'arguments':json.dumps(args)}}]}}]}
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=headers)
        if u.hostname=='itunes.apple.com':
            if parse_qs(u.query).get('term')==['jazz']:
                gets.append(u.path);return await r.fulfill(headers=headers,json={'resultCount':5,'results':[fixture_track(i) for i in range(1,6)]})
            return await r.fulfill(headers=headers,json={'resultCount':0,'results':[]})
        if u.hostname=='dj.invalid':
            body=r.request.post_data_json;bodies.append(body)
            results=[json.loads(m['content'])['result'] for m in body['messages'] if m['role']=='tool' and 'result' in json.loads(m['content'])]
            if not results:return await r.fulfill(headers=headers,json=invoke(SEARCH,{'queries':['jazz']}))
            if len(results)==1:return await r.fulfill(headers=headers,json=invoke(PROPOSE,{'trackIds':[t['id'] for t in results[0]['tracks']],'note':''}))
            assert results[-1]['accepted'] and results[-1]['trackCount']==5
            signals.append('host-complete')
            if case=='outage':return await r.abort('internetdisconnected')
            return await r.fulfill(headers=headers,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'No, not done','searched':False,'toolCallCount':0})}}]})
        return await r.abort()
    await ctx.route('**/*',route)
    async def open_page():
        p=await ctx.new_page();p.set_default_timeout(10000);p.on('pageerror',lambda e:errors.append(str(e)))
        await p.goto('https://holysic.test/')
        gate=p.get_by_text('Bỏ qua',exact=True)
        await gate.or_(p.get_by_label('Nói với AI DJ',exact=True)).first.wait_for()
        if await gate.is_visible():await gate.click()
        await p.get_by_label('Nói với AI DJ',exact=True).click();return p
    music="Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue_v|liked_tracks/.test(k)))"
    try:
        p=await open_page();before=await p.evaluate(music);await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Soạn cho mình 5 bài jazz.');await p.get_by_label('Gửi',exact=True).click()
        if case=='outage':await p.get_by_text('Chưa nhận được câu trả lời cuối.',exact=True).wait_for()
        else:await p.get_by_text('5/5 bài có thể xác minh',exact=False).wait_for()
        assert signals==['host-complete']
        await p.close();p=await open_page();card=p.get_by_test_id('dj-goal-progress');await card.wait_for()
        assert 'Đã giữ đủ 5/5' in await card.inner_text() and not await p.get_by_test_id('dj-continue-public-goal').count()
        assert not await p.get_by_test_id('dj-save-kept-mix').count()
        await card.get_by_test_id('dj-review-kept-tracks').click()
        labels=await card.get_by_test_id('dj-kept-tracks').inner_text()
        assert [x for x in labels.splitlines() if x in NAMES]==NAMES
        assert len(bodies)==3 and gets==['/search'] and await p.evaluate(music)==before
        if out and case=='outage':
            out.mkdir(parents=True,exist_ok=True);await card.scroll_into_view_if_needed()
            await p.screenshot(path=out/'DJ-da-giu-du-5-bai.png',animations='disabled')
        if case=='blocked':
            await p.evaluate("""()=>{const k='@holysic/preferences_v1',s=JSON.parse(localStorage.getItem(k));s.enabledModules={...s.enabledModules,itunes:false};localStorage.setItem(k,JSON.stringify(s));}""")
            await card.get_by_test_id('dj-save-kept-mix').click();await p.get_by_text('chưa lưu playlist.',exact=False).wait_for()
            assert await p.evaluate(music)==before
        else:
            await card.get_by_test_id('dj-save-kept-mix').evaluate("e=>{e.click();e.click();}")
            await p.get_by_test_id('dj-open-saved-playlist').wait_for()
            rows=await p.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/playlists_v1')||'[]').filter(p=>p.id.startsWith('pl-dj-chat-'))""")
            assert len(rows)==1 and rows[0]['trackIds']==['itunes-'+str(9100+i) for i in range(1,6)],rows
            await p.close();p=await open_page();await p.get_by_test_id('dj-open-saved-playlist').wait_for()
            assert not await p.get_by_test_id('dj-save-kept-mix').count()
        assert len(bodies)==3 and gets==['/search'] and not errors,(len(bodies),gets,errors)
        print('PASS',case,': fresh open → exact 5 ready, no further model/catalog; authorized Save only after review.')
    except BaseException:
        print('DIAG',case,len(bodies),gets,errors,(await p.locator('body').inner_text())[-1900:]);raise
    finally:await ctx.close()
async def run_all(root,chrome,out):
    async with async_playwright() as pw:
        br=await pw.chromium.launch(executable_path=chrome,args=['--no-sandbox'])
        for case in ['outage','settled','blocked']:await run(br,root.resolve(),case,out)
        await br.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--out',type=Path);v=a.parse_args();asyncio.run(run_all(v.export,v.chromium,v.out))
