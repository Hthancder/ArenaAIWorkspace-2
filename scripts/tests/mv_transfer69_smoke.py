"""R69: real Player → MV saves, including an interrupted HTTP body.

python scripts/tests/mv_transfer69_smoke.py WEB OUTPUT --chromium PATH [--before]
Uses only generated WAV/H.264 and a gated localhost HTTP response. The browser
cannot request external services. --before records the old R67/R68 behavior.
Use --only wifi unavailable for policy/chooser checks, and --wifi-drop to
include a simulated confirmed Wi-Fi → cellular switch during a response.
"""
import argparse
import asyncio
import base64
import hashlib
import math
import mimetypes
import re
import struct
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect, TimeoutError as BrowserTimeout
from lyrics_editor_integrity_smoke import wav
from library_download_continuity_smoke import SCALE

STUDIO = 'hs69stage01'
LIVE = 'hs69stage02'
AUDIO = 'itunes-u69-a'
OTHER = 'itunes-u69-b'


# The first second is repeated for a 120s WAV. A vs B has different PCM bytes.
def tone(hz):
    return b''.join(struct.pack('<h',round(950*math.sin(2*math.pi*hz*j/8000))) for j in range(8000))


HEADER = wav()[:44]
SOURCES = {f'/tone/{hz}.wav': HEADER + tone(hz) * 120 for hz in (220,330)}
SEED = """async ([tones, studio, live, a, b, mode])=>{
  const save=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const cache=await caches.open('holysic-offline-audio-v1');
  const downloads={},picks={},queue=[];
  const names=['Phố sau mưa','Phố sau mưa (Live)'];
  for (let i=0;i<2;i++){
    const art=document.createElement('canvas');art.width=art.height=320;
    const g=art.getContext('2d'), color=g.createLinearGradient(0,0,320,320);
    color.addColorStop(0,i?'#302549':'#1b2335');color.addColorStop(1,i?'#e9807a':'#5e9e8b');
    g.fillStyle=color;g.fillRect(0,0,320,320);g.fillStyle='#f2cf9f';
    g.beginPath();g.arc(215,125,53,0,2*Math.PI);g.fill();
    for(const [j,ink] of ['#b19689','#655269','#292734'].entries()){
      g.fillStyle=ink;g.beginPath();g.moveTo(0,320);
      for(let x=0;x<321;x++)g.lineTo(x,184+j*32+17*Math.sin(x/56+1.6*j));
      g.lineTo(320,320);g.fill();
    }
    const id=i?b:a,track={id,source:'itunes',title:names[i],artist:'Hà Đông',durationSec:120,
      album:i?'Live':'Studio',albumId:i?'live':'studio',artworkUrl:art.toDataURL()};
    queue.push(track);
    if(mode!=='unavailable'||i)
      picks[id]={id:mode==='unavailable'?null:i?live:studio,at:Date.now(),title:names[i]};
    if(mode==='online'){
      track.source='audius';
      track.streamUrl=location.origin+'/tone/'+(i?330:220)+'.wav';
      continue;
    }
    const data=new Uint8Array(44+16000*120);
    data.set(Uint8Array.from(atob(tones[i]),c=>c.charCodeAt(0)));
    for(let off=16044;off<data.length;off+=16000)data.set(data.subarray(44,16044),off);
    downloads[id]={track,qualityLabel:'WAV',localUri:'blob:previous',sizeBytes:data.length,downloadedAt:Date.now()-i};
    await cache.put('/__holysic_offline__/'+id,new Response(data,{headers:{'Content-Type':'audio/wav'}}));
  }
  save('downloads',downloads);
  save('preferences',{onboarded:true,language:'vi',launchAnimation:'off',resumeQueue:true,
    minimalHintSeen:true,musicVideo:true,videoAudio:false,videoAutoPlay:false,
    videoQuality:1080,mvSaveQuality:480,downloadMv:true,aiDjEnabled:false,videoAmbient:false,
    videoAmbientApp:false,videoWifiOnly:mode==='wifi',playerStyle:'FLAGSHIP',crossfadeSec:0,jukeboxMode:'off'});
  save('playback_session',{queue,index:0,positionSec:0,repeat:'OFF',shuffle:false});
  save('mv_picks',picks);
}"""
OBSERVE = """
window.tunes=[];
window.Audio=new Proxy(Audio,{construct(t,args){
  const a=Reflect.construct(t,args);
  a.addEventListener('playing',()=>{
    if(tunes.includes(a)||(!a.src.startsWith('blob:')&&!a.src.includes('/tone/')))return;
    a.disruptions=[];
    for(const k of ['pause','seeking','emptied','error'])a.addEventListener(k,()=>a.disruptions.push(k));
    tunes.push(a)
  });
  return a;
}});
window.index=()=>JSON.parse(localStorage.getItem('@holysic/mv_saved_v1')||'{}');
window.track=()=>{const s=JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'{}');return s.queue?.[s.index]?.id};
window.mediaStatus=()=>tunes.map(a=>[a.currentTime,a.paused,a.disruptions]);
// Read one PCM sample from the actual player source, not from the queue ID.
window.tone=async()=>{
  const src=tunes.at(-1).src;
  if(src.includes('/tone/'))return Number(src.split('/').at(-1).split('.')[0]);
  const bytes=await (await fetch(src)).arrayBuffer();
  const v=new DataView(bytes).getInt16(46,true);
  return [220,330].find(hz=>Math.round(950*Math.sin(2*Math.PI*hz/8000))===v);
};
window.videos=()=>[...document.querySelectorAll('video')].map(v=>[v.videoHeight,v.currentTime,v.currentSrc.slice(0,50),v.paused]);
"""
CHECK_BYTES = """async id=>{
  const cache=await caches.open('holysic-mv-v1'),m=index()[id];
  if(!m)return null;
  const file=await cache.match(m.file);
  if(!file)return null;
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()));
  return [m.height,m.trackId,m.bytes,Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')];
}"""


