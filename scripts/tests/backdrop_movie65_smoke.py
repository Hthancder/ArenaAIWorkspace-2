"""Decorative video: real offline Fit, editor, accessibility, pause, rotation.
python scripts/tests/backdrop_movie65_smoke.py WEB OUT --chromium PATH [--baseline]
ffmpeg makes a muted calibration clip; the unrelated fixture WAV owns playback.
"""
import argparse, asyncio, base64, json, subprocess
from pathlib import Path
from playwright.async_api import async_playwright, expect
import player_fixture61 as fixture

def clip():
    data=subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=640x360:rate=12:duration=25',
        '-threads','1','-c:v','libvpx','-b:v','170k','-deadline','realtime','-cpu-used','8','-f','webm','pipe:1'])
    return 'data:video/webm;base64,'+base64.b64encode(data).decode()

PROBE="""()=>{
  const videos=()=>[...document.querySelectorAll('video')];
  const first=song, page=videos().at(-1),draw=CanvasRenderingContext2D.prototype.drawImage;
  let copies=[];
  CanvasRenderingContext2D.prototype.drawImage=function(source,...args){
    if(source instanceof HTMLVideoElement)copies.push([this.canvas.width,this.canvas.height]);
    return draw.call(this,source,...args);
  };
  window.snapshot=()=>{
    const all=videos(),playing=all.filter(v=>!v.paused);
    const result={count:all.length,live:playing.length,movie:all.map(v=>v.currentTime),
      original:page?.isConnected,foreground:[page?.clientWidth,page?.clientHeight],
      stillAudio:song===first,paused:song.paused,time:song.currentTime,starts,
      valid:all.every(v=>v.muted&&v.loop&&v.videoWidth===640&&v.videoHeight===360),
      copies:copies.length,bounded:copies.every(([w,h])=>w===256&&h===144)};
    copies=[];
    return result;
  };
}"""

async def verify(browser,a,src,fx):
    old=fixture.SEED
    try:
        media=dict(ref=src,kind='video',w=640,h=360,fit='fit',style='clear',blur=0,veil=.24,
                   zoom=1,fx=.5,fy=.5,motion='none',pauseWithMusic=True)
        opts=dict(settingsMode='full',appBackdrop='media',appBgMedia=media,motionFx=fx,musicVideo=False)
        marker="  put('preferences',prefs);"
        fixture.SEED=old.replace(marker,'  Object.assign(prefs,'+json.dumps(opts)+');'+marker)
        ctx,p,errors=await fixture.player(browser,a.web.resolve(),320,timeout=40000)
    finally:
        fixture.SEED=old
    try:
        await p.wait_for_function("document.querySelector('video')?.readyState>=2")
        await p.evaluate(PROBE)
        start=await p.evaluate('starts')
        async def check(name,moving=False,editor=False,paused=False):
            await p.wait_for_timeout(630)
            x=await p.evaluate('snapshot()')
            await p.wait_for_timeout(860)
            y=await p.evaluate('snapshot()')
            delta=y['time']-x['time']
            print(fx,name,'videos',y['count'],'moving',y['live'],'copies',y['copies'],
                  'box',y['foreground'],'audio',round(delta,3),flush=True)
            assert y['valid'] and y['original'] and y['stillAudio'] and y['starts']==start and not errors,(x,y,errors)
            assert y['paused']==paused and (abs(delta)<.05 if paused else delta>.45),(x,y)
            if name in ('tabs','editor','resume','reduce'):
                await p.screenshot(path=a.out/f'{fx}-{name}.png')
            if a.baseline:return
            assert y['count']==1+int(editor) and y['live']==int(moving),(x,y)
            assert y['bounded'] and (y['copies']>0)==moving,(x,y)
            advanced=[v-u for u,v in zip(x['movie'],y['movie'])]
            assert (abs(advanced[-1])<.04 if not moving else advanced[-1]>.4),(x,y)
            if editor:assert abs(advanced[0])<.04,(x,y)
        await check('covered')
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
        await check('tabs',moving=fx!='off')
        if fx=='off':return

        mini=p.get_by_test_id('mini-player')
        await mini.get_by_label('Tạm dừng',exact=True).tap()
        await check('pause',paused=True)
        await mini.get_by_label('Phát',exact=True).tap()
        start+=1
        await check('play',moving=True)
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        await p.get_by_label('Nền & hiệu ứng',exact=True).last.tap()
        app=p.get_by_test_id('settings-scope-app')
        if await app.count():await app.tap()
        await p.get_by_label('Chỉnh ảnh nền',exact=True).last.tap()
        await check('editor',moving=True,editor=True)
        await p.emulate_media(reduced_motion='reduce')
        await check('reduce',editor=True)
        await p.get_by_text('Huỷ',exact=True).last.tap()
        await expect(p.get_by_text('Ảnh nền ứng dụng',exact=True)).to_have_count(0)
        await check('cancel')
        await p.set_viewport_size({'width':568,'height':320})
        await p.emulate_media(reduced_motion='no-preference')
        await check('resume',moving=True)
        await p.get_by_test_id('mini-player-open').tap()
        await check('return')
    finally:
        await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    src=clip()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,
            args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for fx in a.case:await verify(browser,a,src,fx)
        await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--baseline',action='store_true')
    p.add_argument('--case',choices=['medium','off'],nargs='+',default=['medium','off'])
    asyncio.run(main(p.parse_args()))
