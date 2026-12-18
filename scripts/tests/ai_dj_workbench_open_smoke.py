"""Offline Chromium: exact Vietnamese Home entry, render 4 device storage states without side effects.
python scripts/tests/ai_dj_workbench_open_smoke.py <Expo web export> [--chromium <executable>]
Requires ai_dj_recipes_recovery_smoke on sys.path (sibling in the repo).
"""
import argparse, asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture, WS

async def check(browser, root, label, raw):
    ctx = await browser.new_context(viewport={'width':390,'height':844}, service_workers='block')
    try:
        fixture = Fixture(root, ctx)
        await fixture.start()
        errors = []
        p = await fixture.home()
        p.on('pageerror', lambda e: errors.append(str(e)))  # Cover the requested action, not fixture bootstrap on about:blank.
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        await p.get_by_test_id('dj-context-menu').click()
        entry = p.get_by_test_id('ai-dj-workbench-open')
        await entry.get_by_text('Công thức & bản mix nháp', exact=True).wait_for()
        await p.evaluate("""([k,v])=>{
          if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);
          window.mixAuditWrites=[];
          for (const name of ['setItem','removeItem','clear']){
            const op=Storage.prototype[name];
            Storage.prototype[name]=function(...args){
              if(this===localStorage && (name==='clear'||args[0]===k||args[0]==='@holysic/playlists_v1'))window.mixAuditWrites.push([name,args[0]]);
              return op.apply(this,args);
            };
          }
        }""", [WS, raw])
        before = fixture.calls()
        await entry.click()
        await p.get_by_test_id('mix-workbench').wait_for()
        if label=='pinned':
            await p.get_by_test_id('mix-recipe-pinned-day').get_by_text('Nhạc sáng',exact=True).wait_for()
        elif label=='empty':
            await p.get_by_text('Chưa ghim công thức nào.',exact=False).wait_for()
        else:
            await p.get_by_text('Không mở được bộ nhớ an toàn.',exact=False).wait_for()
        assert not errors, errors
        assert not fixture.errors, fixture.errors
        assert fixture.calls()==before==(0,0,0), (before,fixture.calls())
        assert await p.evaluate('window.recipePlaybackStarts')==0
        assert await p.evaluate('window.mixAuditWrites')==[]
        assert await p.evaluate('k=>localStorage.getItem(k)',WS)==raw
        print('PASS:',label,flush=True)
    finally:
        await ctx.close()

async def main(args):
    pinned=json.dumps({'version':1,'recipes':[{'id':'pinned-day','revision':'rev-one','name':'Nhạc sáng','criteria':{'vibe':'jazz','count':3}}]})
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
        try:
            for name,raw in [('empty',None),('pinned',pinned),('legacy','{"version":0,"recipes":[]}'),('corrupt','{bad')]:
                await check(b,args.web.resolve(),name,raw)
        finally:
            await b.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('web',type=Path);parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))
