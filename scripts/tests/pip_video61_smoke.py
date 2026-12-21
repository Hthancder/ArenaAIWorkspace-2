"""Real Chromium Document PiP. No window or transport API mock, no outbound traffic.
python scripts/tests/pip_video61_smoke.py EXPORTED_WEB --chromium PATH --out SHOTS
A saved H.264 test clip pans over the synthetic album sleeve; the queue has two
recordings of one title. Runs over a local WAV and saved synced lyrics.
"""
import argparse
import asyncio
import base64
import mimetypes
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright,expect
import re
from mv_discovery59_smoke import HOST, TITLE, ARTIST, RIGHT, LIVE, SEED, OBSERVE, wav


def movie(art):
    with tempfile.TemporaryDirectory() as tmp:
        cover = Path(tmp)/'art.png'
        cover.write_bytes(base64.b64decode(art.split(',',1)[1]))
        clip = Path(tmp)/'clip.mp4'
        subprocess.run(['ffmpeg','-loglevel','error','-filter_threads','1','-loop','1','-framerate','12',
            '-i',str(cover),'-t','50','-vf','scale=800:800,crop=640:360:80+74*sin(t*.6):260+60*cos(t*.4)',
            '-pix_fmt','yuv420p','-c:v','libx264','-threads','1','-preset','ultrafast',
            '-crf','21','-g','12','-movflags','+faststart',str(clip)],check=True)
        return clip.read_bytes()


SAVED = """async ([id, vid, source]) => {
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const get=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
  const bytes=Uint8Array.from(atob(source),c=>c.charCodeAt(0));
  const file='/__holysic_mv__/'+vid;
  await (await caches.open('holysic-mv-v1')).put(file,new Response(bytes,{headers:{'Content-Type':'video/mp4'}}));
  const [track,live]=get('playback_session').queue;
  put('mv_saved',{[vid]:{videoId:vid,trackId:id,title:track.title,artist:track.artist,
    artworkUrl:track.artworkUrl,bytes:bytes.length,height:360,label:'360p',file,savedAt:Date.now()}});
  put('mv_picks',{...get('mv_picks'),[id]:{id:vid,at:Date.now()}});
  const score=[[0,'Mây trôi trên mái nhà'],[15,'Chiều qua đây'],[22,'Cánh đồng thơm mùi nắng'],
    [30,'Đường về qua bao bờ đê, qua từng vườn cây xanh'],[45,'Đèn thành phố đã lên']];
  const lines=score.map(([startSec,text],i)=>({id:'L'+i,text,startSec}));
  put('lyrics_index',{[id]:{kind:'override',provider:'User',synced:true,lines:lines.length,fp:'fixture',savedAt:Date.now()}});
  localStorage.setItem('@holysic/lyrics_v1/'+id,JSON.stringify({trackId:id,provider:'User',
    synced:true,wordSynced:false,lines,editText:score.map(([at,t])=>at+' '+t).join('\\n')}));
  put('preferences',{...get('preferences'),settingsMode:'full',lyricsOffsets:{[id]:1500},
    pipLyrics:true,pipEffect:'minimal',playerStyle:'FLAGSHIP',musicVideo:true,videoAutoPlay:false});
}"""
MOVIE = """()=>[...document.querySelectorAll('video')].find(v=>v.videoWidth===640&&v.videoHeight===360)"""
PIXEL = """()=>{
  const c=document.querySelector('canvas:not([hidden])');
  if(!c||!c.width)return [];
  return [...c.getContext('2d').getImageData(Math.round(c.width*.6),Math.round(c.height*.15),1,1).data];
}"""
PREF = """()=>JSON.parse(localStorage.getItem('@holysic/preferences_v1'))"""


