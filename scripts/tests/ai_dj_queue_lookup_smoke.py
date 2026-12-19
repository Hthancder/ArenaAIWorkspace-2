"""Real Chat → scoped queue find → correlated result. No network, real credentials, or playback."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
QUEUE='@holysic/playback_session_v1'
PREF='@holysic/preferences_v1'
ASK='Trong hàng chờ còn mấy bản Bên hiên vắng, sau mỗi bản là bài nào?'
TITLE='Bên hiên vắng'
def tr(i,name,album='',artist='Đèn'):
    return dict(id='private-queue-id-'+str(i),title=name,artist=artist,album=album,source='itunes',artworkUrl='',durationSec=180)
def reply(msg):
    return {'choices':[{'index':0,'finish_reason':'stop','message':{'content':json.dumps(dict(reply=msg,searched=False,toolCallCount=1),ensure_ascii=False)}}]}
async def check(browser,root,mode):
    ctx=await browser.new_context(viewport={'width':390,'height':750},service_workers='block')
    page=await ctx.new_page();page.set_default_timeout(14000);wire=[];other=[];errors=[]
    data=seed();data.pop(KEY,None); data['@holysic/playlists_v1']=[]
    settings=data[SETTINGS]
    if mode!='off':
        settings['remoteDataCategories'].append('playback_context')
        next(r for r in settings['consents'] if r['featureId']=='ai-dj-agent')['categories'].append('playback_context')
    rows=[tr(0,'Current control'),*[tr(i,'Private unrelated '+str(i)) for i in range(1,9)],tr(9,TITLE,'Studio'),tr(10,'Hidden middle',artist='Blocked'),
       tr(11,'Sau Studio'),tr(12,'Private unrelated 12'),tr(13,TITLE,'Live'),tr(14,'Sau Live')]
    duration=mode in ('duration','duration-revoke')
    if duration: rows[-1]['durationSec']=0
    data[QUEUE]=dict(queue=rows,index=0,positionSec=17,shuffle=duration,repeat='OFF')
    data[PREF]=dict(blacklist={'artists':['Blocked'],'tracks':[]})
    await page.add_init_script('if (!localStorage.getItem('+json.dumps(SETTINGS)+')) for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));')
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file(): return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,OPTIONS'}
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
                m=r.request.post_data_json;wire.append(m)
                if len(wire)==1:
                    tools={t['function']['name']:t['function'] for t in m.get('tools',[])}
                    if mode=='off':assert 'dj-read-queue' not in tools;return await r.fulfill(headers=h,json=reply('Không đọc hàng chờ.'))
                    q=tools['dj-read-queue']['parameters'];assert 'find' in q['properties']['view']['enum'] and 'query' in q['required']
                    if mode in ('revoke','duration-revoke'):
                        await page.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.remoteDataCategories=s.remoteDataCategories.filter(c=>c!=='playback_context');localStorage.setItem(k,JSON.stringify(s))}""",SETTINGS)
                    fn=dict(name='dj-read-queue',arguments=json.dumps(dict(view='find',query=TITLE if mode!='ungrounded' else 'Private unrelated')))
                    if duration: fn['arguments']=json.dumps(dict(view='duration',query=''))
                    return await r.fulfill(headers=h,json={'choices':[{'index':0,'finish_reason':'tool_calls','message':{'tool_calls':[dict(id='queue-call',type='function',function=fn)]}}]})
                assert len(wire)==2
                tool=next(t for t in m['messages'] if t['role']=='tool');assert tool['tool_call_id']=='queue-call'
                payload=json.loads(tool['content'])['result'];assert payload['tracks']==[]
                if duration:
                    assert payload['duration']==dict(known=2160,unknown=1,skipped=1,variableOrder=True),payload
                    assert set(payload)=={'tracks','duration'}
                    return await r.fulfill(headers=h,json=reply('Đây là phần hàng chờ còn lại.'))
                z=payload['lookup']
                if mode=='ungrounded':assert z=={'status':'query_required'};msg='Cần cụm từ bạn vừa nêu.'
                else:
                    assert (z['status'],z['matchCount'],z['complete'],z['variableOrder'])==('ok',2,True,False),z
                    assert [(a['position'],a['track']['album'],a['next']['title']) for a in z['matches']]==[(9,'Studio','Sau Studio'),(12,'Live','Sau Live')],z
                    assert all(set(a)=={'position','track','next'} for a in z['matches'])
                    assert all(x not in tool['content'] for x in ['Hidden middle','private-queue-id','Private unrelated','Current control'])
                    msg='Bản Studio ở vị trí 9, sau đó là Sau Studio. Bản Live ở vị trí 12, sau đó là Sau Live.'
                if mode in ('ok','ungrounded'):
                    # The local tool result already exists. Hold the next synthetic POST so we
                    # can inspect the real in-flight label before the model answers in words.
                    hint='2 vị trí khớp trong hàng chờ' if mode=='ok' else 'Chưa có từ khóa phù hợp'
                    await expect(page.get_by_test_id('dj-last-milestone')).to_contain_text(hint,timeout=9000)
                    activity=page.get_by_test_id('dj-tool-receipt').last
                    await activity.focus();await activity.press('Enter')
                    await page.get_by_text(hint,exact=True).wait_for()
                    detail=await activity.locator('..').inner_text()
                    assert all(k not in detail for k in [TITLE,'Sau Studio','Private unrelated','private-queue-id']), detail
                    await activity.press('Enter')
                return await r.fulfill(headers=h,json=reply(msg))
            other.append((u.hostname,u.path));return await r.abort()
        except Exception as e:errors.append(str(e));return await r.fulfill(status=500,body='fixture error')
    await ctx.route('**/*',route);await page.goto('https://holysic.test/')
    skip=page.get_by_text('Bỏ qua',exact=True);home=page.get_by_label('Nói với AI DJ',exact=True);await skip.or_(home).first.wait_for()
    if await skip.is_visible():await skip.click()
    await home.click()
    question='Hãy đo thời lượng hàng chờ và giải thích phần chưa rõ.' if duration else 'What comes after Bên hiên vắng in my queue?' if mode=='english' else ASK
    await page.get_by_label('Tin nhắn cho DJ',exact=True).fill(question)
    snap="""([q,k])=>{const s=JSON.parse(localStorage.getItem(q));return JSON.stringify([s.queue.map(t=>t.id),s.index,s.positionSec,localStorage.getItem(k)])}"""
    keys=[QUEUE,'@holysic/playlists_v1'];prior=await page.evaluate(snap,keys);io=len(other);await page.get_by_label('Gửi',exact=True).click()
    if mode in ('revoke','duration-revoke'):
        await page.wait_for_timeout(1700);assert len(wire)==1,(errors,len(wire))
    else:
        text='Không đọc hàng chờ.' if mode=='off' else 'Cần cụm từ bạn vừa nêu.' if mode=='ungrounded' else 'Bản Studio ở vị trí 9, sau đó là Sau Studio. Bản Live ở vị trí 12, sau đó là Sau Live.'
        if duration: text='Đây là phần hàng chờ còn lại.'
        try:await page.get_by_text(text,exact=True).wait_for()
        except:print(mode,errors,len(wire),await page.locator('body').inner_text());raise
    if mode in ('ok','ungrounded'):
        # The finished transcript/history never inherits a private per-step match count.
        await page.get_by_test_id('dj-stop-run').wait_for(state='detached')
        activity=page.get_by_test_id('dj-tool-receipt').last
        if await activity.count():
            await activity.click()
            detail=await activity.locator('..').inner_text()
            assert 'vị trí khớp trong hàng chờ' not in detail and 'Chưa có từ khóa phù hợp' not in detail,detail
        turns=await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).flatMap(s=>s.turns)",KEY)
        assert all('dj-read-queue' not in json.dumps(t.get('localActivity') or t.get('trace') or {}) for t in turns), turns
    if mode in ('ok','english'):
        card=page.get_by_test_id('dj-queue-matches')
        await card.wait_for()
        assert await card.get_by_test_id('dj-locate-queue-match').count()==2
        selected='Live' if mode=='ok' else 'Studio'
        await card.get_by_test_id('dj-locate-queue-match').filter(has_text=selected).click()
        focused=page.get_by_test_id('queue-focused-match')
        await focused.wait_for()
        assert await focused.get_by_text(TITLE,exact=True).count()==1
        await expect(focused).to_be_in_viewport()
        # The two identically named rows occupy distinct actual positions, with a blocked row
        # before the second. Only one row can be highlighted for a single review action.
        assert await focused.count()==1
        assert (await focused.get_attribute("aria-label")).endswith(selected)
        if mode=='ok':
            await page.set_viewport_size(dict(width=320,height=700))
            await page.get_by_role('button',name='Tìm trong hàng chờ',exact=True).click()
            search=page.get_by_label('Tìm bài trong hàng chờ',exact=True)
            status=page.get_by_test_id('queue-find-status')
            await search.fill('ben hien vang')
            await expect(status).to_have_text('Kết quả 1/2')
            await expect(focused).to_have_attribute('aria-label',TITLE+' · Đèn · Studio')
            # In a short row the distinguishing album comes first visually.
            # Verify both the exact spoken identity above and this row's actual labels.
            await expect(focused.get_by_text(TITLE,exact=True)).to_be_visible()
            await expect(focused.get_by_text('Studio · Đèn',exact=True)).to_be_visible()
            await page.get_by_label('Kết quả tiếp theo',exact=True).click()
            await expect(status).to_have_text('Kết quả 2/2')
            await expect(focused).to_have_attribute('aria-label',TITLE+' · Đèn · Live')
            await expect(focused.get_by_text('Live · Đèn',exact=True)).to_be_visible()
            await expect(focused).to_be_in_viewport()
            await page.get_by_label('Kết quả trước',exact=True).click()
            await expect(status).to_have_text('Kết quả 1/2')
            await search.fill('ben hien live')
            await expect(status).to_have_text('Kết quả 1/1')
            await expect(focused).to_have_attribute('aria-label',TITLE+' · Đèn · Live')
            await expect(focused.get_by_text('Live · Đèn',exact=True)).to_be_visible()
            await search.fill('absent track')
            await expect(status).to_have_text('Không có bài khớp')
            await expect(page.get_by_label('Kết quả tiếp theo',exact=True)).to_be_disabled()
            await page.get_by_label('Đóng tìm trong hàng chờ',exact=True).click()
            await expect(search).to_have_count(0)
        assert len(wire)==2
    elif mode=='duration':
        card=page.get_by_test_id('dj-queue-timing-card')
        for label in ['36:00 đã biết','1 bài chưa rõ thời lượng','1 bài bị bỏ qua','Trộn hoặc lặp có thể đổi lượt phát.']:
            await expect(card.get_by_text(label,exact=True)).to_be_visible()
        await card.get_by_role('button',name='Mở hàng chờ',exact=True).click()
        await page.get_by_text('Hàng chờ phát',exact=True).wait_for()
        assert len(wire)==2
    elif mode=='late-revoke':
        card=page.get_by_test_id('dj-queue-matches')
        await card.wait_for()
        await page.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.remoteDataCategories=s.remoteDataCategories.filter(c=>c!=='playback_context');localStorage.setItem(k,JSON.stringify(s))}""",SETTINGS)
        await card.get_by_test_id('dj-locate-queue-match').first.click()
        await page.get_by_text('Hàng chờ hoặc quyền đã đổi. Hãy tìm lại trong hàng chờ.',exact=True).wait_for()
        assert not await page.get_by_test_id('queue-focused-match').count()
    else:
        assert not await page.get_by_test_id('dj-queue-matches').count()
    assert not errors and (await page.evaluate(snap,keys))==prior,(errors,await page.evaluate(snap,keys),prior)
    assert not [(h,p) for h,p in other[io:] if h in ('itunes.apple.com','media.invalid')],other[io:]
    if mode in ('ok','duration'):
        await page.reload()
        await home.click()
        assert not await page.get_by_test_id('dj-queue-matches').count()
        assert not await page.get_by_test_id('dj-queue-timing-card').count()
    print('PASS actual Chat',mode, len(wire),'provider POST(s); no queue, playlist or playback change.')
    await ctx.close()
async def main(root,chromium):
    async with async_playwright() as p:
        b=await p.chromium.launch(headless=True,executable_path=chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in ('ok','english','ungrounded','off','revoke','late-revoke','duration','duration-revoke'):await check(b,root.resolve(),mode)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium',default='/tmp/chromium');args=ap.parse_args();asyncio.run(main(args.root,args.chromium))
