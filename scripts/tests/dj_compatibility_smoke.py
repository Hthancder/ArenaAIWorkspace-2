"""Test Home -> DJ against a non-streaming relay. No real provider or key."""
import argparse,asyncio,json,mimetypes
from urllib.parse import urlsplit,unquote
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY

async def run(root,chromium):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium)
        page=await browser.new_page(viewport={'width':390,'height':844},service_workers='block')
        page.set_default_timeout(40000)
        errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        calls=[]
        async def handle(route):
            url=urlsplit(route.request.url)
            if url.hostname=='holysic.test':
                f=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            if url.hostname=='dj.invalid' and url.path=='/v1/chat/completions':
                h={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
                if route.request.method=='OPTIONS':return await route.fulfill(status=204,headers=h)
                body=route.request.post_data_json
                calls.append(body)
                if body.get('stream') or 'temperature' in body:
                    return await route.fulfill(status=400,headers=h,json={'error':{'code':'unsupported_parameter'}})
                reply=json.dumps(dict(reply='Nhạc thử nghiệm',searched=False,toolCallCount=0))
                return await route.fulfill(headers=h,json={'choices':[{'index':0,'message':{'role':'assistant','content':reply},'finish_reason':'stop'}]})
            await route.abort()
        await page.route('**/*',handle)
        data=seed()
        data.pop(KEY,None)
        data['@holysic/ai/custom_provider_v1']['compatibilityMode']=True
        data['@holysic/preferences_v1']=dict(onboarded=True,language='vi',launchAnimation='off',minimalHintSeen=True)
        await page.add_init_script('for (const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v))')
        try:
            await page.goto('https://holysic.test/')
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('What is swing?')
            await page.get_by_label('Gửi',exact=True).click()
            await page.get_by_text('Nhạc thử nghiệm',exact=True).last.wait_for()
            assert not errors and len(calls)==1 and calls[0].get('tools'),errors
            print('PASS Home -> DJ, one JSON POST, tools preserved, response visible')
        except Exception:
            print(errors,len(calls),(await page.locator('body').inner_text())[-750:])
            raise
        finally:
            await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path)
    p.add_argument('--chromium',default='/tmp/chromium')
    a=p.parse_args()
    asyncio.run(run(a.root.resolve(),a.chromium))
