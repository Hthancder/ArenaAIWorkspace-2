"""A browser without Web Locks can read and explicitly erase chats, never modify or send."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import KEY,SETTINGS,seed

async def run(root,chromium):
    data=seed();calls=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium,headless=True,args=['--disable-dev-shm-usage'])
        try:
            page=await browser.new_page(viewport={'width':420,'height':900},service_workers='block')
            await page.add_init_script("Object.defineProperty(navigator,'locks',{value:undefined}); if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='holysic.test':
                    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                if u.hostname=='dj.invalid':calls.append(r.request.url)
                await r.abort()
            await page.route('**/*',route);await page.goto('https://holysic.test/')
            await page.get_by_text('Bỏ qua',exact=True).click();await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_text('Chỉ đọc hội thoại trên trình duyệt này.',exact=False).wait_for()
            await page.get_by_text('Answer: Removed C marker',exact=True).wait_for()
            assert not await page.get_by_label('Tin nhắn cho DJ',exact=True).is_editable()
            assert await page.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY)==data[KEY]
            await page.get_by_text('Cài đặt AI & Quyền riêng tư',exact=True).click();await page.get_by_text('Quản lý dữ liệu',exact=True).click()
            delete=page.get_by_text('Xoá tất cả cuộc trò chuyện',exact=True)
            await delete.click();await delete.click();await page.get_by_text('Đã xoá các cuộc trò chuyện khỏi máy này.',exact=True).wait_for()
            assert await page.evaluate('k=>localStorage.getItem(k)',KEY) is None and not calls
            print('PASS: unsupported web is read-only, visible history retained, no request or rewrite, explicit erase from Settings works.')
        finally:await browser.close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('--chromium');a=p.parse_args()
    asyncio.run(run(a.export.resolve(),a.chromium))
