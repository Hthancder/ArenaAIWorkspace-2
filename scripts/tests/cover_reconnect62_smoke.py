"""R62: real app download with 503/404, reconnect, exact-copy race, cold offline art.
No live accounts, media or endpoints; Chromium page and persistent Cache Storage are real.
python scripts/tests/cover_reconnect62_smoke.py WEB --chromium BIN --shots DIR [--before]
"""
import argparse
import asyncio
import base64
import hashlib
import mimetypes
import re
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from download_offline_smoke import cover, fixture, DL

HOST = 'https://holysic.test'
CDN = 'media.invalid'
NAME = 'Ấn bản thử · Ảnh bìa'
TITLES = ('Thềm vắng', 'Mùa xa', 'Vọng chiều', 'Ngày không bìa')
IDS = ('cover-r62-transient', 'cover-r62-permanent', 'cover-r62-race', 'cover-r62-absent')
LOOKUP = """([k,ids])=>ids.map(id=>JSON.parse(localStorage.getItem(k)||'{}')[id]??null)"""
SEED = """([k,ids,titles,name])=>{
  const tracks=ids.map((id,i)=>({id,title:titles[i],source:'audius',artist:'Tiếng Mưa',
    album:'Tình khúc thử',durationSec:9,
    artworkUrl:i===3?'':'https://media.invalid/'+i+'.png',
    streamUrl:'https://media.invalid/'+i+'.mp3'}));
  localStorage.setItem('@holysic/playlists_v1',JSON.stringify([{id:'cover-reconnect-62',name,
    tracks,trackIds:ids,createdAt:1,updatedAt:1}]));
  localStorage.setItem('@holysic/preferences_v1',JSON.stringify({onboarded:true,
    launchAnimation:'off',motionFx:'off',language:'vi',openPlayerOnPlay:false,resumeQueue:false,
    downloadLyrics:false,downloadMv:false,downloadIndicator:'off',trackBanner:false,
    searchSuggestions:false,aiEnabled:false}));
}"""
REPLACE = """async([k,id,encoded,png])=>{
  const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const rows=JSON.parse(localStorage.getItem(k)||'{}'),old=rows[id];
  const audioCopy='hs2-r62test1-3-freshreplacement',artworkCopy='hs2-r62test1-4-coverreplacement';
  const audio=bytes(encoded),artwork=bytes(png);
  await (await caches.open('holysic-offline-audio-v1')).put('/__holysic_offline__/v2/'+audioCopy,
    new Response(audio,{headers:{'Content-Type':'audio/mpeg'}}));
  await (await caches.open('holysic-offline-art-v1')).put('/__holysic_offline_art__/v2/'+artworkCopy,
    new Response(artwork,{headers:{'Content-Type':'image/png'}}));
  rows[id]={...old,track:{...old.track,title:'Vọng chiều · Bản mới',artworkUrl:'https://media.invalid/new.png'},
    downloadedAt:old.downloadedAt+7000,audioCopy,artworkCopy,detailsPending:undefined,
    localUri:'blob:other-page',artworkLocalUri:'blob:other-page-cover',artworkBytes:artwork.length,sizeBytes:audio.length};
  localStorage.setItem(k,JSON.stringify(rows));
  return JSON.parse(JSON.stringify(rows[id]));
}"""

