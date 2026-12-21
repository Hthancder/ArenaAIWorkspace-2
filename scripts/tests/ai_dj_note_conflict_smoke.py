"""Two real app tabs at 320px: no storage notifications, live Web Locks, no model required."""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS

NOTES = '@holysic/ai/ai_dj_memory_v1'
OPEN = 'Điều DJ nhớ'
INPUT = 'Nội dung ghi chú'
CONFLICT = 'Ghi chú đã thay đổi ở nơi khác. Chưa áp dụng thao tác của bạn.'

async def test(root, executable):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable, args=['--disable-dev-shm-usage'])
        try:
            ctx = await browser.new_context(viewport={'width':320,'height':760}, service_workers='block')
            fatal, provider = [], []
            data = seed()
            await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+")) for(const [k,v] of Object.entries("+json.dumps(data)+")) localStorage.setItem(k,JSON.stringify(v));")
            await ctx.add_init_script("""
              window.addEventListener('storage',e=>e.stopImmediatePropagation(),true);
              const set=Storage.prototype.setItem;
              Storage.prototype.setItem=function(k,v){
                if(k==='@holysic/ai/ai_dj_memory_v1' && window.failNoteWrite)throw new DOMException('fixture storage full','QuotaExceededError');
                return set.call(this,k,v)
              };
            """)
            async def route(r):
                u=urlsplit(r.request.url)
                if u.netloc=='holy.test':
                    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                    return await r.fulfill(status=404,body='')
                if r.request.method=='POST':provider.append(u.hostname)
                await r.abort()
            await ctx.route('**/*',route)
            async def page():
                p=await ctx.new_page()
                p.on('pageerror',lambda e:fatal.append(str(e)))
                p.set_default_timeout(12000)
                await p.goto('https://holy.test/')
                skip=p.get_by_text('Bỏ qua',exact=True)
                host=p.get_by_label('Nói với AI DJ',exact=True)
                await skip.or_(host).first.wait_for()
                if await skip.is_visible():await skip.click()
                await host.click()
                await p.get_by_test_id("dj-context-menu").click(); await p.get_by_label(OPEN,exact=True).click()
                await p.get_by_text('Keep instrumental picks',exact=True).wait_for()
                return p
            def label(p,s):return p.get_by_label(s,exact=True)
            def text(p,s):return p.get_by_text(s,exact=True)
            async def start_edit(p,value):
                await label(p,'Sửa ghi chú').click()
                await label(p,INPUT).fill(value)
            async def rows(p):
                return await p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]').map(n=>n.text)",NOTES)
            async def saved(p):await text(p,'Đã lưu ghi chú trên máy.').wait_for()
            a=await page(); b=await page()
            await a.evaluate("k=>{for(const suffix of ['::bak','::corrupt'])localStorage.setItem(k+suffix,localStorage.getItem(k))}", NOTES)
            await start_edit(a,'My draft: acoustic piano')
            await start_edit(b,'First change: chamber music')
            await label(b,'Lưu sửa đổi').click(); await saved(b)
            await label(a,'Lưu sửa đổi').click(); await text(a,CONFLICT).wait_for()
            assert await label(a,INPUT).input_value()=='My draft: acoustic piano'
            await text(a,'Bản đang lưu: First change: chamber music').wait_for()
            assert await label(a,'Lưu sửa đổi').is_disabled()
            await text(a,'Sửa từ bản đang lưu').click()
            await start_edit(b,'Second change: live jazz')
            await label(b,'Lưu sửa đổi').click();await saved(b)
            await label(a,'Lưu sửa đổi').click()
            await text(a,'Bản đang lưu: Second change: live jazz').wait_for()
            await text(a,'Sửa từ bản đang lưu').click()
            await label(a,'Lưu sửa đổi').click(); await saved(a)
            assert await rows(a)==['My draft: acoustic piano']
            assert await a.evaluate("k=>['::bak','::corrupt'].every(s=>localStorage.getItem(k+s)===null)",NOTES)
            # Stale delete must not delete a newer revision, and never emits a success receipt.
            await label(b,'Xoá ghi chú').click();await text(b,CONFLICT).wait_for()
            assert await rows(b)==['My draft: acoustic piano']
            await start_edit(a,'Unsaved after deletion')
            await label(b,'Xoá ghi chú').click();await text(b,'Đã xoá ghi chú trên máy. Tin nhắn cũ vẫn còn.').wait_for()
            await label(a,'Lưu sửa đổi').click()
            await text(a,'Ghi chú cũ đã bị xoá. Bản nháp của bạn chưa được lưu.').wait_for()
            assert await rows(a)==[] and await label(a,INPUT).input_value()=='Unsaved after deletion'
            await text(a,'Dùng bản nháp làm ghi chú mới').click()
            assert await rows(a)==[]
            await label(a,'Thêm ghi chú').click(); await saved(a)
            assert await rows(a)==['Unsaved after deletion']
            # Both tabs have different old lists; independent adds must be merged.
            for pg,s in ((a,'Side A'),(b,'Side B')):await label(pg,INPUT).fill(s)
            await asyncio.gather(label(a,'Thêm ghi chú').click(),label(b,'Thêm ghi chú').click())
            await a.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).length===3",arg=NOTES)
            assert sorted(await rows(a))==['Side A','Side B','Unsaved after deletion']
            # Storage failure is not a conflict, not a success, and retry uses the same draft.
            await a.evaluate('window.failNoteWrite=true')
            await label(a,INPUT).fill('Keep this draft on failure')
            await label(a,'Thêm ghi chú').click()
            await a.get_by_text('Không đọc hoặc lưu được ghi chú trên máy.',exact=False).wait_for()
            assert await label(a,INPUT).input_value()=='Keep this draft on failure'
            assert 'Keep this draft on failure' not in await rows(a)
            await a.evaluate('window.failNoteWrite=false')
            await label(a,'Thêm ghi chú').click();await saved(a)
            assert 'Keep this draft on failure' in await rows(a)
            await a.reload();await label(a,'Nói với AI DJ').click();await a.get_by_test_id("dj-context-menu").click();await label(a,OPEN).click()
            await text(a,'Keep this draft on failure').wait_for()
            assert not fatal and not provider,(fatal,provider)
            print('PASS 320px two tabs with storage events withheld: draft survives two conflicts; stale delete rejected; explicit recovery after deletion; independent adds merged; checked failure/retry/reopen; no provider POST.')
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium')
    args=ap.parse_args();asyncio.run(test(args.export.resolve(),args.chromium))
