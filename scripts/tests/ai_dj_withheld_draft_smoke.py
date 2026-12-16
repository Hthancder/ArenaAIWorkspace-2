"""Offline Chromium QA: a temporary eligibility read failure hides but never consumes an existing DJ draft."""
import argparse,asyncio,json
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,WS,LIB,job,read,open_bench,waitstage
PREF='@holysic/preferences_v1'

async def exercise(f):
    p=await f.opened()
    tid=p.get_by_test_id
    await tid('mix-vibe-soul').click();await tid('mix-count-3').click();await tid('mix-minutes-30').click()
    f.fail=True
    await tid('mix-start').click();await waitstage(p,'ranking')
    original=await job(p);original_raw=await p.evaluate('k=>localStorage.getItem(k)',WS)
    music=await read(p,LIB);assert f.calls()==(1,1,0) and len(original['candidates'])==8
    # Simulate a real KV backend denial (not an edited job or a forced application error).
    await p.get_by_label('Đóng',exact=True).last.click();await tid('mix-workbench').wait_for(state='hidden')
    await p.evaluate("""([pref,wk])=>{const get=Storage.prototype.getItem,set=Storage.prototype.setItem,del=Storage.prototype.removeItem;
      window.withheldWrites=0;window.deniedReads=0;window.denyEligibility=true;
      Storage.prototype.getItem=function(k){if(k===pref&&window.denyEligibility){window.deniedReads++;throw new DOMException('Locked eligibility store','SecurityError')}return get.call(this,k)};
      Storage.prototype.setItem=function(k,v){if(k===wk)window.withheldWrites++;return set.call(this,k,v)};
      Storage.prototype.removeItem=function(k){if(k===wk)window.withheldWrites++;return del.call(this,k)};
    }""",[PREF,WS])
    await open_bench(p)
    async def withheld(message):
        await tid('mix-withheld').get_by_text(message,exact=False).wait_for()
        await tid('mix-recheck').wait_for();await tid('mix-discard').wait_for()
        panel=await tid('mix-workbench').inner_text()
        assert all(t['title'] not in panel and t['artist'] not in panel for t in original['candidates']),panel
        assert 'soul' not in panel.lower() and '30 phút' not in panel.lower(),panel
        for id in ['mix-resume','mix-save','mix-start','mix-job-ranking','mix-job-ready']:
            assert not await tid(id).count(),id
        assert await p.evaluate('k=>localStorage.getItem(k)',WS)==original_raw
        assert await p.evaluate('window.withheldWrites')==0 and f.calls()==(1,1,0) and await read(p,LIB)==music
    await withheld('Chưa xác minh được quyền hoặc dữ liệu trên máy.')
    assert await p.evaluate('window.deniedReads')>0
    # A second local check still fails; it must not retry the provider or mutate the revision.
    old_count=await p.evaluate('window.deniedReads')
    await tid('mix-recheck').click();await p.wait_for_function('n=>window.deniedReads>n',arg=old_count)
    await withheld('Chưa xác minh được quyền hoặc dữ liệu trên máy.')
    await p.evaluate('window.denyEligibility=false')
    # A *known* blocked song has a different notice but still does not delete the conversation's draft.
    await p.evaluate("""([key,t])=>{window.originalPrefs=localStorage.getItem(key);
      const v=JSON.parse(window.originalPrefs||'{}');v.blacklist={artists:[],tracks:[{id:'itunes-'+t.id,title:t.title,artist:t.artist}]};localStorage.setItem(key,JSON.stringify(v));}""",[PREF,original['candidates'][0]])
    await tid('mix-recheck').click();await withheld('Bản nháp có bài không còn hợp lệ.')
    await p.evaluate("k=>{if(window.originalPrefs===null)localStorage.removeItem(k);else localStorage.setItem(k,window.originalPrefs)}",PREF)
    await tid('mix-recheck').click();await waitstage(p,'ranking')
    assert await job(p)==original and f.calls()==(1,1,0) and await p.evaluate('window.withheldWrites')==0
    f.fail=False;await tid('mix-resume').click();await waitstage(p,'ready')
    ready=await job(p);assert ready['id']==original['id'] and ready['revision']!=original['revision']
    assert len(set(ready['chosenIds']))==original['criteria']['count'] and set(ready['chosenIds'])<={r['id'] for r in original['candidates']}
    assert f.calls()==(1,2,0) and await read(p,LIB)==music and not f.errors,f.errors
    print('PASS: genuine failed ranking persisted; transient locked KV and known block show distinct redacted states, zero transfers or draft writes; Check again preserves exact revision; one explicit ranking resume, no recollection or music write.')

async def main(root,binary):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=binary,args=['--disable-dev-shm-usage'])
        try:
            ctx=await browser.new_context(viewport={'width':430,'height':920},service_workers='block')
            f=Fixture(root.resolve(),ctx);await f.start();await exercise(f)
        finally: await browser.close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('--chromium');a=p.parse_args()
    asyncio.run(main(a.export,a.chromium))
