"""R65 precision scrubbing on actual offline WAV + >1hr local MP3.
Usage: python scripts/tests/player_precision65_smoke.py EXPO_WEB OUT --chromium BIN [--before]
No provider traffic. Covers touch, direct release, reversal, cancel, rotation and keyboard.
"""
import argparse
import asyncio
import subprocess
from pathlib import Path

from playwright.async_api import async_playwright, expect
import player_fixture61 as fixture
from player_rail65_smoke import seed, SCALE


def as_seconds(clock):
    result=0
    for part in clock.split(':'):
        result=result*60+float(part)
    return result


async def check(b,a,case):
    long=case=='concert'
    width=390 if case=='tall' else 320
    seed('light' if long else 'dark')
    clip=None
    if long:
        # A low-rate concert-length test tone, injected in the existing
        # local media fixture only. No duration or seek mocks.
        clip=subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i',
            'sine=frequency=220:sample_rate=8000:duration=4500','-ac','1','-b:a','8k','-f','mp3','-'])
        start=fixture.SEED.index('  // Centered local notes')
        end=fixture.SEED.index('  const cache=',start)
        fixture.SEED=(fixture.SEED[:start]+
            "  const raw=new Uint8Array(await (await fetch('/fixture.wav')).arrayBuffer());\n"+
            fixture.SEED[end:]).replace('durationSec:120','durationSec:4500').replace('audio/wav','audio/mpeg')
    ctx,p,errors=await fixture.player(b,a.web.resolve(),width,timeout=30000,remote_audio=clip,
        overrides={'style':'FLAGSHIP'} if case!='tall' else None)
    p.set_default_timeout(11000)
    d=p.get_by_role('dialog').last
    label=lambda name:d.get_by_label(name,exact=True).last
    tag=p.get_by_test_id
    slider=label('Tiến độ bài hát')
    digits=tag('seek-digits')
    hint=tag('seek-precision')
    cdp=await ctx.new_cdp_session(p)

    async def touch(kind,x=0,y=0):
        points=[] if kind in ('End','Cancel') else [dict(x=x,y=y)]
        await cdp.send('Input.dispatchTouchEvent',dict(type='touch'+kind,touchPoints=points))

    async def clock():
        return await p.evaluate('song.currentTime')

    async def shot(name):
        await p.screenshot(path=a.out/f'{case}-{name}.png',animations='disabled')

    async def low_rail():
        if case=='tall':
            return
        # The long title and remaining-time sign must not steal the
        # controls above and below the transport as the phone turns.
        if await label('Hiện thời gian còn lại').count():
            await label('Hiện thời gian còn lại').press('Enter')
        if long:
            await p.set_viewport_size(dict(width=320,height=568))
            await p.wait_for_timeout(420)
            await d.evaluate(SCALE)
            await p.wait_for_timeout(440)
            await shot('enlarged')
            if not a.before:
                head=await label('Thu nhỏ trình phát').bounding_box()
                title=await tag('player-track-title').bounding_box()
                cover=await tag('player-sleeve').bounding_box()
                print('hour 2x, header / sleeve / title:',head,cover,title,flush=True)
                # The sleeve's 56pt minimum also includes the edge treatment.
                assert cover['width']>=54 and head['y']+head['height']<=cover['y']
                assert cover['y']+cover['height']<=title['y']+.5
        for w,h in [(540,320),(640,360),(812,375),(844,390)]:
            await p.set_viewport_size(dict(width=w,height=h))
            await p.wait_for_timeout(360)
            await d.evaluate(SCALE)
            await p.wait_for_timeout(300)
            names=['Lời nhạc','Hàng chờ','Audio Lab','Hẹn giờ','Tiến độ bài hát','Bài trước','Bài tiếp']
            if h>=350:
                names+=['Âm lượng','Mở cửa sổ nổi (PiP)']
            missed=await d.evaluate("""(d,names)=>names.filter(name=>{
              const el=Array.from(d.querySelectorAll('[aria-label]')).find(e=>e.getAttribute('aria-label')===name);
              if(!el)return true;
              const {x,y,width,height}=el.getBoundingClientRect();
              return Math.min(width,height)<43.5 || x<-.5 || y<-.5 ||
                x+width>innerWidth+.5 || y+height>innerHeight+.5 ||
                !el.contains(document.elementFromPoint(x+width/2,y+height/2));
            })""",names)
            print(case,'2x',w,h,'misses',missed,flush=True)
            await shot(f'split-{w}')
            assert await p.evaluate('song===original')
            if not a.before:
                assert not missed,(case,w,h,missed)

    try:
        await label('Tạm dừng').tap()
        await p.wait_for_function('song.paused&&song.duration>0')
        await p.wait_for_timeout(650)
        duration=await p.evaluate('window.original=song;song.duration')
        assert abs(duration-(4500 if long else 120))<1,duration
        paused=await clock()
        box=await slider.bounding_box()
        x=round(box['x']+box['width']*(.86 if long else .5))
        y=round(box['y']+box['height']/2)
        scale=min(.1,duration/box['width']/4)
        print(case,'duration',duration,'rail',box,'starting at',paused,flush=True)
        await touch('Start',x,y)
        await expect(tag('seek-lens')).to_be_visible()
        await p.wait_for_timeout(230)
        await shot('touch')
        await touch('Move',x,y+68)
        await p.wait_for_timeout(250)
        if not a.before:
            await expect(hint).to_have_text('Tua mịn')
            initial=await digits.inner_text()
            if long:
                assert initial.startswith('1:') and '/' in await slider.get_attribute('aria-valuetext'),initial
            base=as_seconds(initial)
        else:
            base=(x-box['x'])/box['width']*duration
        await touch('Move',x-38,y+68)
        await p.wait_for_timeout(220)
        if not a.before:
            down=as_seconds(await digits.inner_text())
            assert abs(base-down-38*scale)<.15,(base,down,scale)
        await touch('Move',x-16,y+63)
        await p.wait_for_timeout(240)
        await shot('reverse')
        assert abs(await clock()-paused)<.06
        if not a.before:
            display=as_seconds(await digits.inner_text())
            assert abs(display-base+16*scale)<.15,(base,display,scale)
            print(case,'precision preview',initial,down,display,flush=True)
        await touch('End')
        await p.wait_for_timeout(600)
        result=await clock()
        print(case,'16px reverse landing',result,'delta',round(base-result,3),flush=True)
        assert await p.evaluate('song===original&&song.paused')
        await expect(label('Thu nhỏ trình phát')).to_be_visible()
        if a.before:
            await low_rail()
            return
        assert abs(result-display)<.18,(result,display)
        await expect(tag('seek-lens')).to_have_count(0)
        # Moving into and out of precision should not jump, or move the
        # underlying media before release. Cancellation leaves no preview.
        await touch('Start',x,y)
        await touch('Move',x,y-66)
        await touch('Move',x-24,y-70)
        await expect(hint).to_have_text('Tua mịn')
        target=as_seconds(await digits.inner_text())
        await touch('Move',x-24,y-8)
        await expect(hint).to_have_text('↓ Tua mịn')
        assert abs(as_seconds(await digits.inner_text())-target)<1
        await touch('Cancel')
        await expect(tag('seek-lens')).to_have_count(0)
        assert abs(await clock()-result)<.06
        # Direct scrubbing stays 1:1. The shifted arrow is the keyboard's
        # 1s adjustment; unmodified still uses the original 10s step.
        x2=round(box['x']+.32*box['width'])
        await touch('Start',x,y)
        await touch('Move',x2,y+6)
        await touch('End')
        await p.wait_for_timeout(560)
        normal=await clock()
        assert abs(normal-(x2-box['x'])*duration/box['width'])<max(.18,duration/box['width']*.65),normal
        await slider.press('Shift+ArrowRight')
        await p.wait_for_timeout(490)
        assert abs(await clock()-normal-1)<.18
        await slider.press('ArrowLeft')
        await p.wait_for_timeout(490)
        stable=await clock()
        assert abs(stable-normal+9)<.18
        await p.mouse.move(x,y)
        await p.mouse.down()
        await p.mouse.move(x,y+72,steps=4)
        await expect(hint).to_have_text('Tua mịn')
        await p.set_viewport_size(dict(width=568,height=320))
        await p.wait_for_timeout(750)
        await expect(tag('seek-lens')).to_have_count(0)
        await p.mouse.up()
        await p.wait_for_timeout(350)
        await expect(tag('seek-lens')).to_have_count(0)
        assert abs(await clock()-stable)<.06,(stable,await clock())
        await label('Phát').tap()
        await p.wait_for_function('song===original&&!song.paused')
        await low_rail()
        assert await p.evaluate('song===original&&!song.paused')
        assert not errors, errors
        print('PASS',case,'preview only, cancel, direct, keyboard, resize and playback',flush=True)
    except Exception:
        await shot('failed')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=[
            '--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in a.cases:
            await check(b,a,case)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--cases',nargs='+',choices=['compact','tall','concert'],default=['compact','concert','tall'])
    asyncio.run(main(ap.parse_args()))
