"""Up Next at 320/390/844 px in Expo web, with the production listening hook.
Usage: python scripts/tests/listening_ui_smoke.py WEB_EXPORT OUT --chromium /path/to/chromium
Chromium with a local WAV and synthetic covers; large text is CSS not native Dynamic Type.
"""
import argparse
import asyncio
import base64
from pathlib import Path

from playwright.async_api import async_playwright
from liquid_smoke import album
from listening_dj_smoke import fixture, ORIGIN, SETTINGS, state
from player_compact_lyrics_smoke import SCALE

async def scenario(browser, args, cover, mode):
    narrow=mode in ('narrow','large')
    w,h=(320,568) if narrow else (390,844)
    prefs=dict(playerStyle='LIQUID' if mode=='portrait' else 'FLAGSHIP')
    if mode=='still':prefs['motionFx']='off'
    ctx,p,errors,requests=await fixture(browser,args.root,width=w,height=h,prefs=prefs,cover=cover,
        mascot=mode!='hide',upcoming=1 if narrow else 0,motion='reduce' if mode=='large' else 'no-preference')
    queue=p.get_by_test_id('hs-personal-deck-queue')
    get=lambda name:p.get_by_test_id('listening-dj-'+name)
    async def shot(name):
        await p.screenshot(path=args.out/(mode+'-'+name+'.png'))
    async def focusable():
        return await p.evaluate("""()=>{const panel=document.querySelector('[data-testid=listening-dj-review]');
           return Array.from(panel.querySelectorAll('[role=checkbox],[role=button]')).map(b=>{
             const {left,right,height,width}=b.getBoundingClientRect();
             return [b.dataset.testid,left>=0&&right<=innerWidth&&height>=44&&width>=44&&b.tabIndex>=0]
           })}""")
    try:
        starts,t0=await p.evaluate("()=>{window.playing=starts.at(-1);return [starts.length,playing.currentTime]}")
        await p.wait_for_timeout(500)
        previous=await queue.bounding_box()
        mark=len(requests)
        assert not await get('mark').count()
        await get('mark').wait_for()
        current=await queue.bounding_box()
        assert current==previous,(previous,current)
        assert not await get('open').count() and not await get('review').count()
        miu=p.locator('[data-testid^=dj-miu-]')
        if mode=='portrait':
            await miu.wait_for(timeout=2200)
            await p.wait_for_timeout(350)
            await shot('peek')
            await miu.wait_for(state='detached',timeout=2800)
            await shot('player')
        if mode in ('hide','still','large'):assert not await miu.count()
        await queue.click()
        await get('open').wait_for()
        if mode=='large':
            assert await p.evaluate(SCALE,2)>30
            await p.wait_for_timeout(250)
        await get('open').scroll_into_view_if_needed()
        await shot('queue')
        if mode=='hide':assert not await miu.count()
        await get('open').press('Enter')
        await get('review').wait_for()
        await get('back').wait_for()
        await p.wait_for_timeout(250)
        await shot('review')
        if mode=='stale':
            await get('track-0').focus()
            other=await ctx.new_page()
            await other.goto(ORIGIN+'/seed')
            await other.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;
                localStorage.setItem(k,JSON.stringify(s))}""",SETTINGS)
            await get('review').wait_for(state='detached')
            await other.close()
            await p.wait_for_function("document.activeElement.innerText==='Xong'")
            assert not await get('apply').count() and not await get('mark').count()
            assert (await state(p))['ids']==['device0']
            assert not errors and not requests[mark:]
            await shot('closed')
            print('PASS guard change during review removed stale actions, preserved focus and playback queue')
            return
        if mode=='hide':assert not await miu.count()
        if mode in ('still','large'):
            svg=miu.locator('svg')
            initial=await svg.inner_html()
            await p.wait_for_timeout(340)
            assert await svg.inner_html()==initial,'reduced-motion Miu moved'
        rows=await focusable()
        assert len(rows)>=7 and all(ok for _,ok in rows),rows
        track=get('track-1')
        assert await track.get_attribute('aria-checked')=='true'
        await track.press('Space')
        assert await track.get_attribute('aria-checked')=='false'
        await shot('subset')
        if mode=='portrait':
            svg=miu.locator('svg')
            moving=await svg.inner_html()
            await p.wait_for_timeout(260)
            assert await svg.inner_html()!=moving,'selection did not animate'
            await p.wait_for_timeout(1500)
            settled=await svg.inner_html()
            await p.wait_for_timeout(320)
            assert await svg.inner_html()==settled,'unbounded gesture'
        await track.press('Escape')
        await get('open').wait_for()
        await p.wait_for_function("document.activeElement.dataset.testid==='listening-dj-open'")
        await get('open').click()
        assert await track.get_attribute('aria-checked')=='false'
        if mode=='portrait':
            await p.set_viewport_size(dict(width=844,height=390))
            await p.wait_for_timeout(500)
            assert await track.get_attribute('aria-checked')=='false'
            await shot('landscape')
            await p.set_viewport_size(dict(width=w,height=h))
            await p.wait_for_timeout(500)
            assert await track.get_attribute('aria-checked')=='false'
        for i in (0,2):
            await get('track-'+str(i)).press('Enter')
        assert await get('apply').is_disabled(), 'empty selection could be committed'
        await track.click()
        await get('apply').scroll_into_view_if_needed()
        await shot('footer')
        assert await get('apply').is_enabled()
        assert not requests[mark:],requests[mark:]
        if mode=='portrait':
            await get('apply').click()
            await get('receipt').wait_for()
            await shot('receipt')
        else:
            await get('dismiss').click()
            await get('mark').wait_for(state='detached')
            await get('review').wait_for(state='detached')
        assert await p.evaluate('([count,t])=>starts.length===count&&starts.at(-1)===playing&&!playing.paused&&playing.currentTime>t',[starts,t0])
        assert not errors,errors
        print('PASS',mode,'on-device playback, accessible review, Space and Enter, Esc/back preserves picks, no silent network fetch')
    except Exception:
        await shot('error')
        print('FAIL',mode,errors,requests,(await p.locator('body').inner_text())[-900:])
        raise
    finally:
        await ctx.close()

async def main(args):
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--autoplay-policy=no-user-gesture-required'])
        sample=await browser.new_page()
        cover='data:image/png;base64,'+base64.b64encode(await album(sample,False)).decode()
        await sample.close()
        cases=args.cases.split(',')
        for i in range(0,len(cases),2):
            results=await asyncio.gather(*(scenario(browser,args,cover,mode) for mode in cases[i:i+2]),return_exceptions=True)
            for result in results:
                if isinstance(result,BaseException):raise result
        await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',default='/usr/bin/chromium')
    ap.add_argument('--cases',default='portrait,narrow,large,hide,still,stale')
    asyncio.run(main(ap.parse_args()))
