"""Offline Expo web interaction test; needs Python Playwright + Chromium, no live endpoint or credentials.

Build the Expo web export first. Run:
  python scripts/tests/ai-dj-mixed-preview-web-smoke.py /path/to/web-export
For an existing Chromium installation pass --chromium /path/to/chromium (otherwise the
Playwright-managed browser is used). The test intercepts every browser request, including
music-catalogue lookups, and never sends traffic to the addresses in its fixtures.
"""

import argparse
import asyncio
import json
import mimetypes
import re
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright


PRIVATE_ID = 'file:///test-device/private-dj-track'
PRIVATE_TITLE = 'Late Rehearsal'
PUBLIC_TITLE = 'Night Jazz Study'
PROMPT = 'Tạo playlist 2 bài gồm một bài đã thích và một bài mới. Tìm ambient study trước, nếu không có thì thử night jazz.'
APP = 'holysic.test'
PROVIDER = 'dj.invalid'
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'}


def tool(call_id, name, args):
    return {'choices': [{'finish_reason': 'tool_calls', 'message': {'tool_calls': [{
        'id': f'c{call_id}', 'type': 'function',
        'function': {'name': name, 'arguments': json.dumps(args)},
    }]}}]}


def provider_reply(n, body, handles):
    def result():
        return json.loads([m for m in body['messages'] if m['role'] == 'tool'][-1]['content'])['result']

    wire = json.dumps(body, ensure_ascii=False)
    assert PRIVATE_ID not in wire and 'private-art.invalid' not in wire
    if n == 1:
        assert PRIVATE_TITLE not in wire
        assert 'dj-find-saved-tracks' in [t['function']['name'] for t in body['tools']]
        return tool(n, 'dj-search-catalogue', {'queries': ['ambient study']})
    if n == 2:
        assert result()['tracks'] == [], result()
        # The model tries to stop after its first empty lookup. No second user message is sent.
        return {'choices': [{'finish_reason': 'stop', 'message': {'content': json.dumps({
            'reply': 'No tracks. Stopping early.', 'searched': True, 'toolCallCount': 1,
        })}}]}
    if n == 3:
        return tool(n, 'dj-find-saved-tracks', {'collection': 'liked', 'playlistName': '', 'query': ''})
    if n == 4:
        rows = result()['tracks']
        assert [r['title'] for r in rows] == [PRIVATE_TITLE], rows
        handles['private'] = rows[0]['id']
        return tool(n, 'dj-search-catalogue', {'queries': ['night jazz']})
    if n == 5:
        rows = result()['tracks']
        assert [r['title'] for r in rows] == [PUBLIC_TITLE], rows
        handles['public'] = rows[0]['id']
        return tool(n, 'dj-propose-queue', {'trackIds': [handles['private'], handles['public']], 'note': 'Fixture mix'})
    assert n == 6, 'unexpected provider round'
    assert result()['accepted'] is True
    return {'choices': [{'finish_reason': 'stop', 'message': {'content': json.dumps({
        'reply': 'Bản xem trước đã sẵn sàng.', 'searched': True, 'toolCallCount': 4,
    }, ensure_ascii=False)}}]}


