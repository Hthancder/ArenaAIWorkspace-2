"""Default catalogue Search keeps exact same-title Apple editions separate."""
import argparse
import asyncio
import base64
import mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect
from download_offline_smoke import fixture

HOST='https://listen.invalid'
TITLE='Cánh đồng'
ARTIST='An Nhiên'
APPLE='itunes.apple.com'
MEDIA='audio-ssl.itunes.apple.com'
STUDIO={'trackId':7701,'artistId':7000,'collectionId':7710,'collectionName':'Cánh đồng',
    'trackName':TITLE,'artistName':ARTIST,'releaseDate':'2024-06-01T00:00:00Z',
    'wrapperType':'track','kind':'song','trackTimeMillis':23000}
LIVE={**STUDIO,'trackId':7702,'collectionId':7711,'collectionName':'Cánh đồng Live',
    'releaseDate':'2012-06-02T00:00:00Z','previewUrl':f'https://{MEDIA}/edition-7702.mp3'}
UNAVAILABLE={**STUDIO,'trackId':7703,'collectionId':7712,'collectionName':'Cánh đồng 1985',
    'releaseDate':'1985-06-01T00:00:00Z'}
UNIQUE={**STUDIO,'trackId':7704,'trackName':'Gió bên đê'}
SEED="""async ([studio,encoded])=>{
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),now=Date.now();
  const track={id:'itunes-'+studio.trackId,title:studio.trackName,artist:studio.artistName,
    album:studio.collectionName,source:'itunes',albumId:String(studio.collectionId),
    artistId:String(studio.artistId),releaseYear:2024,durationSec:23,artworkUrl:''};
  const prefs={onboarded:true,launchAnimation:'off',language:'vi',motionFx:'off',
    musicVideo:false,allowPreviewFallback:true,searchSuggestions:false,openPlayerOnPlay:false,resumeQueue:true,
    enabledModules:{itunes:true,jiosaavn:false,monochrome:false,innertube:false,zing:false,video:false}};
  localStorage.setItem('@holysic/preferences_v1',JSON.stringify(prefs));
  localStorage.setItem('@holysic/spaces_v1',JSON.stringify({version:1,revision:1,shortcut:true,
    items:[{id:'listening-end',name:'Nghe hết hàng chờ',symbol:'moon',visual:{},stopAfterQueue:true}],
    rules:[],manual:{id:'listening-end'}}));
  localStorage.setItem('@holysic/downloads_v1',JSON.stringify({[track.id]:{track,qualityLabel:'MP3',
    localUri:'blob:old-cache-handle',sizeBytes:bytes.length,downloadedAt:now}}));
  await (await caches.open('holysic-offline-audio-v1')).put('/__holysic_offline__/'+track.id,
    new Response(bytes,{headers:{'Content-Type':'audio/mpeg'}}));
}"""
QUEUE="""()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'null')"""

