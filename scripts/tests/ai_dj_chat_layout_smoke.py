"""Compact Chat layout and local navigation with a real Expo export."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS

async def run(root, browser_path):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=browser_path,args=['--no-sandbox'])
        page=await browser.new_page(viewport={'width':320,'height':780},service_workers='block')
        page.set_default_timeout(12000)
        await page.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(seed())+"))localStorage.setItem(k,JSON.stringify(v))")
        calls=[]
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file(): return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            if u.hostname=='dj.invalid':calls.append(u.path)
            await r.abort()
        await page.route('**/*',route)
        await page.goto('https://holysic.test/')
        await page.get_by_text('Bỏ qua',exact=True).click()
        await page.get_by_label('Nói với AI DJ',exact=True).press('Enter')
        await page.set_viewport_size({'width':320,'height':430})
        field=page.get_by_label('Tin nhắn cho DJ',exact=True)
        assert not await page.get_by_test_id('dj-context-exception').count()
        assert not await page.get_by_text('Ngữ cảnh',exact=True).count() and not await page.get_by_text('Cân bằng',exact=True).count()
        await field.click()
        await field.press_sequentially('DJ')
        assert await field.input_value()=='DJ'
        short=await field.bounding_box()
        message='Một dòng nhạc\n'*12
        await field.fill(message)
        assert await field.input_value()==message
        tall=await field.bounding_box()
        assert short and tall and short['height']<tall['height']<=132 and tall['y']+tall['height']<=431,(short,tall)
        await field.fill('Giữ nguyên bản nháp này')
        compact=await field.bounding_box()
        assert compact and compact['height']<tall['height']
        await page.get_by_test_id('dj-context-menu').click()
        await page.get_by_test_id('dj-context-sources').click()
        await page.get_by_label('Bỏ Lịch sử nghe',exact=True).wait_for()
        box=await field.bounding_box()
        assert box and box['y']>=0 and box['y']+box['height']<=431,('composer outside screen',box)
        await page.get_by_label('Bỏ Lịch sử nghe',exact=True).click()
        await page.get_by_test_id('dj-context-menu').click()
        await page.get_by_test_id("dj-context-menu").click(); await page.get_by_label('Điều DJ nhớ',exact=True).click()
        await page.get_by_label('Về hội thoại',exact=True).click()
        assert await field.input_value()=='Giữ nguyên bản nháp này'
        await page.get_by_test_id('dj-context-menu').click()
        await page.get_by_label('Cách DJ trả lời: Cân bằng',exact=True).click()
        await page.get_by_role('radio',name='Hướng dẫn nghe').click()
        await page.get_by_label('Hủy',exact=True).click()
        assert await field.input_value()=='Giữ nguyên bản nháp này'
        assert 'Bỏ 1 nguồn' in await page.get_by_test_id('dj-context-exception').inner_text()
        assert not calls
        print('PASS 320px: composer stays in viewport with context expanded, draft and source exclusions survive Notes and response-style navigation; no inference calls.')
        await browser.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium',default='/tmp/chromium');args=a.parse_args()
    asyncio.run(run(args.export.resolve(),args.chromium))
