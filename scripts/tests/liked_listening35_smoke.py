"""Chromium, local synthetic WAV/art, no provider. Run WEB --chromium PATH [--before] [--proof DIR]."""
import argparse,asyncio,base64,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED,HOST,COVER,SCALE,pcm

LIKES='@holysic/liked_tracks_v1'
PREF='@holysic/preferences_v1'
QUEUE='@holysic/playback_session_v1'
TITLES=['Đường về nhà','Những ngày xưa','Con đường ven biển','Mưa qua phố','Hẹn tháng tư','Lên đồi ngắm gió','Về phương Nam','Nắng trên sông']
async def case(browser,root,out,width=390,before=False,film=None):
    ctx=await browser.new_context(viewport={'width':width,'height':844 if width>320 else 680},
        service_workers='block',has_touch=True,timezone_id='Asia/Ho_Chi_Minh')
    await ctx.add_init_script("""window.starts=0;const go=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){window.song=this;window.starts++}
      return go.apply(this,arguments)}""")
    p=await ctx.new_page();p.set_default_timeout(9500);p.set_default_navigation_timeout(35000)
    errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname==COVER:
            return await r.fulfill(body=art[int(Path(u.path).stem)%5],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
        return await r.abort()
    await ctx.route('**/*',route)
    target=p.get_by_test_id
    library=p.get_by_role('tab',name='Thư viện',exact=True)
    btn=lambda title:p.get_by_role('button',name=title,exact=True)
    async def shot(name):
        await p.wait_for_timeout(780 if film else 350)
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=out/f'{name}-{width}.png')
    async def stored(k):return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',k)
    async def library_likes():
        await library.click()
        await btn('Bài hát đã thích').click()
        await target('library-track-list').wait_for()
    async def choose(mode):
        await target('liked-options').click()
        await target('liked-'+mode).wait_for()
        if film:await p.wait_for_timeout(1100)
        await target('liked-'+mode).click()
        await target('liked-panel').wait_for(state='detached')
    async def order(expected):
        rows=target('library-track-list')
        await rows.get_by_text(TITLES[expected[0]],exact=True).wait_for()
        line=(await rows.inner_text()).splitlines()
        order=[TITLES.index(t) for t in line if t in TITLES]
        assert order[:len(expected)]==expected,order
    try:
        await p.goto(HOST+'/seed')
        art=[base64.b64decode(s) for s in await p.evaluate(SEED,[8,pcm()])]
        await p.evaluate("""([names,w])=>{
          const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
          const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
          const likes=Object.values(files).map((r,i)=>Object.assign(r.track,{title:names[i],
            artist:['Nguyễn An','Nguyễn An','Hạ Anh','Hạ Anh','Phương Nam','Mộc','Mộc','Hiên'][i]}));
          delete files[likes[7].id];
          put('downloads',files);put('liked_tracks',likes);put('playlists',[]);
          put('history',[1,3,1,2,3,3,4,5].map((j,i)=>({id:'e'+i,playedAt:Date.now()-(i+1)*86400000,
            track:likes[j],playbackKind:i===7?'preview':'full',listenedSec:i===6?2:38})));
          put('preferences',{onboarded:true,openPlayerOnPlay:false,launchAnimation:'off',
            language:'vi',resumeQueue:true,minimalHintSeen:true,themeMode:w===320?'light':'dark'});
          localStorage.removeItem('@holysic/playback_session_v1');
        }""",[TITLES,width])
        await p.goto(HOST+'/');await library_likes();await order([0,1,2])
        await p.wait_for_timeout(2400)
        await shot('start')
        if before:return
        if film:await film.start(p,ctx)
        await target('liked-options').tap()
        await target('liked-panel').wait_for()
        await shot('options')
        await target('liked-rotation').tap();await order([3,1,2]);await shot('rotation')
        await choose('revisit');await order([2,3,1]);await shot('revisit')
        await choose('variety');await order([0,2,4,5,7,1,3,6]);await shot('variety')
        if film:await film.end()
        assert not await stored(QUEUE)
        assert [t['title'] for t in await stored(LIKES)]==TITLES
        if width==320:
            await target('liked-options').press('Enter');await target('liked-panel').wait_for()
            await target('liked-listening').evaluate(SCALE)
            assert await target('liked-listening').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            await shot('type-200')
            await target('liked-details').click()
            await p.get_by_label('Lọc bài trong danh sách',exact=True).wait_for()
            await shot('collection')
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).likedOrder==='variety'",arg=PREF)
        await p.reload();await library_likes();await order([0,2,4,5,7,1,3,6])
        await p.evaluate("Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});window.dispatchEvent(new Event('offline'))")
        await expect(target('liked-listening')).to_contain_text('7/8 bài')
        await shot('offline')
        await target('liked-play').evaluate('b=>{b.click();b.click()}')
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue.length===7",arg=QUEUE)
        stored_queue=await stored(QUEUE)
        assert [TITLES.index(t['title']) for t in stored_queue['queue']]==[0,2,4,5,1,3,6],stored_queue
        await p.wait_for_function('window.song && !song.paused && song.currentTime>.20')
        assert await p.evaluate('window.starts===1')
        await shot('play')
        # A tap on an unavailable recording should not skip to some other song.
        await target('library-track-list').get_by_text(TITLES[7],exact=True).click()
        await p.wait_for_timeout(380)
        assert await p.evaluate('window.starts===1&&!song.paused')
        assert (await stored(QUEUE))['index']==0
        # Search de-duplicates liked songs that are also in Downloads.
        query=p.get_by_label('Tìm trong thư viện',exact=True)
        await query.fill('Nguyễn An')
        await target('play-matches').wait_for()
        await shot('results')
        assert await p.evaluate('window.starts===1')
        await target('play-matches').press('Enter')
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue.length===2",arg=QUEUE)
        assert [t['title'] for t in (await stored(QUEUE))['queue']]==TITLES[:2]
        await btn('Xoá tìm kiếm').click()
        await order([0,2,4,5,7])
        assert not errs,errs
        print('PASS liked listening',width,'local ordering, saved likes unchanged, reopen, offline 7/8, exact playback queue',flush=True)
    except Exception:
        print('FAIL',width,errs,(await p.locator('body').inner_text())[-800:],flush=True)
        await shot('failed');raise
    finally:await ctx.close()
async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium)
        for width in a.sizes.split(','):await case(b,a.root.resolve(),a.proof,int(width),a.before)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--sizes',default='390,320');ap.add_argument('--before',action='store_true')
    ap.add_argument('--proof',type=Path);asyncio.run(main(ap.parse_args()))
