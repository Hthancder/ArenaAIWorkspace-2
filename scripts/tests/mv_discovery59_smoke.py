"""Actual HolySic web player with a canned video catalogue, WAV and H.264. Blocks external traffic.
Run: SHOT_DIR=out python scripts/tests/mv_discovery59_smoke.py WEB --chromium PATH
Optional --only before before-miss before-private before-live to reproduce R58's failures.
"""
import argparse
import asyncio
import base64
import mimetypes
import os
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, unquote, unquote_plus, urlsplit

from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SCALE
from lyrics_editor_integrity_smoke import HOST, wav


TITLE, ARTIST = 'Đường về nhà', 'Hà Đông'
LOCAL, BY = 'Phòng thu riêng 591', 'Nhóm riêng 592'
RIGHT, LIVE, COVER = 'hs59match01', 'hs59stage01', 'hs59cover01'
EXACT = 'Ha Dong - Duong ve nha (Official MV)'
OTHER = 'D.V.N. (2026)'
PLAIN = ARTIST+' '+TITLE.lower()
CASES = ('legacy', 'auto', 'ambiguous', 'private', 'disabled', 'late', 'navigation')


def item(vid, title, channel=ARTIST):
    assert len(vid) == 11
    return dict(url='/watch?v='+vid, title=title, uploaderName=channel, duration=120)


def answers(mode, q):
    if mode in ('before-live', 'ambiguous','navigation'):
        return [item(LIVE, TITLE+' (LIVE) | Official MV'),
                item(COVER, TITLE+' (Cover) | Official MV'), item(RIGHT, OTHER)]
    filler = [item('h59fill%04d' % i, 'Khúc giao mùa '+str(i+1), 'Nhật Hạ') for i in range(14)]
    if q == PLAIN:
        filler.append(item(RIGHT, EXACT, 'Ha Dong'))
    return filler


def media():
    # Faststart + byte ranges give the real player a seekable timeline from frame one.
    # The moving colour field and video IDs determine network identity;
    # the test observes real decoded dimensions, advancing frames and the audio clock.
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder)/'mv.mp4'
        subprocess.run([
            'ffmpeg', '-loglevel', 'error', '-filter_threads', '1', '-f', 'lavfi', '-i',
            'gradients=s=640x360:r=12:d=40:n=4:c0=0x1d234b:c1=0x904360:c2=0xef8960:'
            'c3=0xf4cd93:x0=120:y0=270:x1=500:y1=80:speed=.025:seed=42',
            '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-threads', '1', '-preset', 'ultrafast',
            '-crf', '23', '-g', '12', '-movflags', '+faststart', str(path)], check=True)
        return path.read_bytes()


SEED = """async ([mode, track, audio, live, known]) => {
  const save=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const art=document.createElement('canvas');art.width=art.height=240;
  const c=art.getContext('2d'), g=c.createLinearGradient(0,20,0,210);
  g.addColorStop(0,'#232341');g.addColorStop(.68,'#cd6564');g.addColorStop(1,'#ffba97');
  c.fillStyle=g;c.fillRect(0,0,240,240);
  c.fillStyle='#ffce96';c.beginPath();c.arc(153,125,52,0,2*Math.PI);c.fill();
  for(const [j,color] of ['#8f526a','#58334e','#252036'].entries()){
    c.fillStyle=color;c.beginPath();c.moveTo(0,240);
    for(let x=0;x<=240;x++)c.lineTo(x,141+j*27+17*Math.sin(x/49+j*3)+6*Math.sin(x/32));
    c.lineTo(240,240);c.fill();
  }
  track.artworkUrl=art.toDataURL();
  const queue=[track];
  if(mode==='late') queue.push({...track,id:'itunes-stage59',album:'Live'});
  save('preferences',{onboarded:true,language:'vi',launchAnimation:'off',resumeQueue:true,
    minimalHintSeen:true,playerStyle:'FLAGSHIP',musicVideo:true,videoAutoPlay:mode==='auto',
    videoAmbient:false,videoAmbientApp:false,videoQuality:360,videoAudio:false,
    crossfadeSec:0,jukeboxMode:'off',aiDjEnabled:false});
  save('playback_session',{queue,index:0,positionSec:1,repeat:'OFF',shuffle:false});
  const bytes=Uint8Array.from(atob(audio),c=>c.charCodeAt(0));
  const cache=await caches.open('holysic-offline-audio-v1'),downloads={};
  for (const t of queue){
    downloads[t.id]={track:t,localUri:'blob:fixture',sizeBytes:bytes.length,downloadedAt:Date.now()};
    await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
  }
  save('downloads',downloads);
  if(mode==='legacy'||mode==='before')save('mv_ids',{[track.id]:{id:null,at:Date.now()-1300}});
  if(mode==='disabled'){
    save('mv_ids',{[track.id]:{id:known,at:Date.now()}});
    save('mv_picks',{[track.id]:{id:null,at:Date.now()}});
  }
  if(mode==='late')save('mv_picks',{[queue[1].id]:{id:live,at:Date.now()}});
}"""

