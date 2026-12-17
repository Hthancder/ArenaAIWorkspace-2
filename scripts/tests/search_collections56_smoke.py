"""R56: exact on-device releases in Search (actual app, no outside requests).
python scripts/tests/search_collections56_smoke.py WEB --chromium BIN --proof DIR"""
import argparse,asyncio,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import HOST,SEED,pcm,SCALE

AUDIO='@holysic/playback_session_v1'
CASE="""async ([covers,w,wav])=>{
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const saved=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
  const data=Object.values(saved);
  const artists=['An Nhiên','An Nhiên','An Nhiên','An Bình','An Thanh','An Duy','Vũ','An Huế','An Thi','An Thái'];
  const collections=['Cánh đồng','Cánh đồng','Cánh đồng','Mưa cuối ngày','Hạt mưa','Gió qua phố','Cánh đồng','Mùa gió','Một ngày','Không còn bản tải'];
  const release=['281','281','282','283','284','285','286','287','288','289'];
  const titles=['Con đường ven biển','Qua thềm cỏ','Vọng mưa','Phố bên sông','Qua mùa thu','Mây trú đông','Mùa xa','Ngày đẹp','Dịu dàng','Còn nhớ'];
  const cache=await caches.open('holysic-offline-audio-v1');
  const bytes=Uint8Array.from(atob(wav),c=>c.charCodeAt(0));
  for(const [i,m] of data.entries()) {
    Object.assign(m.track,{title:titles[i],artist:artists[i],artistId:i<3?'81':String(81+i),
      album:collections[i],albumId:release[i],releaseYear:i<2?2024:i===2?2012:2020,
      albumPosition:{disc:1,number:i===0?2:1,total:i<2?5:2},
      artworkUrl:'data:image/png;base64,'+covers[i%covers.length]});
    m.artworkLocalUri=m.track.artworkUrl;
    const local='/__holysic_offline__/'+m.track.id;
    if(i===9)await cache.delete(local);
    else await cache.put(local,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
  }
  put('downloads',saved);put('liked_tracks',[data[2].track,data[0].track]);
  put('history',[]);put('playlists',[]);localStorage.removeItem('@holysic/playback_session_v1');
  put('preferences',{onboarded:true,openPlayerOnPlay:false,launchAnimation:'off',language:'vi',
      resumeQueue:true,minimalHintSeen:true,themeMode:w===320?'light':'dark'});
}"""

