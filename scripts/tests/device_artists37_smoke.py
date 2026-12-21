"""R37 — a local artist via pin, library, typed search, saved album and real player. No account or provider used."""
import argparse,asyncio,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED,HOST,pcm,SCALE

AUD='@holysic/playback_session_v1'
async def case(browser,root,out,width,before=False,film=None):
    ctx=await browser.new_context(viewport={'width':width,'height':844 if width==390 else 667},
      has_touch=True,service_workers='block',reduced_motion='reduce' if width==320 else 'no-preference',timezone_id='Asia/Ho_Chi_Minh')
    p=await ctx.new_page();p.set_default_timeout(8500);p.set_default_navigation_timeout(30000)
    errors=[];remote=[]
    p.on('pageerror',lambda e: errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='covers.invalid':remote.append(u.path)
        return await r.abort()
    await ctx.route('**/*',route)
    await ctx.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
    window.starts=0;const go=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){window.song=this;window.starts++}return go.apply(this,arguments)}""")
    by=lambda s:p.get_by_label(s,exact=True).filter(visible=True).last
    tid=p.get_by_test_id
    library=p.get_by_role('tab',name='Thư viện',exact=True)
    async def shot(step):
        await p.wait_for_timeout(650 if film else 420)
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=out/f'{step}-{width}.png')
    async def stored(k):return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',k)
    try:
        await p.goto(HOST+'/seed')
        art=await p.evaluate(SEED,[10,pcm()])
        await p.evaluate("""async ([a,width])=>{
          const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
          const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
          const t=Object.values(files).map((e,i)=>Object.assign(e.track,{
            title:['Người lạ','Con đường ven biển','Gió trên đồi','Ngày có em','Phía xa','Lời nhắn','Phố sau mưa','Người lạ','Mùa thu','Bên thềm'][i],
            artist:['An Nhiên','An Nhiên','An Nhiên','An Nhiên','Phương Ly','Vũ','Ngọt','An Nhiên','Mộc Miên','Vũ'][i],
            artistId:['81','81','81','81','82','83','84','81','85','83'][i],
            album:['Cánh đồng','Cánh đồng','Một ngày','Một ngày','Phía xa','Đâu đây','Mưa','Tại sân khấu','Mộc','Đâu đây'][i],
            albumId:['1','1','2','2','3','4','5','6','7','4'][i],
            albumPosition:{disc:1,number:[2,1,1,2,1,1,1,1,1,2][i],total:[3,3,2,2,1,2,1,1,1,2][i]},
            artworkUrl:'data:image/png;base64,'+a[[2,2,3,3,1,4,0,0,2,4][i]]}));
          const cache=await caches.open('holysic-offline-audio-v1');
          for(const x of t)await cache.put('/__holysic_offline__/'+x.id,(await cache.match('/__holysic_offline__/'+t[1].id)).clone());
          put('downloads',files);put('liked_tracks',[t[0],t[1],t[3],t[6]]);
          put('history',[{id:'a1',track:t[1],playedAt:Date.now()-86400000,listenedSec:40}]);
          put('playlists',[]);localStorage.removeItem('@holysic/playback_session_v1');
          put('preferences',{onboarded:true,openPlayerOnPlay:false,launchAnimation:'off',language:'vi',resumeQueue:true,minimalHintSeen:true,
            themeMode:width===320?'light':'dark',homeLayout:{doors:['artist:81','liked','history','downloads'],sourceLabels:{'artist:81':{name:'An Nhiên'}},moods:false,insight:false,motion:false}});
        }""",[art,width])
        await p.goto(HOST+'/')
        home=by('An Nhiên')
        await home.wait_for();await p.wait_for_timeout(6200)
        await shot('home')
        search=p.get_by_role('tab',name='Tìm kiếm',exact=True)
        artist,album,back=tid('device-artist-0'),tid('device-album-0'),by('Quay lại')
        if not film:
            await home.tap()
            await shot('pinned')
            if not before:
                await expect(album).to_contain_text('Cánh đồng')
                await back.tap()
                await back.wait_for(state='hidden')
        if before:await p.wait_for_timeout(5800)
        await search.tap()
        inp=tid('music-search-input')
        await inp.wait_for()
        if film:await film.start(p,ctx);await p.wait_for_timeout(700)
        await shot('shelf')
        if before:
            await inp.fill('an nhien')
            await shot('query')
            if film:await film.finish()
            return
        await artist.tap()
        await expect(album).to_contain_text('2/3 bài')
        await shot('credit')
        if width==320:
            await tid('collection-scroll').evaluate(SCALE)
            await shot('credit-large')
            assert await tid('collection-scroll').evaluate('n=>n.scrollWidth<=n.clientWidth+1')
        if film:await album.tap()
        else:await album.press('Enter')
        await album.wait_for(state='hidden')
        await shot('album')
        await back.tap()
        await expect(album).to_be_focused()
        await shot('back')
        await back.tap()
        await back.wait_for(state='hidden')
        await expect(artist).to_be_focused()
        if film:await inp.press_sequentially('an nhien',delay=125)
        else:await inp.fill('an nhien')
        await shot('query')
        # A query uses the collections-result row, not the unfiltered shelf.
        await tid('search-device-artist-0').tap()
        await shot('alt-artist')
        await tid('device-album-1').tap()
        await shot('alt')
        if film:await p.wait_for_timeout(450)
        await tid('play-collection').tap()
        await p.wait_for_function("()=>window.song && window.song.currentTime>.3")
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue?.length===2",arg=AUD)
        now=await stored(AUD)
        assert [x['id'] for x in now['queue']]==['itunes-r20-2','itunes-r20-3'],now
        await back.wait_for(state='hidden')
        await shot('play')
        await library.tap()
        await by('Nghệ sĩ').tap()
        await artist.wait_for()
        await shot('library')
        if film:
            await film.finish()
            return
        await artist.press('Enter')
        await album.tap()
        await tid('play-collection').tap()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue?.[0]?.id==='itunes-r20-1'",arg=AUD)
        assert [x['id'] for x in (await stored(AUD))['queue']]==['itunes-r20-1','itunes-r20-0']
        await back.wait_for(state='hidden')
        await tid('device-artists').evaluate(SCALE)
        await shot('large')
        assert await tid('device-artists').evaluate('n=>n.scrollWidth<=n.clientWidth+1')
        await by('Tìm trong thư viện').fill('an nhien')
        await expect(artist).to_contain_text('An Nhiên')
        await artist.press('Enter')
        await expect(album).to_contain_text('Cánh đồng')
        await back.tap()
        await back.wait_for(state='hidden')
        await expect(artist).to_be_focused()
        await search.tap()
        await expect(inp).to_have_value('an nhien')
        await by('Tuỳ chọn Con đường ven biển').tap()
        await tid('track-discover').press('Enter')
        await by('Xem album').tap()
        await tid('collection-scroll').wait_for()
        await shot('menu')
        await expect(tid('collection-scroll')).to_contain_text('Cánh đồng')
        await by('Tuỳ chọn Con đường ven biển').tap()
        await tid('track-discover').tap()
        await by('Xem nghệ sĩ').tap()
        await expect(album).to_contain_text('Cánh đồng')
        await album.tap()
        await by('Tuỳ chọn Con đường ven biển').tap()
        await tid('track-discover').tap()
        await by('Xem nghệ sĩ').tap()
        await expect(album).to_contain_text('Cánh đồng')
        # Returning to an open album via the artist must not grow the stack.
        await back.tap()
        await album.wait_for(state='hidden')
        await expect(tid('collection-scroll')).to_contain_text('Cánh đồng')
        await back.tap()
        await back.wait_for(state='hidden')
        assert await p.evaluate('starts')==2 and not errors and not remote,(errors,remote)
        print('PASS',width,'offline pin, library tab + query, artist, album, menu, search, focus/back, disc order, 2x text')
    except Exception:
        print('FAIL',width,errors,(await p.locator('body').inner_text())[-530:],flush=True)
        await shot('failed');raise
    finally:await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for width in a.sizes.split(','):await case(b,a.root.resolve(),a.proof,int(width),a.before)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--sizes',default='390,320');ap.add_argument('--before',action='store_true')
    ap.add_argument('--proof',type=Path);asyncio.run(main(ap.parse_args()))