async def run(a):
    _,audio=fixture()
    qlist=[];lookups=[];media=[];errors=[]
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage',
          '--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
        c=await b.new_context(viewport=dict(width=320,height=780),has_touch=True,
          service_workers='block',reduced_motion='reduce')
        p=await c.new_page()
        p.set_default_timeout(11000)
        p.on('pageerror',lambda error:errors.append(str(error)))
        await c.add_init_script("""window.fixtureOnline=true;window.songs=[];
          Object.defineProperty(navigator,'onLine',{get:()=>window.fixtureOnline});
          const play=HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play=function(){
            if(this instanceof HTMLAudioElement&&!songs.includes(this))songs.push(this);
            return play.apply(this,arguments);
          };""")
        async def route(r):
            u=urlsplit(r.request.url)
            args=parse_qs(u.query)
            cors={'Access-Control-Allow-Origin':'*'}
            if u.hostname=='listen.invalid':
                if u.path=='/seed':return await r.fulfill(content_type='text/html',body='<title>Fixture</title>')
                f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(a.web) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if u.hostname==APPLE and u.path=='/search':
                q=args.get('term',[''])[0];kind=args.get('entity',[''])[0]
                qlist.append((q,kind))
                rows=[STUDIO,LIVE,UNAVAILABLE,LIVE,UNIQUE] if q=='canh dong' and kind=='song' else []
                return await r.fulfill(json={'results':rows},headers=cors)
            if u.hostname==APPLE and u.path=='/lookup':
                lookups.extend(args.get('id',[]))
                rid=args.get('id',[''])[0]
                return await r.fulfill(json={'results':[LIVE] if rid=='7702' else []},headers=cors)
            if u.hostname==MEDIA:
                media.append(u.path)
                return await r.fulfill(body=audio,content_type='audio/mpeg',headers=cors)
            return await r.abort()
        await c.route('**/*',route)
        async def shot(name):
            if a.proof:
                a.proof.mkdir(parents=True,exist_ok=True)
                await p.screenshot(path=a.proof/(name+'.png'))
        try:
            await p.goto(HOST+'/seed')
            await p.evaluate(SEED,[STUDIO,base64.b64encode(audio).decode()])
            await p.goto(HOST,wait_until='domcontentloaded')
            await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
            field=p.get_by_test_id('music-search-input')
            await field.fill('canh dong')
            await field.press('Enter')
            await expect(p.get_by_text(UNIQUE['trackName'],exact=True)).to_be_visible()
            saved=p.get_by_test_id('search-device-download')
            await expect(saved.get_by_text(TITLE,exact=True)).to_have_count(1)
            if a.before:
                await expect(p.get_by_text('Kết quả bài hát (1)',exact=True)).to_be_visible()
                await shot('edition-before')
                print('BASELINE: default studio result duplicates the download and eliminates both distinct Apple editions.',flush=True)
                return
            await expect(p.get_by_text('Kết quả bài hát (3)',exact=True)).to_be_visible()
            live=p.get_by_text('2012 · Nghe thử · Cánh đồng Live · An Nhiên',exact=True)
            missing=p.get_by_text('1985 · Chỉ xem · Cánh đồng 1985 · An Nhiên',exact=True)
            await expect(live).to_be_visible()
            await expect(missing).to_be_visible()
            assert await live.evaluate("""el=>{const r=el.getBoundingClientRect(),range=new Range();
              range.setStart(el.firstChild,0);range.setEnd(el.firstChild,15);
              const label=range.getBoundingClientRect();return label.right<=r.right+.5;}""")
            await shot('edition-default')
            await saved.get_by_text(TITLE,exact=True).tap()
            await p.wait_for_function("songs[0]?.currentSrc.startsWith('blob:')&&songs[0].currentTime>.1")
            await p.wait_for_function("(" + QUEUE + ")()?.queue[0]?.id==='itunes-7701'")
            old=await p.evaluate(QUEUE)
            assert old.get('stopAfterQueue') is True,('active Space control did not reach the local queue',old)
            await missing.tap()
            await expect(p.get_by_text('Chưa có bản nghe thử đúng phiên bản.',exact=True)).to_be_visible()
            parked=await p.evaluate(QUEUE)
            assert not lookups and not media and parked['queue']==old['queue'] and parked['index']==old['index']
            assert await p.evaluate("songs.length===1&&!songs[0].paused")
            await live.tap()
            await p.wait_for_function("songs.length===2&&!songs[1].paused&&songs[1].currentTime>.1",timeout=19000)
            assert lookups==['7702'] and media and set(media)=={'/edition-7702.mp3'},(lookups,media)
            await p.wait_for_function("(" + QUEUE + ")()?.queue.some(t=>t.id==='itunes-7702'&&t.exactAppleRecording===true)")
            changed=await p.evaluate(QUEUE)
            assert changed['queue'][changed['index']]['id']=='itunes-7702',changed
            if a.pre_policy:
                assert changed.get('stopAfterQueue') is not True,changed
                print('BASE exact Search preview loses the active Space rule; local playback captured it.',flush=True)
                return
            assert changed.get('stopAfterQueue') is True,changed
            await p.get_by_test_id('search-scope-menu').tap()
            await p.get_by_test_id('search-source-itunes').tap()
            await p.get_by_test_id('search-apply').tap()
            await expect(live).to_be_visible()
            await expect(p.get_by_text('Kết quả bài hát (3)',exact=True)).to_be_visible()
            await p.evaluate("window.fixtureOnline=false;window.dispatchEvent(new Event('offline'))")
            await expect(live).to_have_count(0)
            await expect(missing).to_have_count(0)
            await expect(saved.get_by_text(TITLE,exact=True)).to_have_count(1)
            calls=sum(q=='canh dong' for q,_ in qlist)
            await p.evaluate("window.fixtureOnline=true;window.dispatchEvent(new Event('online'))")
            await p.wait_for_timeout(800)
            assert sum(q=='canh dong' for q,_ in qlist)==calls and lookups==['7702'] and not errors,(qlist,lookups,errors)
            await expect(field).to_have_value('canh dong')
            print('PASS 320: three distinct audio editions, real exact 2012 Apple preview, missing 1985 leaves queue/audio, active Space end policy, source filter and offline isolation.',flush=True)
        except Exception:
            print('FAILED',qlist,lookups,media,errors,(await p.locator('body').inner_text())[-1000:],flush=True)
            await shot('edition-failure')
            raise
        finally:
            await c.close()
            await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--proof',type=Path)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--pre-policy',action='store_true',help='Assert the initial R62 Space policy regression')
    args=ap.parse_args()
    args.web=args.web.resolve()
    asyncio.run(run(args))
