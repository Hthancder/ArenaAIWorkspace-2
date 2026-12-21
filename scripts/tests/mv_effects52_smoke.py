"""Exercise real player, saved 1080p MV and taps with local synthetic fixtures.

python scripts/tests/mv_effects52_smoke.py WEB --chromium BIN --fixture SOURCE --out DIR
The --baseline flag measures R51 or reproduces its uncontrolled seek gesture.
"""
import argparse
import asyncio
import base64
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST,SEED,pcm

BOOT = """window.blits=[];
const draw=CanvasRenderingContext2D.prototype.drawImage;
CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
  if (source instanceof HTMLVideoElement) {
    blits.push([performance.now(),this.canvas.width,this.canvas.height]);
    if(blits.length>1500)blits.shift();
  }
  return draw.apply(this,[source,...args]);
};
window.movies=()=>[...document.querySelectorAll('video')].filter(v=>v.videoWidth===1920);"""

async def fixture_player(b,a,quiet):
    ctx=await b.new_context(viewport={'width':390,'height':844},has_touch=True,service_workers='block')
    p=await ctx.new_page()
    p.set_default_timeout(22000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>Seed</title>',content_type='text/html')
            if u.path=='/r52-music-pattern.webm':
                return await r.fulfill(path=a.fixture.resolve(),content_type='video/webm')
            f=(a.web.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web.resolve()) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    await p.route('**/*',route)
    await p.goto(HOST+'/seed')
    await p.evaluate(SEED,[5,pcm()])
    image=base64.b64encode(a.fixture.read_bytes()).decode()
    await p.evaluate("""async ([quiet,image])=>{
      const k='@holysic/preferences_v1',old=JSON.parse(localStorage[k]);
      localStorage[k]=JSON.stringify({...old,onboarded:true,minimalHintSeen:true,resumeQueue:false,musicVideo:true,
        videoAutoPlay:true,videoAmbient:true,videoAmbientApp:false,videoQuality:1080,videoAudio:false,
        motionFx:quiet?'off':'medium'});
      const copies=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
      const track=copies['itunes-r20-0'].track;
      const file=location.origin+'/__holysic_mv__/pattern.webm';
      const decoded=atob(image),data=new Uint8Array(decoded.length);
      for(let i=0;i<decoded.length;i++)data[i]=decoded.charCodeAt(i);
      const bytes=data.length;
      await (await caches.open('holysic-mv-v1')).put(file,new Response(data,{headers:{'Content-Type':'video/webm'}}));
      localStorage.setItem('@holysic/mv_saved_v1',JSON.stringify({pattern:{
        videoId:'pattern',trackId:track.id,title:track.title,artist:track.artist,
        artworkUrl:'',file,height:1080,label:'1080p',bytes,savedAt:Date.now(),
      }}));
    }""",[quiet,image])
    await ctx.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true})")
    await ctx.add_init_script(BOOT+'''
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:'))window.song=this;
        return play.apply(this,arguments);
      };
    ''')
    print('fixtures saved for a real library download',flush=True)
    await p.goto(HOST,wait_until='domcontentloaded',timeout=55000)
    async def touch(control):
        # A slow runner can miss the library tab's pair of animation frames.
        # Use the real touchscreen center, then validate the resulting pane.
        await control.wait_for(state='visible',timeout=45000)
        xy=await control.bounding_box()
        assert xy,await control.get_attribute('aria-label')
        await p.touchscreen.tap(xy['x']+xy['width']/2,xy['y']+xy['height']/2)
    await touch(p.get_by_role('tab',name='Thư viện',exact=True))
    await touch(p.get_by_role('button',name='Đã tải',exact=True))
    title=p.get_by_test_id('download-list').get_by_text('Đường về nhà',exact=True)
    await touch(title)
    await p.wait_for_function('window.song&&!song.paused&&song.currentTime>.25',timeout=32000)
    await touch(p.get_by_test_id('mini-player-open'))
    dialog=p.get_by_role('dialog').last
    print('Audio playing from library',flush=True)
    await p.wait_for_function('movies().length===1&&movies()[0].clientWidth>100&&!movies()[0].paused')
    return ctx,p,dialog,errors

