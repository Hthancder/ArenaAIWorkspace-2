"""python scripts/tests/mv_web_smoke.py <Expo web export> <Chromium> [40s 1280x720 WebM]
Without a local fixture, generate a test pattern using ffmpeg. No service/provider needed.
"""
import base64
import mimetypes
import subprocess
import sys
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST, wav


def cache(page, clip, manual):
    page.evaluate("""async ([video, audio, manual]) => {
      const save=(key,val)=>localStorage.setItem('@holysic/'+key+'_v1', JSON.stringify(val));
      save('preferences',{onboarded:true, language:'vi', launchAnimation:'off', resumeQueue:true,
        minimalHintSeen:true, playerStyle:'FLAGSHIP', musicVideo:true, videoAutoPlay:!manual,
        videoAmbient:!manual, videoAmbientApp:!manual, videoQuality:720, videoAudio:false});
      const queue=['A','B'].map(id=>({id:'itunes-'+id,title:'MV '+id,artist:'Test',source:'itunes',
                                     artworkUrl:'',durationSec:120}));
      save('playback_session',{queue,index:0,positionSec:1,repeat:'OFF',shuffle:false});
      const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
      const a=await caches.open('holysic-offline-audio-v1'), downloads={};
      for (const track of queue) {
        downloads[track.id]={track,localUri:'blob:fixture',sizeBytes:audio.length,downloadedAt:Date.now()};
        await a.put('/__holysic_offline__/'+track.id,new Response(bytes(audio),{headers:{'Content-Type':'audio/wav'}}));
      }
      save('downloads',downloads);
      const v=await caches.open('holysic-mv-v1'), file=location.origin+'/__holysic_mv__/fixture.webm';
      await v.put(file,new Response(bytes(video),{headers:{'Content-Type':'video/webm'}}));
      save('mv_saved',{fixture:{videoId:'fixture',trackId:queue[0].id,title:'MV A',artist:'Test',
          artworkUrl:'',file,height:720,label:'720p',bytes:video.length,savedAt:Date.now()}});
    }""", [base64.b64encode(clip).decode(), base64.b64encode(wav()).decode(), manual])


def run(browser, root, clip, manual):
    page = browser.new_page(viewport={'width': 390 if manual else 320, 'height': 740},
                            service_workers='block', has_touch=True)
    page.set_default_timeout(12500)
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))

    def intercept(route):
        url = urlsplit(route.request.url)
        if url.hostname == urlsplit(HOST).hostname:
            if url.path == '/setup':
                return route.fulfill(body='<html></html>',content_type='text/html')
            f = (root / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return route.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        route.abort()

    page.route('**/*', intercept)
    page.goto(HOST+'/setup')
    cache(page, clip, manual)
    # Observe the real audio element without intercepting any media play/pause/seek.
    page.add_init_script("""window.Audio=new Proxy(Audio,{construct(t,args){
        const a=Reflect.construct(t,args);
        a.addEventListener('playing',()=>{if(a.src.startsWith('blob:')) window.song=a});
        return a;
    }}); window.movies=()=>[...document.querySelectorAll('video')].filter(v=>v.videoWidth===1280);
    window.seeks=0; document.addEventListener('seeking',e=>{
        if(e.target.videoWidth===1280) seeks++;
    },true);""")
    page.goto(HOST)
    label = lambda name: page.get_by_label(name, exact=True).last
    mini = page.get_by_test_id('mini-player')
    if page.get_by_text('Bỏ qua',exact=True).is_visible():
        page.get_by_text('Bỏ qua',exact=True).click()
    mini.get_by_label('Phát', exact=True).click()
    page.wait_for_function('window.song && !song.paused')
    if not label('Thu nhỏ trình phát').is_visible():
        mini.click()
    label('Thu nhỏ trình phát').wait_for()
    if manual:
        label('Phát MV').wait_for()
        assert page.evaluate('movies().length===0')
        label('Phát MV').click()
    page.wait_for_function('movies().some(v=>v.clientWidth>120)')
    assert not errors, errors
    page.wait_for_function('movies().some(v=>v.clientWidth>120 && !v.paused)')
    page.evaluate('window.mv=movies()[0];window.original=song;')
    page.wait_for_function('Math.abs(mv.currentTime-song.currentTime)<.6')
    observed = page.evaluate("""async () => {
        const a=song.currentTime, v=mv.currentTime, count=seeks;
        const frames=mv.getVideoPlaybackQuality().totalVideoFrames;
        await new Promise(r=>setTimeout(r,2000));
        return [song.currentTime-a, mv.currentTime-v, seeks-count, movies().length,
                mv.muted, mv.videoHeight, mv.getVideoPlaybackQuality().totalVideoFrames-frames];
    }""")
    audio, picture, seeks, videos, muted, height, frames = observed
    assert audio > 1.5 and picture > 1.5 and abs(audio-picture) < .75 and seeks <= 2, observed
    assert videos == 1 and muted and height == 720 and frames > 5, observed
    if not manual:
        assert page.evaluate('!!document.querySelector("canvas[width=\\"1280\\"][height=\\"720\\"]")')
    label('Tạm dừng').click()
    page.wait_for_function('mv.paused && song.paused')
    # Two real taps a pixel apart: on these handsets the difference is under
    # half a second. The paused video must still show the newly chosen frame.
    slider=label('Tiến độ bài hát')
    box=slider.bounding_box()
    assert box and box['width']>240,box
    slider.click(position={'x':40,'y':22})
    page.wait_for_function('song.currentTime>10 && Math.abs(mv.currentTime-song.currentTime)<.08')
    before=page.evaluate('song.currentTime')
    slider.click(position={'x':41,'y':22})
    page.wait_for_function('v=>song.currentTime-v>.08',arg=before)
    assert page.evaluate('v=>song.currentTime-v<.5',before)
    page.wait_for_timeout(1400)
    still=page.evaluate('[song.currentTime,mv.currentTime,mv.paused,song.paused]')
    assert still[2:] == [True,True] and abs(still[0]-still[1])<.08,still
    label('Phát').click()
    page.wait_for_function('!mv.paused && !song.paused')
    page.evaluate('song.currentTime=15')
    page.wait_for_function('mv.currentTime>14 && Math.abs(mv.currentTime-song.currentTime)<.75')
    label('Thu nhỏ trình phát').click()
    page.wait_for_function('mv.paused && !song.paused')
    mini.click()
    page.wait_for_function('movies()[0]===mv && !mv.paused && song===original && Math.abs(mv.currentTime-song.currentTime)<.75')
    label('Bài tiếp').click()
    page.wait_for_function('song!==original && !song.paused && mv.paused && !mv.getAttribute("src")')
    assert not errors, errors
    print('PASS', 'manual' if manual else 'auto + ambient', observed)
    page.close()


if __name__ == '__main__':
    clip = Path(sys.argv[3]).read_bytes() if len(sys.argv) > 3 else subprocess.check_output([
        'ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc=size=1280x720:rate=24',
        '-t','40','-pix_fmt','yuv420p','-c:v','libvpx','-threads','2','-deadline','realtime',
        '-b:v','450k','-f','webm','-'])
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=sys.argv[2], args=['--disable-dev-shm-usage'])
        for manual in (False, True):
            run(b, Path(sys.argv[1]).resolve(), clip, manual)
        b.close()
