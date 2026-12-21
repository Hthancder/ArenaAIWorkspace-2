"""R36 — compiled Home, playlist, Library, local media. No account or provider used."""
import argparse,asyncio,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED,HOST,pcm,SCALE

PREF='@holysic/preferences_v1'
PART='@holysic/playlists_v1'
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
    const orig=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(window.rejectSave && k==='@holysic/preferences_v1')throw Error('disk full');return orig.call(this,k,v);
    };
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
        art=await p.evaluate(SEED,[7,pcm()])
        await p.evaluate("""async ([a,width])=>{
          const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
          const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1')),t=Object.values(files).map((e,i)=>Object.assign(e.track,{
            title:['Người lạ','Con đường ven biển','Gió trên đồi','Ngày có em','Lạc giữa phố','Lời nhắn','Phố sau mưa'][i],
            artist:['Nhi','An','An','Vũ','Vũ','Nhi','An'][i],artworkUrl:'data:image/png;base64,'+a[i%5]}));
          const cache=await caches.open('holysic-offline-audio-v1');
          for(const x of t)await cache.put('/__holysic_offline__/'+x.id,(await cache.match('/__holysic_offline__/'+t[1].id)).clone());
          delete files[t[0].id];delete files[t[4].id];
          put('downloads',files);put('liked_tracks',[t[0],t[1],t[3],t[6]]);
          put('history',[{id:'a1',track:t[1],playedAt:Date.now()-86400000,listenedSec:40},
             {id:'a2',track:t[3],playedAt:Date.now()-86400000,listenedSec:4,playbackKind:'preview'}]);
          const pl=(id,name,tracks,custom={})=>({id,name,tracks,trackIds:tracks.map(x=>x.id),createdAt:100,updatedAt:500,...custom});
          put('playlists',[pl('p1','Tháng tư',[...t,t[1]]),pl('p2','Đi ngang phố',[t[3],t[1],t[2],t[5]]),pl('p3','Lạc',[t[1],t[3],t[6]],{coverUrl:t[4].artworkUrl})]);
          localStorage.removeItem('@holysic/playback_session_v1');
          put('preferences',{onboarded:true,openPlayerOnPlay:false,launchAnimation:'off',language:'vi',resumeQueue:true,minimalHintSeen:true,
            themeMode:width===320?'light':'dark',homeLayout:{doors:['playlist:p1','liked','history','downloads'],moods:false,insight:false,motion:false}});
        }""",[art,width])
        await p.goto(HOST+'/')
        home=by('Playlist, Tháng tư')
        await home.wait_for();await p.wait_for_timeout(6600)
        await shot('home')
        await home.click()
        await by('Lọc bài trong danh sách').wait_for()
        await shot('page')
        assert await tid('playlist-jacket').count()>=1 or before
        await by('Quay lại').click()
        await library.click()
        await p.get_by_text('Tháng tư',exact=True).filter(visible=True).first.wait_for()
        await shot('list')
        if before:return
        async def lens():
            await by('Sắp xếp: Mặc định').tap()
            await tid('listen-liked').tap()
            await tid('listen-local').tap()
            await tid('listen-fresh').tap()
            await shot('filter')
            await expect(tid('show-filtered')).to_contain_text('Xem 2 bài')
            await tid('show-filtered').tap()
            await by('Phát 2 bài đã lọc').wait_for()
            await shot('matches')
        async def menu():
            await by('Tuỳ chọn').tap()
            await by('Ghim ra Trang chủ').tap()
            await tid('save-home-slot').wait_for()
        async def hear(ids,index=0):
            await p.wait_for_function("()=>window.song && window.song.currentTime>.3")
            await p.wait_for_function("([k,n])=>JSON.parse(localStorage.getItem(k))?.queue?.length===n",arg=[AUD,len(ids)])
            now=await stored(AUD)
            assert [int(t['id'].split('-')[-1]) for t in now['queue']]==ids
            assert now['index']==index and await p.evaluate('starts')==1,(now['index'],await p.evaluate('starts'))
        await by('Tháng tư, 8 bài').tap()
        await by('Phát 6 bài').wait_for()
        await lens()
        # A lens is local to this visit. An empty intersection always leaves
        # a way out, without touching a typed query.
        query=by('Lọc bài trong danh sách')
        await query.fill('con duong')
        await p.get_by_text('Không có bài nào khớp bộ lọc').wait_for()
        await tid('clear-listening-filters').tap()
        await expect(query).to_have_value('con duong')
        await by('Phát 2 bài đã lọc').wait_for()
        await query.fill('')
        await by('Sắp xếp: Mặc định').tap()
        await by('Đổi nghệ sĩ').tap()
        await by('Sắp xếp: Đổi nghệ sĩ').wait_for()
        await by('Phát 6 bài').wait_for()
        await by('Quay lại').tap()
        await by('Đi ngang phố, 4 bài').click(button="right")
        await by('Ghim ra Trang chủ').tap()
        apply=tid('save-home-slot')
        await expect(apply).to_be_disabled()
        await tid('home-slot-2').tap()
        await shot('replace')
        await by('Đóng').tap()
        base=(await stored(PREF))['homeLayout']['doors']
        assert base==['playlist:p1','liked','history','downloads'],base
        await by('Đi ngang phố, 4 bài').tap()
        await menu()
        await tid('home-slot-2').tap()
        original=await stored(PREF)
        await p.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))",[PREF,{**original,'homeLayout':{**original['homeLayout'],'doors':['history','liked']}}])
        await apply.tap()
        await p.get_by_text('Trang chủ hoặc playlist đã đổi. Đóng rồi chọn lại.',exact=True).wait_for()
        assert (await stored(PREF))['homeLayout']['doors']==['history','liked']
        await by('Đóng').tap()
        await p.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))",[PREF,{**original,'profileName':'Linh'}])
        await menu();await tid('home-slot-2').tap()
        await p.evaluate('window.rejectSave=true')
        await apply.tap()
        await p.get_by_text('Chưa lưu được. Thử lại nhé.',exact=True).wait_for()
        assert (await stored(PREF))['homeLayout']['doors']==base
        await p.evaluate('window.rejectSave=false')
        await apply.tap()
        await expect(apply).to_have_count(0)
        pin=['playlist:p1','liked','playlist:p2','downloads']
        assert (await stored(PREF))['homeLayout']['doors']==pin
        assert (await stored(PREF))['profileName']=='Linh'
        await p.reload()
        await by('Playlist, Đi ngang phố').wait_for()
        await shot('pinned')
        await by('Playlist, Đi ngang phố').tap()
        await by('Tuỳ chọn').tap()
        await by('Bỏ khỏi Trang chủ').tap()
        await apply.tap()
        await expect(apply).to_have_count(0)
        assert (await stored(PREF))['homeLayout']['doors']==['playlist:p1','liked','downloads']
        assert len(await stored(PART))==3
        await by('Quay lại').tap()
        await home.tap()
        await by('Phát 6 bài').tap()
        await hear([1,2,3,5,6,1])
        await home.tap();await lens()
        await p.evaluate("window.reference=window.song;window.before=window.song.currentTime")
        await by('Tuỳ chọn').tap()
        await by('Phát kế 2 bài đã lọc').wait_for()
        await shot('next')
        await by('Phát kế 2 bài đã lọc').tap()
        await hear([1,3,6,2,3,5,6,1])
        assert await p.evaluate("reference===song && song.currentTime>before && !song.paused")
        await by('Sắp xếp: Mặc định').tap()
        if width==320:
            await p.wait_for_timeout(3000)
            pane=tid('listening-filters')
            await pane.evaluate(SCALE)
            await expect(tid('show-filtered')).to_be_visible()
            assert await pane.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            await shot('large')
        await by('Đóng').tap()
        await p.reload()
        await home.tap()
        await lens()
        await tid('play-collection').tap()
        await hear([3,6])
        await shot('playing')
        assert [x['id'] for x in (await stored(PART))[0]['tracks']]==['itunes-r20-'+str(i) for i in (0,1,2,3,4,5,6,1)]
        print('PASS',width,'stale slot · external preferences · empty search · insert on exact live clock')
        assert not errors and not remote,(errors,remote)
        print('PASS',width,'offline · personal lens · Library & collection menu · failed write/retry/reload · exact playlist playback')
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