OBSERVE = """window.songs=[];
window.Audio=new Proxy(Audio,{construct(t,args){
  const a=Reflect.construct(t,args);
  a.addEventListener('playing',()=>{
    if(a.src.startsWith('blob:')&&!songs.includes(a)){
      a.addEventListener('pause',()=>a.suspended=true);
      songs.push(a);
    }
  });
  return a;
}});
window.clip=()=>[...document.querySelectorAll('video')].find(v=>v.videoWidth===640&&v.videoHeight===360&&v.clientWidth>110);
window.telemetry=()=>[document.visibilityState,...[...document.querySelectorAll('video')].map(v=>[v.currentSrc,v.muted,v.paused,v.videoWidth,v.videoHeight,v.clientWidth,v.currentTime,v.duration,v.readyState,v.seeking])];
window.picks=()=>JSON.parse(localStorage.getItem('@holysic/mv_picks_v1')||'{}');
"""


async def run(browser, root, video, mode):
    before = mode.startswith('before')
    private = mode in ('before-private', 'private')
    narrow = private or mode in ('auto', 'disabled','navigation')
    track = dict(id='itunes-private59' if private else 'itunes-studio59',
                 title=LOCAL if private else TITLE, artist=BY if private else ARTIST,
                 album='Studio', source='offline' if private else 'itunes', durationSec=120, artworkUrl='')
    ctx = await browser.new_context(has_touch=True, service_workers='block', locale='vi-VN',
                                    viewport=dict(width=320,height=568) if narrow else dict(width=390,height=844))
    page = await ctx.new_page()
    page.set_default_timeout(22000)
    page.set_default_navigation_timeout(60000)
    errors, queries, streams, requests, decoded = [], [], [], [], []
    hold, release, returned = asyncio.Event(), asyncio.Event(), asyncio.Event()
    page.on('pageerror', lambda e: errors.append(str(e)))
    cors = {'Access-Control-Allow-Origin':'*', 'Cache-Control':'no-store'}

    async def route(r):
        req = r.request
        u = urlsplit(req.url)
        if u.hostname == urlsplit(HOST).hostname:
            if u.path == '/seed':
                return await r.fulfill(body='<html></html>',content_type='text/html')
            f = (root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.abort()
        requests.append(unquote_plus(req.url+' '+(req.post_data or '')))
        if 'piped' in (u.hostname or '') and u.path == '/search' and 'q' in parse_qs(u.query):
            if parse_qs(u.query).get('filter')==['music_songs']:
                return await r.abort()  # unrelated audio metadata lookup, not video discovery
            q = parse_qs(u.query)['q'][0]
            queries.append(q)
            return await r.fulfill(headers=cors, json={'items':answers(mode,q)})
        if u.path.startswith('/streams/'):
            vid = u.path.split('/')[-1]
            streams.append(vid)
            if mode == 'late' and vid == RIGHT:
                hold.set()
                await asyncio.wait_for(release.wait(), 40)
            await r.fulfill(headers=cors, json={'videoStreams':[
                {'url':'https://screen.invalid/'+vid+'.mp4', 'quality':'360p', 'mimeType':'video/mp4'}]})
            if mode == 'late' and vid == RIGHT:
                returned.set()
            return
        if u.hostname == 'screen.invalid':
            decoded.append(u.path)
            range_ = req.headers.get('range','')
            if range_.startswith('bytes='):
                start,_,end = range_[6:].partition('-')
                a = int(start or 0)
                b = min(len(video)-1,int(end or len(video)-1))
                return await r.fulfill(headers={**cors, 'Accept-Ranges':'bytes','Content-Range':f'bytes {a}-{b}/{len(video)}'},status=206,
                    content_type='video/mp4',body=video[a:b+1])
            return await r.fulfill(headers=cors,content_type='video/mp4',body=video)
        if u.hostname == 'i.ytimg.com':
            return await r.fulfill(headers=cors,content_type='image/svg+xml',
                body='<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90">'
                     '<rect width="160" height="90" fill="#4a3149"/><circle cx="85" cy="43" r="27" fill="#eb8d6d"/></svg>')
        await r.abort()

    await ctx.route('**/*',route)
    await page.add_init_script(OBSERVE)
    label = lambda text:page.get_by_label(text,exact=True).last
    text = lambda t:page.get_by_text(t,exact=True).last

    async def shot(name):
        if os.getenv('SHOT_DIR'):
            path=Path(os.environ['SHOT_DIR'])
            path.mkdir(exist_ok=True,parents=True)
            await page.wait_for_timeout(280)
            await page.screenshot(path=path/(mode+'-'+name+'.png'))

    async def picture(expected):
        await page.wait_for_function("()=>clip()")
        await page.wait_for_function("id=>clip()&&!clip().paused&&clip().muted&&clip().currentSrc.endsWith('/'+id+'.mp4')",arg=expected)
        t = await page.evaluate('clip().currentTime')
        await page.wait_for_function('t=>clip().currentTime>t+.22',arg=t)
        assert set(streams)=={expected} and set(decoded)=={'/'+expected+'.mp4'}, (streams,decoded)
        await label('Hiện thông tin MV').wait_for()
        await shot('playing')

    async def notice():
        await text('Chọn MV').wait_for()
        await shot('notice')
        assert not await page.evaluate('!!clip()') and not decoded
        if before:
            await text('Không tìm thấy MV cho bài này').wait_for()
        else:
            btn = page.get_by_test_id('mv-discovery-pick')
            await btn.wait_for()
            assert await btn.evaluate('''el=>{
              const r=el.getBoundingClientRect();
              return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }'''), 'The picker must remain tappable on a short screen'
            await page.get_by_text({'private':'Chọn MV cho tệp này','ambiguous':'Có video để chọn',
                                    'disabled':'Bạn đã tắt MV cho bài này','navigation':'Có video để chọn'}[mode],exact=False).first.wait_for()

    async def chooser():
        await text('Chọn MV').tap()
        await text('Chọn MV cho bài').wait_for()

    try:
        await page.goto(HOST+'/seed')
        await page.evaluate(SEED,[mode,track,base64.b64encode(wav()).decode(),LIVE,RIGHT])
        await page.goto(HOST)
        mini = page.get_by_test_id('mini-player')
        await mini.get_by_label('Phát',exact=True).tap(timeout=55000)
        await page.wait_for_function('songs.length===1&&!songs[0].paused&&songs[0].currentTime>.05')
        await page.get_by_test_id('mini-player-open').tap()
        await label('Thu nhỏ trình phát').wait_for()
        initial = await page.evaluate('songs[0].currentTime')
        if mode != 'auto':
            await label('Phát MV').wait_for()
            assert not queries and not streams, (queries,streams)
            await label('Phát MV').tap()
        if mode in ('before','before-miss'):
            await notice()
            assert len(set(queries))==(0 if mode=='before' else 2), queries
            await chooser()
            await text(EXACT).wait_for()
            await text(EXACT).scroll_into_view_if_needed()
            await shot('found')
            await text(EXACT).tap()
            await picture(RIGHT)
        elif mode in ('auto', 'legacy'):
            await picture(RIGHT)
            assert PLAIN in queries and len(set(queries))==3,queries
            assert not await page.evaluate('id=>picks()[id]||null',track['id'])
        elif mode=='before-live':
            await picture(LIVE)
        elif mode=='ambiguous':
            await notice()
            assert not streams and len(set(queries))==3,(streams,queries)
            await chooser()
            await text(OTHER).wait_for()
            await shot('found')
            assert len(queries)==3, 'The chooser should reuse its shortlist, not query again'
            await page.get_by_test_id('mv-result-'+RIGHT).tap()
            await picture(RIGHT)
            assert await page.evaluate('id=>picks()[id].id',track['id'])==RIGHT
        elif mode=='navigation':
            await notice()
            await chooser()
            await label('Quay lại tuỳ chọn MV').tap()
            panel=page.get_by_test_id('mv-options-panel')
            pick=page.get_by_test_id('mv-open-picker')
            await expect(panel).to_be_visible()
            await expect(pick).to_be_focused()
            await page.keyboard.press('Enter')
            chooser_panel=page.get_by_test_id('mv-picker-sheet')
            await expect(chooser_panel).to_be_visible()
            await page.set_viewport_size({'width':568,'height':320})
            await chooser_panel.evaluate(SCALE)
            for control in [chooser_panel.get_by_role('button',name='Xong',exact=True),
                            chooser_panel.get_by_role('button',name='Quay lại tuỳ chọn MV',exact=True),
                            chooser_panel.get_by_role('button',name='Tắt MV cho bài này',exact=True),
                            chooser_panel.get_by_test_id('mv-picker-alternative')]:
                rect=await control.bounding_box()
                assert rect and rect['width']>=44 and rect['height']>=44 and rect['y']>=0 and rect['y']+rect['height']<=320,(control,rect)
                assert await control.evaluate("""el=>{
                  const r=el.getBoundingClientRect(), point=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                  return !!point&&el.contains(point);
                }"""),control
            first=page.get_by_test_id('mv-result-'+LIVE)
            await expect(first).to_be_visible()
            can_hit='''el=>{
              const r=el.getBoundingClientRect(), point=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
              return !!point&&el.contains(point);
            }'''
            assert await first.evaluate(can_hit), 'The first result must be tappable without scroll at 2x'
            await shot('chooser-landscape')
            lower=page.get_by_test_id('mv-result-'+RIGHT)
            await lower.scroll_into_view_if_needed()
            assert await lower.evaluate(can_hit), 'A lower result must remain tappable after scrolling'
            await shot('chooser-landscape-lower')
            await page.keyboard.press('Escape')
            await expect(chooser_panel).to_have_count(0)
            await expect(panel).to_be_visible()
            await expect(pick).to_be_focused()
            await shot('options-landscape-return')
            await page.keyboard.press('Escape')
            await expect(panel).to_be_hidden()
            assert not streams and not decoded and not await page.evaluate('id=>picks()[id]||null',track['id'])
            await page.set_viewport_size({'width':320,'height':568})
            await chooser()
            candidate=page.get_by_test_id('mv-result-'+RIGHT)
            await candidate.tap()
            await picture(RIGHT)
            assert await page.evaluate('id=>picks()[id].id',track['id'])==RIGHT
        elif private:
            await notice()
            assert not queries and not streams
            await chooser()
            await label('Tìm MV').fill('https://youtu.be/'+RIGHT)
            await text('Dùng video từ link').wait_for()
            await shot('link')
            await text('Dùng video từ link').tap()
            await page.wait_for_function('id=>picks()[id]?.id',arg=track['id'])
            if before:
                await text('Không tìm thấy MV cho bài này').wait_for()
                assert queries and not streams
            else:
                await picture(RIGHT)
                assert not queries and not any(LOCAL in s or BY in s for s in requests),requests
        elif mode=='disabled':
            await notice()
            assert not queries and not streams
            assert await page.evaluate('id=>picks()[id]?.id===null',track['id'])
        elif mode=='late':
            await asyncio.wait_for(hold.wait(),18)
            await label('Bài tiếp').tap()
            await page.wait_for_function('songs.length===2&&songs[0].paused&&!songs[1].paused')
            await label('Phát MV').tap()
            await page.wait_for_function('()=>clip()&&clip().videoWidth===640&&!clip().paused')
            release.set()
            await asyncio.wait_for(returned.wait(),15)
            await page.wait_for_timeout(600)
            assert set(streams)=={RIGHT,LIVE} and set(decoded)=={'/'+LIVE+'.mp4'},(streams,decoded)
            assert await page.evaluate('id=>clip().currentSrc.endsWith(id+".mp4")&&!clip().paused',LIVE)
            await shot('still-live')
        if mode!='late':
            await page.wait_for_function('t=>songs[0].currentTime>t+.25',arg=initial)
            assert await page.evaluate('songs.length===1&&!songs[0].suspended&&!songs[0].paused&&!songs[0].muted')
        assert not errors,errors
        print('REPRO' if before else 'PASS',mode,'queries',queries,'streams',streams,
              'audio',round(initial,2),'→',round(await page.evaluate('songs.at(-1).currentTime'),2),flush=True)
    except Exception:
        print('video',await page.evaluate('telemetry()'),flush=True)
        await shot('failure')
        print('FAIL',mode,errors,queries,streams,decoded,(await page.locator('body').inner_text())[-600:],flush=True)
        raise
    finally:
        release.set()
        await ctx.close()


async def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--only',nargs='+',choices=CASES+('before','before-miss','before-live','before-private'))
    args=ap.parse_args()
    video=media()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,
          args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for mode in args.only or CASES:
            await run(browser,args.web.resolve(),video,mode)
        await browser.close()


if __name__=='__main__':
    asyncio.run(main())
