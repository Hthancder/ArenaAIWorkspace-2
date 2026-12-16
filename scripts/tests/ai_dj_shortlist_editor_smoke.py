"""Real UI, offline catalogue/provider fixtures. Local draft edits must never rank, play or save."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,begin,waitstage,job,read,LIB,WS,nojob,open_bench,discard
async def run(root,exe):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
  for mode in ('ready','ranking','blocked','stale'):
   ctx=await b.new_context(viewport={'width':320,'height':650},service_workers='block');f=Fixture(root,ctx);await f.start()
   p=await f.opened();tid=p.get_by_test_id;orig=await read(p,LIB);f.fail=mode=='ranking'
   await begin(p);await waitstage(p,'ranking' if f.fail else 'ready');j=await job(p);base=f.calls();assert base==(1,1,0)
   await tid('mix-edit-selection').click();assert not await tid('mix-save').count() and not await tid('mix-resume').count()
   for id in j['chosenIds']:await tid('mix-pick-'+str(id)).click()
   ids=[x['id'] for x in j['candidates'][-3:]]
   assert await tid('mix-apply-selection').is_disabled()
   for id in ids:await tid('mix-pick-'+str(id)).click()
   await tid('mix-move-'+str(ids[2])+'-up').click();expected=[ids[0],ids[2],ids[1]]
   assert await job(p)==j and await read(p,LIB)==orig and f.calls()==base
   if mode=='ready':
    await tid('mix-cancel-selection').click();assert await job(p)==j
    await tid('mix-edit-selection').click()
    for id in j['chosenIds']+expected:await tid('mix-pick-'+str(id)).click()
   if mode=='ready':
    await p.evaluate('key=>window.failKey=key',WS);await tid('mix-apply-selection').click()
    await p.get_by_text('Không lưu được thay đổi.',exact=False).wait_for()
    assert await tid('mix-shortlist-editor').is_visible() and await job(p)==j and f.calls()==base
    await p.evaluate('window.failKey=null')
   if mode=='blocked':
    await p.evaluate("""t=>{let k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k)||'{}');v.blacklist={artists:[],tracks:[{id:'itunes-'+t.id,title:t.title,artist:t.artist}]};localStorage.setItem(k,JSON.stringify(v))}""",j['candidates'][-1])
    await tid('mix-apply-selection').click();await tid('mix-withheld').wait_for();assert (await job(p))['chosenIds']==j['chosenIds']
   elif mode=='stale':
    # Suppress storage events to exercise backend CAS from a genuinely stale, still-mounted editor.
    await p.evaluate("window.addEventListener('storage',e=>e.stopImmediatePropagation(),true)")
    q=await f.opened();await discard(q)
    if await tid('mix-apply-selection').is_visible():await tid('mix-apply-selection').click()
    assert not await job(p)
   else:
    await tid('mix-apply-selection').click();await p.wait_for_function('([k,v])=>JSON.stringify(JSON.parse(localStorage.getItem(k)).job.chosenIds)===JSON.stringify(v)',arg=[WS,expected])
    await p.reload();await open_bench(p);await waitstage(p,'ready');assert (await job(p))['chosenIds']==expected
    assert await read(p,LIB)==orig and f.calls()==base
    await tid('mix-save').click();await nojob(p);saved=next(row for row in await read(p,LIB) if row not in orig)
    assert saved['trackIds']==['itunes-'+str(i) for i in expected] and f.lookup==[expected] and f.calls()==(1,1,1)
   if mode in ('blocked','stale'):assert await read(p,LIB)==orig and f.calls()==base
   await ctx.close();print('PASS',mode,flush=True)
  await b.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');v=a.parse_args();asyncio.run(run(v.export.resolve(),v.chromium))
