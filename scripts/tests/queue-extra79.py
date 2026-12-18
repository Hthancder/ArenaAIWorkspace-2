"""Touch and hardware Next on an exact three-edition queue; typography scaled in Chromium."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import listen79_smoke as suite
import player_reviews71_smoke as f
from library_download_continuity_smoke import SCALE
from swipe79 import SETUP

async def run(b,a):
    f.BASE=suite.base
    class FixtureBrowser:
        async def new_context(self,**opts):
            ctx=await b.new_context(**opts)
            await ctx.add_init_script('('+SETUP+')()')
            return ctx
    c,p,e=await f.player(FixtureBrowser(),a,390,True)
    t=p.get_by_test_id
    try:
        before=await f.order(p)
        await f.label(p,suite.QUEUE_LABEL).tap()
        await p.set_viewport_size({'width':568,'height':320})
        await t('queue-tools').locator('..').evaluate(SCALE)
        await p.wait_for_timeout(300)
        grip=t('queue-grip-5')
        await grip.scroll_into_view_if_needed()
        await grip.focus()
        await p.keyboard.press('Enter')
        panel=t('queue-move-menu')
        await expect(panel).to_be_visible()
        await expect(panel).to_contain_text('2024')
        await expect(t('queue-move-up')).to_be_in_viewport()
        await expect(t('queue-move-down')).to_be_in_viewport()
        for tag in ('queue-move-up','queue-move-down'):
            node=t(tag)
            assert await node.evaluate('''e=>{const r=e.getBoundingClientRect();
                return r.height>=44&&r.width>=44 && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
            }'''), await node.bounding_box()
        print('LANDSCAPE_2X_MOVES_HIT',await t('queue-move-up').bounding_box(),await t('queue-move-down').bounding_box(),flush=True)
        await f.shot(p,a,'landscape-queue-move')
        await p.wait_for_function("typeof hooks79.nexttrack==='function'")
        await p.evaluate("hooks79.nexttrack()")
        await expect(panel).to_have_count(0)
        await p.wait_for_function("""()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===4""")
        assert await f.order(p)==before
        assert not e,e
        print('HARDWARE_NEXT_RETIRES_STALE_QUEUE_ACTIONS', flush=True)
    except Exception:
        await f.shot(p,a,'landscape-queue-error');raise
    finally:await c.close()

async def main(args):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        await run(b,args);await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True)
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
