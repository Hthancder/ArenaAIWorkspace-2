"""R62 transport authority: actual Chromium, synthetic local WAV and Apple query."""
import argparse, asyncio, base64, mimetypes, re
from pathlib import Path
from urllib.parse import unquote, urlsplit, parse_qs
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST, SEED
from mv_discovery59_smoke import wav

Q='@holysic/playback_session_v1'
ART='An Nhiên Kiểm Chứng R62'
SEED_ID='itunes-r20-0'
CHOSEN_ID='itunes-r20-1'
SIMILAR_ID='itunes-88776201'
SEED_TITLE='Bản đầu đã tải R62'
CHOSEN_TITLE='Bài tự chọn sau đó R62'
SIMILAR_TITLE='Đề xuất thử đến muộn R62'

ENV="""window.mediaStarts=[];
const f=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){
 if(this instanceof HTMLAudioElement){window.transportMedia=this;this.addEventListener('playing',
    ()=>{if(!mediaStarts.includes(this))mediaStarts.push(this)},{once:true});}
 return f.apply(this,arguments);
};"""

PATCH="""async ([artist,suggested,first,chosen,late,fade])=>{
 const root='@holysic/', write=(k,v)=>localStorage.setItem(root+k+'_v1',JSON.stringify(v));
 const d=JSON.parse(localStorage.getItem(root+'downloads_v1'));
 const a=d['itunes-r20-0'],b=d['itunes-r20-1'];
 const pending={...a,downloadedAt:a.downloadedAt-3000,track:{...a.track,id:suggested,title:late,
   albumId:'987621',album:'Ấn bản thử R62',artist}};
 a.track={...a.track,artist,title:first,albumId:'11'};
 b.track={...b.track,title:chosen,albumId:'12'};
 const store=await caches.open('holysic-offline-audio-v1');
 const clip=await store.match('/__holysic_offline__/itunes-r20-0');
 await store.put('/__holysic_offline__/'+suggested,clip.clone());
 write('downloads',{...d,[suggested]:pending});
 write('liked_tracks',[b.track]);
 write('playlists',[]);
 write('history',[]);
 write('playback_session',{queue:[a.track],index:0,positionSec:1,shuffle:false,repeat:'OFF'});
 write('preferences',{onboarded:true,language:'vi',launchAnimation:'off',themeMode:'dark',resumeQueue:true,
   openPlayerOnPlay:false,minimalHintSeen:true,musicVideo:false,aiDjEnabled:false,autoPlaySimilar:true,
   autoPlayDj:false,jukeboxMode:'off',crossfadeSec:fade});
}"""

