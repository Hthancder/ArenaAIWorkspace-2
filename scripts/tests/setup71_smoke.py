"""First launch through Settings on a small viewport. No remote network."""
import argparse,asyncio,mimetypes
from urllib.parse import urlsplit,unquote
from pathlib import Path
from playwright.async_api import async_playwright

async def run(root,chromium):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium)
        page=await browser.new_page(viewport={'width':320,'height':568},service_workers='block')
        page.set_default_timeout(40000)
        errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        async def handle(route):
            url=urlsplit(route.request.url)
            if url.hostname=='holysic.test':
                f=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            await route.abort()
        await page.route('**/*',handle)
        def button(name):return page.get_by_role('button',name=name,exact=True)
        async def tap(name):await button(name).click()
        async def prefs():return await page.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1'))")
        async def settings():
            await page.get_by_role('tab',name='HolySic',exact=True).click()
            await tap('Tiếp tục thiết lập')
        try:
            await page.goto('https://holysic.test/')
            await page.get_by_label('Tên của bạn',exact=True).fill('  Minh  ')
            await tap('Tiếp tục')
            await page.get_by_text('Chào Minh!',exact=True).wait_for()
            await page.get_by_label('Chỉ xem MV qua Wi-Fi',exact=True).click()
            await tap('Bắt đầu nghe')
            await button('Bắt đầu nghe').wait_for(state='hidden')
            x=await prefs()
            assert x['profileName']=='Minh' and x['videoWifiOnly'] and x['onboarded']
            await page.reload()
            await settings()
            await page.get_by_label('Nhớ nguồn đã phát',exact=True).click()
            await tap('Bỏ qua bước này')
            await tap('Sáng')
            await tap('Lưu và thoát')
            await button('Tiếp tục thiết lập').wait_for()
            y=await prefs()
            assert y['themeMode']=='light' and y['rememberSources']==x['rememberSources']
            await tap('Tiếp tục thiết lập')
            await button('Sáng').wait_for()
            await page.reload()
            await button('Sáng').wait_for()
            await tap('Tiếp tục')
            await tap('Bắt đầu nghe')
            await button('Bắt đầu nghe').wait_for(state='hidden')
            assert (await prefs())['setupProgress']=='sources'
            await settings()
            await tap('Quay lại')
            await tap('Quay lại')
            assert await page.get_by_label('Tên của bạn',exact=True).input_value()=='Minh'
            await tap('English')
            await tap('Continue')
            await tap('Detailed setup')
            await tap('Continue')
            await tap('Continue')
            await tap('Start listening')
            await button('Start listening').wait_for(state='hidden')
            z=await prefs()
            assert z['onboarded'] and not z['setupProgress'] and z['profileName']=='Minh' and z['language']=='en'
            assert not errors,errors
            print('PASS quick, resume, skip, save, reload, back, language, details, finish')
        except Exception:
            print(errors,(await page.locator('body').inner_text())[-550:])
            raise
        finally:await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('--chromium',default='/tmp/chromium')
    a=p.parse_args()
    asyncio.run(run(a.root.resolve(),a.chromium))