async def run(browser, root, out, return_audit, must_hide, scopes=False):
    track = dict(id='itunes-studio61',title=TITLE,artist=ARTIST,album='Studio',
                 source='itunes',durationSec=120,artworkUrl='')
    ctx = await browser.new_context(viewport=dict(width=390,height=844),has_touch=True,
                                    service_workers='block',locale='vi-VN')
    page = await ctx.new_page()
    page.set_default_navigation_timeout(85000)
    page.set_default_timeout(20000)
    errors, video_requests = [], []
    page.on('pageerror',lambda e:errors.append(str(e)))

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed': return await r.fulfill(content_type='text/html',body='<html></html>')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if '/streams/' in u.path or r.request.resource_type=='media':
            video_requests.append(r.request.url)
        await r.abort()

    await ctx.route('**/*',route)
    await page.add_init_script(OBSERVE+"\nwindow.movie="+MOVIE+";window.pref="+PREF+
        ";Object.defineProperty(navigator,'onLine',{get:()=>false});"
        "window.moviesOne=()=>songs.length===1&&movie()===movie1&&!song1.muted&&movie1.muted&&"
        "![...document.querySelectorAll('video')].some(v=>v.srcObject instanceof MediaStream);")
    button=lambda t:page.get_by_label(t,exact=True).last
    test=page.get_by_test_id
    win=None

    async def open_window(trigger):
        async with ctx.expect_page(timeout=15000) as opened:
            await trigger.tap()
        w=await opened.value
        w.on('pageerror',lambda e:errors.append(str(e)))
        await w.locator('.stage').wait_for(timeout=18000)
        assert await page.evaluate("!!documentPictureInPicture.window")
        await w.set_viewport_size(dict(width=440,height=322))
        return w

    async def shot(name, view=None):
        if out:
            await view.wait_for_timeout(200)
            await view.screenshot(path=out/(name+'.png'),timeout=16000)
    try:
        await page.goto(HOST+'/seed')
        await page.evaluate(SEED,['late',track,base64.b64encode(wav()).decode(),LIVE,RIGHT])
        art=await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue[0].artworkUrl")
        clip=movie(art)
        await page.evaluate(SAVED,[track['id'],RIGHT,base64.b64encode(clip).decode()])
        if scopes:
            await page.evaluate("""()=>{const key='@holysic/preferences_v1';
              localStorage[key]=JSON.stringify({...JSON.parse(localStorage[key]),pipLyrics:false});}""")
        await page.goto(HOST,wait_until='domcontentloaded')
        await test('mini-player').get_by_label('Phát',exact=True).tap(timeout=75000)
        await page.wait_for_function("songs.length===1&&!songs[0].paused")
        await page.get_by_role('tab',name='HolySic',exact=True).tap()
        field=page.get_by_placeholder('Tìm cài đặt')
        await field.fill('Lời bài hát' if scopes else 'PiP')
        await test('setting-row-lyrics').tap()
        if return_audit == 'fallback':
            assert not await page.evaluate("!!window.documentPictureInPicture")
            assert await page.evaluate("!!document.pictureInPictureEnabled")
            assert not await button('Ưu tiên MV').is_visible()
            if not scopes:await page.get_by_text('Thẻ nhạc & lời').wait_for()
            else:
                await expect(test('settings-pip-open')).to_have_attribute('aria-expanded','false')
                await expect(test('settings-pip-controls')).to_have_count(0)
            before=await page.evaluate('songs[0].currentTime')
            await page.wait_for_timeout(550)
            sleeping=await page.evaluate('''()=>{
              const p=document.querySelector('[data-testid="settings-scroll"]');
              const active=[...document.querySelectorAll('video')].filter(v=>v.srcObject instanceof MediaStream&&!v.paused&&v.srcObject.active);
              return [p.scrollHeight,active.length,p.scrollTop];
            }''')
            print('R88_PIP_FALLBACK_SETTINGS_IDLE',sleeping,flush=True)
            await shot('fallback-settings',page)
            if scopes:
                assert sleeping[0]<=1610 and sleeping[1]==0,sleeping
                await test('settings-back').tap()
                await field.fill('hiệu ứng lời trong pip')
                await test('setting-row-lyrics').tap()
                await expect(test('settings-pip-open')).to_have_attribute('aria-expanded','true')
                await expect(test('pip-card-settings')).to_have_attribute('aria-expanded','false')
                await test('pip-card-settings').tap()
                square=test('pip-card-styles').get_by_role('radio',name='Bìa vuông',exact=True)
                await square.focus()
                await page.keyboard.press('Space')
                await expect(square).to_have_attribute('aria-checked','true')
                await test('pip-card-settings').tap()
                assert await page.evaluate("pref().pipStyle==='square'")
                glow=test('settings-pip-effect-choices').get_by_role('radio',name=re.compile(r'PiP: .*sáng'))
                await glow.focus()
                await page.keyboard.press('Space')
                await expect(glow).to_have_attribute('aria-checked','true')
                assert await page.evaluate("pref().pipEffect==='glow'&&pref().lyricsEffect!=='glow'&&pref().pipLyrics===false")
                print('R88_PIP_LEGACY_EFFECT_EDIT_WHILE_CAPTIONS_HIDDEN',flush=True)
                await shot('fallback-deep-effects',page)
            await test('pip-try').tap()
            await page.wait_for_function("document.pictureInPictureElement?.srcObject instanceof MediaStream")
            assert await page.evaluate("t=>songs.length===1&&!songs[0].paused&&songs[0].currentTime>=t",before)
            assert not await page.evaluate("!!movie()")
            await test('pip-try').tap()
            await page.wait_for_function("!document.pictureInPictureElement")
            await page.wait_for_timeout(300)
            running=await page.evaluate('''()=>[...document.querySelectorAll('video')]
              .filter(v=>v.srcObject instanceof MediaStream&&v.srcObject.active&&!v.paused).length''')
            print('R88_PIP_FALLBACK_AFTER_CLOSE',running,flush=True)
            if scopes:
                assert running==0,running
                await test('pip-try').tap()
                await page.wait_for_function("document.pictureInPictureElement?.srcObject instanceof MediaStream")
                await page.evaluate("window.csTracks=[...document.pictureInPictureElement.srcObject.getTracks()]")
                await page.get_by_role('tab',name='Trang chủ',exact=True).tap()
                assert await page.evaluate("!!document.pictureInPictureElement")
                await page.evaluate("document.exitPictureInPicture()")
                await page.wait_for_function("csTracks.every(t=>t.readyState==='ended')&&![...document.querySelectorAll('video')].some(v=>v.srcObject instanceof MediaStream)")
                assert await page.evaluate("songs.length===1&&!songs[0].paused")
                print('R88_PIP_CLOSE_RELEASED_MEDIA_TRAVEL_AND_REOPEN_VERIFIED',flush=True)
            assert not errors and not video_requests, (errors,video_requests)
            print('PASS genuine browser video-only PiP without Document PiP. Accurate settings, no MV request, one unchanged audio timeline.',flush=True)
            return
        await button('Ưu tiên MV').wait_for()
        assert not await page.evaluate('!!pref().pipVideo')
        await button('Ưu tiên MV').tap()
        await test('pip-caption-below').tap()
        await page.wait_for_function("pref().pipVideo===true&&pref().pipCaptionPosition==='below'")
        if return_audit == 'fixed':
            # MV users should not scroll past all six backup card styles.
            cards = test('pip-card-styles')
            await cards.get_by_text('Lời nhạc',exact=True).wait_for(state='hidden')
            await test('pip-card-settings').tap()
            await cards.get_by_text('Lời nhạc',exact=True).wait_for()
            assert await cards.get_by_role('radio').count()==6
            await cards.get_by_role('radio',name='Bìa vuông',exact=True).tap()
            await page.wait_for_function("pref().pipStyle==='square'")
            await test('pip-card-settings').tap()
            await test('pip-card-settings').get_by_text('Bìa vuông',exact=True).wait_for()
            await page.get_by_text('Hiệu ứng và kiểu chữ',exact=True).scroll_into_view_if_needed()
        await shot("settings",page)
        win=await open_window(test('pip-try'))
        await win.locator('.stage canvas').first.wait_for()
        assert not await page.evaluate('!!movie()')
        if return_audit == 'fixed':
            await win.get_by_role('status').get_by_text('Chưa mở MV').wait_for()
            assert await win.locator('.stage canvas').first.evaluate('c=>c.width===720&&c.height===720')
            assert await page.evaluate("![...document.querySelectorAll('video')].some(v=>v.srcObject instanceof MediaStream)")
        await shot('card',win)
        print('PASS opt-in through settings; opening PiP does not start or request a video.',flush=True)
        await page.get_by_role('tab',name='Trang chủ',exact=True).tap()
        await test('mini-player-open').tap()
        await button('Phát MV').tap()
        await page.wait_for_function("movie()&&movie().muted&&!movie().paused&&movie().currentSrc.startsWith('blob:')")
        await win.locator('.stage canvas').last.wait_for()
        await win.locator('.line').wait_for()
        await shot('player',page)
        await shot('below',win)
        await page.evaluate("window.movie1=movie();window.song1=songs[0]")
        start=await page.evaluate('[movie().currentTime,song1.currentTime]')
        sample=await win.evaluate(PIXEL)
        assert len(sample)==4 and sample[3]==255, sample
        await button('Thu nhỏ trình phát').tap()
        await page.set_viewport_size(dict(width=568,height=320))
        await page.wait_for_function("t=>movie()===movie1&&movie1.currentTime>t[0]+.9&&song1.currentTime>t[1]+.9",arg=start)
        await win.wait_for_function("v=>JSON.stringify(("+PIXEL+")())!==JSON.stringify(v)",arg=sample,timeout=9000)
        assert await page.evaluate("songs.length===1&&!song1.suspended&&!song1.paused&&!song1.muted&&movie1.muted")
        print('PASS real PiP H.264 pixels changed on the same muted decoder after minimizing and rotating; one continuous audio track.',flush=True)
        if return_audit != 'off':
            another = await ctx.new_page()
            await another.goto(HOST+'/seed')
            await another.bring_to_front()
            hidden = await page.evaluate('document.hidden')
            cd_window = None
            if not hidden:
                try:
                    await page.wait_for_function('document.hidden',polling=140,timeout=1600)
                    hidden = True
                except Exception:
                    # New Chromium headless can treat unrelated tabs as visible.
                    # Minimize the real opener window as a second attempt, never
                    # override document.hidden or fake visibility callbacks.
                    cdp = await ctx.new_cdp_session(page)
                    window_id=(await cdp.send('Browser.getWindowForTarget'))['windowId']
                    try:
                        await cdp.send('Browser.setWindowBounds',dict(windowId=window_id,bounds={'windowState':'minimized'}))
                        cd_window = (cdp,window_id)
                        await page.wait_for_function('document.hidden',polling=140,timeout=1800)
                        hidden = True
                    except Exception:
                        if must_hide:
                            raise AssertionError('Browser did not really background the opener tab')
            a,b=await page.evaluate('[song1.currentTime,movie1.currentTime]')
            color=await win.evaluate(PIXEL)
            await win.wait_for_function("v=>JSON.stringify(("+PIXEL+")())!==JSON.stringify(v)",arg=color,timeout=9000)
            assert await page.evaluate('([a,b])=>songs.length===1&&song1.currentTime>a&&movie()===movie1&&movie1.currentTime>=b', [a,b])
            print('Real opener hidden:',hidden,flush=True)
            ret=win.get_by_role('button',name='Về trình phát',exact=True)
            if return_audit == 'baseline':
                assert await ret.count()==0
                assert await page.evaluate("[...document.querySelectorAll('video')].some(v=>v.srcObject instanceof MediaStream)")
                print('BASELINE: no Player return, hidden captureStream video present on Document PiP path.',flush=True)
                await shot('unfocused-baseline',win)
                return
            await ret.wait_for()
            await win.locator('.cc').press('Tab')
            await win.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Về trình phát'")
            await shot('unfocused-return',win)
            before=await page.evaluate('song1.currentTime')
            await win.keyboard.press('Enter')
            await page.wait_for_function("!documentPictureInPicture.window")
            await button('Thu nhỏ trình phát').wait_for()
            await page.wait_for_function("document.activeElement?.getAttribute('aria-label')==='Thu nhỏ trình phát'")
            assert await page.evaluate('t=>song1.currentTime>=t&&moviesOne()&&!song1.paused',before)
            await shot('keyboard-return',page)
            await another.close()
            if cd_window:
                cdp,window_id=cd_window
                await cdp.send('Browser.setWindowBounds',dict(windowId=window_id,bounds={'windowState':'normal'}))
            await page.set_viewport_size(dict(width=390,height=844))
            win=await open_window(button('Mở cửa sổ nổi (PiP)'))
            await win.locator('.stage canvas').last.wait_for()
            await button('Thu nhỏ trình phát').tap()
            print('PASS keyboard return opens actual Player with focus and same original audio/video, reopens cleanly.',flush=True)
        await win.locator('.play').click()
        await page.wait_for_function('song1.paused&&movie1.paused')
        await win.locator('.cc').click()
        await win.locator('.line').wait_for(state='hidden')
        await page.wait_for_function("pref().pipLyrics===false")
        await win.locator('.cc').press('Space')
        await page.wait_for_function("pref().pipLyrics===true&&pref().pipCaptionPosition==='overlay'")
        await win.locator('.stage[data-layout=overlay] .line').wait_for()
        assert await page.evaluate("song1.paused&&pref().pipLyrics===true")
        await win.set_viewport_size(dict(width=260,height=180))
        bar=win.locator('input[type=range]')
        box=await bar.bounding_box()
        assert box and box['width']>30
        # Seek by dragging the actual thumb from Home. Tapping too near the
        # thumb on a tiny browser window would start a drag without moving it.
        async def seek(seconds, line):
            await bar.press("Home")
            await page.wait_for_function('song1.currentTime<.2&&song1.paused')
            duration=await page.evaluate('song1.duration')
            x=box['x']+8+(box['width']-16)*seconds/duration
            y=box['y']+box['height']/2
            await bar.evaluate("""el=>{window.emitted=-1;el.addEventListener('change',e=>{
                if(e.isTrusted)window.emitted=el.valueAsNumber;},{once:true})}""")
            await win.mouse.move(round(box['x']+8),y)
            await win.mouse.down()
            await win.mouse.move(round(x),y,steps=5)
            await win.mouse.up()
            emitted=await win.evaluate('window.emitted')
            print('Range target, emitted:',seconds,emitted,flush=True)
            assert abs(emitted-seconds)<3.4, emitted
            await page.wait_for_function("sec=>Math.abs(song1.currentTime-sec)<.2&&song1.paused",arg=emitted)
            await win.get_by_text(line,exact=True).wait_for(timeout=5500)
        await seek(27.2,'Cánh đồng thơm mùi nắng')
        await shot('overlay-short',win)
        await seek(39.0,'Đường về qua bao bờ đê, qua từng vườn cây xanh')
        await shot('overlay-wrap',win)
        assert await win.evaluate("""()=>[...document.querySelectorAll('button,input,.line')].every(n=>{
            const r=n.getBoundingClientRect();return r.width&&r.right<=innerWidth+.1&&r.bottom<=innerHeight+.1&&r.x>=0&&r.y>=0;})""")
        await win.locator('.cc').click()
        await win.locator('.stage[data-layout=below] .line').wait_for()
        await page.wait_for_function("pref().pipCaptionPosition==='below'")
        await shot('below-short',win)
        print('PASS paused seek, captions below/on/off, Space on CC did not resume; 260×180 short window fits.',flush=True)
        await page.set_viewport_size(dict(width=390,height=844))
        await test('mini-player-open').tap()
        await button('Hiện ảnh bìa').tap()
        await win.locator('.stage canvas').first.wait_for()
        assert not await win.locator('.cc').is_visible()
        if return_audit == 'fixed':
            await win.get_by_role('status').get_by_text('Đã ẩn MV').wait_for()
        await button('Hiện video').tap()
        await win.locator('.stage canvas').last.wait_for()
        await win.locator('.play').click()
        await page.wait_for_function("!song1.paused&&!movie1.paused")
        now=await page.evaluate("song1.currentTime")
        await win.close()
        await button('Mở cửa sổ nổi (PiP)').wait_for()
        await page.wait_for_function('n=>!song1.paused&&song1.currentTime>n&&movie()===movie1',arg=now)
        win=await open_window(button('Mở cửa sổ nổi (PiP)'))
        await win.locator('.stage canvas').last.wait_for()
        assert await page.evaluate("songs.length===1&&movie()===movie1")
        print('PASS hiding video restores the song card, show/close/reopen reuses the original audio and MV.',flush=True)
        await win.get_by_role('button',name='Bài tiếp').click()
        await page.wait_for_function("songs.length===2&&!songs[1].paused&&songs[0].paused")
        await win.locator('.stage canvas').first.wait_for()
        assert await win.evaluate("document.querySelector('.line').textContent===''&&document.querySelector('.cc').hidden")
        await button('Phát MV').tap()
        await test('mv-discovery').get_by_text('Đang ngoại tuyến',exact=True).wait_for()
        if return_audit == 'fixed':
            await win.get_by_role('status').get_by_text('MV cần mạng').wait_for()
        assert not await page.evaluate("!!movie()")
        assert not await win.locator('.stage canvas').last.is_visible()
        await shot('live-fallback',win)
        await button('Tắt cửa sổ nổi (PiP)').tap()
        await page.wait_for_function("!documentPictureInPicture.window")
        assert not errors and not video_requests, (errors,video_requests)
        print('PASS same-title Live with no offline video inherits neither Studio frames nor lyrics; no movie network requests or page errors.',flush=True)
    except Exception:
        print('FAIL',errors,video_requests,await page.evaluate("telemetry()"),
              (await page.locator('body').inner_text())[-900:],flush=True)
        await shot('failed-main',page)
        if win and not win.is_closed():
            print('PiP',await win.evaluate('document.body.innerText'),flush=True)
            await shot('failed-pip',win)
        raise
    finally:
        await ctx.close()


async def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('web',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--return-audit',choices=['off','baseline','fixed','fallback'],default='off')
    parser.add_argument('--headed',action='store_true',help='Require genuine opener tab visibility change on a real display')
    parser.add_argument('--r88-scopes',action='store_true')
    args=parser.parse_args()
    if args.out:args.out.mkdir(exist_ok=True,parents=True)
    flags=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required']
    if args.return_audit=='fallback':
        flags.append('--disable-blink-features=DocumentPictureInPictureAPI')
    async with async_playwright() as pw:
        b=await pw.chromium.launch(headless=not args.headed,executable_path=args.chromium,args=flags)
        await run(b,args.web.resolve(),args.out,args.return_audit,args.headed,args.r88_scopes)
        await b.close()


if __name__=='__main__':asyncio.run(main())
