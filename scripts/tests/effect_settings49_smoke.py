"""Actual local-media Settings proof for motion and fullscreen lyrics; no network.
python scripts/tests/effect_settings49_smoke.py EXPO_WEB OUT --chromium BIN [--baseline]
"""
import argparse
import asyncio
import base64
import mimetypes
import subprocess
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from full_cover38_smoke import enter_cover
from library_download_continuity_smoke import HOST, SCALE, SEED, pcm
from liquid_smoke import open_player

LRC = '[00:00]Mặt hồ xanh\n[00:08]Nắng qua mái\n[00:35]Con thuyền trôi'
WATCH = """() => {
  const a=window.addEventListener, r=window.removeEventListener, listeners=new Set();
  window.addEventListener=function(channel,f,...rest){
    if(channel==='pointermove')listeners.add(f);
    return a.call(this,channel,f,...rest);
  };
  window.removeEventListener=function(channel,f,...rest){
    if(channel==='pointermove')listeners.delete(f);
    return r.call(this,channel,f,...rest);
  };
  window.motionListeners=()=>listeners.size;
}"""
NORMAL = dict(settingsMode='full',motionTabs=False,appBackdrop='plain',appOrbParticles=False,
              motionFx='medium',motionCover=False,musicVideo=False,mvFullLyrics=True)

async def settings(page, label):
    await page.get_by_label('Thu nhỏ trình phát', exact=True).click()
    await page.get_by_role('tab',name='HolySic',exact=True).click()
    await page.get_by_role('button',name=label,exact=True).click()

async def video_case(browser,a):
    p,errors=await open_player(browser,a.web.resolve(),a.out,320,'day',has_touch=True,
      sidecar=LRC,preferences={**NORMAL,'playerStyle':'FLAGSHIP'})
    p.set_default_timeout(16000)
    lab=lambda s:p.get_by_label(s,exact=True).last
    sub=p.get_by_test_id('full-subtitles')
    stage=p.get_by_test_id('full-cover-stage')
    await enter_cover(p)
    await expect(stage).to_be_visible()
    await expect(sub).to_be_visible()
    await lab('Phụ đề lời bài hát').tap()
    await expect(sub).to_have_count(0)
    await lab('Thu nhỏ').tap()
    await settings(p,'Video âm nhạc')
    old=p.get_by_role('switch',name='full screen lyrics',exact=True)
    new=p.get_by_role('switch',name='Phụ đề toàn màn hình',exact=True)
    switch=old if a.baseline else new
    await switch.scroll_into_view_if_needed()
    await expect(switch).to_be_visible()
    await p.screenshot(path=a.out/'settings-video.png',animations='disabled')
    if a.baseline:
        await expect(old).to_be_disabled()
        print('BASE: Aa controls cover-only lyrics but its Settings toggle is disabled by MV master',flush=True)
    else:
        await expect(switch).to_be_enabled()
        for label in ('Tự phát MV','Chỉ tải qua Wi-Fi','Lời dưới MV'):
            await expect(p.get_by_role('switch',name=label,exact=True)).to_be_disabled()
        quality=p.get_by_role('radiogroup',name='Chất lượng tối đa')
        initial=quality.get_by_role('radio',checked=True)
        await expect(initial).to_have_count(1)
        await expect(initial).to_be_disabled()
        await switch.click()
        await p.wait_for_function("""()=>{
          const x=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
          return x.mvFullLyrics===true && x.musicVideo===false
        }""")
        await p.get_by_test_id('mini-player-open').click()
        await enter_cover(p)
        await expect(sub).to_be_visible()
        await p.set_viewport_size({'width':568,'height':320})
        await expect(stage).to_be_visible()
        await expect(sub).to_be_visible()
        await p.screenshot(path=a.out/'cover-lyrics-wide.png',animations='disabled')
        assert await p.evaluate('music===originalMusic&&!music.paused') and not errors,errors
        print('PASS cover-only lyrics: Aa → Settings switch usable with MV off → real landscape lyric view; MV playback controls remain disabled and state survives',flush=True)
    await p.close()