async def run(a):
    _,mp3 = fixture()
    good,old,new = cover('#006B5D'),cover('#A33249'),cover('#9B6A28')
    phase='failure'
    connected=True
    outstanding=asyncio.Event()
    return_old=asyncio.Event()
    records=[]
    errors=[]
    headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}

    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/fixture':
                return await r.fulfill(content_type='text/html',body='<title>Cover reconnect fixture</title>')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname!=CDN:
            return await r.abort()
        records.append((phase,connected,u.path,r.request.resource_type))
        if not connected:
            return await r.abort()
        if u.path.endswith('.mp3'):
            return await r.fulfill(body=mp3,content_type='audio/mpeg',headers=headers)
        if u.path=='/1.png':
            return await r.fulfill(status=404,headers=headers)
        if u.path in ('/0.png','/2.png') and phase=='failure':
            return await r.fulfill(status=503,headers=headers)
        if u.path=='/2.png' and not a.before and r.request.resource_type=='fetch':
            outstanding.set()
            await return_old.wait()
        if u.path in ('/0.png','/2.png','/new.png'):
            img=good if u.path=='/0.png' else new if u.path=='/new.png' else old
            return await r.fulfill(body=img,content_type='image/png',headers=headers)
        return await r.abort()

    def seen(path,kind='fetch'):
        return sum(p==path and k==kind for _,_,p,k in records)

    async def wait_requests(predicate):
        for _ in range(80):
            if predicate():return
            await asyncio.sleep(.15)
        raise AssertionError(records)

    async with async_playwright() as w:
        with tempfile.TemporaryDirectory(prefix='holysic-cover62-') as profile:
            c=None
            async def launch():
                c=await w.chromium.launch_persistent_context(profile,executable_path=a.chromium,
                    viewport={'width':390,'height':844},has_touch=True,service_workers='block',
                    args=['--disable-gpu','--disable-dev-shm-usage','--renderer-process-limit=2',
                          '--autoplay-policy=no-user-gesture-required'])
                await c.route('**/*',route)
                await c.add_init_script(f"window.fixtureOnline={str(connected).lower()};"+
                    """Object.defineProperty(navigator,'onLine',{get:()=>window.fixtureOnline});
                    window.startedAudio=0;
                    document.addEventListener('playing',e=>{
                      if(e.target?.tagName==='AUDIO')window.startedAudio++;
                    },true);
                    window.oldCoverRead=0;
                    const originalFetch=window.fetch;
                    window.fetch=async function(input,options){
                      const response=await originalFetch.call(this,input,options);
                      if(typeof input==='string'&&input==='https://media.invalid/2.png'&&response.ok&&response.body){
                        const open=response.body.getReader.bind(response.body);
                        response.body.getReader=(...args)=>{
                          const reader=open(...args),read=reader.read.bind(reader);
                          reader.read=async(...args)=>{
                            const chunk=await read(...args);
                            if(chunk.done)window.oldCoverRead++;
                            return chunk;
                          };
                          return reader;
                        };
                      }
                      return response;
                    };""")
                p=c.pages[0]
                p.on('pageerror',lambda e:errors.append(str(e)))
                p.set_default_timeout(30000)
                return c,p

            async def open_downloads(p):
                await p.get_by_role('tab',name='Thư viện',exact=True).tap()
                await p.get_by_role('button',name='Đã tải',exact=True).tap()
                d=p.get_by_test_id('download-list')
                await d.get_by_text(TITLES[0],exact=True).wait_for()
                return d

            async def online(p,v):
                nonlocal connected
                connected=v
                await p.evaluate("""v=>{window.fixtureOnline=v;
                    dispatchEvent(new Event(v?'online':'offline'));}""",v)

            async def snapshot(p):
                return await p.evaluate(LOOKUP,[DL,IDS])

            async def shot(p,name):
                if a.shots:
                    a.shots.mkdir(parents=True,exist_ok=True)
                    await p.screenshot(path=a.shots/(name+'.png'))

            async def assert_cover(d,title,expected):
                button=d.get_by_role('button',name=re.compile('^'+re.escape(title)+r' · '))
                img=button.locator('img[src^="blob:"]')
                await expect(img).to_have_js_property('naturalWidth',228)
                actual=await img.evaluate("""async n=>Array.from(new Uint8Array(
                  await crypto.subtle.digest('SHA-256',await (await fetch(n.src)).arrayBuffer())))
                  .map(x=>x.toString(16).padStart(2,'0')).join('')""")
                assert actual==hashlib.sha256(expected).hexdigest(),(title,actual)

            try:
                c,p=await launch()
                await p.goto(HOST+'/fixture')
                await p.evaluate(SEED,[DL,IDS,TITLES,NAME])
                await p.goto(HOST,wait_until='domcontentloaded')
                lib=p.get_by_role('tab',name='Thư viện',exact=True)
                await lib.tap()
                await p.get_by_label(re.compile('^'+NAME+',')).first.tap()
                await p.get_by_role('button',name=re.compile('^Tải 4')).filter(visible=True).last.tap()
                title=p.get_by_text('Tải để nghe offline',exact=True)
                await title.wait_for()
                # Narrow sheets put details in a ScrollView and keep the button
                # above the bottom safe area, so do not climb a fixed number of ancestors.
                await p.get_by_role('button',name=re.compile('Tải 4 bài')).filter(visible=True).last.tap()
                await p.wait_for_function("""([k,ids])=>ids.every(id=>
                  JSON.parse(localStorage.getItem(k)||'{}')[id]?.audioCopy)""",arg=[DL,IDS])
                await wait_requests(lambda:all(seen(f'/{n}.png')>=1 for n in range(3)))
                await p.wait_for_timeout(3100)
                start=await snapshot(p)
                assert all(not r.get('artworkCopy') for r in start),start
                assert len({r['audioCopy'] for r in start})==4
                assert not any(r[2]=='/3.png' for r in records),records
                assert await p.evaluate('window.startedAudio===0')
                print('Real playlist download: four locally cached audio copies, first cover returned 503, another 404; none played.',flush=True)

                if a.before:
                    assert not start[0].get('detailsPending'),start[0]
                    await online(p,False)
                    await p.wait_for_timeout(650)
                    start_n=seen('/0.png')
                    phase='reconnect'
                    await online(p,True)
                    await p.wait_for_timeout(2300)
                    assert seen('/0.png')==start_n and not (await snapshot(p))[0].get('artworkCopy'),records
                    print('BASELINE REPRO: never-played 503 cover was marked finished; no retry after reconnection.',flush=True)
                    if a.shots:
                        await online(p,False)
                        await p.get_by_role('button',name='Quay lại',exact=True).filter(visible=True).last.tap()
                        shelf=await open_downloads(p)
                        row=shelf.get_by_role('button',name=re.compile(r'^'+TITLES[0]+r' · '))
                        await expect(row.locator('img[src^="blob:"]')).to_have_count(0)
                        await shot(p,'baseline-missing-cover')
                    return

                assert [r.get('detailsPending') for r in start]==[True,False,True,False],start
                assert 1<=seen('/0.png')<=2 and seen('/1.png')==1 and 1<=seen('/2.png')<=2,records
                # Network phase truly changed; pending work must not repeatedly
                # retry before the link reconnects, nor re-download the audio.
                audio_counts=[seen(f'/{n}.mp3') for n in range(4)]
                # Mount both surfaces before the old request starts, so the
                # replacement can be committed inside the decoder's real timeout.
                await p.get_by_role('button',name='Quay lại',exact=True).filter(visible=True).last.tap()
                shelf=await open_downloads(p)
                other=await c.new_page()
                await other.goto(HOST+'/fixture')
                await p.bring_to_front()
                await online(p,False)
                await p.wait_for_timeout(1050)
                phase='reconnect'
                await online(p,True)
                await asyncio.wait_for(outstanding.wait(),19)
                replacement=await other.evaluate(REPLACE,[DL,IDS[2],base64.b64encode(mp3).decode(),base64.b64encode(new).decode()])
                await p.wait_for_function("document.body.textContent.includes('Vọng chiều · Bản mới')", timeout=3300)
                return_old.set()
                # Observe bytes read through the real fetch stream. Merely
                # aborting it would not test a response arriving after replacement.
                await p.wait_for_function('window.oldCoverRead===1',timeout=5000)
                await other.close()
                await p.wait_for_function("""([k,id,copy])=>{const m=JSON.parse(localStorage.getItem(k)||'{}')[id];
                  return !!m.artworkCopy && m.audioCopy===copy && m.detailsPending!==true;}""",
                    arg=[DL,IDS[0],start[0]['audioCopy']])
                await assert_cover(shelf,'Vọng chiều · Bản mới',new)
                await assert_cover(shelf,TITLES[0],good)
                after=await snapshot(p)
                assert after[2]==replacement and after[1]==start[1] and after[3]==start[3],after
                assert seen('/1.png')==1
                assert [seen(f'/{n}.mp3') for n in range(4)]==audio_counts,records
                assert await p.evaluate('window.startedAudio===0')
                await shot(p,'repaired-without-playing')
                print('PASS reconnect restores exact 503 cover without playing, extra audio request or retry of 404; late hold did not touch replacement.',flush=True)

                # A second actual reconnect must not restart cover fetches for
                # the known no-cover and definitively missing cases.
                await online(p,False)
                await p.wait_for_timeout(650)
                await online(p,True)
                await p.wait_for_timeout(1100)
                assert seen('/1.png')==1 and not any(r[2]=='/3.png' for r in records),records
                await c.close()
                c=None
                connected=False
                phase='cold-offline'
                c,p=await launch()
                await p.goto(HOST,wait_until='domcontentloaded')
                shelf=await open_downloads(p)
                await assert_cover(shelf,TITLES[0],good)
                await assert_cover(shelf,'Vọng chiều · Bản mới',new)
                await shot(p,'cold-offline-exact-covers')
                assert not any(not online for _,online,_,_ in records) and not errors,(records,errors)
                now=await snapshot(p)
                assert now[0]['audioCopy']==start[0]['audioCopy'] and now[2]['audioCopy']==replacement['audioCopy']
                print('PASS cold browser relaunch offline: both expected image byte hashes decode from Cache Storage, no CDN access.',flush=True)
            except Exception:
                print('FAILED', records,errors,flush=True)
                try: await shot(p,'failure')
                except Exception: pass
                raise
            finally:
                return_old.set()
                if c:await c.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--shots',type=Path)
    ap.add_argument('--before',action='store_true')
    a=ap.parse_args()
    a.web=a.web.resolve()
    asyncio.run(run(a))