async def measure(b,a,quiet):
    ctx,p,dialog,errors=await fixture_player(b,a,quiet)
    try:
        await p.evaluate('window.keepSong=song;window.keepMv=movies()[0]')
        if not quiet:
            await p.wait_for_function('blits.length>=3')
        measured=await p.evaluate("""async()=>{
          const a=song.currentTime,s=keepMv.currentTime,started=performance.now();
          const frame=keepMv.getVideoPlaybackQuality().totalVideoFrames;
          while(song.currentTime-a<1.1 && performance.now()-started<4800)
            await new Promise(r=>setTimeout(r,85));
          const work=blits.filter(f=>f[0]>=started);
          return { audio:song.currentTime-a,video:keepMv.currentTime-s,same:song===keepSong,
            copied:work.length,area:work.reduce((t,f)=>t+f[1]*f[2],0),
            copy:work[0]?.slice(1)||null,decoders:movies().length,wall:performance.now()-started,
            decoded:keepMv.getVideoPlaybackQuality().totalVideoFrames-frame,
            size:[keepMv.videoWidth,keepMv.videoHeight],muted:keepMv.muted };
        }""")
        print(('BEFORE' if a.baseline else 'AFTER'),('quiet' if quiet else 'ambient'),json.dumps(measured),flush=True)
        assert measured['audio']>.65 and measured['video']>.55 and measured['same'],measured
        assert measured['decoders']==1 and measured['size']==[1920,1080] and measured['muted'] and measured['decoded']>=6,measured
        if quiet:
            if not a.baseline: assert measured['copied']==0,measured
        elif a.baseline:
            assert measured['copy']==[1920,1080] and measured['copied']>=1,measured
        else:
            assert measured['copy']==[256,144] and 1<=measured['copied']<=measured['wall']/80+3,measured
        if not quiet and not a.baseline:
            await dialog.get_by_label('Tạm dừng',exact=True).last.tap()
            await p.wait_for_function('keepMv.paused&&song.paused')
            await p.wait_for_timeout(230)
            amount=await p.evaluate('blits.length')
            await p.wait_for_timeout(520)
            assert await p.evaluate('blits.length')==amount
            # Move explicitly inside the shorter test MV before resuming. On
            # slow render workers the song can outlast this little fixture.
            await p.evaluate('song.currentTime=1.1')
            await p.wait_for_function('Math.abs(keepMv.currentTime-song.currentTime)<.18')
            await dialog.get_by_label('Phát',exact=True).last.tap()
            await p.wait_for_function('movies().length===1&&!movies()[0].paused&&!song.paused')
        if a.out:
            await p.screenshot(path=a.out/('quiet-mv.png' if quiet else 'ambient-mv.png'))
        assert not errors,errors
        print('PASS' if not a.baseline else 'REPRO','only backdrop budget changes; main video and audio keep advancing',flush=True)
    finally:await ctx.close()

async def taps(b,a):
    ctx,p,dialog,errors=await fixture_player(b,a,False)
    try:
        # The existing player menu is a real entry to the full video.
        await dialog.get_by_label('Tuỳ chọn bài hát',exact=True).tap()
        await p.get_by_text('Toàn màn hình',exact=True).last.tap()
        surface=p.get_by_label('Hiện / ẩn điều khiển',exact=True).last
        await expect(surface).to_be_visible()
        await p.wait_for_function('movies().length===1&&!movies()[0].paused&&!!window.song')
        await p.evaluate('window.tapOwner=song;window.baseAt=song.currentTime')
        box=await surface.bounding_box()
        assert box and box['width']>200
        def xy(side):return (box['x']+box['width']*(.19 if side<0 else .82),box['y']+box['height']*.38)
        # Opposite edges are two single intentions, never a +10s seek.
        await p.mouse.click(*xy(-1))
        await p.mouse.click(*xy(1))
        await p.wait_for_timeout(330)
        first=await p.evaluate('song.currentTime-baseAt')
        print('opposite edge elapsed',round(first,3),flush=True)
        if a.baseline:
            assert first>8,first
            print('REPRO an opposite-edge pair seeks instead of operating chrome',flush=True)
            return
        assert 0<=first<2.5,first
        await p.evaluate('window.baseAt=song.currentTime')
        await p.mouse.click(*xy(1))
        await p.mouse.click(*xy(1))
        await p.wait_for_function('song===tapOwner&&song.currentTime-baseAt>8')
        assert await p.evaluate('song.currentTime-baseAt')<13
        if a.out:await p.screenshot(path=a.out/'same-edge.png')
        assert not errors,errors
        print('PASS mixed edges stay in place, intentional same-edge pair seeks the same song',flush=True)
    finally:await ctx.close()

async def main(a):
    if a.out:a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for kind in a.cases:
            if kind=='tap':await taps(b,a)
            else:await measure(b,a,kind=='quiet')
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path);p.add_argument('--chromium',required=True);p.add_argument('--fixture',type=Path,required=True)
    p.add_argument('--out',type=Path);p.add_argument('--baseline',action='store_true')
    p.add_argument('--cases',nargs='+',choices=['ambient','quiet','tap'],default=['ambient','quiet','tap'])
    asyncio.run(main(p.parse_args()))
