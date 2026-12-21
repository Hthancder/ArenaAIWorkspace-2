"""Real Player keyboard route to music-video options; local WAV keeps playing."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS80_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from swipe79 import SETUP
from library_download_continuity_smoke import SCALE

class FixtureBrowser:
    def __init__(self,b):self.b=b
    async def new_context(self,**attrs):
        c=await self.b.new_context(**attrs)
        await c.add_init_script('('+SETUP+')()')
        return c

async def case(browser,a,w):
    seed=f.BASE
    f.BASE=seed.replace("jukeboxMode:'off',","jukeboxMode:'off',musicVideo:true,videoAutoPlay:false,videoAudio:false,")
    try:ctx,p,errors=await f.player(FixtureBrowser(browser),a,w)
    finally:f.BASE=seed
    t=p.get_by_test_id
    option=f.label(p,'Tuỳ chọn bài hát')
    mv=t('player-mv-settings')
    layer=t('mv-options-panel')
    try:
        await f.keep_sound(p)
        await option.press('Enter')
        await expect(p.get_by_text('Bài hát…',exact=True)).to_be_visible()
        if a.before:
            await expect(mv).to_have_count(0)
            await expect(p.get_by_text('Tối giản',exact=True)).to_be_visible()
            await f.shot(p,a,f'{w}-old-player-tools')
            await p.keyboard.press('Escape')
            camera=f.label(p,'Phát MV')
            await expect(camera).to_be_in_viewport(ratio=1)
            await camera.hover();await p.mouse.down()
            try:await layer.wait_for(timeout=4500)
            finally:await p.mouse.up()
            await f.shot(p,a,f'{w}-old-player-mv')
            print('R79_WEB_MV_REQUIRES_A_HOLD_OR_VIDEO_BADGE',w,flush=True)
            return
        await expect(mv).to_be_visible()
        await expect(p.get_by_text('Tối giản',exact=True)).to_have_count(0)
        if a.short:
            await p.set_viewport_size({'width':568,'height':320})
            await p.wait_for_timeout(380)
            await mv.locator('../..').evaluate(SCALE)
            await mv.scroll_into_view_if_needed()
            area=await mv.bounding_box()
            assert area and min(area['width'],area['height'])>=44,area
        await f.shot(p,a,f'{w}-player-tools')
        await mv.focus();await p.keyboard.press('Enter')
        await expect(layer).to_contain_text('Nắng cuối ngày')
        await expect(layer.get_by_role('button',name='Xong',exact=True)).to_be_focused()
        await f.same_sound(p)
        await f.shot(p,a,f'{w}-player-mv')
        sync=t('mv-timing-disclosure')
        await expect(t('mv-timing-controls')).to_have_count(0)
        save=t('mv-save-button')
        stream=layer.get_by_role('radiogroup')
        assert (await save.bounding_box())['y']<(await stream.bounding_box())['y']
        await sync.press('Enter')
        await expect(sync).to_have_attribute('aria-expanded','true')
        timing=t('mv-timing-controls')
        if a.short:await timing.evaluate(SCALE)
        plus=timing.get_by_role('button',name='Bài này · Sớm 0,05 s',exact=True)
        await plus.scroll_into_view_if_needed()
        area=await plus.bounding_box()
        assert area and min(area['width'],area['height'])>=44,area
        await plus.press('Enter')
        await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).mvOffsets?.['itunes-nav61-3']===50")
        await expect(sync).to_contain_text('+0,05 s')
        reset=timing.get_by_role('button',name='Đặt lại: Bài này · +0,05 s',exact=True)
        await reset.press('Enter')
        await p.wait_for_function("!JSON.parse(localStorage.getItem('@holysic/preferences_v1')).mvOffsets?.['itunes-nav61-3']")
        await f.same_sound(p)
        await f.shot(p,a,f'{w}-player-mv-timing')
        await p.keyboard.press('Escape')
        await expect(layer).to_have_count(0)
        await expect(option).to_be_focused()
        await f.same_sound(p)
        # The physical touch came down on A. Switch song by Media Session
        # before it ends: no stale contact may open the sheet for A or B.
        await option.press('Enter')
        await mv.scroll_into_view_if_needed()
        pos=await mv.bounding_box();assert pos
        cdp=await ctx.new_cdp_session(p)
        await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart',
            'touchPoints':[{'x':pos['x']+pos['width']/2,'y':pos['y']+pos['height']/2,'id':1}]})
        await p.evaluate('hooks79.nexttrack()')
        await p.wait_for_function("""()=>{const saved=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));
             return saved.index===4&&!song.paused}""")
        await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        await p.wait_for_timeout(440)
        await expect(layer).to_have_count(0)
        await mv.press('Enter')
        await expect(layer).to_be_visible()
        await expect(layer).to_contain_text('Nắng cuối ngày · Mi')
        await expect(layer).not_to_contain_text('Nắng cuối ngày · Ngân Hà')
        assert not errors,errors
        print('PLAYER_WEB_MV_KEYBOARD_NO_SEEK_NO_STALE_TAP',w,flush=True)
    except Exception:
        print('PLAYER_FAIL',w,errors,(await p.locator('body').inner_text())[-600:],flush=True)
        await f.shot(p,a,f'{w}-error')
        raise
    finally:await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for w in [int(x) for x in a.widths.split(',')]:await case(b,a,w)
        await b.close()
ap=argparse.ArgumentParser();ap.add_argument('web',type=Path);ap.add_argument('out',type=Path);ap.add_argument('--chromium',required=True)
ap.add_argument('--before',action='store_true');ap.add_argument('--short',action='store_true');ap.add_argument('--widths',default='390')
a=ap.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
