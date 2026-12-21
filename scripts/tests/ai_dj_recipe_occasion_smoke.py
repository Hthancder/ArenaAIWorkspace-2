"""An explicit listening goal reaches only the existing rank request, never an Apple search."""
import argparse,asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,open_bench,read,LIB,NAME,pin,ws,waitstage,job,discard
async def run(root,exe):
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
  ctx=await browser.new_context(viewport={'width':320,'height':640},service_workers='block')
  f=Fixture(root.resolve(),ctx);await f.start();p=await f.opened();tid=p.get_by_test_id;baseline=await read(p,LIB)
  async def choose(o):
   await tid('mix-occasion-toggle').click();await tid('mix-occasion-'+o).click()
  await tid('mix-count-3').click();await choose('focus');await pin(p,NAME)
  assert (await ws(p))['recipes'][0]['criteria']['occasion']=='focus' and f.calls()==(0,0,0)
  await p.reload();await open_bench(p);await p.get_by_role('button',name='Dùng công thức').click()
  assert 'Tập trung' in await tid('mix-occasion-toggle').inner_text()
  await choose('workout');assert (await ws(p))['recipes'][0]['criteria']['occasion']=='focus'
  f.expected_occasion='workout';await tid('mix-start').click();await waitstage(p,'ready')
  body=f.rank[-1];payload=json.loads(body['messages'][-1]['content'])
  assert payload['occasion']=='workout' and NAME not in str(body) and f.search==['jazz'] and f.calls()==(1,1,0)
  assert (await job(p))['criteria']['occasion']=='workout' and (await read(p,LIB))==baseline
  await discard(p);await p.get_by_role('button',name='Sửa công thức').click();await choose('none');await tid('mix-edit-save').click()
  await p.wait_for_function("""k=>!JSON.parse(localStorage.getItem(k)).recipes[0].criteria.occasion""",arg='@holysic/ai/mix_workspace_v1')
  await p.get_by_role('button',name='Dùng công thức').click();f.expected_occasion=None;await tid('mix-start').click();await waitstage(p,'ready')
  assert 'occasion' not in json.loads(f.rank[-1]['messages'][-1]['content']) and f.search==['jazz','jazz'] and f.calls()==(2,2,0) and not f.errors
  assert await p.evaluate('document.documentElement.scrollWidth<=window.innerWidth+1')
  await browser.close();print('PASS: pin focus/reopen; workout for this run only; goal in rank payload but not catalogue; explicit reset returns to original wire. No playlist save. 320px.')
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(run(a.export,a.chromium))
