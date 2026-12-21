"""Compact Player settings on a real 320px web build. No native StandBy claim."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

f.SEED=f.SEED.replace("  put('preferences',prefs);","  put('preferences',prefs);put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});")

async def study(b,a):
    c,p,errors=await f.player(b,a.web.resolve(),320,timeout=16000)
    t=p.get_by_test_id
    label=lambda name:p.get_by_label(name,exact=True).filter(visible=True).last
    try:
        await p.evaluate('window.settings85Audio=song;window.settings85Starts=starts')
        await label('Thu nhỏ trình phát').tap()
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        await t('setting-row-player').tap()
        await expect(t('settings-player-rail')).to_be_visible()
        before=t('settings-player-rail')
        async def height():
            return await before.evaluate('''el=>{
              let s=el;while(s&&getComputedStyle(s).overflowY!=='auto')s=s.parentElement;
              if(!s)throw Error('Player setting scroll container missing');return s.scrollHeight;
            }''')
        locator=(p.get_by_text('Giữ lại khi tối giản',exact=True).last if a.before else t('minimal-keep-disclosure'))
        await locator.scroll_into_view_if_needed()
        await p.screenshot(path=a.out/'320-player-settings.png',animations='disabled')
        collapsed=await height()
        print('Player settings scrollHeight',collapsed,flush=True)
        if a.before:return
        await expect(locator).to_have_attribute('aria-expanded','false')
        await locator.focus();await locator.press('Enter')
        await expect(locator).to_have_attribute('aria-expanded','true')
        queue=p.get_by_role('switch',name='Hàng chờ',exact=True).filter(visible=True).last
        await queue.wait_for();db=await queue.bounding_box()
        assert db and db['height']>=44,db
        original=await queue.get_attribute('aria-checked')
        await queue.focus();await queue.press('Space')
        await expect(queue).to_have_attribute('aria-checked','false' if original=='true' else 'true')
        await queue.press('Space')
        await expect(queue).to_have_attribute('aria-checked',original)
        expanded=await height()
        assert expanded-collapsed>230,(collapsed,expanded)
        await locator.focus();await locator.press('Enter')
        await expect(locator).to_be_focused()
        await expect(queue).to_have_count(0)
        assert await p.evaluate('song===settings85Audio&&!song.paused&&starts===settings85Starts') and not errors,errors
        print('PLAYER_SETTINGS_DISCLOSES_ALL_CONTROLS_WITHOUT_LONG_DEFAULT_SCROLL',collapsed,expanded,flush=True)
    except:
        await p.screenshot(path=a.out/'settings-error.png',animations='disabled');raise
    finally:await c.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        await study(b,a);await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
