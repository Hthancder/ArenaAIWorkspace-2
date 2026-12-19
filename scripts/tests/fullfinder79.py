"""Fullscreen audio/cover and an actual locally decoded MV, same timeline finder."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from full_cover38_smoke import enter_cover
from swipe79 import SETUP
class FixtureBrowser:
    def __init__(self,b):self.b=b
    async def new_context(self,**attrs):
        c=await self.b.new_context(**attrs)
        await c.add_init_script('('+SETUP+')()')
        return c

from mv_effects52_smoke import fixture_player

async def open_finder(p):
    b=p.get_by_test_id('fullscreen-passage-open')
    await expect(b).to_be_visible()
    assert await b.evaluate("""e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&
        e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}"""),await b.bounding_box()
    await b.tap()
    await expect(p.get_by_test_id('lyrics-find-input')).to_be_visible()
    card=p.get_by_test_id('playback-peek-card')
    await expect(card).to_be_visible()
    bounds=await card.bounding_box();viewport=p.viewport_size
    assert bounds and viewport and bounds['y']>=min(10,viewport['height']-318)
    if viewport['height']>440:assert bounds['y']>=viewport['height']*.23,bounds
    await expect(p.get_by_test_id('full-transport').locator('..')).to_have_attribute('aria-hidden','true')
    return b

async def cover(b,a,w):
    c,p,e=await f.player(FixtureBrowser(b),a,w,False)
    t=p.get_by_test_id
    try:
        await enter_cover(p)
        await expect(t('full-cover-art')).to_be_visible()
        if a.before:
            await expect(t('fullscreen-passage-open')).to_have_count(0)
            await f.shot(p,a,f'fullscreen-cover-{w}')
            print('BASE_FULLSCREEN_CLOCK_NOT_ACTIONABLE',w,flush=True);return
        await f.keep_sound(p)
        b=await open_finder(p)
        await f.shot(p,a,f'fullscreen-finder-{w}')
        # Looking at a point and dismissing the sheet must not seek or leave this stage.
        await t('passage-forward').tap()
        await f.same_sound(p)
        await p.keyboard.press('Escape')
        await expect(t('lyrics-find-input')).to_have_count(0)
        await expect(t('full-cover-art')).to_be_visible()
        await expect(b).to_be_focused()
        await f.shot(p,a,f'fullscreen-cover-{w}')
        if w==390:
            await open_finder(p);await t('lyrics-find-input').fill('0:23')
            await t('passage-commit').tap()
            await p.wait_for_function('song===audioAtStart&&Math.abs(song.currentTime-23)<.9&&!song.paused')
            assert await p.evaluate('writes.filter(([,n])=>n===23).length')==1
            print('SAME_FULLSCREEN_SOURCE_AFTER_EXPLICIT_SEEK',w,flush=True)
        else:
            await open_finder(p)
            await p.evaluate('hooks79.nexttrack()')
            await expect(t('lyrics-find-input')).to_have_count(0)
            await expect(t('full-cover-art')).to_be_visible()
            await p.wait_for_function("""()=>{const q=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));
              return q.index===4&&song!==audioAtStart&&!song.paused&&song.currentTime<3}""")
            print('FULLSCREEN_PICKER_RETIRED_BY_HARDWARE_NEXT',w,flush=True)
        assert not e,e
    except Exception:
        await f.shot(p,a,f'fullscreen-cover-error-{w}');raise
    finally:await c.close()

async def movie(b,a):
    c,p,dialog,e=await fixture_player(b,a,False)
    t=p.get_by_test_id
    try:
        await dialog.get_by_label('Tuỳ chọn bài hát',exact=True).tap()
        await p.get_by_text('Toàn màn hình',exact=True).last.tap()
        await p.wait_for_function('movies().length===1&&!movies()[0].paused&&!!window.song')
        await p.evaluate('window.keptMovie=movies()[0];window.starts=0;song.currentTime=2')
        await p.wait_for_function('Math.abs(song.currentTime-movies()[0].currentTime)<1.5')
        await f.keep_sound(p)
        button=await open_finder(p)
        await t('lyrics-find-input').fill('0:07')
        await p.wait_for_function('movies()[0]===keptMovie&&song===audioAtStart&&!song.paused&&!movies()[0].paused')
        assert await p.evaluate('writes.length')==0
        await p.get_by_text('Đã cập nhật HolySic · cài đặt và thư viện vẫn giữ nguyên',exact=True).wait_for(state='hidden',timeout=8000)
        await f.shot(p,a,'fullscreen-movie-finder')
        await t('passage-commit').tap()
        await p.wait_for_function("""()=>movies()[0]===keptMovie&&song===audioAtStart&&!song.paused&&
          Math.abs(song.currentTime-7)<2 && Math.abs(movies()[0].currentTime-song.currentTime)<1.5""")
        await expect(button).to_be_focused()
        await f.shot(p,a,'fullscreen-movie')
        print('LOCAL_MV_FINDER_SAME_VIDEO_AND_AUDIO_DECODERS',await p.evaluate('[song.currentTime,movies()[0].currentTime,movies()[0].videoHeight,movies().length]'),flush=True)
        assert not e,e
    except Exception:
        await f.shot(p,a,'fullscreen-movie-error');raise
    finally:await c.close()

async def run(a):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for w in (320,390):await cover(b,a,w)
        if not a.before and a.fixture:await movie(b,a)
        await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true');p.add_argument('--fixture',type=Path)
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(run(a))