async def main(root, binary, timed=False, playback_mode=None):
    root = root.resolve()
    assert (root / 'index.html').is_file(), 'Pass a built Expo web export directory'
    async with async_playwright() as p:
        options = {'headless': True, 'args': ['--disable-dev-shm-usage']}
        if binary:
            options['executable_path'] = binary
        browser = await p.chromium.launch(**options)
        ctx = await browser.new_context(viewport={'width': 420, 'height': 900}, service_workers='block')
        calls, catalogue_terms, route_errors, handles = [], [], [], {}

        async def route(request):
            u = urlsplit(request.request.url)
            try:
                if u.hostname not in (APP, PROVIDER):
                    outgoing = unquote(request.request.url) + (request.request.post_data or '')
                    assert PRIVATE_TITLE.casefold() not in outgoing.casefold() and PRIVATE_ID not in outgoing, 'private row escaped to a third party'
                if u.hostname in (PROVIDER, 'itunes.apple.com') and request.request.method == 'OPTIONS':
                    await request.fulfill(status=204, headers=CORS)
                elif u.hostname == PROVIDER and u.path == '/v1/chat/completions':
                    body = request.request.post_data_json
                    calls.append(body)
                    await request.fulfill(headers=CORS, json=provider_reply(len(calls), body, handles))
                elif u.hostname == 'itunes.apple.com' and u.path == '/search':
                    term = parse_qs(u.query).get('term', [''])[0]
                    assert PRIVATE_TITLE.lower() not in term.lower()
                    if term in ('ambient study', 'night jazz'):
                        catalogue_terms.append(term)
                    await request.fulfill(headers=CORS, json={'resultCount': 1, 'results': [{
                        'trackId': 17001, 'trackName': PUBLIC_TITLE, 'artistName': 'Public Test Artist',
                        'trackTimeMillis': 900000 if timed else 208000, 'previewUrl': 'https://media.invalid/preview.m4a',
                    }]} if term == 'night jazz' else {'resultCount': 0, 'results': []})
                elif u.hostname == APP:
                    asset = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if asset.is_relative_to(root) and asset.is_file():
                        await request.fulfill(path=asset, content_type=mimetypes.guess_type(asset)[0] or 'application/octet-stream')
                    else:
                        await request.fulfill(status=404, body='')
                else:
                    await request.abort()
            except Exception as error:
                route_errors.append(str(error) or repr(error))
                await request.fulfill(status=500, headers=CORS, body='Offline fixture assertion failed')

        await ctx.route('**/*', route)
        local_track = {'id': PRIVATE_ID, 'title': PRIVATE_TITLE, 'artist': 'Local Test Artist', 'artists': ['Local Test Artist'],
                       'source': 'local', 'artworkUrl': 'https://private-art.invalid/cover', 'durationSec': 600 if timed else 180}
        settings = {'version': 1, 'masterEnabled': True, 'providerProfileId': 'custom-openai-compatible', 'modelId': 'test',
                    'enabledFeatureIds': ['ai-dj', 'ai-dj-search', 'ai-dj-agent'], 'remoteDataCategories': [], 'consents': []}
        fixture = {
            '@holysic/ai/custom_provider_v1': {'version': 1, 'label': 'Test', 'allowInsecureHttp': False,
                'baseUrl': 'https://dj.invalid/v1', 'modelId': 'test', 'modelMode': 'manual', 'apiFormat': 'chat_completions',
                'models': [], 'customHeaderNames': []},
            '@holysic/ai/settings_v1': settings, '@holysic/liked_tracks_v1': [local_track], '@holysic/playlists_v1': [],
        }
        if playback_mode:
            fixture['@holysic/playback_session_v1']={'queue':[dict(local_track,id='already-queued',title='Prior queue fixture')],'index':0,
                'positionSec':0,'shuffle':playback_mode=='shuffle','repeat':'ONE' if playback_mode=='repeat-one' else 'OFF','savedAt':1700000000000}
        await ctx.add_init_script("if (!sessionStorage.getItem('fixture-installed')) {" +
            "for(const [key,value] of Object.entries(" + json.dumps(fixture) + ")) localStorage.setItem(key,JSON.stringify(value));" +
            "sessionStorage.setItem('fixture-installed','1');}")
        page = await ctx.new_page()
        page.set_default_timeout(15000)

        async def playlists():
            return await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1') || '[]')")

        try:
            await page.goto('https://holysic.test/')
            await page.get_by_text('Bỏ qua', exact=True).click()
            await page.get_by_label('Nói với AI DJ', exact=True).click()
            await page.get_by_text('Cài đặt AI & Quyền riêng tư', exact=True).click()
            await page.get_by_text('Xem và xác nhận', exact=True).click()
            # The optional library checkbox must start off; granting base chat cannot silently enable it.
            choice = page.get_by_role('checkbox', name=re.compile(r'Tra bài đã thích hoặc playlist được nêu tên', re.I))
            assert await choice.count() == 1
            assert await choice.get_attribute('aria-checked') != 'true'
            await choice.click()
            await page.get_by_text('Cho phép và lưu', exact=True).click()
            await page.get_by_text('Cho phép và lưu', exact=True).wait_for(state='hidden')
            await page.wait_for_function("""() => {
              const saved = JSON.parse(localStorage.getItem('@holysic/ai/settings_v1') || '{}');
              return saved.remoteDataCategories?.includes('library') && saved.consents?.some(
                r => r.featureId === 'ai-dj-agent' && r.providerId === 'custom-openai-compatible' && r.categories.includes('library'));
            }""")
            saved = await page.evaluate("JSON.parse(localStorage.getItem('@holysic/ai/settings_v1'))")
            assert 'library' in saved['remoteDataCategories'] and 'playback_context' not in saved['remoteDataCategories']
            await page.get_by_role('tab', name='Trang chủ', exact=True).click()
            await page.get_by_label('Nói với AI DJ', exact=True).click()
            before = await playlists()
            await page.get_by_label('Tin nhắn cho DJ', exact=True).fill(PROMPT)
            await page.get_by_label('Gửi', exact=True).click()
            await page.get_by_text(re.compile(r'Đã chuẩn bị 2/2 bài')).wait_for()
            assert len(calls) == 6 and catalogue_terms == ['ambient study', 'night jazz'] and not route_errors, (catalogue_terms, route_errors)
            assert await page.get_by_text('No tracks. Stopping early.', exact=True).count() == 0, 'premature model answer reached the transcript'
            assert await playlists() == before, 'AI changed the library before approval'
            await page.get_by_test_id('dj-mix-options').click()
            if timed:
                await page.get_by_label('Chỉnh thời lượng và bài kết',exact=True).click()
                assert await page.get_by_label('Số phút tối thiểu').input_value()=='23'
                assert await page.get_by_label('Số phút tối đa').input_value()=='27'
                await page.get_by_label('Bài kết 1: '+PRIVATE_TITLE+' · Local Test Artist',exact=True).click()
                await page.get_by_label('Lập bản xem trước theo thời lượng',exact=True).click()
                await page.get_by_text(re.compile('Mục tiêu 23:00–27:00.*25:00 đã biết.*trong khoảng')).wait_for()
                assert await page.get_by_test_id('dj-mix-queue').count()==0
                assert await playlists()==before and len(calls)==6, 'planning made an external or library change'
                if playback_mode:
                    await page.get_by_text('Phát',exact=True).click()
                    mode_label='phát ngẫu nhiên' if playback_mode=='shuffle' else 'lặp một bài'
                    await page.get_by_text(f'Hãy tắt {mode_label} để phát đúng thứ tự và đến bài kết. Bạn vẫn có thể lưu playlist.',exact=True).wait_for()
                    prior=await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))")
                    assert [t['id'] for t in prior['queue']]==['already-queued']
                    assert prior['shuffle']==(playback_mode=='shuffle') and prior['repeat']==('ONE' if playback_mode=='repeat-one' else 'OFF')
                    assert await playlists()==before
            expected_order=['itunes-17001',PRIVATE_ID] if timed else [PRIVATE_ID,'itunes-17001']
            # Refuse only music playlist writes: no success receipt, no permanent gate,
            # and the same physical card can retry successfully after space becomes available.
            await page.evaluate("""() => { const set=Storage.prototype.setItem;
              Storage.prototype.setItem=function(k,v){if(k==='@holysic/playlists_v1' && window.failPlaylist)
                throw new DOMException('Full','QuotaExceededError'); return set.call(this,k,v)}; window.failPlaylist=true; }""")
            await page.get_by_text('Lưu playlist', exact=True).click()
            await page.get_by_text('Không lưu được playlist trên thiết bị.', exact=False).wait_for()
            assert await playlists() == before
            assert await page.get_by_text('Đã tạo playlist gồm 2 bài.', exact=True).count() == 0
            await page.evaluate('window.failPlaylist=false')
            await page.get_by_text('Lưu playlist', exact=True).click()
            await page.get_by_text('Đã tạo playlist gồm 2 bài.', exact=True).wait_for()
            await page.wait_for_function("""ids => JSON.parse(localStorage.getItem('@holysic/playlists_v1') || '[]')
                .some(p=>JSON.stringify(p.trackIds)===JSON.stringify(ids))""", arg=expected_order)
            await page.reload()
            matched = [x for x in await playlists() if x.get('trackIds') == expected_order]
            assert len(matched) == 1 and len(calls) == 6, 'Expected exactly one persisted playlist, without another provider call'
            if timed: print('PASS: 25:00 target preview, verified private closer last; neither provider calls nor writes before Save; persisted order after reload.')
            print('PASS: one browser message → empty lookup → premature finish intercepted → liked + distinct fallback lookup → mixed preview → explicit Save → persisted after reload.')
        except BaseException:
            if route_errors:
                print('Offline fixture failures:', route_errors)
            raise
        finally:
            await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('web_export', type=Path)
    parser.add_argument('--chromium', help='Optional local Chromium executable')
    parser.add_argument('--timed',action='store_true',help='Also pin a verified closer in a 25-minute timed mix.')
    parser.add_argument('--playback-mode',choices=['shuffle','repeat-one'],help='Exercise timed Play refusal without changing a restored playback mode.')
    args = parser.parse_args()
    asyncio.run(main(args.web_export, args.chromium,args.timed or bool(args.playback_mode),args.playback_mode))