async def ready_case(browser,a):
    p=await browser.new_page(viewport={'width':390,'height':844},service_workers='block')
    p.set_default_timeout(17000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    root=a.web.resolve()
    async def local(route):
        url=urlsplit(route.request.url)
        if url.hostname=='listen.invalid':
            if url.path=='/seed': return await route.fulfill(body='<title>seed</title>',content_type='text/html')
            f=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await route.abort()
    await p.route('**/*',local)
    await p.goto(HOST+'/seed')
    await p.evaluate(SEED,[4,pcm()])
    clip=await asyncio.to_thread(subprocess.check_output,[
        'ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc=size=640x360:rate=18',
        '-t','13','-pix_fmt','yuv420p','-c:v','libvpx','-threads','1','-deadline','realtime','-f','webm','-'])
    await p.evaluate("""async b64=>{
      const pref='@holysic/preferences_v1',x=JSON.parse(localStorage.getItem(pref));
      localStorage.setItem(pref,JSON.stringify({...x, settingsMode:'full', musicVideo:true, videoAutoPlay:true,
        playerStyle:'FLAGSHIP', videoQuality:360, videoAmbient:false,videoAmbientApp:true,videoAudio:false}));
      const data=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
      const v=await caches.open('holysic-mv-v1'), file=location.origin+'/__holysic_mv__/motion-fixture.webm';
      await v.put(file,new Response(data,{headers:{'Content-Type':'video/webm'}}));
      localStorage.setItem('@holysic/mv_saved_v1',JSON.stringify({fixture:{videoId:'fixture',trackId:'itunes-r20-0',
        title:'Đường về nhà',artist:'Nguyễn An',artworkUrl:'',file,height:360,label:'360p',bytes:data.length,savedAt:Date.now()}}));
    }""",base64.b64encode(clip).decode())
    await p.goto(HOST+'/')
    await p.get_by_text('Bỏ qua',exact=True).click()
    await p.get_by_test_id('mini-player-open').click()
    label=lambda name:p.get_by_label(name,exact=True).last
    await label('Phát').click()
    await p.wait_for_function("""()=> [...document.querySelectorAll('video')].some(v=>v.videoWidth===640&&!v.paused)""")
    await label('Hiện ảnh bìa').click()
    await expect(label('Hiện video')).to_be_visible()
    await settings(p,'Video âm nhạc')
    if a.baseline:
        await expect(p.get_by_text('Đang chiếu',exact=False)).to_be_visible()
        print('BASE: Settings says MV is showing after switching the real saved MV back to the cover',flush=True)
    else:
        status=p.get_by_test_id('video-setting-status')
        await expect(status).to_contain_text('MV sẵn sàng · ưu tiên ảnh bìa')
        await expect(status).to_contain_text('bản đã lưu')
        assert (await status.inner_text()).find('Đang chiếu')<0
        ambient=p.get_by_role('switch',name='Ánh sáng khi ẩn MV',exact=True)
        app=p.get_by_role('switch',name='Giữ cảnh ở nền ứng dụng',exact=True)
        await expect(ambient).to_be_enabled()
        await app.click()
        await expect(ambient).to_be_disabled()
        await app.click()
        await expect(ambient).to_be_enabled()
        await status.scroll_into_view_if_needed()
        await p.screenshot(path=a.out/'settings-mv-ready.png',animations='disabled')
        print('PASS actual saved MV hidden by user: ready copy is labelled truthfully; app-only video lighting controls remain independent',flush=True)
    assert not errors,errors
    await p.close()

async def motion_case(browser,a,case):
    touch=case=='touch'
    reduced=case=='reduced'
    p,errors=await open_player(browser,a.web.resolve(),a.out,320,'reduce' if reduced else 'day',
      has_touch=touch,preferences={**NORMAL,'playerStyle':'FLAGSHIP','motionCover':touch or reduced})
    p.set_default_timeout(16000)
    await p.get_by_label('Thu nhỏ trình phát',exact=True).click()
    await p.wait_for_timeout(900)
    await p.evaluate(WATCH)
    await p.get_by_role('tab',name='HolySic',exact=True).click()
    await p.get_by_role('button',name='Chiều sâu & chuyển động',exact=True).click()
    sample=p.get_by_test_id('motion-preview')
    status=p.get_by_test_id('motion-preview-status')
    art=p.get_by_test_id('motion-preview-art')
    if a.baseline:
        old_hint=p.get_by_text('Bìa nghiêng 3D đang tắt',exact=True)
        await old_hint.scroll_into_view_if_needed()
        await p.wait_for_function('motionListeners()===1')
        await p.screenshot(path=a.out/'motion-old.png',animations='disabled')
        print('BASE: 3D cover disabled but Settings preview still owns the global Web pointer listener',flush=True)
    elif case!='motion':
        await expect(status).to_have_text('Giữ yên theo “Giảm chuyển động”.' if reduced else 'Cần chuột để xem chuyển động trên web.')
        assert await p.evaluate('motionListeners()')==0
        await sample.scroll_into_view_if_needed()
        await expect(status).to_be_in_viewport()
        await p.screenshot(path=a.out/(case+'.png'),animations='disabled')
        print('PASS still Web motion sample',case,flush=True)
    else:
        await expect(status).to_have_text('Bìa nghiêng 3D đang tắt.')
        assert await p.evaluate('motionListeners()')==0
        await sample.scroll_into_view_if_needed()
        await expect(status).to_be_in_viewport()
        await p.screenshot(path=a.out/'motion-disabled.png',animations='disabled')
        cover=p.get_by_role('switch',name='Bìa nghiêng 3D',exact=True)
        await cover.click()
        await expect(status).to_have_text('Di chuột để thử nghiêng bìa.')
        await sample.scroll_into_view_if_needed()
        await p.wait_for_function('motionListeners()===1')
        fingerprint="e=>[...e.querySelectorAll('*')].map(n=>getComputedStyle(n).transform).filter(x=>x!=='none').join('|')"
        await p.mouse.move(12,120)
        await p.wait_for_timeout(600)
        left=await art.evaluate(fingerprint)
        await p.mouse.move(300,240)
        await p.wait_for_timeout(600)
        right=await art.evaluate(fingerprint)
        assert left!=right, (left,right)
        # Genuine ScrollView content moves the sample outside the viewport.
        await p.get_by_text('Biên độ nghiêng',exact=True).scroll_into_view_if_needed()
        await expect(sample).not_to_be_in_viewport()
        await p.wait_for_function('motionListeners()===0')
        await sample.scroll_into_view_if_needed()
        await p.wait_for_function('motionListeners()===1')
        await p.screenshot(path=a.out/'motion-live.png',animations='disabled')
        await p.set_viewport_size({'width':568,'height':320})
        await sample.scroll_into_view_if_needed()
        await sample.evaluate(SCALE)
        assert await sample.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        await expect(status).to_be_in_viewport()
        await p.screenshot(path=a.out/'motion-wide-large.png',animations='disabled')
        await p.get_by_role('tab',name='Thư viện',exact=True).click()
        await p.wait_for_function('motionListeners()===0')
        await p.get_by_role('tab',name='HolySic',exact=True).click()
        await expect(status).to_have_text('Di chuột để thử nghiêng bìa.')
        await sample.scroll_into_view_if_needed()
        await p.wait_for_function('motionListeners()===1')
        assert not errors,errors
        print('PASS motion preview: scope off/reacquire, real pointer transform, offscreen and hidden-tab release, 568x320 with CSS 2×',flush=True)
    await p.close()

async def main(a):
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in a.cases:
            if case=='video':await video_case(b,a)
            elif case=='ready':await ready_case(b,a)
            else:await motion_case(b,a,case)
        await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--baseline',action='store_true')
    p.add_argument('--cases',nargs='+',choices=['video','ready','motion','reduced','touch'],default=['video','motion'])
    asyncio.run(main(p.parse_args()))
