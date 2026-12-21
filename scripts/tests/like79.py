"""A pre-existing touch cannot favorite the next occurrence of the same title."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from swipe79 import SETUP,position

class FixtureBrowser:
    def __init__(self,b):self.b=b
    async def new_context(self,**attrs):
        c=await self.b.new_context(**attrs)
        await c.add_init_script('('+SETUP+')()')
        return c

async def run(b,a,mini):
    c,p,e=await f.player(FixtureBrowser(b),a,390,False)
    try:
        if mini: await f.label(p,'Thu nhỏ trình phát').tap()
        scope=p.get_by_test_id('mini-player') if mini else p.get_by_role('dialog').last
        l=scope.get_by_role('button',name='Thích',exact=True).last
        await expect(l).to_be_visible()
        r=await l.bounding_box();assert r
        x=r['x']+r['width']/2;y=r['y']+r['height']/2
        cdp=await c.new_cdp_session(p)
        async def contact(down):
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart' if down else 'touchEnd',
                'touchPoints':[{'x':x,'y':y,'id':1}] if down else []})
        before=await position(p)
        await contact(True)
        await p.evaluate('hooks79.nexttrack()')
        await p.wait_for_function("""src=>{const q=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));
            return q.index===4&&song.src!==src&&!song.paused}""",arg=before[4])
        await contact(False)
        await p.wait_for_timeout(380)
        read_likes="()=>JSON.parse(localStorage.getItem('@holysic/liked_tracks_v1')||'[]').map(t=>t.id)"
        effect=await p.evaluate(read_likes)
        print('PRE-TRANSITION_FAVORITE',('mini' if mini else 'player'),effect,flush=True)
        if not a.before:
            assert effect==[],effect
            await l.tap()
            await p.wait_for_function('('+read_likes+')().join("")==="itunes-nav61-4"')
            print('FRESH_FAVORITE_PERSISTS', 'mini' if mini else 'player',flush=True)
        assert not e,e
    finally:await c.close()

async def main(a):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for mini in (True,False):await run(b,a,mini)
        await b.close()
p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
