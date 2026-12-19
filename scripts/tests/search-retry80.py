"""Actual Search with a partial catalogue, 12 saved tracks and an interrupted retry."""
import argparse, asyncio, base64, io, mimetypes, wave
from pathlib import Path
from urllib.parse import urlsplit, unquote, parse_qs
from playwright.async_api import async_playwright, expect, Error

HOST='https://r80-holysic.test'
QUERY='fixture partial'
FIRST='Retained public track'
ALBUM='Nguồn tìm lại được album'
SEED="""async audio=>{
 const bytes=Uint8Array.from(atob(audio),x=>x.charCodeAt(0)), store=await caches.open('holysic-offline-audio-v1'), rows={};
 for(let i=1;i<=12;i++){
  const id='hs80-fixture-'+i, track={id,title:'Fixture Partial · Bản '+('0'+i).slice(-2),artist:'An Vũ',
     album:'Nhật ký mùa hạ',source:'itunes',durationSec:34,artworkUrl:''};
  rows[id]={track,localUri:'blob:previous',sizeBytes:bytes.length,qualityLabel:'WAV',downloadedAt:Date.now()-i};
  await store.put('/__holysic_offline__/'+id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
 }
 const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
 put('downloads',rows);put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
   firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
 put('preferences',{onboarded:true,language:'vi',themeMode:'dark',launchAnimation:'off',minimalHintSeen:true,
   resumeQueue:false,openPlayerOnPlay:false,aiDjEnabled:false,musicVideo:false,allowPreviewFallback:true});
}"""
OBS="""window.searchAudio=[];const play=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
   searchAudio.push(this);window.r80Audio=this;
 }return play.apply(this,arguments);};"""
def wav():
    b=io.BytesIO()
    with wave.open(b,'wb') as h:
        h.setnchannels(1);h.setsampwidth(2);h.setframerate(8000);h.writeframes(b'\0\0'*8000*34)
    return base64.b64encode(b.getvalue()).decode()

