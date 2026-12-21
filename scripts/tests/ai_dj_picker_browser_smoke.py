"""Offline Chromium: actual playlist/track actions, one-shot disclosure and recipient changes."""
import argparse, asyncio, json, mimetypes, re, time
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
CONFIG='@holysic/ai/custom_provider_v1'
LIB='@holysic/playlists_v1'
TITLE='Sky Lantern'; ARTIST='Amber Ensemble'; LIST='Private Sunday List'
Q='What makes this interesting?'
async def run(root,chromium):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium,args=['--no-sandbox'])
        ctx=await browser.new_context(viewport={'width':420,'height':900},service_workers='block')
        fixtures=seed();track=dict(id='file:///private/local-only-918',title=TITLE,artist=ARTIST,source='local',artworkUrl='',durationSec=180)
        fixtures[LIB][0].update(name=LIST,tracks=[track],trackIds=[track['id']]);fixtures[LIB].append(dict(fixtures[LIB][0],name='Other Private List',id='dont-reveal-222'))
        await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(fixtures)+'))localStorage.setItem(k,JSON.stringify(v));')
        # Capture accidental playback, including a held row being mistaken for Play.
        await ctx.add_init_script("window.auditPlayCalls=0;const originalPlay=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.auditPlayCalls++;return originalPlay.call(this)};")
        captured=[];catalog=[]
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            if u.hostname in ('dj.invalid','changed.invalid'):
                h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
                if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                captured.append(r.request.post_data_json);return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Answer '+str(len(captured)),'searched':False,'toolCallCount':0})}}]})
            catalog.append(r.request.url);await r.abort()
        await ctx.route('**/*',route)
        p=await ctx.new_page();p.set_default_timeout(9000);await p.goto('https://holysic.test/')
        skip=p.get_by_text('Bỏ qua',exact=True);await skip.click()
        before=await p.evaluate("k=>localStorage.getItem(k)",LIB)
        state=lambda: p.evaluate("()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playback_session|queue/.test(k)))")
        before_player=await state()
        async def enter(kind):
            await p.get_by_text('Thư viện',exact=True).last.click()
            await p.get_by_label(re.compile('^'+LIST+',')).first.click()
            if kind=='track':
                row=p.get_by_text(TITLE,exact=True).last;await row.scroll_into_view_if_needed();box=await row.bounding_box();await p.mouse.move(box['x']+5,box['y']+5);await p.mouse.down();await p.wait_for_timeout(600);await p.mouse.up()
                await p.get_by_test_id('track-discover').click()
                await p.get_by_text('Hỏi DJ về bài này',exact=True).click()
            else:await p.get_by_label('Tuỳ chọn playlist',exact=True).click(); await p.get_by_text('Hỏi DJ về playlist này',exact=True).click()
            chip=p.get_by_test_id('ai-dj-picked-chip');await chip.wait_for()
            await chip.get_by_text(re.compile('https://dj.invalid/v1')).wait_for()
            assert (TITLE if kind=='track' else LIST) in await chip.inner_text()
        async def send(scope):
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(Q)
            await p.get_by_label('Gửi câu hỏi kèm mục này' if scope else 'Gửi',exact=True).click()
        async def close():await p.get_by_label('Đóng',exact=True).last.click()
        for kind in ('playlist','track'):
            n=len(captured);await enter(kind);assert len(captured)==n
            await send(True);await p.get_by_text('Answer '+str(n+1),exact=True).wait_for()
            assert len(captured)==n+1 and not captured[-1].get('tools')
            msg=json.loads(captured[-1]['messages'][-1]['content'])
            assert msg==dict(question=Q,selectedItem=dict(kind=kind,title=LIST) if kind=='playlist' else dict(kind=kind,title=TITLE,artist=ARTIST))
            wire=json.dumps(captured[-1]); assert all(k not in wire for k in ['Other Private List','local-only-918','Earlier instruction','dont-reveal-222',TITLE if kind=='playlist' else LIST])
            await close()
        await enter('playlist');await p.get_by_test_id('ai-dj-remove-picked').click();await send(False)
        await p.get_by_text('Answer 3',exact=True).wait_for();assert all(x not in json.dumps(captured[-1]) for x in (LIST,TITLE,'Answer 1','Answer 2'));await close()
        await enter('playlist');await close();await p.get_by_label('Nói với AI DJ',exact=True).click();assert not await p.get_by_test_id('ai-dj-picked-chip').count();await close()
        for fresh in ('recipient','revoked'):
            await enter('track');await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(Q)
            k=CONFIG if fresh=='recipient' else SETTINGS
            await p.evaluate("""([k,mode])=>{let v=JSON.parse(localStorage.getItem(k));if(mode==='recipient')v.baseUrl='https://changed.invalid/v1';else v.consents=[];localStorage.setItem(k,JSON.stringify(v));}""",[k,fresh])
            await p.get_by_label('Gửi câu hỏi kèm mục này',exact=True).click()
            await p.get_by_text(re.compile('Nơi nhận đã đổi|đồng ý|quyền',re.I)).last.wait_for()
            assert len(captured)==3
            await p.evaluate('(arg)=>localStorage.setItem(arg[0],JSON.stringify(arg[1]))',[k,fixtures[k]])
            await close()
        await enter('playlist');await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(Q)
        await p.evaluate("k=>{let xs=JSON.parse(localStorage.getItem(k));xs[0].name='Renamed elsewhere';localStorage.setItem(k,JSON.stringify(xs))}",LIB)
        await p.get_by_label('Gửi câu hỏi kèm mục này',exact=True).click();await p.get_by_text('Mục đã thay đổi hoặc bị chặn. Hãy chọn lại.',exact=True).wait_for()
        assert len(captured)==3;await p.evaluate('arg=>localStorage.setItem(arg[0],arg[1])',[LIB,before])
        await close();await enter('track')
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(Q)
        await p.evaluate("([id,title,artist])=>{const k='@holysic/preferences_v1';let v=JSON.parse(localStorage.getItem(k)||'{}');v.blacklist={tracks:[{id,title,artist}],artists:[]};localStorage.setItem(k,JSON.stringify(v));}",[track['id'],TITLE,ARTIST])
        await p.get_by_label('Gửi câu hỏi kèm mục này',exact=True).click();await p.get_by_text('Mục đã thay đổi hoặc bị chặn. Hãy chọn lại.',exact=True).wait_for()
        assert len(captured)==3 and await p.evaluate("k=>localStorage.getItem(k)",LIB)==before
        assert not any(any(token in x for token in (TITLE,LIST,'Private%20Sunday','local-only-918')) for x in catalog)
        assert await p.evaluate('window.auditPlayCalls')==0 and await state()==before_player,'opening an Ask changed playback'
        await browser.close();print('PASS: both actual Ask DJ entry points, exact scoped request, no tools, removal, close, recipient switch, revocation, rename, and track block')
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');args=a.parse_args();asyncio.run(run(args.export.resolve(),args.chromium))