async def case(b,args,mode):
    c=await b.new_context(viewport={'width':390,'height':804},has_touch=True,service_workers='block',reduced_motion='reduce')
    await c.add_init_script(ENV)
    p=await c.new_page()
    p.set_default_timeout(35000)
    errors, searches=[],[]
    pending=asyncio.Event()
    release=asyncio.Event()
    delivered=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>Autoplay fixture</title>',content_type='text/html')
            f=(args.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='itunes.apple.com' and u.path=='/search':
            term=parse_qs(u.query).get('term',[''])[0]
            if ART in term:
                searches.append(term)
                if len(searches)>=2:pending.set()
                await release.wait()
                try:
                    await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'results':[{
                        'wrapperType':'track','trackId':88776201,'trackName':SIMILAR_TITLE,
                        'artistName':ART,'trackTimeMillis':120_000,
                        'collectionName':'Ấn bản thử R62','collectionId':987621}]})
                    delivered.append(term)
                except Exception:
                    pass  # canceled request contributes no proof
                return
        await r.abort()

    await c.route('**/*',route)
    async def state():
        return await p.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',Q)
    async def shot(s):
        if args.proof:
            args.proof.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=args.proof/(s+'.png'),animations='disabled')

    mini=p.get_by_test_id('mini-player')
    library=p.get_by_role('tab',name='Thư viện',exact=True)
    try:
        await p.goto(HOST+'/seed',wait_until='domcontentloaded')
        await p.evaluate(SEED,[2,base64.b64encode(wav()).decode()])
        await p.evaluate(PATCH,[ART,SIMILAR_ID,SEED_TITLE,CHOSEN_TITLE,SIMILAR_TITLE,4 if mode=='boundary' else 0])
        await p.goto(HOST,wait_until='domcontentloaded')
        await mini.wait_for()
        if mode in ('pinned','boundary'):
            await library.tap()
            await p.get_by_role('button',name='Đã tải',exact=True).tap()
            await p.get_by_label('Tìm trong Đã tải',exact=True).fill('ban dau da tai r62')
            await p.get_by_test_id('download-list').get_by_text(SEED_TITLE,exact=True).tap()
        else:
            # Keep the replacement row ready. Only the final Play/Next and
            # replacement action happen while the simulated provider is pending.
            await library.tap()
            await p.get_by_role('button',name='Bài hát đã thích',exact=True).first.tap()
            await p.get_by_test_id('library-track-list').get_by_text(CHOSEN_TITLE,exact=True).wait_for()
            await mini.get_by_role('button',name='Phát',exact=True).tap()
        await p.wait_for_function("window.transportMedia?.currentTime>.2&&!transportMedia.paused")
        assert (await state())['queue'][0]['id']==SEED_ID
        await p.evaluate('window.original=transportMedia')
        if mode=='boundary':
            await p.evaluate('original.currentTime=original.duration-5.8')
            await p.wait_for_function('original.currentTime>original.duration-1.1&&!original.paused',timeout=8500)
            await p.wait_for_function('original.ended||original.paused',timeout=5200)
            assert not errors and not searches and await p.evaluate('mediaStarts.length===1'),(searches,errors)
            print('PASS Download tail with crossfade set: the actual decoder played through the final second, then stopped, no Similar request.',flush=True)
            return
        await mini.get_by_role('button',name='Bài tiếp',exact=True).tap()
        if mode=='pinned' and not args.before:
            await p.wait_for_function('original.paused')
            await p.wait_for_timeout(600)
            q=await state()
            assert len(q['queue'])==1 and q['queue'][0].get('savedAlbumAt') and not searches,(q,searches)
            assert not errors and await p.evaluate('mediaStarts.length===1&&transportMedia===original'),errors
            print('PASS pinned Downloads: online with Similar enabled, pauses at the local boundary; no catalogue query or new decoder.',flush=True)
            return
        await asyncio.wait_for(pending.wait(),4.9)
        if mode=='replace':
            await p.get_by_test_id('library-track-list').get_by_text(CHOSEN_TITLE,exact=True).click()
            await p.wait_for_function('transportMedia!==original&&!transportMedia.paused&&transportMedia.currentTime>.2')
            assert (await state())['queue'][0]['id']==CHOSEN_ID
            await p.evaluate('window.chosenMedia=transportMedia')
        if mode=='pause':
            await mini.get_by_role('button',name='Tạm dừng',exact=True).tap()
            await p.wait_for_function('original.paused')
        release.set()
        if mode=='pause' and not args.before:
            for i in range(15):
                if len(delivered)==2:break
                await asyncio.sleep(.08)
            assert len(delivered)==2,delivered
            await p.wait_for_timeout(650)
            q=await state()
            assert [t['id'] for t in q['queue']]==[SEED_ID] and q['index']==0,q
            assert await p.evaluate('transportMedia===original&&original.paused&&mediaStarts.length===1')
            print('PASS pause while Similar is waiting leaves the original track paused.',flush=True)
        elif mode=='replace' and not args.before:
            for i in range(15):
                if len(delivered)==2:break
                await asyncio.sleep(.08)
            assert len(delivered)==2,delivered
            await p.wait_for_timeout(700)
            q=await state()
            assert [t['id'] for t in q['queue']]==[CHOSEN_ID] and q['index']==0,q
            assert await p.evaluate('transportMedia===chosenMedia&&!chosenMedia.paused&&mediaStarts.length===2')
            await shot('after-replacement-kept')
            print('PASS stale Similar replies cannot append or start music after selecting another track through the app.',flush=True)
        else:
            await p.wait_for_function(
              """([key,id])=>{
                const state=JSON.parse(localStorage.getItem(key));
                return state.queue[state.index]?.id===id&&window.transportMedia!==original&&transportMedia.currentTime>.2;
              }""",arg=[Q,SIMILAR_ID])
            if args.before and mode=='replace':
                await shot('before-similar-takes-over')
                print('BASE delayed Similar starts on top of the listener’s replacement queue.',flush=True)
            elif args.before and mode=='pinned':
                await shot('before-downloads-enters-similar')
                print('BASE explicit Downloads queue submits Similar artist requests and starts a nonselected song.',flush=True)
            else:
                print('PASS online control: Similar still continues the same online queue when nothing displaced it.',flush=True)
        assert not errors,errors
    except Exception:
        print('FAIL',mode,'searches',searches,'delivered',delivered,'errors',errors,flush=True)
        raise
    finally:
        release.set()
        await c.close()

async def main(a):
    a.root=a.root.resolve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage',
            '--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
        for mode in a.cases.split(','):await case(b,a,mode)
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('root',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--proof',type=Path)
    p.add_argument('--cases',default='pinned,boundary,replace,pause,control')
    p.add_argument('--before',action='store_true')
    asyncio.run(main(p.parse_args()))