async def once(browser,a,width):
    ctx=await browser.new_context(viewport={'width':width,'height':844 if width==390 else 677},service_workers='block',
                                   reduced_motion='reduce',has_touch=True)
    p=await ctx.new_page();p.set_default_timeout(12000);await ctx.add_init_script(OBS)
    seen={};errors=[];attempts=[];held=asyncio.Event();release=asyncio.Event();recoveryHeld=asyncio.Event();recoveryRelease=asyncio.Event()
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='r80-holysic.test':
            if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
            f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.app) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        cors={'Access-Control-Allow-Origin':'*'}
        if u.hostname=='itunes.apple.com' and u.path=='/search':
            info=parse_qs(u.query);query=info.get('term',[''])[0];kind=info.get('entity',[''])[0]
            attempts.append([query,kind])
            if query!=QUERY:return await r.fulfill(json={'results':[]},headers=cors)
            n=seen[kind]=seen.get(kind,0)+1
            if n==2:
                held.set();await release.wait()
                try:return await r.fulfill(status=503,json={'error':'mock'},headers=cors)
                except Error:return
            if n==1 and kind=='album':return await r.fulfill(status=503,json={},headers=cors)
            if kind=='album':
                recoveryHeld.set();await recoveryRelease.wait()
                return await r.fulfill(json={'results':[{'collectionId':81002,'wrapperType':'collection',
                  'collectionType':'Album','collectionName':ALBUM,'artistName':'An Vũ',
                  'releaseDate':'2024-03-01T00:00:00Z','trackCount':6}]},headers=cors)
            return await r.fulfill(json={'results':[{'trackId':81001,'wrapperType':'track','kind':'song',
              'trackName':FIRST,'artistName':'An Vũ','trackTimeMillis':210000}]},headers=cors)
        return await r.abort()
    await ctx.route('**/*',route)
    def t(id):return p.get_by_test_id(id)
    async def shot(name):
        await p.screenshot(path=a.out/f'{width}-{name}.png',animations='disabled')
    try:
        await p.goto(HOST+'/seed');await p.evaluate(SEED,wav())
        await p.goto(HOST)
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
        inp=t('music-search-input')
        await t('search-scope-menu').tap()
        await t('search-source-itunes').tap()
        await t('search-apply').tap()
        await inp.fill(QUERY);await inp.press('Enter')
        remote=p.get_by_text(FIRST,exact=True)
        retry=t('search-retry')
        await expect(t('search-status-partial')).to_be_visible()
        await expect(remote).to_be_visible()
        saved=t('search-device-download')
        await expect(saved).to_have_count(6)
        await t('search-more-download').tap();await expect(saved).to_have_count(12)
        await saved.nth(9).get_by_text('Fixture Partial',exact=False).first.tap()
        await p.wait_for_function('searchAudio.length===1&&r80Audio.currentTime>.15&&!r80Audio.paused')
        await retry.scroll_into_view_if_needed();await retry.focus()
        await p.wait_for_timeout(220)
        initial=await t('search-results').evaluate('x=>x.scrollTop')
        await shot('before-retry');await retry.press('Enter')
        await asyncio.wait_for(held.wait(),12)
        await p.wait_for_timeout(180)
        use=await t('search-results').evaluate('x=>x.scrollTop')
        if a.before:
            await expect(saved).to_have_count(6)
            await expect(remote).to_have_count(0)
            print('R79_RETRY_REMOVES_SIX_SAVED_RESULTS_AND_REMOTE',width,round(initial),round(use),flush=True)
            await shot('held-retry')
        else:
            await expect(saved).to_have_count(12)
            await expect(remote).to_be_visible()
            await expect(retry).to_be_focused()
            print('R80_RETRY_PRESERVES_SCREEN_AND_AUDIO',width,round(initial),round(use),flush=True)
            assert abs(use-initial)<28,[initial,use]
            assert await p.evaluate('searchAudio.length===1&&!r80Audio.paused')
            await shot('held-retry')
            release.set()
            await expect(t('search-status-partial')).to_contain_text('Vẫn giữ')
            await expect(remote).to_be_visible();await expect(retry).to_be_focused()
            await retry.press('Enter')
            await asyncio.wait_for(recoveryHeld.wait(),12)
            await remote.scroll_into_view_if_needed()
            scroller=t('search-results')
            await scroller.evaluate('x=>{x.scrollTop=Math.max(0,x.scrollHeight-x.clientHeight-36)}')
            await p.wait_for_timeout(220)
            prior=await remote.bounding_box()
            focus=await retry.evaluate("x=>document.activeElement===x")
            recoveryRelease.set()
            await p.get_by_text(ALBUM,exact=True).wait_for()
            await expect(remote).to_be_visible()
            await p.wait_for_timeout(260)
            after=await remote.bounding_box()
            print('HEALTHY_REMOTE_LABEL_Y',width,round(prior['y']),round(after['y']),
                  'focus on retry before layout',focus,flush=True)
            if a.anchor:assert abs(after['y']-prior['y'])<=3,[prior,after]

            await expect(saved).to_have_count(12)
            assert seen=={'song':1,'album':3},seen
            print('RECOVERED_ONLY_FAILED_LANE',width,seen,flush=True)
            await expect(p.locator('#search-online-results')).to_be_focused()
            assert not errors,errors
            assert await p.evaluate('searchAudio.length===1&&!r80Audio.paused')
            await shot('recovered')
            await inp.fill('nhap-rieng.wav')
            await p.wait_for_timeout(420)
            await expect(p.get_by_text(ALBUM,exact=True)).to_have_count(0)
            await expect(remote).to_have_count(0)
            assert not any('nhap-rieng' in term for term,_ in attempts),attempts
    finally:release.set();recoveryRelease.set();await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for width in [int(v) for v in a.widths.split(',')]:await once(browser,a,width)
        await browser.close()

ap=argparse.ArgumentParser()
ap.add_argument('app',type=Path);ap.add_argument('out',type=Path)
ap.add_argument('--chromium',required=True);ap.add_argument('--widths',default='390');ap.add_argument('--before',action='store_true');ap.add_argument('--anchor',action='store_true')
a=ap.parse_args();a.app=a.app.resolve();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
