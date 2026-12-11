"""Real narrow-screen/English UI: local pin at review, no replay, honest unknown minutes.
Usage: python scripts/tests/ai_dj_recipe_workbench_ui.py <offline Expo export> --chromium <path>
"""
import argparse,asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,open_bench,waitstage,WS,job

async def open_active_bench(p):
    await open_bench(p)
    # The sheet content precedes RN Web's dialog activation; key events belong to the active modal.
    await p.get_by_role('dialog').filter(has=p.get_by_test_id('mix-workbench')).wait_for()
async def run(root,exe):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
        ctx=await browser.new_context(viewport={'width':320,'height':680},service_workers='block')
        fixture=Fixture(root,ctx);await fixture.start();p=await fixture.home()
        await p.evaluate("""()=>{const k='@holysic/preferences_v1';let prefs=JSON.parse(localStorage.getItem(k)||'{}');prefs.language='en';localStorage.setItem(k,JSON.stringify(prefs));}""")
        await p.reload();await open_active_bench(p)
        await p.get_by_test_id('mix-count-3').click();await p.get_by_test_id('mix-minutes-10').click()
        await p.get_by_text('When you create the shortlist',exact=True).wait_for()
        assert fixture.calls()==(0,0,0)
        assert await p.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
        await p.get_by_test_id('mix-start').click();await waitstage(p,'ready')
        label=p.get_by_test_id('mix-duration-review')
        assert 'Target: 10 min · Verified: 10:00' in await label.inner_text()
        more=p.get_by_role('button',name='Mix options');discard=p.get_by_test_id('mix-discard')
        async def focused(locator):
            await locator.evaluate("(el)=>new Promise((ok,fail)=>{let n=0;const frame=()=>document.activeElement===el?ok(true):++n>140?fail('expected keyboard focus on '+el.outerHTML.slice(0,160)):requestAnimationFrame(frame);frame();})")
        assert await more.get_attribute('aria-expanded')=='false' and not await discard.count()
        # Real keyboard navigation in and out of this inline disclosure, never a modal trap.
        await p.get_by_test_id('mix-save').focus();await p.keyboard.press('Tab');await focused(more)
        await p.keyboard.press('Enter');await p.keyboard.press('Tab');pin_start=p.get_by_role('button',name='Pin these criteria as a recipe');await focused(pin_start)
        await p.keyboard.press('Escape');await focused(more);assert not await discard.count() and await p.get_by_test_id('mix-workbench').count()
        await p.keyboard.press('Space');await p.keyboard.press('Tab');await p.keyboard.press('Tab');await focused(discard)
        await p.keyboard.press('Enter');keep=p.get_by_role('button',name='Keep draft',exact=True);await focused(keep)
        await p.keyboard.press('Enter');await focused(more);assert (await job(p))['stage']=='ready'
        assert await more.get_attribute('aria-expanded')=='false' and fixture.calls()==(1,1,0)
        await p.keyboard.press('Enter');await p.keyboard.press('Tab');await p.keyboard.press('Enter')
        name=p.get_by_test_id('mix-recipe-name');await focused(name);await name.fill('Local reviewed mix')
        await p.keyboard.press('Tab');await focused(p.get_by_test_id('mix-pin'));await p.keyboard.press('Enter');await focused(more)
        assert await more.get_attribute('aria-expanded')=='false'
        assert fixture.calls()==(1,1,0)
        j=await job(p);assert j['stage']=='ready'
        await p.get_by_role('button',name='Close',exact=True).click()
        # Simulate a valid restored candidate for which the catalogue had no duration.
        await p.evaluate("""k=>{const w=JSON.parse(localStorage.getItem(k));const j=w.job;
          delete j.candidates.find(t=>t.id===j.chosenIds[0]).durationSec;
          localStorage.setItem(k,JSON.stringify(w));}""",WS)
        await open_active_bench(p);await p.get_by_text('target not confirmed.',exact=False).wait_for()
        assert fixture.calls()==(1,1,0) and await p.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
        more=p.get_by_role('button',name='Mix options');await more.focus();await p.keyboard.press('Enter')
        await p.keyboard.press('Tab');await p.keyboard.press('Tab');await focused(p.get_by_test_id('mix-discard'))
        await p.keyboard.press('Enter');await focused(p.get_by_role('button',name='Keep draft',exact=True))
        await p.keyboard.press('Shift+Tab');await focused(p.get_by_test_id('mix-confirm-discard'));await p.keyboard.press('Enter')
        await focused(p.get_by_test_id('mix-vibe-jazz'));assert not await job(p) and fixture.calls()==(1,1,0)
        # Native/web sheet close still works after the disclosure has gone.
        await p.keyboard.press('Escape');await p.get_by_test_id('mix-workbench').wait_for(state='detached')
        await browser.close();print('PASS: 320px English workbench, exact/unknown durations, pin reviewed criteria without copying tracks or resending.')
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium))