def fixture(resolution):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)/'video.mp4'
        subprocess.run([
            'ffmpeg','-loglevel','error','-filter_threads','1','-f','lavfi','-i',
            f'testsrc=size={resolution}:rate=6:duration=65','-pix_fmt','yuv420p',
            '-c:v','libx264','-threads','1','-preset','ultrafast','-crf','23',
            '-g','12','-movflags','+faststart',str(path)],check=True)
        return path.read_bytes()


class Source:
    """Hold exactly half the body until the UI moves. Can drop the socket mid-file."""
    def __init__(self, small, large, mode):
        self.small, self.large, self.mode = small, large, mode
        self.half = asyncio.Event()
        self.release = asyncio.Event()
        self.done = asyncio.Event()
        self.requests = []
        self.remote = []
        self.errors = []
        self.version = 0

    async def respond(self, reader, writer):
        try:
            headers = await asyncio.wait_for(reader.readuntil(b'\r\n\r\n'),25)
            path = headers.split(b' ')[1].decode()
            self.requests.append(path)
            if self.mode=='cut' and self.requests.count(path)>1:
                # An explicit retry must re-resolve the provider's expired URL.
                writer.write(b'HTTP/1.1 410 Gone\r\nContent-Length: 0\r\n\r\n')
                return
            if urlsplit(path).path != '/480/'+STUDIO+'.mp4':
                writer.write(b'HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n')
                return
            # A cached, incomplete object can also have an exact declared
            # length matching its own bytes but ending before mdat is complete.
            data = self.small[:len(self.small)//2] if self.mode=='clipped' else self.small
            # A close-delimited response is legal too. Truncating that response
            # in mdat yields a real, decodable MP4 prefix with no network error.
            declared = '' if self.mode in ('unknown','short') else f'Content-Length: {len(data)}\r\n'
            writer.write(('HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\n'
                          'Cache-Control: no-store\r\nConnection: close\r\n'
                          f'{declared}\r\n').encode())
            middle = (len(data)+1)//2
            writer.write(data[:middle])
            await writer.drain()
            if len(self.requests)==1:
                self.half.set()
                await asyncio.wait_for(self.release.wait(),60)
                if self.mode in ('cut','short'):
                    return
            writer.write(data[middle:])
            await writer.drain()
        except (asyncio.IncompleteReadError, ConnectionError):
            pass
        finally:
            writer.close()
            if self.half.is_set():
                self.done.set()

    async def launch(self, pw, args, folder, offline=False):
        context=await pw.chromium.launch_persistent_context(
            folder,executable_path=str(args.chromium.resolve()) if args.chromium else None,
            args=['--disable-gpu','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'],
            viewport={'width':args.width,'height':320 if args.width>=560 else 844 if args.width>=390 else 640},
            has_touch=True,service_workers='block',reduced_motion='reduce')
        page=context.pages[0]
        page.set_default_timeout(16000)
        page.set_default_navigation_timeout(60000)
        page.on('pageerror',lambda e:self.errors.append(str(e)))
        cors={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}

        async def route(r):
            u=urlsplit(r.request.url)
            if r.request.url.startswith(self.host+'/'):
                if u.path=='/seed':
                    return await r.fulfill(body='<html></html>',content_type='text/html')
                if u.path.startswith('/480/'):
                    self.remote.append(u.path)
                    if offline:return await r.abort()
                    return await r.continue_()
                if u.path.startswith('/1080/') or u.path in SOURCES:
                    self.remote.append(u.path)
                    if offline:return await r.abort()
                    subset=r.request.headers.get('range','')
                    data=SOURCES.get(u.path,self.large)
                    kind='audio/wav' if u.path in SOURCES else 'video/mp4'
                    if subset.startswith('bytes='):
                        start,_,end=subset[6:].partition('-')
                        a=int(start or 0);b=min(len(data)-1,int(end or len(data)-1))
                        return await r.fulfill(status=206,headers={**cors,'Accept-Ranges':'bytes',
                                    'Content-Range':f'bytes {a}-{b}/{len(data)}'},
                                    content_type=kind,body=data[a:b+1])
                    return await r.fulfill(headers=cors,content_type=kind,body=data)
                f=(args.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(args.root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            if 'piped' in (u.hostname or '') and u.path.startswith('/streams/'):
                vid=u.path.split('/')[-1]
                self.remote.append(u.path)
                if offline:return await r.abort()
                self.version+=1
                return await r.fulfill(headers=cors,json={'videoStreams':[
                    {'url':f'{self.host}/{h}/{vid}.mp4?v={self.version}','quality':f'{h}p','mimeType':'video/mp4'}
                    for h in (1080,480)]})
            return await r.abort()

        await context.route('**/*',route)
        await page.add_init_script(OBSERVE)
        if self.mode=='wifi':
            # Web engines frequently cannot report type. Here a fixture
            # deliberately reports cellular, then an actual Wi-Fi connection.
            await page.add_init_script("""(() => {
              const c=new EventTarget();
              c.type='cellular';c.effectiveType='4g';c.saveData=false;
              Object.defineProperty(navigator,'connection',{value:c,configurable:true});
              window.setNet=type=>{c.type=type;c.dispatchEvent(new Event('change'))};
            })();""")
        if offline:
            await context.set_offline(True)
        else:
            await page.goto(self.host+'/seed')
            tones=[base64.b64encode(v[:16044]).decode() for v in SOURCES.values()]
            await page.evaluate(SEED,[tones,STUDIO,LIVE,AUDIO,OTHER,self.mode])
        await page.goto(self.host)
        return context,page


async def player(p, vid_height, proof=None):
    await p.get_by_test_id('mini-player').get_by_label('Phát',exact=True).tap(timeout=45000)
    await p.wait_for_function('tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>.1')
    await p.get_by_test_id('mini-player-open').tap()
    # Wait for the player opening gesture/transition to finish. Touch the
    # control once, then require a real, decoded, playing video on that tap.
    start=p.get_by_label('Phát MV',exact=True).last
    await expect(start).to_be_in_viewport(ratio=1)
    await p.wait_for_function('tunes[0].currentTime>1')
    await expect(start).to_be_enabled()
    banner=p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).last
    if proof and await banner.count():
        await p.screenshot(path=proof)
        hint=await banner.bounding_box()
        target=await start.bounding_box()
        assert hint and target and hint['y']>target['y']+target['height'],(hint,target)
        print('PASS update banner below MV at first tap',hint['y'],target['y']+target['height'],flush=True)
    assert await start.evaluate('n=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}')
    await start.tap()
    await expect(start).to_have_count(0)
    await p.wait_for_function("""h=>[...document.querySelectorAll('video')].some(v=>v.videoHeight===h&&
        !v.paused&&v.muted&&v.currentTime>.1&&v.readyState>=2&&(h!==480||v.src.startsWith('blob:')))""",
        arg=vid_height,timeout=30000)


async def scenario(pw,args,folder,s):
    c,p=await s.launch(pw,args,folder)
    mode=s.mode
    async def shot(name):
        await p.wait_for_timeout(300)
        await p.screenshot(path=args.out/f'{mode}-{args.width}-{name}.png',animations='disabled')

    def label(text):return p.get_by_label(text,exact=True).last
    def mv():return p.get_by_test_id('mv-options-panel')
    def test(id):return p.get_by_test_id(id)
    async def back():
        if await mv().is_visible():
            await mv().get_by_role('button',name='Xong',exact=True).tap()
            await expect(mv()).to_be_hidden()

    async def downloads():
        await label('Thu nhỏ trình phát').tap()
        if mode=='switch' and not args.before:
            pill=test('download-island-compact')
            await expect(pill).to_contain_text('MV 50%')
            await expect(pill).to_be_enabled()
            box=await pill.bounding_box()
            assert box and min(box['width'],box['height'])>=44,box
            await shot('mini')
            await pill.tap()
            await expect(test('offline-task-'+AUDIO)).to_contain_text('50%')
            await shot('one-tap')
            await test('offline-close').tap()
            assert await p.evaluate('tone()')==330
            print('PASS single tap: MV 50% remains visible while another song plays; showing and dismissing details did not stop the decoder.')
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await p.get_by_role('button',name='Đã tải',exact=True).tap()
        if mode!='online':
            await p.get_by_role('button',name='Chọn bài tải',exact=True).wait_for()
        await shot('hub')
        if not args.before:
            await test('offline-hub').tap()
            item=test('offline-task-'+AUDIO)
            await expect(item).to_contain_text('Phố sau mưa')
            await expect(item).not_to_contain_text('(Live)')
            await expect(test('offline-task-'+OTHER)).to_have_count(0)
            if args.scale:await item.evaluate(SCALE)

    async def verify_empty():
        assert not await p.evaluate("id=>!!index()[id]",STUDIO)
        assert await p.evaluate("async()=>!(await (await caches.open('holysic-mv-v1')).keys()).length")

    async def verify_content():
        await p.wait_for_function("id=>index()[id]?.height===480",arg=STUDIO)
        receipt=await p.evaluate(CHECK_BYTES,STUDIO)
        assert receipt==[480,AUDIO,len(s.small),hashlib.sha256(s.small).hexdigest()],receipt
        assert not await p.evaluate("id=>!!index()[id]",LIVE)
        assert len(set(s.requests))==len(s.requests)==(2 if mode=='cut' else 1),s.requests
        assert await p.evaluate("async()=>(await (await caches.open('holysic-mv-v1')).keys()).length===1")
        return receipt

    try:
        await player(p,1080,args.out/f'{mode}-{args.width}-rail.png' if mode=='switch' and not args.before else None)
        assert await p.evaluate('track()')==AUDIO
        assert await p.evaluate('tone()')==220
        await expect(label('Hiện ảnh bìa')).to_be_enabled()
        await p.wait_for_timeout(500)
        await label('Hiện ảnh bìa').hover()
        await p.mouse.down()
        try:await mv().wait_for()
        finally:await p.mouse.up()
        save=mv().get_by_role('button',name='Lưu',exact=True) if args.before else test('mv-save-button')
        if args.scale:
            await mv().evaluate(SCALE)
        await save.scroll_into_view_if_needed()
        await save.tap()
        await asyncio.wait_for(s.half.wait(),18)
        await p.wait_for_timeout(420)
        assert not await p.evaluate("id=>!!index()[id]",STUDIO)
        if args.before:
            print(mode,'HALF',await mv().inner_text(),flush=True)
        if not args.before:
            if mode=='online':
                await expect(mv()).to_contain_text('Tải cả bài hát')
            else:
                await expect(mv()).not_to_contain_text('Tải cả bài hát')
            progress=test('mv-save-progress')
            if args.scale:await mv().evaluate(SCALE)
            await progress.scroll_into_view_if_needed()
            if mode in ('short','unknown'):
                kb=(len(s.small)//2+1023)//1024
                await expect(progress).to_contain_text(f'{kb} KB')
                await expect(progress).not_to_contain_text('%')
            else:
                await expect(progress).to_contain_text(re.compile(r'50\s*%'))
            print(mode,'HALF',await progress.inner_text(), flush=True)
            await expect(progress).to_be_in_viewport()
            stop=test('mv-save-cancel')
            await expect(stop).to_be_in_viewport()
            box=await stop.bounding_box()
            assert box and min(box['width'],box['height'])>=44,box
        await shot('half')
        if mode=='change':
            await test('mv-open-picker').tap()
            await label('Tắt MV cho bài này').tap()
            await p.wait_for_function("""id=>JSON.parse(localStorage.getItem('@holysic/mv_picks_v1'))[id]?.id===null""",arg=AUDIO)
            s.release.set()
            await asyncio.wait_for(s.done.wait(),12)
            await p.wait_for_timeout(1100)
            stale=await p.evaluate(CHECK_BYTES,STUDIO)
            if args.before:
                print('BASELINE disabled while streaming; stale receipt:',stale,flush=True)
            else:
                await verify_empty()
                assert await p.evaluate('tunes.length===1&&!tunes[0].paused')
            await shot('change')
            if not args.before:
                await downloads()
                row=test('offline-task-'+AUDIO)
                await expect(row).to_contain_text(re.compile('đã tắt',re.I))
                await expect(test('offline-retry-'+AUDIO)).to_have_count(0)
                await expect(test('offline-stop-'+AUDIO)).to_have_count(0)
                await shot('change-review')
                assert await p.evaluate('tone()')==220
                assert await p.evaluate('tunes.length===1&&!tunes[0].paused&&!tunes[0].disruptions.length')
                print('PASS change: Tắt MV stops its write and no stale retry remains; audio continues.',flush=True)
            return
        if mode=='quota':
            # Only the MV payload write is refused; audio, art and prefs still work.
            await p.evaluate("""()=>{
              window.refused=0;
              const put=Cache.prototype.put;
              Cache.prototype.put=function(req,reply){
                if(String(req?.url??req).includes('/__holysic_mv__/')){
                  window.refused++;
                  return Promise.reject(new DOMException('Not enough space','QuotaExceededError'));
                }
                return put.call(this,req,reply)
              };
            }""")
        if mode in ('short','clipped','quota'):
            s.release.set()
            await asyncio.wait_for(s.done.wait(),15)
            await p.wait_for_timeout(1150)
            if mode=='quota':
                assert await p.evaluate('window.refused')==1
            partial=await p.evaluate(CHECK_BYTES,STUDIO)
            if args.before:
                print('BASELINE',mode,'receipt:', partial, flush=True)
            else:
                await verify_empty()
                await expect(test('mv-save-cancel')).to_be_hidden()
                await expect(test('mv-save-button')).to_be_visible()
                print('PASS',mode,'no receipt or file, retry available.',flush=True)
            await shot(mode)
            return
        if mode=='restart':
            # Close the whole profile mid-response. A subsequent offline cold boot
            # must not show a phantom video or replay the old transfer by itself.
            await c.close()
            s.release.set()
            await asyncio.wait_for(s.done.wait(),12)
            s.remote.clear()
            c,p=await s.launch(pw,args,folder,offline=True)
            await p.get_by_test_id('mini-player').get_by_label('Phát',exact=True).tap(timeout=45000)
            await p.wait_for_function('tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>.2')
            await verify_empty()
            assert not s.remote and not s.errors,(s.remote,s.errors)
            await shot('restart')
            print('PASS restart mid-transfer: no phantom receipt or file, local audio plays.',flush=True)
            return
        if mode=='cancel':
            await test('mv-save-cancel').tap()
            s.release.set()
            await asyncio.wait_for(s.done.wait(),15)
            await p.wait_for_timeout(600)
            await verify_empty()
            assert await p.evaluate('tunes.length===1&&!tunes[0].paused')
            await shot('cancelled')
            print('PASS cancel: no file, no receipt, original audio playing.',flush=True)
            return
        await back()
        await label('Bài tiếp').tap()
        await p.wait_for_function("id=>track()===id&&tunes.length===2&&tunes[0].paused&&!tunes[1].paused&&tunes[1].currentTime>.15",arg=OTHER)
        await p.evaluate('tunes[1].disruptions=[];window.secondStart=tunes[1].currentTime')
        assert await p.evaluate('tone()')==330
        assert not s.release.is_set()
        if mode=='switch' and not args.before:
            compact=test('download-island-compact')
            await expect(compact).to_be_enabled()
            await expect(compact).to_have_attribute('aria-label',re.compile('MV.*50%'))
            if args.width==390:await expect(compact).to_contain_text('MV 50%')
            else:
                path=p.get_by_role('button',name=re.compile('^Đường phát · Bản tải về')).last
                await expect(path).to_be_visible()
                assert await path.evaluate('n=>{const b=n.getBoundingClientRect();return !n.innerText.includes("Bản tải")&&b.width>=44&&b.height>=44&&n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}')
            await p.wait_for_function('tunes[1].currentTime>1.4')
            box=await compact.bounding_box()
            assert box and min(box['width'],box['height'])>=44,box
            assert await compact.evaluate('n=>{const b=n.getBoundingClientRect();return n.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))}')
            await shot('now-playing')
            await compact.tap()
            await expect(test('offline-task-'+AUDIO)).to_contain_text('50%')
            await shot('from-player')
            await test('offline-close').tap()
            await expect(label('Thu nhỏ trình phát')).to_be_visible()
            assert await p.evaluate('tone()')==330
        if mode in ('switch','online'):
            await downloads()
            if not args.before:
                await expect(test('offline-task-'+AUDIO)).to_contain_text('50%')
                await expect(test('offline-stop-'+AUDIO)).to_be_visible()
                await shot('active')
        if mode=='cut':await c.set_offline(True)
        s.release.set()
        await asyncio.wait_for(s.done.wait(),12)
        if mode=='cut':
            await p.wait_for_timeout(850)
            await verify_empty()
            await shot('cut')
            await downloads()
            retry=test('offline-retry-'+AUDIO)
            if not args.before:
                await expect(retry).to_be_disabled()
                await shot('offline')
            await c.set_offline(False)
            await p.wait_for_timeout(1000)
            assert len(s.requests)==1,s.requests
            await shot('downloads')
            if args.before:
                assert await test('offline-hub').count()==0
                print('BASELINE cut: no false receipt, no retry control in Downloads; received half before cut.',flush=True)
                return
            await expect(retry).to_be_enabled()
            await retry.tap()
        receipt=await verify_content()
        await p.wait_for_timeout(520)
        assert await p.evaluate("id=>track()===id&&tunes.length===2&&!tunes[1].paused&&!tunes[1].disruptions.length&&tunes[1].currentTime>secondStart+.22",OTHER),await p.evaluate('mediaStatus()')
        assert await p.evaluate('tone()')==330
        if not args.before and mode in ('switch','cut','online'):
            await expect(test('offline-task-'+AUDIO)).to_contain_text('Đã lưu')
            if mode=='online':
                await expect(test('offline-task-'+AUDIO)).to_contain_text('Chưa tải nhạc')
            else:
                await expect(test('offline-task-'+AUDIO)).not_to_contain_text('Chưa tải nhạc')
            await expect(test('offline-stop-'+AUDIO)).to_have_count(0)
            await expect(test('offline-retry-'+AUDIO)).to_have_count(0)
        await shot('complete')
        print(mode,'SWITCHED',await p.evaluate("[secondStart,...mediaStatus()]"),'receipt',receipt,'requests',s.requests,flush=True)
        assert not s.errors,s.errors
        if mode=='online':
            assert '/tone/220.wav' in s.remote and '/tone/330.wav' in s.remote,s.remote
            assert await p.evaluate("async()=>!(await (await caches.open('holysic-offline-audio-v1')).keys()).length")
            print('PASS online: no audio downloaded, live transfer visible in empty Downloads, 330Hz playing.',flush=True)
            return
        # A separate Chromium process, same profile and origin, no pre-seeding nor provider traffic.
        await c.close()
        s.remote.clear()
        c,p=await s.launch(pw,args,folder,offline=True)
        assert not await p.evaluate("navigator.onLine")
        await verify_content()
        await p.get_by_test_id('mini-player-open').tap(timeout=40000)
        if await p.evaluate("track()")!=AUDIO:
            await label('Bài trước').tap()
            try:
                await p.wait_for_function('id=>track()===id',arg=AUDIO,timeout=1800)
            except BrowserTimeout:
                # Previous first rewinds the current song when over 3.5 s in.
                assert await p.evaluate('track()')==OTHER
                await label('Bài trước').tap()
                await p.wait_for_function('id=>track()===id',arg=AUDIO)
        elif await label('Phát').is_visible():
            await label('Phát').tap()
        await p.wait_for_function("()=>tunes.some(t=>!t.paused&&t.currentTime>.05)")
        await label('Phát MV').tap()
        await p.wait_for_function("""()=>[...document.querySelectorAll('video')].some(v=>v.videoHeight===480&&
            !v.paused&&v.currentSrc.startsWith('blob:')&&v.currentTime>.1&&v.readyState>=2)""",timeout=30000)
        assert await p.evaluate('tone()')==220
        await shot('cold')
        assert not s.remote and not s.errors,(s.remote,s.errors)
        print('PASS',mode,'1080p stream, 480p save, B 330Hz not reset, cold 480p decode + A 220Hz offline.',flush=True)
    except Exception:
        if not p.is_closed():
            print(mode,'TRACE',s.requests,s.remote,s.errors,await p.evaluate('[mediaStatus(),videos(),track(),Object.keys(index())]'),flush=True)
            print((await p.locator('body').inner_text())[-800:],flush=True)
            await shot('failed')
        raise
    finally:
        s.release.set()
        await c.close()


async def check_policy(pw,args,folder,s):
    """Two supplemental cases: network gate and an atomic manual pick."""
    c,p=await s.launch(pw,args,folder)
    test=p.get_by_test_id
    label=lambda text:p.get_by_label(text,exact=True).last
    text=lambda value:p.get_by_text(value,exact=True).last
    item=lambda track:test('offline-task-'+track)
    async def capture(name):
        await p.screenshot(path=args.out/f'{s.mode}-{args.width}-{name}.png',animations='disabled')
    async def hub():
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await p.get_by_role('button',name='Đã tải',exact=True).tap()
        await test('offline-hub').tap()
    async def pick(track_id):
        return await p.evaluate("id=>JSON.parse(localStorage.getItem('@holysic/mv_picks_v1')||'{}')[id]",track_id)
    try:
        if s.mode=='wifi':
            # Leave audio playing; only the MV write responds to the network.
            await test('mini-player').get_by_label('Phát',exact=True).tap()
            await p.wait_for_function('tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>.1')
            await test('mini-player-open').tap()
            await expect(label('Phát MV')).to_be_enabled()
            await p.wait_for_timeout(500)
            await label('Phát MV').hover()
            await p.mouse.down()
            try:await test('mv-options-panel').wait_for()
            finally:await p.mouse.up()
            save=test('mv-save-button')
            await save.tap()
            await expect(test('mv-options-panel')).to_contain_text('Chưa xác nhận được Wi-Fi')
            await expect(test('mv-save-cancel')).to_have_count(0)
            assert not s.requests and not s.remote,(s.requests,s.remote)
            await capture('cellular')
            await test('mv-options-panel').get_by_role('button',name='Xong',exact=True).tap()
            await label('Thu nhỏ trình phát').tap()
            await hub()
            await expect(item(AUDIO)).to_contain_text('Cần xác nhận Wi-Fi')
            await p.evaluate("setNet('wifi')")
            await p.wait_for_timeout(350)
            assert not s.requests,'Connection changes are not authorisation to retry'
            await test('offline-retry-'+AUDIO).tap()
            await asyncio.wait_for(s.half.wait(),18)
            await expect(item(AUDIO)).to_contain_text('50%')
            await capture('wifi')
            if args.wifi_drop:
                await p.evaluate("setNet('cellular')")
                await expect(item(AUDIO)).to_contain_text('Cần xác nhận Wi-Fi')
                assert not await p.evaluate(CHECK_BYTES,STUDIO)
                await capture('wifi-interrupted')
                s.release.set()
                await asyncio.wait_for(s.done.wait(),10)
                await p.evaluate("setNet('wifi')")
                await p.wait_for_timeout(350)
                assert len(s.requests)==1,s.requests
                await test('offline-retry-'+AUDIO).tap()
            else:
                s.release.set()
            await expect(item(AUDIO)).to_contain_text('Đã lưu')
            if args.wifi_drop:
                assert len(set(s.requests))==len(s.requests)==2,s.requests
                print('PASS wifi-drop: confirmed cellular stopped payload; second explicit Wi-Fi retry used a fresh URL.',flush=True)
            assert await p.evaluate(CHECK_BYTES,STUDIO)==[480,AUDIO,len(s.small),hashlib.sha256(s.small).hexdigest()]
            assert await p.evaluate('tunes.length===1&&!tunes[0].paused&&!tunes[0].disruptions.length')
            print('PASS wifi: cellular refused, confirmed Wi-Fi plus explicit retry saved without touching local audio.',flush=True)
            return
        await hub()
        await expect(test('offline-inventory-'+OTHER)).to_contain_text('MV đã tắt')
        assert (await pick(OTHER))['id'] is None
        video=test('offline-mv')
        await expect(video).to_contain_text('1 bài còn thiếu')
        for a in ('cover','lyrics'):
            flag=test('offline-'+a)
            if await flag.get_attribute('aria-checked')=='true':
                await flag.tap()
        await video.tap()
        await test('offline-start').tap()
        await expect(item(AUDIO)).to_contain_text('Cần chọn MV',timeout=35000)
        await expect(item(OTHER)).to_have_count(0)
        assert not s.requests and not await p.evaluate('Object.keys(index()).length')
        await capture('not-found')
        await test('offline-retry-'+AUDIO).tap()
        picker=test('mv-picker-sheet')
        await expect(picker).to_contain_text('Phố sau mưa')
        await expect(picker).not_to_contain_text('Phố sau mưa (Live)')
        await capture('picker')
        query=test('mv-picker-query')
        await query.fill('https://youtu.be/'+STUDIO)
        await text('Dùng video từ link').tap()
        await expect(picker).to_have_count(0)
        assert (await pick(AUDIO))['id']==STUDIO and (await pick(OTHER))['id'] is None
        assert not s.requests,'Selecting a video is not permission to download'
        # Changing a choice must not leave review pointing to the old state
        # or silently start a download. The same task can now retry.
        await test('offline-hub').tap()
        await capture('picked')
        await expect(item(AUDIO)).to_contain_text('Đã chọn MV')
        load=p.get_by_role('button',name='Tải MV · Phố sau mưa',exact=True)
        await expect(load).to_have_attribute('data-testid','offline-retry-'+AUDIO)
        await load.tap()
        await asyncio.wait_for(s.half.wait(),18)
        await expect(item(AUDIO)).to_contain_text('50%')
        s.release.set()
        await expect(item(AUDIO)).to_contain_text('Đã lưu')
        assert await p.evaluate(CHECK_BYTES,STUDIO)==[480,AUDIO,len(s.small),hashlib.sha256(s.small).hexdigest()]
        assert (await pick(OTHER))['id'] is None
        await capture('recovered')
        print('PASS unavailable: skip disabled copy, choose a link, then explicitly retry same row and record.',flush=True)
    except Exception:
        print(s.mode,'TRACE',s.requests,s.remote,await p.evaluate('[mediaStatus(),videos(),track(),Object.keys(index())]'),flush=True)
        print((await p.locator('body').inner_text())[-800:],flush=True)
        await capture('failed')
        raise
    finally:
        s.release.set()
        await c.close()


async def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',type=Path)
    parser.add_argument('--before',action='store_true')
    parser.add_argument('--width',type=int,default=390)
    parser.add_argument('--scale',action='store_true',help='Exercise panel text at 2× CSS size')
    parser.add_argument('--wifi-drop',action='store_true',help='Require verified Wi-Fi → cellular mid-transfer cancellation')
    checks=['switch','cut','unknown','short','clipped','restart','change','quota']
    extra=['wifi','unavailable']
    parser.add_argument('--only',choices=checks+['cancel','online']+extra,nargs='+')
    args=parser.parse_args()
    args.root=args.root.resolve()
    args.out.mkdir(exist_ok=True,parents=True)
    cases=args.only or checks+([] if args.before else ['cancel','online'])
    if args.before and any(x in cases for x in ['cancel']+extra):
        parser.error('This scenario needs the new controls')
    small,large=fixture('854x480'),fixture('1920x1080')
    print('Fixture sizes',len(small),len(large),flush=True)
    async with async_playwright() as pw:
        for mode in cases:
            s=Source(small,large,mode)
            server=await asyncio.start_server(s.respond,'127.0.0.1',0)
            s.host='http://127.0.0.1:'+str(server.sockets[0].getsockname()[1])
            with tempfile.TemporaryDirectory() as folder:
                async with server:
                    test=check_policy if mode in extra else scenario
                    await test(pw,args,folder,s)
                    assert not s.errors,s.errors


if __name__=='__main__':
    asyncio.run(main())
