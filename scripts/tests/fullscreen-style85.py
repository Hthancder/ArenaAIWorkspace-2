"""Actual fullscreen sleeve, draft/apply boundaries and active WAV, no live MV/provider."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f
from full_cover38_smoke import enter_cover

f.SEED=f.SEED.replace("  put('preferences',prefs);","""
  prefs.musicVideo=false;prefs.fullCoverEffect='off';prefs.motionFx='off';
  put('preferences',prefs);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
""")

class Media:
    def __init__(self,b):self.b=b
    async def new_context(self,**kw):
        c=await self.b.new_context(**kw)
        await c.add_init_script("""window.fx85Hooks={};const m=navigator.mediaSession,reg=m?.setActionHandler;
          if(reg)m.setActionHandler=function(n,cb){fx85Hooks[n]=cb;return reg.call(this,n,cb)};""")
        return c

async def one(b,a,w):
    c,p,errors=await f.player(Media(b),a.web.resolve(),w,timeout=16500)
    t=p.get_by_test_id
    label=lambda n:p.get_by_label(n,exact=True).filter(visible=True).last
    pref="JSON.parse(localStorage.getItem('@holysic/preferences_v1')).fullCoverEffect"
    async def open_picker():
        button=label('Hiệu ứng bìa')
        if not await button.is_visible():
            await p.touchscreen.tap(w//2,135)
        await expect(button).to_be_visible();await button.tap()
        await expect(t('full-cover-effects')).to_be_visible()
    try:
        await p.evaluate('window.fx85Audio=song;window.fx85Starts=starts')
        await enter_cover(p)
        await open_picker()
        await t('full-option-both').tap()
        await expect(t('full-cover-light')).to_have_count(1)
        await expect(t('full-cover-reflection')).to_have_count(1)
        await p.wait_for_timeout(400)
        before=await p.evaluate(pref)
        print(w,'During live preview, persisted preference',before,flush=True)
        await p.screenshot(path=a.out/f'{w}-effect-preview.png',animations='disabled')
        if a.before:
            assert before=='both';return
        assert before=='off'
        await p.keyboard.press('Escape')
        await expect(t('full-cover-effects')).to_have_count(0)
        await expect(label('Hiệu ứng bìa')).to_be_focused()
        await expect(t('full-cover-light')).to_have_count(0)
        assert await p.evaluate(pref)=='off'
        await open_picker()
        await t('full-option-mirror').tap()
        await t('full-effects-done').tap()
        await p.wait_for_function(f"{pref}==='mirror'")
        await expect(t('full-cover-reflection')).to_have_count(1)
        assert await p.evaluate('song===fx85Audio&&!song.paused&&starts===fx85Starts')
        await open_picker();await t('full-option-both').tap()
        if w==390:
            await p.set_viewport_size({'width':568,'height':320})
            await expect(t('full-cover-effects')).to_be_visible()
            assert await p.evaluate(pref)=='mirror'
            await p.screenshot(path=a.out/'568-effect-preview.png',animations='disabled')
        else:
            await t('full-effects-cancel').tap()
            await expect(t('full-cover-effects')).to_have_count(0)
            await open_picker();await t('full-option-both').tap()
        await p.wait_for_function("typeof fx85Hooks.nexttrack==='function'")
        await p.evaluate("fx85Hooks.nexttrack({action:'nexttrack'})")
        await expect(t('full-cover-effects')).to_have_count(0)
        assert await p.evaluate(pref)=='mirror'
        assert not errors,errors
        print('FULLSCREEN_EFFECT_PREVIEW_CANCEL_APPLY_AND_NEXT_FENCE',w,flush=True)
    except:
        await p.screenshot(path=a.out/f'{w}-effect-error.png',animations='disabled')
        raise
    finally:await c.close()

async def main(a):
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as q:
        b=await q.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        for w in (320,390):await one(b,a,w)
        await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
