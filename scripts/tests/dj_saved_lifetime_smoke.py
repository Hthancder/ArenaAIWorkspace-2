"""Real Chat and second browser tab; synthetic saved recordings and intercepted network only.
python -B scripts/tests/dj_saved_lifetime_smoke.py WEB_EXPORT --chromium PATH
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, expect
from dj_agent31_audit import (fixture, HOST, KEY, PREF, PROVIDER, QUEUE, HEADERS, SEARCH, PROPOSE,
                              correlated, song, tool_frames, LIBRARY)

LIKES='@holysic/liked_tracks_v1'
SAVED='dj-find-saved-tracks'
TITLE='Đường về'
MODES=('before-read','public-gap','return-gap','idle-like','idle-playlist','replace-playlist',
       'rename-playlist','silent-queue','silent-play','silent-save','unrelated','reopen','reuse')

async def scenario(browser,root,mode,resp,out):
    ctx=await browser.new_context(viewport=dict(width=390,height=844),service_workers='block',reduced_motion='reduce')
    data=fixture('library',resp)
    data[PREF].update(onboarded=True,minimalHintSeen=True)
    data['@holysic/app_meta_v1']=dict(schema=1,highestSchema=1,build='dev+dev',version='1.0.0-beta.1',
                                      firstSeenAt=1,lastLaunchAt=2,launches=2,log=[])
    # Same ID is also in a different collection: it cannot rescue a withdrawn recording.
    records=data[LIKES]
    data[LIBRARY]=[dict(id='p-muted',name='Sân ga',tracks=records,trackIds=[t['id'] for t in records],createdAt=13,updatedAt=14)]
    islist=mode.endswith('-playlist')
    question='Từ '+('playlist Sân ga' if islist else 'bài đã thích')+' và night jazz, soạn đúng 3 bài nghe thử.'
    await ctx.add_init_script("""if(!localStorage.getItem('lease-fix')){
        localStorage.setItem('lease-fix','1');
        for(const [k,v] of Object.entries("""+json.dumps(data)+"""))localStorage.setItem(k,JSON.stringify(v))}
        window.plays=0;const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){window.plays++;return play.apply(this,arguments)};""")
    p=await ctx.new_page()
    p.set_default_timeout(18000)
    wire=[]; errors=[]; titles=[]; queries=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    test=p.get_by_test_id
    label=lambda text:p.get_by_label(text,exact=True)
    card=test('dj-mix-card')
    async def shot(tag):
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=out/(mode+'-'+tag+'.png'),animations='disabled')
    async def mutate(page):
        await page.evaluate("""([key,mode])=>{
          let records=JSON.parse(localStorage.getItem(key));
          if(mode==='replace-playlist')records[0].createdAt+=1;
          else if(mode==='rename-playlist')records[0].name='Khác';
          else if(mode==='unrelated')records[0].description='No connection to this request';
          else records=[];
          localStorage.setItem(key,JSON.stringify(records));
        }""",[LIBRARY if islist or mode=='unrelated' else LIKES,mode])
    async def route(r):
        try:
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                if u.path=='/peer':return await r.fulfill(content_type='text/html',body='second window')
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query).get('term',[''])[0]
                assert TITLE not in q and 'Sân ga' not in q
                if q!='night jazz':return await r.abort()
                queries.append(q)
                if mode=='public-gap':await mutate(peer)
                return await r.fulfill(headers=HEADERS,json=dict(resultCount=4,results=[song(i) for i in range(4)]))
            if u.hostname!='dj.invalid':
                assert r.request.method!='POST'
                return await r.abort()
            body=r.request.post_data_json
            wire.append(body)
            text=json.dumps(body,ensure_ascii=False)
            assert 'p-muted' not in text and 'private-queue-id-' not in text and 'localIdentity' not in text
            titles.append(TITLE in text)
            n=len(wire)
            assert n<=7
            trace=correlated(body,resp)
            if n==1:
                if mode=='before-read':await mutate(peer)
                args=dict(collection='playlist' if islist else 'liked',playlistName='Sân ga' if islist else '',
                          query='',artist='',album='',minSeconds=0,maxSeconds=0,order='original')
                call=('saved',SAVED,args)
            elif n==2:
                assert trace['saved']['result']['tracks'][0]['title']==TITLE
                call=('public',SEARCH,dict(queries=['night jazz']))
            elif n==3:
                tracks=trace['saved']['result']['tracks'][:1]+trace['public']['result']['tracks'][:2]
                call=('mix',PROPOSE,dict(trackIds=[t['id'] for t in tracks],note=''))
            elif n==5 and mode=='reuse':
                call=('prev','dj-last-proposal',dict(view='positions',positions=[1]))
            else:
                if n==4 and mode=='return-gap':await mutate(peer)
                if n==6 and mode=='reuse':assert trace['prev']['result']['tracks'][0]['title']==TITLE
                reply='Anh thử nghe '+TITLE+' nhé.' if n==4 else 'Chào anh.'
                payload=json.dumps(dict(reply=reply,searched=False,toolCallCount=0),ensure_ascii=False)
                answer=dict(status='completed',output=[dict(type='message',role='assistant',
                    content=[dict(type='output_text',text=payload)])]) if resp else dict(
                    choices=[dict(finish_reason='stop',message=dict(role='assistant',content=payload))])
                return await r.fulfill(headers=HEADERS,json=answer)
            return await r.fulfill(headers=HEADERS,content_type='text/event-stream',body=tool_frames([call],resp))
        except Exception as exc:
            errors.append(repr(exc))
            await r.fulfill(status=500,headers=HEADERS,body='fixture mismatch')
    async def send(text):
        before=len(wire)
        await label('Tin nhắn cho DJ').fill(text)
        await label('Gửi').click()
        for _ in range(120):
            if len(wire)>before and not await test('dj-stop-run').count():return
            await p.wait_for_timeout(100)
        raise AssertionError(('no completion',len(wire),errors))
    async def player():
        return await p.evaluate("""k=>{const {queue,index,positionSec,shuffle,repeat}=JSON.parse(localStorage.getItem(k));
            return {queue,index,positionSec,shuffle,repeat,plays:window.plays}}""",QUEUE)
    try:
        await ctx.route('**/*',route)
        await p.goto(HOST)
        await label('Nói với AI DJ').click()
        peer=await ctx.new_page()
        await peer.goto(HOST+'peer')
        await p.bring_to_front()
        before=await player()
        await send(question)
        interrupted={'before-read':1,'public-gap':2,'return-gap':4}
        if mode in interrupted:
            assert len(wire)==interrupted[mode] and not await card.count(),(len(wire),errors)
            await expect(p.get_by_role('dialog').last).not_to_contain_text(TITLE)
            assert TITLE not in (await p.evaluate('k=>localStorage.getItem(k)',KEY) or '')
            if mode=='before-read':assert titles==[False]
            await shot('stopped')
        else:
            await expect(card).to_contain_text(TITLE)
            assert len(wire)==4 and not titles[0] and titles[1]
            if mode=='reuse':
                await send('Bài thứ nhất trong bản vừa rồi tên gì?')
                assert len(wire)==6 and not titles[4] and titles[5],(len(wire),titles)
            elif mode=='reopen':
                await mutate(peer)
                await expect(card).to_have_count(0)
                await p.reload()
                await label('Nói với AI DJ').click()
                await expect(card).to_have_count(0)
                await send('Chào Miu.')
                assert len(wire)==5 and not titles[-1]
            elif mode=='unrelated':
                await mutate(peer)
                await p.wait_for_timeout(350)
                await expect(card).to_contain_text(TITLE)
            else:
                if mode.startswith('silent-'):
                    action=mode.split('-')[-1]
                    if action!='queue':await test('dj-mix-options').click()
                    await mutate(p)
                    await test('dj-mix-'+action).click()
                else:await mutate(peer)
                await expect(card).to_have_count(0)
                await expect(p.get_by_role('dialog').last).not_to_contain_text(TITLE)
                assert len(wire)==4
                if mode=='silent-save':assert await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',LIBRARY)==data[LIBRARY]
                if mode=='idle-like':await shot('retired')
        assert await player()==before
        assert not errors and queries==([] if mode=='before-read' else ['night jazz']),(errors,queries)
        print('PASS',mode,'Responses' if resp else 'Chat',len(wire),'POST',flush=True)
    except Exception:
        print('FAIL',mode,len(wire),errors,titles,queries,(await p.locator('body').inner_text())[-620:])
        await shot('failed')
        raise
    finally:
        await ctx.close()

async def run(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in a.modes or MODES:
                await scenario(browser,a.web.resolve(),mode,MODES.index(mode)%2==1,a.out)
        finally:await browser.close()

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('web',type=Path)
    cli.add_argument('--chromium')
    cli.add_argument('--out',type=Path)
    cli.add_argument('--modes',nargs='+',choices=MODES)
    asyncio.run(run(cli.parse_args()))
