"""Offline production Chromium: ordinary Library and recipe playlist writes must not clobber each other.
Usage: python scripts/tests/ai_dj_playlist_interleave_smoke.py <web-export> [--chromium /path/to/browser]
"""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,LIB,begin,read,waitstage,job,nojob,open_bench

OLD='My saved set';RENAMED='Retitled during lookup';CREATED='Created during lookup';LAST='Renamed after recipe save';DELETED='Remove during lookup'
async def library(f):
    p=await f.home();await p.get_by_role('tab',name='Thư viện',exact=True).click()
    await p.get_by_role('button',name='Danh sách phát',exact=True).click();await p.get_by_label('Thêm playlist',exact=True).or_(p.get_by_label('Tạo playlist mới',exact=True)).wait_for();return p
async def wait_name(p,name,present=True):
    await p.wait_for_function("([k,n,yes])=>JSON.parse(localStorage.getItem(k)||'[]').some(x=>x.name===n)===yes",arg=[LIB,name,present])
async def edit_playlist(p,name):
    await p.get_by_label('Tuỳ chọn: '+name,exact=True).click()
    await p.get_by_label('Sửa playlist…',exact=True).click()
async def rename(p,old,new):
    await edit_playlist(p,old)
    await p.get_by_label('Tên playlist',exact=True).fill(new)
    await p.get_by_label('Lưu playlist',exact=True).click()
    await wait_name(p,new)
async def create(p,name):
    add=p.get_by_label('Thêm playlist',exact=True)
    if await add.is_visible():await add.click()
    await p.get_by_label('Tạo playlist mới',exact=True).click()
    await p.get_by_placeholder('Tên danh sách phát…',exact=True).fill(name)
    await p.get_by_text('Tạo ngay',exact=True).click();await wait_name(p,name)
async def run(root,exe):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        ctx=await browser.new_context(viewport={'width':430,'height':920},service_workers='block')
        f=Fixture(root.resolve(),ctx);await f.start()
        # Simulate a busy/suspended tab. Storage still reads/writes normally; no app
        # handler is overridden. A stale UI must merge at the real persistence boundary.
        await ctx.add_init_script("""window.addEventListener('storage',e=>{if(window.holdPlaylistNotices&&
           e.key==='@holysic/playlists_v1')e.stopImmediatePropagation()},true);""")
        try:
            a=await f.home()
            await a.get_by_label('Nói với AI DJ',exact=True).click()
            await a.get_by_test_id('dj-context-menu').click()
            await open_bench(a);b=await library(f)
            await create(b,DELETED)
            await begin(a);await waitstage(a,'ready');j=await job(a)
            expected=['itunes-'+str(i) for i in j['chosenIds']]
            f.hold_lookup=True;await a.get_by_test_id('mix-save').click();await asyncio.wait_for(f.entered_lookup.wait(),12)
            await create(b,CREATED)
            # C has OLD, CREATED and DELETED cached. None of the upcoming rename, deletion
            # or recipe insertion is delivered to its mounted React tree.
            c=await library(f);await c.get_by_label('Tuỳ chọn: '+CREATED,exact=True).wait_for()
            await c.evaluate('window.holdPlaylistNotices=true')
            await rename(b,OLD,RENAMED)
            await b.get_by_label(re.compile('^'+DELETED+',')).first.click()
            async def approve(dialog):
                assert DELETED in dialog.message;await dialog.accept()
            b.once('dialog',approve)
            await b.get_by_label('Tuỳ chọn',exact=True).click()
            await b.get_by_label('Xoá playlist',exact=True).click();await wait_name(b,DELETED,False)
            interim=await read(b,LIB);assert {x['name'] for x in interim}=={CREATED,RENAMED}
            f.release.set();await nojob(a)
            saved=await read(b,LIB)
            matches=[x for x in saved if x['trackIds']==expected]
            assert len(matches)==1 and {x['name'] for x in saved if x not in matches}=={CREATED,RENAMED},'recipe insertion clobbered a concurrent Library change'
            recipe=matches[0];assert recipe['id']=='pl-dj-recipe-'+j['id']
            # No reload before this edit: simulate a stale PlaylistEditor's normal checked Save.
            await rename(c,CREATED,LAST)
            final=await read(c,LIB)
            assert len(final)==3 and recipe in final and {x['name'] for x in final}=={recipe['name'],LAST,RENAMED},'stale Library edit lost the accepted recipe or resurrected/deleted a playlist'
            assert f.calls()==(1,1,1) and not f.errors,(f.calls(),f.errors)
            fresh=await library(f)
            for name in (recipe['name'],LAST,RENAMED):await fresh.get_by_label(re.compile('^'+re.escape(name)+',')).first.wait_for()
            for name in (OLD,CREATED,DELETED):assert not await fresh.get_by_label(re.compile('^'+re.escape(name)+',')).count()
            print('PASS held recipe lookup + real Library create/rename/delete + stale-tab editor Save; exact ordered recipe appears once in storage and reopened Library, no deleted entry revived.')
        finally:f.release.set();await ctx.close();await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');args=ap.parse_args();asyncio.run(run(args.export,args.chromium))