async def journey(b,root,proof,width,before):
    c=await b.new_context(viewport={'width':width,'height':710 if width==320 else 844},
       service_workers='block',has_touch=True,reduced_motion='reduce' if width==320 else 'no-preference')
    p=await c.new_page();p.set_default_timeout(50000);p.set_default_navigation_timeout(45000)
    errors=[];requests=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    await c.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
    window.actualStarts=0;const start=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
      window.lastLocal=this;this.addEventListener('playing',()=>window.actualStarts++,{once:true});
    }return start.apply(this,arguments)}""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>local only</title>',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        requests.append(u.hostname);return await r.abort()
    await c.route('**/*',route)
    async def shot(name):
        if not proof:return
        proof.mkdir(parents=True,exist_ok=True)
        # Compare stable pages, not the startup update/connection banner.
        await p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
        await p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=False).filter(visible=True).first.wait_for(state='hidden')
        await p.wait_for_timeout(340)
        await p.screenshot(path=proof/f'{name}-{width}.png')
    try:
        await p.goto(HOST+'/seed');wav=pcm();covers=await asyncio.wait_for(p.evaluate(SEED,[10,wav]),45)
        await asyncio.wait_for(p.evaluate(CASE,[covers,width,wav]),45);await p.goto(HOST,wait_until='commit')
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
        search=p.get_by_test_id('music-search-input');await search.wait_for()
        # Wait for asynchronously restored playable copies, not a seeded DB placeholder.
        await p.get_by_test_id('search-offline-status').wait_for()
        await p.wait_for_timeout(800)
        scene=p.get_by_test_id('tab-depth-search')
        if not before and width==390:await expect(scene).to_have_count(1)
        await search.focus()
        if not before:await expect(scene).to_have_count(0)
        await search.fill('canh dong')
        await p.get_by_text('Con đường ven biển',exact=True).filter(visible=True).first.wait_for()
        results=p.get_by_test_id('search-device-collections')
        album=p.get_by_role('button',name='Album, Cánh đồng, An Nhiên · 2024 · 2/5 bài đã tải',exact=True)
        await search.blur()
        if before:
            assert not await album.count() and not await results.count()
            await shot('before-search')
            print('BASELINE',width,'Search shows tracks for album name, no exact edition can be opened',flush=True)
            return
        await expect(results).to_be_visible()
        await expect(album).to_be_visible()
        assert await results.locator('[data-testid^="search-album-match-"]').count()==3
        assert await results.get_by_text('2012',exact=False).count()==1
        assert await results.get_by_text('Vũ',exact=False).count()==1
        assert not await p.get_by_text('Tìm trên mạng',exact=True).count()
        assert not await scene.count()
        await shot('after-search')
        if width==320:
            await results.evaluate(SCALE)
            await expect(album).to_be_visible()
            for button in await results.get_by_role('button').all():
                box=await button.bounding_box()
                assert box and box['height']>=44 and box['x']>=0 and box['x']+box['width']<=width+1,box
            assert await results.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
            await shot('after-search-2x')
            await search.focus();await p.keyboard.press('Tab')
            await expect(p.get_by_label('Xoá tìm kiếm',exact=True)).to_be_focused()
            await p.keyboard.press('Tab');await expect(album).to_be_focused();await p.keyboard.press('Enter')
        else:await album.tap()
        detail=p.get_by_test_id('collection-scroll')
        back=p.get_by_label('Quay lại',exact=True).filter(visible=True).last
        await expect(detail).to_contain_text('Cánh đồng')
        await expect(detail).to_contain_text('Qua thềm cỏ')
        assert 'Vọng mưa' not in await detail.inner_text()
        await shot('album')
        await back.tap();await back.wait_for(state='hidden')
        await expect(search).to_have_value('canh dong');await expect(album).to_be_focused()
        await search.fill('canh dong 2024')
        await expect(album).to_be_visible()
        assert await results.locator('[data-testid^="search-album-match-"]').count()==1
        await search.fill('an nhien canh dong')
        await expect(album).to_be_visible()
        assert await results.locator('[data-testid^="search-album-match-"]').count()==2
        await search.fill('an')
        await expect(results.locator('[data-testid^="search-device-artist-"]').first).to_be_visible()
        assert await results.locator('[data-testid^="search-device-artist-"]').count()==3
        if width==320:
            await results.get_by_test_id('search-more-collections').focus()
            await p.keyboard.press('Enter')
            await expect(results.get_by_test_id('search-device-artist-3')).to_be_focused()
        else:await results.get_by_test_id('search-more-collections').tap()
        assert await results.locator('[data-testid^="search-device-artist-"]').count()>=6
        await shot('artists')
        await search.fill('khong con ban tai')
        assert not await results.get_by_text('Không còn bản tải',exact=True).count()
        await search.fill('')
        await search.blur()
        if width==390:await expect(scene).to_have_count(1)
        await search.fill('no matching title 56')
        await expect(p.get_by_test_id('search-status-empty')).to_be_visible()
        await search.fill('canh dong')
        await album.tap()
        await p.get_by_test_id('play-collection').tap()
        await p.wait_for_function("window.lastLocal?.currentTime>.3")
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue?.length===2",arg=AUDIO)
        queue=await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)",AUDIO)
        assert queue==['itunes-r20-1','itunes-r20-0'],queue
        await expect(search).to_have_value('canh dong')
        await expect(album).to_be_focused()
        assert not errors and not requests and await p.evaluate('actualStarts')==1,(errors,requests)
        print('PASS',width,'Search: exact offline edition, local disc order, returning query/focus, keyboard and enlarged text, zero network',flush=True)
    except Exception:
        print('FAIL',width,errors,requests,(await p.locator('body').inner_text())[-1800:],flush=True)
        await shot('failure');raise
    finally:await c.close()

async def run(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.sizes.split(','):await journey(b,a.root.resolve(),a.proof,int(width),a.before)
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('--chromium')
    p.add_argument('--sizes',default='390,320');p.add_argument('--proof',type=Path)
    p.add_argument('--before',action='store_true');asyncio.run(run(p.parse_args()))
