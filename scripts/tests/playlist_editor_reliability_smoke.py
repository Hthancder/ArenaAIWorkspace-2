"""Actual two-tab Chromium playlist editor: conflict, durable save, independent edits and discard."""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_playlist_interleave_smoke import library,wait_name
from ai_dj_recipes_recovery_smoke import Fixture,LIB,read
async def scenario(root,browser):
    ctx=await browser.new_context(viewport={'width':390,'height':844},service_workers='block')
    f=Fixture(root,ctx);await f.start();a=await library(f);b=await library(f)
    async def open_(p,name):await p.get_by_label('Sửa '+name,exact=True).click()
    async def save(p):await p.get_by_label('Lưu playlist',exact=True).click()
    name=lambda p:p.get_by_label('Tên playlist',exact=True)
    desc=lambda p:p.get_by_label('Mô tả',exact=True)
    old='My saved set';first='Approved newer name';mine='Uncommitted draft name';last='Retry after storage repair'
    # Same-field conflict must keep the local draft open despite cross-tab storage delivery.
    await open_(a,old);await open_(b,old);await name(a).fill(mine);await name(b).fill(first);await save(b);await wait_name(b,first)
    await save(a);await a.get_by_test_id('playlist-editor-error').wait_for();assert await name(a).input_value()==mine
    assert (await read(a,LIB))[0]['name']==first
    # System Escape and Cancel share one discard decision; nothing writes when cancelling.
    await a.keyboard.press('Escape');await a.get_by_text('Bỏ thay đổi?',exact=True).wait_for()
    await a.get_by_text('Bỏ thay đổi?',exact=True).click();await name(a).wait_for(state='hidden')
    # Independent fields merge; a checked write failure remains editable and can retry.
    await open_(a,first);await desc(a).fill('Mine only');await open_(b,first);await name(b).fill(last);await save(b);await wait_name(b,last)
    await a.evaluate("k=>window.failKey=k",LIB);await save(a);await a.get_by_test_id('playlist-editor-error').wait_for()
    assert await desc(a).input_value()=='Mine only' and (await read(a,LIB))[0].get('description')!='Mine only'
    await a.evaluate("window.failKey=null");await a.get_by_label('Lưu playlist',exact=True).evaluate('b=>{b.click();b.click()}')
    await name(a).wait_for(state='hidden');row=(await read(a,LIB))[0];assert row['name']==last and row['description']=='Mine only'
    # Concurrent deletion does not dismiss the editor silently, nor resurrect its row on save.
    await open_(a,last);await desc(a).fill('After deletion');await b.get_by_label(re.compile('^'+last+',')).first.click()
    async def yes(d):await d.accept()
    await b.get_by_label('Tuỳ chọn playlist',exact=True).click()
    b.once('dialog',yes);await b.get_by_label('Xoá playlist',exact=True).click();await wait_name(b,last,False)
    await save(a);await a.get_by_test_id('playlist-editor-error').wait_for();assert await desc(a).input_value()=='After deletion' and not await read(b,LIB)
    await ctx.close();print('PASS: concurrent field conflict/deletion preserves editor; distinct fields merge; quota retry + double tap safe; Escape obeys discard.')
async def run(root,exe):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox']);await scenario(root,b);await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium))
