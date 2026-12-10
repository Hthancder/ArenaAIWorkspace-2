"""Real narrow-screen/English UI: local pin at review, no replay, honest unknown minutes.
Usage: python scripts/tests/ai_dj_recipe_workbench_ui.py <offline Expo export> --chromium <path>
"""
import argparse,asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,open_bench,waitstage,pin,WS,job
async def run(root,exe):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
        ctx=await browser.new_context(viewport={'width':320,'height':680},service_workers='block')
        fixture=Fixture(root,ctx);await fixture.start();p=await fixture.home()
        await p.evaluate("""()=>{const k='@holysic/preferences_v1';let prefs=JSON.parse(localStorage.getItem(k)||'{}');prefs.language='en';localStorage.setItem(k,JSON.stringify(prefs));}""")
        await p.reload();await open_bench(p)
        await p.get_by_test_id('mix-count-3').click();await p.get_by_test_id('mix-minutes-10').click()
        await p.get_by_text('When you create the preview',exact=True).wait_for()
        assert fixture.calls()==(0,0,0)
        assert await p.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
        await p.get_by_test_id('mix-start').click();await waitstage(p,'ready')
        label=p.get_by_test_id('mix-duration-review')
        assert 'Target: 10 min · Verified: 10:00' in await label.inner_text()
        await p.get_by_role('button',name='Pin these criteria as a recipe').click()
        await pin(p,'Local reviewed mix')
        assert fixture.calls()==(1,1,0)
        j=await job(p);assert j['stage']=='ready'
        await p.get_by_role('button',name='Close',exact=True).click()
        # Simulate a valid restored candidate for which the catalogue had no duration.
        await p.evaluate("""k=>{const w=JSON.parse(localStorage.getItem(k));const j=w.job;
          delete j.candidates.find(t=>t.id===j.chosenIds[0]).durationSec;
          localStorage.setItem(k,JSON.stringify(w));}""",WS)
        await open_bench(p);await p.get_by_text('target not confirmed.',exact=False).wait_for()
        assert fixture.calls()==(1,1,0) and await p.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
        await browser.close();print('PASS: 320px English workbench, exact/unknown durations, pin reviewed criteria without copying tracks or resending.')
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium))
