"""R70: a real interrupted extras transfer across a Chromium process restart.

python -B scripts/tests/offline_restart70_smoke.py WEB OUT --chromium BIN
--before confirms R69 loses the actionable row; --replacement changes the exact
audio receipt under the same song ID before reopening to test a stale plan.
--stopped verifies user-cancelled video is never offered for recovery.
No traffic leaves Chromium's routes and the loopback server.
"""
import argparse
import asyncio
import base64
from hashlib import sha256
import mimetypes
from pathlib import Path
import tempfile
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect
from mv_transfer69_smoke import (
    AUDIO, CHECK_BYTES, LIVE, OBSERVE, OTHER, SEED, SOURCES, STUDIO, Source, fixture,
)
from offline_batch69_smoke import PROBE
from download_offline_smoke import cover
from library_download_continuity_smoke import SCALE

NAMES = ('Phố sau mưa', 'Phố sau mưa (Live)')
CORS = {'Access-Control-Allow-Origin': '*', 'Cache-Control':'no-store'}
DL = '@holysic/downloads_v1'
KEEP = """async ([encoded,id,videoId,legacy,holdCover])=>{
  const read=key=>JSON.parse(localStorage.getItem('@holysic/'+key+'_v1')||'{}');
  const save=(key,data)=>localStorage.setItem('@holysic/'+key+'_v1',JSON.stringify(data));
  save('preferences',{...read('preferences'),lyricsKeepOffline:false,downloadIndicator:'off',
    lyricsSources:{lrclib:true,netease:false,youlyplus:false,kugou:false,lyricsovh:false,zing:false}});
  const result=read('downloads'),row=result[id];
  if(!legacy){
    const audio=await caches.open('holysic-offline-audio-v1');
    const art=await caches.open('holysic-offline-art-v1');
    for(const [i,m] of Object.values(result).entries()){
      const trackId=m.track.id, oldKey='/__holysic_offline__/'+trackId;
      const source=await audio.match(oldKey);
      m.audioCopy='hs2-r70fixture-'+i+'-originalaudio';
      await audio.put('/__holysic_offline__/v2/'+m.audioCopy,source);
      await audio.delete(oldKey);
      if(holdCover&&trackId!==id){
        m.track.artworkUrl='https://media.invalid/cover-70.png';
        m.detailsPending=false;
      }else{
        m.artworkCopy='hs2-r70fixture-'+i+'-originalsleeve';
        const img=await (await fetch(m.track.artworkUrl)).blob();
        m.artworkLocalUri='blob:old-cover';m.artworkBytes=img.size;
        await art.put('/__holysic_offline_art__/v2/'+m.artworkCopy,new Response(img,{headers:{'Content-Type':'image/png'}}));
      }
    }
    save('downloads',result);
  }
  if(holdCover){
    const session=read('playback_session');
    save('playback_session',{...session,queue:session.queue.map(t=>result[t.id]?.track??t)});
  }
  const data=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const file='/__holysic_mv__/fixture-existing-live';
  await (await caches.open('holysic-mv-v1')).put(file,new Response(data,{headers:{'Content-Type':'video/mp4'}}));
  save('mv_saved',{[videoId]:{
     trackId:id,videoId,file,artist:row.track.artist,title:row.track.title,artworkUrl:row.track.artworkUrl,
     bytes:data.length,savedAt:row.downloadedAt,height:360,label:'360p',
  }});
  save('playback_session',{...read('playback_session'),index:1});
  save('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
}"""


