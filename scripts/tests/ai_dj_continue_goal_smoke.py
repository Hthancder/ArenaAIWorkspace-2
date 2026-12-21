"""Actual Home → DJ → a partial card → an explicitly new, private-context-free search.
Run: python3 scripts/tests/ai_dj_continue_goal_smoke.py <web-export> --chromium /usr/bin/chromium
All providers, catalogue records and music storage here are synthetic."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote, parse_qs
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY
SEARCH='dj-search-catalogue'
PROPOSE='dj-propose-queue'
QUERY='Soạn cho mình đúng 5 bài jazz của 5 nghệ sĩ khác nhau, night jazz hoặc nu jazz.'
def row(i,artist=None):
    return dict(wrapperType='track',kind='song',trackId=9100+i,trackName='Test tune '+str(i),
                artistName='Performer '+str(artist or i),artistId=4100+(artist or i),trackTimeMillis=120000)

async def scenario(br,root,mode,relaunch=False):
    ctx=await br.new_context(viewport={'width':390,'height':720}, service_workers='block')
    data=seed();data.pop(KEY,None)
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    bodies=[];stages=[];queries=[];errors=[];started=False
    hdr={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'}
    def call(name,args):
        return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':'step'+str(len(bodies)),'type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}
    answer={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'FALSE COMPLETE','searched':False,'toolCallCount':0})}}]}
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=hdr)
        if u.hostname=='itunes.apple.com':
            q=parse_qs(u.query).get('term',[''])[0]
            rows=[]
            if q in ['night jazz','nu jazz']:
                queries.append(q)
                rows=([row(1),row(2),row(3)] if not started else
                    [row(2),row(6,1),row(4),row(5)] if mode=='grow' else [row(2),row(6,1)])
            return await r.fulfill(headers=hdr,json={'resultCount':len(rows),'results':rows})
        if u.hostname=='dj.invalid':
            body=r.request.post_data_json;bodies.append(body);messages=body['messages']
            continuation=any('verified tracks are already retained locally' in str(m.get('content','')) for m in messages)
            stages.append(continuation)
            log=[json.loads(m['content']) for m in messages if m['role']=='tool']
            unrelated=any(m['role']=='user' and m['content']=='Giải thích nhịp ba.' for m in messages)
            if unrelated:payload={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Mỗi ô nhịp chia thành ba phách.','searched':False,'toolCallCount':0})}}]}
            elif not log:payload=call(SEARCH,{'queries':['nu jazz' if continuation else 'night jazz']})
            elif len(log)==1 and 'result' in log[-1]:
                payload=call(PROPOSE,{'trackIds':[x['id'] for x in log[-1]['result'].get('tracks',[])],'note':''})
            else:payload=answer
            return await r.fulfill(headers=hdr,json=payload)
        return await r.abort()
    await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(15000);p.on('pageerror',lambda e:errors.append(str(e)))
    try:
        await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_label('Nói với AI DJ',exact=True).click()
        music="Object.fromEntries(Object.entries(localStorage).filter(([k])=>/queue|playlists|liked_tracks|listening_history/.test(k)))"
        before=await p.evaluate(music)
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(QUERY);await p.get_by_label('Gửi',exact=True).click()
        await p.get_by_text('Đã xác minh 3/5 bài',exact=False).wait_for();btn=p.get_by_test_id('dj-continue-public-goal')
        await btn.wait_for();assert 'Tìm tiếp 2 bài còn thiếu' in await btn.inner_text()
        original=len(bodies);assert queries==['night jazz'] and original>=3 and not any(stages)
        if relaunch:
            sessions=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY)
            checkpoint=sessions[0]['goalCheckpoint']
            assert [r['id'] for r in checkpoint['rows']]==['9101','9102','9103']
            assert not any(t in json.dumps(checkpoint) for t in ['://','Test note',QUERY])
            await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).click()
            await p.get_by_text('Đã giữ 3/5 bài',exact=True).wait_for()
            await p.get_by_test_id('dj-review-kept-tracks').click()
            rows=await p.get_by_test_id('dj-kept-tracks').inner_text()
            assert [x for x in rows.splitlines() if x.startswith('Test tune')]==['Test tune 1','Test tune 2','Test tune 3'],rows
            assert len(bodies)==original and queries==['night jazz'] and before==await p.evaluate(music)
            if mode=='unrelated':
                await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Giải thích nhịp ba.')
                await p.get_by_label('Gửi',exact=True).click()
                await p.get_by_text('Mỗi ô nhịp chia thành ba phách.',exact=True).wait_for()
                sessions=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY)
                assert 'goalCheckpoint' not in sessions[0]
                await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).click()
                await p.get_by_text('Mỗi ô nhịp chia thành ba phách.',exact=True).wait_for()
                assert not await btn.count() and not await p.get_by_test_id('dj-review-kept-tracks').count()
                assert len(bodies)==original+1 and queries==['night jazz'] and not errors and before==await p.evaluate(music)
                print('PASS unrelated new turn retired old checkpoint; no resurrected draft/requests on second reopen')
                return
        started=True
        if mode=='blocked':
            # Canonical change without an event: stale in-memory render must not send any request.
            await p.evaluate("""()=>{const k='@holysic/preferences_v1',prefs=JSON.parse(localStorage.getItem(k)||'{}');
              prefs.blacklist={tracks:[{id:'itunes-9101',title:'Test tune 1',artist:'Performer 1'}],artists:[]};localStorage.setItem(k,JSON.stringify(prefs));}""")
        await btn.click()
        if mode=='blocked':
            await p.get_by_text('Bản mix hoặc quyền truy cập đã thay đổi.',exact=False).wait_for()
            assert len(bodies)==original and queries==['night jazz']
        else:
            if mode=='grow':
                await p.get_by_text('Đã xác minh 5/5 bài',exact=False).wait_for()
                card=p.get_by_test_id('dj-mix-card').last
                await card.get_by_test_id('dj-mix-tracklist').click()
                lines=(await card.inner_text()).splitlines();assert [x for x in lines if x.startswith('Test tune')][:5]==['Test tune '+str(i) for i in range(1,6)],lines
                assert 'Test tune 6' not in lines and await p.get_by_test_id('dj-mix-card').count()==(1 if relaunch else 2)
            else:
                await p.get_by_text('Lượt này chưa bổ sung được bài nào.',exact=False).wait_for()
                assert await p.get_by_test_id('dj-mix-card').count()==(0 if relaunch else 1)
            new=[b for b,c in zip(bodies,stages) if c];assert len(new)>=3 and len(bodies)==original+len(new)
            first=new[0];assert [m['content'] for m in first['messages'] if m['role']=='user']==[QUERY]
            assert set(x['function']['name'] for x in first.get('tools',[]))=={SEARCH,PROPOSE}
            assert not any(t in json.dumps(first) for t in ['Test tune 1','Test tune 2','Test tune 3','Keep instrumental picks','approved-list'])
            assert queries==['night jazz','nu jazz'] and not await btn.count()
        assert before==await p.evaluate(music) and not await p.get_by_text('FALSE COMPLETE').count() and not errors,(mode,errors)
        print('PASS actual Chat', 'reloaded' if relaunch else 'mounted',mode,'provider POSTs (before, after):',original,len(bodies)-original, 'catalogue:',queries)
    except BaseException:
        print('DIAG',mode,queries,len(bodies),stages,errors,(await p.locator('body').inner_text())[-2300:]);raise
    finally:await ctx.close()
async def run(root,exe,relaunch=False):
    async with async_playwright() as pw:
        br=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
        try:
            for mode in (['grow','no_extra','blocked','unrelated'] if relaunch else ['grow','no_extra','blocked']):await scenario(br,root.resolve(),mode,relaunch)
        finally:await br.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--relaunch',action='store_true');q=a.parse_args();asyncio.run(run(q.export,q.chromium,q.relaunch))
