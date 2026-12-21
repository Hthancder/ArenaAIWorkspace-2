"""Save real connection switches, reload and inspect a synthetic DJ round. All external requests intercepted."""
import argparse, asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture, hub, CONFIG

async def run(root, chromium):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium)
        ctx = await browser.new_context(viewport={'width':320,'height':740}, service_workers='block')
        f = Fixture(root.resolve(),ctx)
        await f.start()
        calls = []
        async def relay(route):
            headers = {'access-control-allow-origin':'*','access-control-allow-headers':'*'}
            if route.request.method == 'OPTIONS':
                return await route.fulfill(status=204,headers=headers)
            calls.append(route.request.post_data_json)
            if len(calls)==2:
                return await route.fulfill(status=502,headers=headers,body='PRIVATE UPSTREAM')
            if len(calls)==3:
                return await route.abort()
            reply = json.dumps(dict(reply='Đã nhận bản gọn',searched=False,toolCallCount=0))
            await route.fulfill(headers=headers,json={'choices':[{'index':0,'message':{'role':'assistant','content':reply},'finish_reason':'stop'}]})
        await ctx.route('https://dj.invalid/v1/chat/completions',relay)
        try:
            p = await hub(f,'connection')
            switch = lambda name:p.get_by_test_id('ai-provider-'+name)
            for key in ['streaming','compact-tools']:
                await switch(key).click()
            await p.get_by_role('button',name='Lưu cấu hình',exact=True).click()
            await p.wait_for_function("k=>{const c=JSON.parse(localStorage.getItem(k));return c.streamingEnabled===false && c.compactTools && !c.compatibilityMode}",arg=CONFIG)
            await p.close()
            p = await hub(f,'connection')
            assert not await switch('streaming').locator('input').is_checked()
            assert await switch('compact-tools').locator('input').is_checked()
            await p.close()
            p = await f.home()
            await p.get_by_label('Nói với AI DJ',exact=True).click()
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Xin chào')
            await p.get_by_label('Gửi',exact=True).click()
            await p.get_by_text('Đã nhận bản gọn',exact=True).last.wait_for()
            assert len(calls)==1
            body=calls[0]
            assert 'temperature' in body and 'stream' not in body
            assert 'response_format' not in body and 'parallel_tool_calls' not in body
            tools={t['function']['name']:t['function'] for t in body['tools']}
            assert 'dj-propose-schedule-edit' in tools
            assert all('strict' not in t for t in tools.values())
            print('PASS 320px save, reopen, DJ with schedule, compact tools, temperature retained, one JSON POST')
            for step, reason in enumerate(['Cổng API báo lỗi HTTP 502.', 'Chưa nhận được phản hồi HTTP.'],2):
                await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Tin thử '+str(step))
                await p.get_by_label('Gửi',exact=True).click()
                await p.get_by_text(reason,exact=False).last.wait_for()
                await p.get_by_role('button',name='Mở cài đặt',exact=True).wait_for()
                assert 'PRIVATE UPSTREAM' not in await p.locator('body').inner_text()
                assert len(calls)==step
            print('PASS HTTP 502 and dropped request distinct, no replay, settings available')
        finally:
            await browser.close()

if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('root',type=Path)
    a.add_argument('--chromium',default='/tmp/chromium')
    args=a.parse_args()
    asyncio.run(run(args.root,args.chromium))
