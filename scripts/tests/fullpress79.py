"""A fullscreen surface touch belongs to the recording touched, not the one playing on release."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from swipe79 import SETUP,position
from full_cover38_smoke import enter_cover
class FixtureBrowser:
    def __init__(self,b):self.b=b
    async def new_context(self,**attrs):
        c=await self.b.new_context(**attrs)
        await c.add_init_script('('+SETUP+')()')
        return c

async def run(b,a,w):
    c,p,e=await f.player(FixtureBrowser(b),a,w,False)
    try:
        await enter_cover(p)
        target=p.get_by_label('Hiện / ẩn điều khiển',exact=True).last
        await expect(target).to_be_visible()
        area=await target.bounding_box()
        assert area
        x=area['x']+area['width']*.86;y=area['y']+area['height']*.43
        hit=await target.evaluate('(e,[x,y])=>e.contains(document.elementFromPoint(x,y))',[x,y]);assert hit,area
        cdp=await c.new_cdp_session(p)
        async def contact(down):
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart' if down else 'touchEnd',
                'touchPoints':[{'x':x,'y':y,'id':1}] if down else []})
        before=await position(p)
        await contact(True)
        await p.evaluate('hooks79.nexttrack()')
        await p.wait_for_function(
            """([id,src])=>{const q=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));return q.queue[q.index].id===id&&song.src!==src&&!song.paused}""",
            arg=['itunes-nav61-4',before[4]],timeout=12000)
        second=await position(p)
        await contact(False);await contact(True);await contact(False)
        await p.wait_for_timeout(530)
        later=await position(p)
        shift=later[3]-second[3];assert later[1]==second[1] and second[2]==later[2]
        print('FULLSCREEN_STALE_TAP',w,'after hardware next',round(shift,3),flush=True)
        if a.before:assert shift>=8.5,shift
        else:
            assert 0<=shift<1.8,shift
            prev=later[3]
            await contact(True);await contact(False)
            await contact(True);await contact(False)
            await p.wait_for_function('t=>song.currentTime-t>=8.9',arg=prev)
            print('FRESH_MATCHING_TAPS_WORK',w,flush=True)
        await f.shot(p,a,'fullscreen-'+str(w));assert not e,e
    except Exception:
        await f.shot(p,a,'fullscreen-error-'+str(w));raise
    finally:await c.close()

async def main(a):
    async with async_playwright() as q:
        b=await q.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for w in map(int,a.widths.split(',')):await run(b,a,w)
        await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true');p.add_argument('--widths',default='320,390')
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
