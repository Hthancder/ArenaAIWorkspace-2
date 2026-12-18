"""Real touch anchored to a now-playing occurrence, even before drag threshold."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from player_fixture61 import TITLES
QUEUE='@holysic/playback_session_v1'
A='itunes-nav61-3'
B='itunes-nav61-4'
C='itunes-nav61-5'
SETUP="""()=>{const h={};window.hooks79=h;
 const bind=navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
 navigator.mediaSession.setActionHandler=function(k,fn){h[k]=fn;return bind(k,fn);};
}"""
async def position(p):
    return await p.evaluate('k=>{const s=JSON.parse(localStorage.getItem(k));return [s.index,s.queue[s.index].id,starts,song.currentTime,song.src]}',QUEUE)

async def run(b,a,w,surface):
    async def press(cdp,kind,x=None,y=None):
        points=[] if x is None else [{'x':x,'y':y,'id':1}]
        await cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':points})
    # MediaSession handler capture must precede the Expo app, not a new handler
    # that merely simulates a state change.
    original=f.fixture.player
    async def attach_hook(browser,root,width,**kwargs):
        saved=browser
        class LoadedBrowser:
            async def new_context(self,**opts):
                ctx=await browser.new_context(**opts)
                await ctx.add_init_script('('+SETUP+')()')
                return ctx
        return await original(LoadedBrowser(),root,width,**kwargs)
    f.fixture.player=attach_hook
    try:c,p,e=await f.player(b,a,w,False)
    finally:f.fixture.player=original
    try:
        if surface=='mini':await f.label(p,'Thu nhỏ trình phát').click()
        m=p.get_by_test_id('mini-player' if surface=='mini' else 'player-sleeve')
        await expect(m).to_be_visible()
        await p.wait_for_timeout(500)
        cdp=await c.new_cdp_session(p)
        initial=await position(p)
        assert initial[1]==A,initial
        box=await m.bounding_box()
        # Hit the glass rail padding, not a touch-and-hold menu or Next.
        # For a leftward swipe there is ample room left of the right edge.
        x=box['x']+box['width']-(12 if surface=='mini' else 18)
        y=box['y']+(8 if surface=='mini' else box['height']*.44)
        if surface=='mini':
            hit=await m.evaluate('(e,[x,y])=>[e.contains(document.elementFromPoint(x,y)),document.elementFromPoint(x,y)?.closest("[role=button]")?.getAttribute("aria-label")]',[x,y])
            assert hit==[True,None],(hit,box)
        await press(cdp,'touchStart',x,y)
        await p.evaluate("hooks79.nexttrack()")
        await p.wait_for_function('([k,src,startsAt])=>{const s=JSON.parse(localStorage.getItem(k));return s.index===4&&song.src!==src&&starts>startsAt&&!song.paused;}',arg=[QUEUE,initial[4],initial[2]],timeout=12000)
        before=await position(p);assert before[1]==B,before
        for delta in [14,29,48,74,98,122]:
            await press(cdp,'touchMove',x-delta,y)
            await p.wait_for_timeout(21)
        await press(cdp,'touchEnd')
        await p.wait_for_timeout(1050)
        after=await position(p)
        # Never expect C to require a remote stream (these rows are cached).
        print('PRE-GRANT_STALE_SWIPE',surface,w,'index',initial[0],before[0],after[0],'decode count',before[2],after[2],flush=True)
        if a.before:assert after[1]==C,after[:4]
        else:
            assert after[1]==B and after[2]==before[2] and after[4]==before[4] and after[3]>before[3],(before[:4],after[:4])
            # A fresh touch really does advance. The fence doesn't disable gestures.
            await press(cdp,'touchStart',x,y)
            for dx in [17,34,53,77,101,124]:
                await press(cdp,'touchMove',x-dx,y)
                await p.wait_for_timeout(20)
            await press(cdp,'touchEnd')
            await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).index===5',arg=QUEUE)
            print('FRESH_TOUCH_ADVANCES',surface,w,flush=True)
        assert not e,e
    finally:await c.close()

async def main():
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--before',action='store_true')
    p.add_argument('--widths',default='320,390')
    p.add_argument('--surfaces',default='mini,cover')
    a=p.parse_args()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for surface in a.surfaces.split(','):
            for w in map(int,a.widths.split(',')):await run(b,a,w,surface)
        await b.close()
if __name__=='__main__':asyncio.run(main())
