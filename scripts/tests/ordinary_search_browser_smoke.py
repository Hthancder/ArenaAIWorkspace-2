"""Offline-network Chromium: real WAV import/download, protected queries, and ordinary catalogue degradation.
python scripts/tests/ordinary_search_browser_smoke.py <Expo web export> [--chromium path] [--case device|catalogue|reconnect]
"""
import argparse,asyncio,base64,io,json,mimetypes,re,time,wave
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,unquote,unquote_plus
from playwright.async_api import async_playwright, Error as BrowserError

HOST='https://holysic.test';DKEY='@holysic/downloads_v1';PH='Bài hát, nghệ sĩ, album…'
ART='Đặng Ngọc';ONLY='Đường về quê';TWIN='Đồi xa';LIVE='Đồi xa (Live)';MISSING='Đêm mất dấu'
def wav():
    out=io.BytesIO()
    with wave.open(out,'wb') as w:w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000);w.writeframes(b'\0\0'*8000*4)
    return out.getvalue()

async def run(root,binary,case):
    queries=[];held=asyncio.Event();release=asyncio.Event();allow_retry=False;errors=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=binary,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        ctx=await browser.new_context(viewport={'width':420,'height':900},service_workers='block',accept_downloads=False)
        p=await ctx.new_page();p.set_default_timeout(12000)
        await ctx.add_init_script("""window.webAttempts=[];const f=window.fetch;window.fetch=function(u,o){window.webAttempts.push(String(u?.url||u)+' '+(o?.body||''));return f.apply(this,arguments)};
        window.mediaStarts=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){
          window.lastSearchMedia=this;this.addEventListener('playing',()=>window.mediaStarts.push(this.currentSrc||this.src),{once:true});return play.apply(this,arguments)};""")
        async def route(r):
            u=urlsplit(r.request.url);q=parse_qs(u.query);cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
            try:
                if u.hostname=='holysic.test':
                    if u.path=='/test-seed':return await r.fulfill(content_type='text/html',body='<title>Offline fixture installation</title>')
                    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                    return await r.fulfill(status=404,body='')
                if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=cors)
                if u.hostname=='itunes.apple.com' and u.path=='/search':
                    term=q.get('term',[''])[0];entity=q.get('entity',[''])[0];queries.append((term,entity))
                    if term=='fixture slow':held.set();await release.wait()
                    if (term=='fixture, partial' and entity=='album') or (term=='fixture total' and not allow_retry):
                        return await r.fulfill(status=503,headers=cors,json={'error':'offline fixture'})
                    title={'fixture, partial':'Retained public track','fixture total':'Recovered public track','fixture slow':'Old held result',
                        'fixture second':'Current public result'}.get(term)
                    rows=[dict(trackId=730011,wrapperType='track',kind='song',trackName=title,artistName='Public Artist',
                        trackTimeMillis=180000,previewUrl='https://audio-ssl.itunes.apple.com/fixture.m4a')] if title and entity=='song' else []
                    return await r.fulfill(headers=cors,json={'resultCount':len(rows),'results':rows})
                return await r.abort()
            except BrowserError:
                if q.get('term')!=['fixture slow']:raise
        await ctx.route('**/*',route)
        try:
            await p.goto(HOST+'/test-seed')
            if case=='device':
                data={};payload=wav()
                for i,title in enumerate([ONLY,TWIN,LIVE,MISSING],1):
                    id=('lf:'+ART+' - '+TWIN+'.wav') if title==TWIN else 'itunes-case-'+str(i)
                    t=dict(id=id,title=title,artist=ART,artists=[ART],source='local' if title==TWIN else 'itunes',artworkUrl='',durationSec=4,streamUrl='https://media.invalid/forbidden.wav')
                    data[id]=dict(track=t,localUri='blob:dead-session',sizeBytes=len(payload),qualityLabel='WAV',downloadedAt=int(time.time()*1000))
                await p.evaluate("""async ([key,data,bytes])=>{localStorage.setItem(key,JSON.stringify(data));const c=await caches.open('holysic-offline-audio-v1');
                  const buf=Uint8Array.from(atob(bytes),ch=>ch.charCodeAt(0));for(const id of Object.keys(data).slice(0,3))await c.put('/__holysic_offline__/'+id.replace(/[^a-zA-Z0-9_-]/g,'_'),new Response(buf,{headers:{'Content-Type':'audio/wav'}}));}""",[DKEY,data,base64.b64encode(payload).decode()])
            await p.goto(HOST);await p.get_by_text('Bỏ qua',exact=True).click()
            if case=='device':
                await p.get_by_role('tab',name='Thư viện',exact=True).click();await p.get_by_label('Nhạc trên máy',exact=True).click()
                async with p.expect_file_chooser() as event:await p.get_by_text('Chọn tệp…',exact=True).click()
                await (await event.value).set_files({'name':ART+' - '+TWIN+'.wav','mimeType':'audio/wav','buffer':payload})
                await p.get_by_text(TWIN,exact=True).filter(visible=True).last.wait_for();await p.get_by_label('Quay lại',exact=True).click()
            await p.get_by_role('tab',name='Tìm kiếm',exact=True).click();inp=p.get_by_test_id('music-search-input');await inp.wait_for()
            menu=p.get_by_test_id('search-scope-menu')
            assert not await p.get_by_test_id('search-scope-all').count()
            assert not await p.get_by_test_id('search-scope-device').count()
            assert not await p.get_by_test_id('search-source-itunes').count()
            async def choose(option):
                await menu.click()
                assert not await p.get_by_test_id('search-source-deezer').count()
                # The multi-source picker stages its selection until Apply. A
                # private query instead uses an explicit one-tap audience decision.
                apply=p.get_by_test_id('search-apply')
                staged=await apply.is_visible()
                await p.get_by_test_id(option).click()
                if staged:await apply.click()
                await p.get_by_test_id(option).wait_for(state='detached')
            if case=='reconnect':
                # No external hosts: count both attempted fetches and intercepted broker searches.
                canary='session nocturne canary'
                await choose('search-source-itunes')
                await ctx.set_offline(True);await p.get_by_test_id('search-offline-status').wait_for()
                await inp.fill(canary);await p.get_by_test_id('search-status-empty').wait_for()
                await ctx.set_offline(False);await menu.wait_for()
                await p.wait_for_timeout(800)
                def matching(rows):return [x for x in rows if canary in unquote_plus(x).casefold()]
                assert not matching(await p.evaluate('window.webAttempts')),'reconnecting disclosed the local-only phrase'
                await p.get_by_role('tab',name='Thư viện',exact=True).click()
                await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
                assert await inp.input_value()==canary
                await inp.press('End');await inp.press('x');await inp.press('Enter')
                await p.wait_for_timeout(750)
                assert not matching(await p.evaluate('window.webAttempts')),'editing or submitting implicitly widened the audience'
                assert canary not in (await p.evaluate("localStorage.getItem('@holysic/search_history_v1')") or '')
                await menu.focus();await menu.press('Enter')
                await p.get_by_role('dialog').get_by_test_id('search-scope-device').wait_for()
                assert await p.get_by_test_id('search-scope-device').get_attribute('aria-checked')=='true'
                assert not await p.get_by_test_id('search-source-itunes').count()
                await p.keyboard.press('Escape')
                await p.get_by_test_id('search-scope-all').wait_for(state='detached')
                await p.wait_for_function("document.activeElement?.dataset.testid==='search-scope-menu'")
                assert not matching(await p.evaluate('window.webAttempts')),'opening & closing filters widened the audience'
                await menu.click()
                await p.get_by_test_id('search-scope-all').click()
                await p.wait_for_function("q=>window.webAttempts.some(x=>decodeURIComponent(x.replace(/\\+/g,' ')).toLowerCase().includes(q))",arg=canary+'x')
                assert (canary+'x') in [t for t,_ in queries] or matching(await p.evaluate('window.webAttempts'))
                # While explicitly on device a cleared field stays on device, even after offline/online.
                await choose('search-scope-device');await inp.fill('')
                await inp.fill('another private on device');await p.wait_for_timeout(750)
                assert not any('another private on device' in unquote_plus(x) for x in await p.evaluate('window.webAttempts'))
                # The explicit Library request is one-shot. Neither the old private
                # phrase nor further edits should inherit permission to search online.
                await p.get_by_role('tab',name='Thư viện',exact=True).click()
                assert not await p.get_by_text('Tổng kết nghe nhạc',exact=True).count()
                local=p.get_by_label('Tìm trong thư viện',exact=True)
                action=p.get_by_text('Tìm trên mạng',exact=True)
                await local.fill('privatefixture.wav')
                await p.get_by_text('Không có “privatefixture.wav” trong thư viện',exact=True).wait_for()
                assert not await action.count()
                await local.fill('fixture second')
                await ctx.set_offline(True);await action.wait_for(state='detached')
                await ctx.set_offline(False);await action.click()
                await p.get_by_text('Current public result',exact=True).wait_for()
                assert await inp.input_value()=='fixture second'
                await inp.fill('another private edit');await inp.press('Enter')
                await p.wait_for_timeout(750)
                assert not any('another private' in unquote_plus(x) for x in await p.evaluate('window.webAttempts'))
                # Repeat with a draft made private by a filename (not by setting
                # a permanent device scope). Editing the handoff without pressing
                # Enter must remain private too.
                await inp.fill('')
                await choose('search-scope-all')
                await choose('search-source-itunes')
                await inp.fill('private.wav')
                await p.get_by_test_id('search-active-filter').get_by_text('Chỉ trên máy').wait_for()
                await p.get_by_role('tab',name='Thư viện',exact=True).click()
                await local.fill('fixture, partial')
                await action.click()
                await p.get_by_text('Retained public track',exact=True).wait_for()
                await inp.fill('unsent handoff edit')
                await p.get_by_test_id('search-status-empty').wait_for()
                await p.wait_for_timeout(750)
                assert not any('unsent handoff edit' in unquote_plus(x) for x in await p.evaluate('window.webAttempts'))
                await inp.press('Enter')
                await p.wait_for_timeout(650)
                assert 'unsent handoff edit' not in (await p.evaluate("localStorage.getItem('@holysic/search_history_v1')") or '')
                print('PASS offline phrase survives reconnect, tab switch, editing, Enter and menu dismissal. Only explicit online search sends it. Library forwards exactly one query without widening later edits.')
            elif case=='device':
                await ctx.set_offline(True);await p.wait_for_function('navigator.onLine===false');await p.evaluate('window.webAttempts=[]')
                await inp.fill('duong ve que');await p.get_by_text(ONLY,exact=True).filter(visible=True).wait_for()
                down=p.get_by_test_id('search-device-download');imp=p.get_by_test_id('search-device-import')
                await down.get_by_text(ONLY,exact=True).wait_for()
                await inp.fill('dang ngoc');await down.get_by_text(LIVE,exact=True).wait_for();await imp.get_by_text(TWIN,exact=True).wait_for()
                assert await down.get_by_text(TWIN,exact=True).count()==0 and not await down.get_by_text(MISSING,exact=True).count()
                assert await down.count()==2 and await imp.count()==1
                # Library remains mounted behind Search and can have its own imported-files heading.
                for label in ('Bản tải về', 'Tệp đã nhập'):
                    assert await p.get_by_role('heading',name=label,exact=True).count()==1, label
                await down.get_by_text(ONLY,exact=True).click()
                await p.wait_for_function("window.mediaStarts.some(u=>u.startsWith('blob:'))&&window.lastSearchMedia?.currentTime>0")
                # Inspect attempted egress, including requests a physically disconnected browser rejects.
                actual=await p.evaluate('window.webAttempts');assert not [x for x in actual if x.startswith(('https:','http:'))],actual
                attempts=unquote_plus(str(actual)).casefold()
                assert all(t not in attempts for t in ['duong ve que','dang ngoc','media.invalid/forbidden','đường về quê']),attempts[-1800:]
                print('PASS physical Chromium offline, real file picker WAV + CacheStorage restored WAV, accent folding and duplicate/version distinction; genuine HTML audio played via blob; no private query sent.')
            else:
                await choose('search-source-itunes')
                sensitive=['#privatefixturetag','privatefixture Session.aif','privatefixture Hoa Binh.kar','privatefixture Arrangement.rmi',
                           'privatefixture Voice.caf','privatefixture notes.SMF','privatefixture take.OGA','privatefixture lyrics.lrc','privatefixture mix.m3u8',
                           'C:\\privatefixture\\session.wav','file:///privatefixture/session','./privatefixture/take',
                           'privatefixturelineone\nprivatefixturelinetwo']
                for text in sensitive:
                    await inp.fill(text);await p.wait_for_timeout(720)
                await p.get_by_test_id('search-bulk-import').wait_for()
                assert all('privatefixture' not in unquote_plus(u).lower() for u in await p.evaluate('window.webAttempts')),'ordinary search/autocomplete disclosed a protected query'
                await choose('search-scope-device')
                await inp.fill('Device scoped private phrase')
                await p.get_by_test_id('search-status-empty').wait_for()
                await p.wait_for_timeout(700)
                assert not any('device scoped private phrase' in unquote_plus(u).lower() for u in await p.evaluate('window.webAttempts'))
                await p.get_by_label('Xoá tìm kiếm',exact=True).click()
                await choose('search-scope-all')
                await choose('search-source-itunes')
                await inp.fill('AC/DC');await p.wait_for_timeout(760)
                assert any('ac/dc' in unquote_plus(u).lower() for u in await p.evaluate('window.webAttempts')),'an ordinary artist was incorrectly restricted'
                await inp.fill('fixture, partial');await p.get_by_test_id('search-status-partial').wait_for();await p.get_by_text('Retained public track',exact=True).wait_for()
                assert not await p.get_by_test_id('search-bulk-import').count()
                await inp.fill('fixture none');await p.get_by_test_id('search-status-empty').wait_for();assert not await p.get_by_test_id('search-status-unavailable').count()
                await inp.fill('fixture total');await p.get_by_test_id('search-status-unavailable').wait_for();assert not await p.get_by_test_id('search-status-empty').count()
                allow_retry=True;await p.get_by_test_id('search-retry').click();await p.get_by_text('Recovered public track',exact=True).wait_for()
                await inp.fill('fixture slow');await asyncio.wait_for(held.wait(),6);await inp.fill('fixture second');await p.get_by_text('Current public result',exact=True).wait_for()
                release.set();await p.wait_for_timeout(400)
                assert not await p.get_by_text('Old held result',exact=True).count() and await p.get_by_text('Current public result',exact=True).count()==1
                assert {'song','album'}<={e for t,e in queries if t=='fixture, partial'}
                print('PASS real Search: private tag/pasted list withheld from suggestions and catalogue, punctuation remains normal, partial/true empty/total failure distinct; Retry recovers; stale result cannot replace new query.')
        finally:release.set();await ctx.close();await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');ap.add_argument('--case',choices=['device','catalogue','reconnect'])
    args=ap.parse_args()
    for case in ([args.case] if args.case else ['device','catalogue','reconnect']):asyncio.run(run(args.export.resolve(),args.chromium,case))