async def exercise(pw, args, profile, s, existing):
    online = True
    calls, errors = [], []
    ticket = 0
    png=cover('#a5c7c4')
    waiting_cover, release_cover=(asyncio.Event() for _ in range(2))

    async def route(r):
        nonlocal ticket
        u = urlsplit(r.request.url)
        if r.request.url.startswith(s.host+'/'):
            if u.path=='/fixture':
                return await r.fulfill(body='<title>R70 fixture</title>',content_type='text/html')
            if u.path.startswith('/480/'):
                calls.append(('video',r.request.url))
                return await r.continue_() if online else await r.abort()
            path=(args.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(args.web) and path.is_file():
                return await r.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
        if 'piped' in (u.hostname or '') and u.path.startswith('/streams/'):
            video=u.path.split('/')[-1]
            calls.append(('resolve',video))
            ticket+=1
            return await r.fulfill(headers=CORS,json={'videoStreams':[
                {'url':f'{s.host}/480/{video}.mp4?v={ticket}','quality':'480p','mimeType':'video/mp4'}
            ]}) if online else await r.abort()
        if u.hostname=='media.invalid' and u.path=='/cover-70.png':
            if r.request.resource_type in ('fetch','xhr'):
                calls.append(('cover',u.path))
                waiting_cover.set()
                if not online:return await r.abort()
                await asyncio.wait_for(release_cover.wait(),32)
            try:
                return await r.fulfill(headers=CORS,content_type='image/png',body=png)
            except Exception:
                return # expected during process restart
        if u.hostname=='lrclib.net':
            name=parse_qs(u.query).get('track_name',parse_qs(u.query).get('q',['']))[0]
            calls.append(('lyrics',name))
            if not online:return await r.abort()
            i=1 if 'Live' in name else 0
            content=dict(id=17+i,trackName=NAMES[i],artistName='Hà Đông',duration=120,albumName='Live' if i else 'Studio',
              syncedLyrics=f'[00:06.00]Lời chính xác {i}\n[00:42.00]Mưa đã qua')
            return await r.fulfill(headers=CORS,json=content if u.path.endswith('/get') else [content])
        return await r.abort()

    async def launch():
        c=await pw.chromium.launch_persistent_context(profile, executable_path=args.chromium,
            viewport={'width':args.width,'height':844 if args.width>=390 else 640},has_touch=True,
            args=['--disable-gpu','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'],
            service_workers='block',reduced_motion='reduce')
        await c.route('**/*',route)
        await c.add_init_script(OBSERVE)
        if not online:await c.set_offline(True)
        p=c.pages[0]
        p.set_default_timeout(18000)
        p.set_default_navigation_timeout(50000)
        p.on('pageerror',lambda e: errors.append(str(e)))
        return c,p
    c,p=await launch()
    def test(id):return p.get_by_test_id(id)
    async def shot(name):
        await p.screenshot(path=args.out/f'{args.width}-{name}.png',animations='disabled')
    async def downloads():
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await p.get_by_role('button',name='Đã tải',exact=True).tap()
        await test('offline-hub').tap()
    async def play_b():
        await test('mini-player').get_by_label('Phát',exact=True).tap()
        await p.wait_for_function('tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>.15')
        assert await p.evaluate('track()')==OTHER and await p.evaluate('tone()')==330
    def row(id):return test('offline-task-'+id)
    good_live=[360,OTHER,len(existing),sha256(existing).hexdigest()]
    after_pick=[480,AUDIO,len(s.small),sha256(s.small).hexdigest()]
    async def only_existing():
        assert await p.evaluate(CHECK_BYTES,LIVE)==good_live
        assert await p.evaluate(CHECK_BYTES,STUDIO) is None
    try:
        await p.goto(s.host+'/fixture')
        tones=[base64.b64encode(v[:16044]).decode() for v in SOURCES.values()]
        await p.evaluate(SEED,[tones,STUDIO,LIVE,AUDIO,OTHER,'switch'])
        await p.evaluate(KEEP,[base64.b64encode(existing).decode(),OTHER,LIVE,args.legacy,args.cover])
        await p.goto(s.host)
        await downloads()
        await expect(test('offline-inventory-'+OTHER)).to_contain_text('MV 360p')
        await expect(test('offline-mv')).to_contain_text('1 bài còn thiếu')
        cover_toggle=test('offline-cover')
        checked=await cover_toggle.get_attribute('aria-checked')=='true'
        if checked!=args.cover:await cover_toggle.tap()
        await expect(test('offline-lyrics')).to_have_attribute('aria-checked','true')
        await test('offline-mv').tap()
        await test('offline-start').tap()
        await asyncio.wait_for(s.half.wait(),18)
        await expect(row(AUDIO)).to_contain_text('50%')
        if args.cover:
            await asyncio.wait_for(waiting_cover.wait(),10)
            await expect(row(AUDIO)).to_contain_text('Bìa · Đang lấy')
        for id in (AUDIO,OTHER):await expect(row(id)).to_contain_text('Lời · Khớp thời gian')
        await test('offline-close').tap()
        await play_b()
        await test('offline-hub').tap()
        await shot('before-close')
        before=await p.evaluate(PROBE)
        await only_existing()
        assert len(before['l'])==2 and len(s.requests)==1,(before.keys(),s.requests)
        if args.stopped:
            await test('offline-stop-'+AUDIO).tap()
            await expect(row(AUDIO)).to_contain_text('Đã dừng')
            await shot('user-stopped')
        cut_mark=len(calls)
        # Close the whole browser while the MP4 is half arrived. A fresh process
        # uses the existing profile, no seed write, and starts without a network.
        await c.close()
        s.release.set()
        release_cover.set()
        await asyncio.wait_for(s.done.wait(),10)
        online=args.launch_online
        c,p=await launch()
        if args.cover:
            # Arrange for the old cover-repair heuristic to be eligible on
            # the next connected launch (this does not change audio identity).
            await p.goto(s.host+'/fixture')
            await p.evaluate("""([k,id])=>{
              const rows=JSON.parse(localStorage.getItem(k));rows[id].detailsPending=true;
              localStorage.setItem(k,JSON.stringify(rows));
            }""",[DL,AUDIO])
        if args.replacement:
            await p.goto(s.host+'/fixture')
            await p.evaluate("""async ([k,id,wav])=>{
              const data=JSON.parse(localStorage.getItem(k)),row=data[id];
              const cache=await caches.open('holysic-offline-audio-v1');
              await cache.delete('/__holysic_offline__/v2/'+row.audioCopy);
              row.audioCopy='hs2-r70fixture-9-replacementaudio';
              const bytes=Uint8Array.from(atob(wav),c=>c.charCodeAt(0));
              await cache.put('/__holysic_offline__/v2/'+row.audioCopy,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
              row.downloadedAt=Date.now();row.sizeBytes=bytes.length;
              row.track={...row.track,title:'Phố sau mưa (Bản thay)','albumId':'replacement'};
              localStorage.setItem(k,JSON.stringify(data));
            }""",[DL,AUDIO,base64.b64encode(SOURCES['/tone/330.wav']).decode()])
        await p.goto(s.host)
        assert await p.evaluate('navigator.onLine')==online
        await play_b()
        await downloads()
        if args.scale:
            target=await row(AUDIO).count()
            if target:await row(AUDIO).evaluate(SCALE)
        if args.before or args.replacement or args.stopped or args.legacy:
            await expect(row(AUDIO)).to_have_count(0)
            await expect(test('offline-retry-'+AUDIO)).to_have_count(0)
            if args.replacement:await expect(test('offline-inventory-'+AUDIO)).to_contain_text('Bản thay')
            await p.wait_for_timeout(500)
            assert len(calls)==cut_mark,(calls,cut_mark)
            await only_existing()
            await shot('replaced' if args.replacement else 'stopped-reopened' if args.stopped else 'legacy' if args.legacy else 'baseline')
            print('PASS replacement: stale receipt skipped' if args.replacement else
                  'PASS cancel: user-stopped transfer never offered for recovery' if args.stopped else
                  'PASS legacy: no retry for unverified pre-v2 copy' if args.legacy else
                  'BASELINE R69: reopened with only the old clip; the 50% transfer is gone and no action remains',flush=True)
            return
        retry=test('offline-retry-'+AUDIO)
        await expect(row(AUDIO)).to_contain_text('Tạm ngưng')
        await expect(retry).to_have_accessible_name('Tiếp tục · '+NAMES[0])
        await expect(row(OTHER)).to_have_count(0)
        await only_existing()
        if not args.launch_online:
            await expect(retry).to_be_disabled()
            await shot('cold-offline')
            online=True
            await c.set_offline(False)
        await expect(retry).to_be_enabled()
        await p.wait_for_timeout(1250 if args.cover else 700)
        assert len(calls)==cut_mark,(calls,cut_mark)
        await only_existing()
        await shot('online-awaiting-action')
        start=await p.evaluate('tunes[0].currentTime')
        if args.scale:
            await retry.scroll_into_view_if_needed()
            bounds=await retry.bounding_box()
            assert bounds and min(bounds['width'],bounds['height'])>=44,bounds
            assert await retry.evaluate("""b=>{
              const r=b.getBoundingClientRect();
              return b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }""")
            await retry.focus()
            await expect(retry).to_be_focused()
            await p.keyboard.press('Tab')
            await p.keyboard.press('Shift+Tab')
            await expect(retry).to_be_focused()
            await shot('keyboard-320')
            await p.keyboard.press('Enter')
            print('PASS 320px 2×: visible, focusable ≥44px Continue; Tab round-trip and Enter work.',bounds,flush=True)
        else:
            await retry.tap()
        await expect(row(AUDIO)).to_contain_text('MV · Đã lưu 480p')
        await expect(retry).to_have_count(0)
        stored=await p.evaluate(PROBE)
        assert all(stored[key]==before[key] for key in ('audio','l')),'Existing audio or lyrics changed'
        if args.cover:
            await expect(row(AUDIO)).to_contain_text('Bìa · Đã lưu')
            stored=await p.evaluate(PROBE)
            assert len(stored['art'])==2 and before['art'][0] in stored['art']
            assert any(row[2]==sha256(png).hexdigest() for row in stored['art'])
        else:
            assert stored['art']==before['art'],'Existing covers changed'
        assert await p.evaluate(CHECK_BYTES,LIVE)==good_live
        assert await p.evaluate(CHECK_BYTES,STUDIO)==after_pick
        assert len(stored['video'])==2 and len(set(s.requests))==len(s.requests)==2,s.requests
        assert sorted(kind for kind,_ in calls[cut_mark:])==(['cover','resolve','video'] if args.cover else ['resolve','video']),calls[cut_mark:]
        assert await p.evaluate('tone()')==330
        await p.wait_for_function('t=>tunes.length===1&&!tunes[0].paused&&!tunes[0].disruptions.length&&tunes[0].currentTime>t+.25',arg=start)
        await shot('recovered')
        assert not errors,errors
        if args.cover:
            print('PASS cover: withheld exact missing cover and MV until explicit recovery even when legacy auto-repair would be eligible.',flush=True)
        print('PASS explicit recovery: no transfer on launch/reconnect; only selected unfinished parts fetched;',
              'fresh MV URL; existing audio/art/lyrics/360p Live unchanged; B continues at 330 Hz.',s.requests,flush=True)
    except Exception:
        print('TRACE',calls,errors,flush=True)
        if not p.is_closed():
            print((await p.locator('body').inner_text())[-1300:],flush=True)
            await shot('failed')
        raise
    finally:
        s.release.set()
        await c.close()


async def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('web',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--chromium')
    p.add_argument('--width',type=int,default=390)
    p.add_argument('--before',action='store_true')
    p.add_argument('--replacement',action='store_true')
    p.add_argument('--stopped',action='store_true')
    p.add_argument('--cover',action='store_true',help='Also hold and explicitly recover one selected cover')
    p.add_argument('--legacy',action='store_true',help='No recovery association for old non-v2 audio receipt')
    p.add_argument('--launch-online',action='store_true',help='Also exercises opening while already connected')
    p.add_argument('--scale',action='store_true',help='2× text in recovered row')
    args=p.parse_args()
    args.web=args.web.resolve()
    args.out.mkdir(parents=True,exist_ok=True)
    s=Source(fixture('854x480'),b'','cut')
    existing=fixture('640x360')
    server=await asyncio.start_server(s.respond,'127.0.0.1',0)
    s.host='http://127.0.0.1:'+str(server.sockets[0].getsockname()[1])
    async with async_playwright() as pw:
        with tempfile.TemporaryDirectory() as profile:
            async with server:
                await exercise(pw,args,profile,s,existing)


if __name__=='__main__':
    asyncio.run(main())
