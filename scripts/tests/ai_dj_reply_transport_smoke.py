"""Real web Chat with intercepted providers: completed replies are not interrupted sends.
Usage: python scripts/tests/ai_dj_reply_transport_smoke.py <web-export> --chromium <binary>
No live provider, API key or network required.
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

PROVIDER = '@holysic/ai/custom_provider_v1'
SECRET = 'synthetic-provider-error-must-not-appear'


def frame(value):
    return 'data: ' + json.dumps(value, ensure_ascii=False) + '\r\n\r\n'


def stream(responses, text):
    if responses:
        # A compatible relay forwarded data.type but omitted SSE event headers.
        return (frame({'type': 'response.created', 'response': {'id': 'resp_test'}}) +
                frame({'type': 'response.output_text.delta', 'delta': text}) +
                frame({'type': 'response.completed', 'response': {
                    'status': 'completed', 'id': 'resp_test', 'output': [{
                        'type': 'message', 'role': 'assistant',
                        'content': [{'type': 'output_text', 'text': text}]}]}}))
    return frame({'choices': [{'index': 0, 'delta': {'role': 'assistant', 'content': text},
                                'finish_reason': 'stop'}]}) + 'data: [DONE]\n\n'


async def exercise(browser, root, responses, model):
    context = await browser.new_context(viewport={'width': 390, 'height': 760}, service_workers='block')
    data = seed()
    data.pop(KEY)
    data[SETTINGS]['modelId'] = data[PROVIDER]['modelId'] = model
    data[PROVIDER]['apiFormat'] = 'responses' if responses else 'chat_completions'
    await context.add_init_script('if(!localStorage.getItem(' + json.dumps(SETTINGS) +
                                  '))for(const [k,v] of Object.entries(' + json.dumps(data) +
                                  '))localStorage.setItem(k,JSON.stringify(v))')
    posts, errors = [], []
    path = '/v1/responses' if responses else '/v1/chat/completions'
    headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST,OPTIONS',
               'Access-Control-Allow-Headers': '*'}
    fixtures = [
        (200, stream(responses, 'Nhịp swing có độ nảy.'), 'Nhịp swing có độ nảy.'),
        (200, stream(responses, '{"reply":"Thêm một nhịp","searched":false,"toolCallCount":0}'), 'Thêm một nhịp'),
        (200, stream(not responses, 'Wrong response format'), 'Phản hồi không khớp định dạng API'),
        (503, SECRET, 'HTTP 503'),
        (400, SECRET, 'HTTP 400'),
    ]

    async def route(request):
        u = urlsplit(request.request.url)
        if u.hostname == 'holysic.test':
            f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await request.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname == 'dj.invalid' and u.path == path:
            if request.request.method == 'OPTIONS':
                return await request.fulfill(status=204, headers=headers)
            index = len(posts)
            posts.append(request.request.post_data_json)
            if index < len(fixtures):
                status, payload, _ = fixtures[index]
                if index == 0:
                    await asyncio.sleep(1.25)
                return await request.fulfill(status=status, headers=headers, body=payload,
                                             content_type='text/event-stream' if status == 200 else 'text/plain')
        return await request.abort()

    await context.route('**/*', route)
    page = await context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(9000)
    try:
        await page.goto('https://holysic.test/')
        await page.get_by_text('Bỏ qua', exact=True).click()
        enter = page.get_by_label('Nói với AI DJ', exact=True)
        await enter.click()
        for index, (_, _, expected) in enumerate(fixtures):
            await page.get_by_label('Tin nhắn cho DJ', exact=True).fill('Giải thích swing ' + str(index))
            await page.get_by_label('Gửi', exact=True).click()
            await page.get_by_text(expected, exact=False).wait_for()
            assert len(posts) == index + 1 and posts[-1]['model'] == model and posts[-1]['stream'] is True
            if index < 2:
                assert not await page.get_by_text('Chưa xác nhận', exact=True).count()
            if index == 1:
                # The next POST must use the approved prior reply exactly once, not the raw wire format.
                messages = posts[-1]['input' if responses else 'messages']
                assert json.dumps(messages, ensure_ascii=False).count(fixtures[0][2]) == 1
            if index in (2, 3):
                assert not await page.get_by_test_id('dj-retry-failed').count()
            assert SECRET not in await page.locator('body').inner_text()
        stored = await page.evaluate('k=>localStorage.getItem(k)', KEY)
        assert SECRET not in stored and 'Wrong response format' not in stored
        await page.reload()
        await enter.click()
        for _, _, text in fixtures[:2]:
            await page.get_by_text(text, exact=True).wait_for()
        assert len(posts) == len(fixtures) and not errors, errors
        print('PASS', data[PROVIDER]['apiFormat'], model, 'terminal text, JSON, history, API mismatch, 503/400, reload')
    finally:
        await context.close()


async def main(args):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium)
        try:
            for responses, model in [(False, 'test'), (True, 'test'), (False, 'studio/piano-2.1:live')]:
                await exercise(browser, args.export.resolve(), responses, model)
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))
