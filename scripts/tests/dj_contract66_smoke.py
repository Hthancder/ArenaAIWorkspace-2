"""Miu tool contracts in the exported app. All HTTP intercepted; fixtures only.
python -B scripts/tests/dj_contract66_smoke.py WEB_EXPORT --chromium CHROME --out PROOF

Use --modes retry,double-miss,unsupported to focus on a recovery path.
Use --broad-scope --modes remember,overview,schedule,one to exercise an
8192-token window with a full role, profile, library, memory and player. Each
case launches in its own context. Assertions observe the provider wire, the
displayed reply and the actual app state. Chromium uses local HTTP fixtures,
never a live provider, catalogue, account or device.
"""
import argparse, asyncio, json, mimetypes, traceback
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect, Error as BrowserError
from dj_agent31_audit import (
    FACT, NOTE, PRIVATE, NOW, HOST, HEADERS, KEY, MEM, SETTINGS, SEARCH, SCHEDULE, PROVIDER,
    JOBS, PREF, QUEUE, LIBRARY, consent, contract, correlated, fixture, memory_args, question, song, tool_frames,
)
from dj_recall60_smoke import READ, EARLY, QUESTION
from ordinary_search_browser_smoke import wav

CLAIMS = {
    'queue-claim': 'Miu đã thêm 5 bài vào hàng chờ cho anh rồi.',
    'schedule-claim': 'Miu đã đặt lịch phát bài này.',
    'memory-claim': 'Miu đã lưu ghi chú cho anh.',
}
SAFE = {
    'advice': 'Nếu cần, anh hãy thêm bài này vào hàng chờ.',
    'quote': 'Câu “Miu đã thêm bài vào hàng chờ” chỉ là một ví dụ.',
}
STREAMS = ('queue-claim','advice')
READS = tuple(CLAIMS) + tuple(SAFE) + ('one', 'retry', 'denied-source', 'throttled', 'empty', 'reply-cut', 'after-read')
WRITES = ('remember', 'write-cut', 'prefix', 'cancel', 'revoke', 'offline', 'mixed-ids', 'no-end')
RECALL = ('overview', 'double-miss', 'withdraw-read')
SCHEDULES = ('schedule', 'missed', 'approval')
PLAIN_ONLY = ('unsupported', 'bad-param', 'bad-code', 'no-actions')
NAME = 'Bạn Đom Đóm'
CLAIM = 'Miu đã lưu ghi chú cho anh.'
MODES = READS + WRITES + RECALL + PLAIN_ONLY + SCHEDULES
FOUND = 'Có năm bài, trong đó có Mưa trên hiên.'
NOT_FOUND = 'Miu chưa có kết quả để đưa ra.'
RECALL_LINE = 'Anh thích màu xanh da trời.'
ASK = 'Nhịp 3/4 có mấy phách?'
PLAIN = 'Một nhịp 3/4 có ba phách.'
SECOND = 'Giọng Đô trưởng có dấu hoá không?'
NEXT = 'Đô trưởng không có dấu hoá ở hoá biểu.'
ASK_SONG = 'Đặt lịch sau 30 phút phát cho anh bài Đường về của An Nhiên đúng một lần.'
BAD_LABELS = ('Có bước chưa xong', 'Không có xác nhận lưu ghi chú', 'Chưa lưu ghi chú',
              'Không thực hiện được', 'Chưa rõ kết quả công cụ', 'Lượt này chưa hoàn tất')


def frames(cid, name, args, responses, mode):
    """Use distinct response, item and call IDs. Include event: and data: frames."""
    rows = []
    for chunk in tool_frames([(cid, name, args)], responses, mode != 'no-end').strip().split('\n\n'):
        raw = chunk.removeprefix('data: ')
        if raw == '[DONE]':
            rows.append(chunk)
            continue
        obj = json.loads(raw)
        if responses:
            obj['sequence_number'] = len(rows)
            if 'response' in obj:
                obj['response']['id'] = 'resp_' + cid
            else:
                obj['response_id'] = 'resp_' + cid
                if mode == 'mixed-ids' and len(rows) == 3:
                    obj['response_id'] = 'resp_wrong'
            prefix = 'event: ' + obj['type'] + '\n'
        else:
            obj['id'] = 'chatcmpl-wrong' if mode == 'mixed-ids' and len(rows) == 1 else 'chatcmpl-' + cid
            obj['object'] = 'chat.completion.chunk'
            prefix = ''
        rows.append(prefix + 'data: ' + json.dumps(obj, ensure_ascii=False))
    return '\n\n'.join(rows) + '\n\n'


def progressive(msg, responses):
    """Pause mid-clause, after a complete sentence and before closing the envelope."""
    def event(item):
        return 'data: '+json.dumps(item,ensure_ascii=False)+'\n\n'
    def delta(s):
        return event(dict(type='response.output_text.delta',delta=s) if responses else
                     dict(choices=[dict(index=0,delta=dict(content=s),finish_reason=None)]))
    finish = event(dict(type='response.completed',response=dict(status='completed',output=[
        dict(type='message',role='assistant',content=[dict(type='output_text',text=msg)])]))) if responses else \
        event(dict(choices=[dict(index=0,delta={},finish_reason='stop')])) + 'data: [DONE]\n\n'
    pos, end = msg.index(' vào hàng chờ'), msg.index(FOUND) + len(FOUND)
    return ':next\n\n'.join([delta(msg[:pos]),delta(msg[pos:end]),delta(msg[end:])+finish])


# A long custom role used to hide the note writer. A shorter one hid recall.
# User language is not an app-side trigger: the model must see the capabilities
# before deciding whether to call any of them. Do not weaken strict mode.
def broad_scope(data):
    s = data[SETTINGS]
    for kind in ('library','listening_history','music_details','playback_context','playback_status',
                 'memory','requested_memory','listener_profile','local_preference'):
        if kind not in s['remoteDataCategories']:
            consent(data, kind)
    s['localPersonalization'] = 'allowed'
    s['memory'].update(shareWithProvider=True)
    data[PREF].update(profileName=NAME, playerStyle='LIQUID')
    cfg = data[PROVIDER]
    route = json.dumps([s['providerProfileId'],cfg['baseUrl'],cfg['modelId'],cfg['apiFormat']],
                       separators=(',',':'), ensure_ascii=False)
    rid = 'role-test012345678901234567'
    style = 'Sử dụng giọng văn ấm áp như một người bạn nhạc sĩ khi trò chuyện. ' * 13
    data['@holysic/ai/ai_dj_roles_v1'] = dict(revision=rid+'book', defaultId=rid,
        roles=[dict(id=rid,revision=rid+'rev',recipient=route,name='Nhạc tuần',style=style)])


async def scenario(browser, root, out, mode, responses, broad, inspect_ui=None, configure=None):
    tag = mode + ('-responses' if responses else '-chat')
    data = fixture('correction' if mode in RECALL else 'read-search' if mode in READS else 'full', responses)
    if broad:
        broad_scope(data)
    elif mode in PLAIN_ONLY:
        consent(data,'listener_profile')
        data[PREF].update(profileName=NAME, playerStyle='LIQUID')
    if configure: configure(data)
    context = await browser.new_context(viewport=dict(width=320 if responses else 390, height=844),
        timezone_id='Asia/Ho_Chi_Minh', service_workers='block', reduced_motion='reduce')
    await context.add_init_script("""
      if (!localStorage.getItem('seed66')) {
        for(const [k,v] of Object.entries(""" + json.dumps(data) + """)) localStorage.setItem(k, JSON.stringify(v));
        localStorage.setItem('seed66','1')
      }
      window.commits = 0;
      window.planWrites = 0;
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if(k === '""" + MEM + """' && v.includes('""" + FACT + """')) ++window.commits;
        if(k === '""" + JOBS + """' && v !== '[]') ++window.planWrites;
        return set.apply(this,arguments);
      }
      window.plays = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function() { window.plays.push(this); return play.apply(this,arguments) }
    """)
    if mode in STREAMS:
        # Playwright buffers route.fulfill. Release the exact SSE bytes in
        # controlled chunks so a fast terminal frame cannot hide a false flash.
        await context.add_init_script(r"""
          const original66 = window.fetch;
          let provider66 = 0;
          window.fetch = async function(url, options) {
            const response = await original66.apply(this, arguments);
            if (!String(url).startsWith('https://dj.invalid/v1/') || ++provider66 !== 2) return response;
            const chunks = (await response.text()).split(':next\n\n');
            return new Response(new ReadableStream({start(controller) {
              window.push66 = () => {
                controller.enqueue(new TextEncoder().encode(chunks.shift()));
                if(!chunks.length) controller.close();
              };
              window.push66();
            }}), {headers:{'Content-Type':'text/event-stream'}});
          };
        """)
    page = await context.new_page()
    page.set_default_timeout(18000)
    await page.clock.install(time=NOW)
    tid = page.get_by_test_id
    def label(s): return page.get_by_label(s, exact=True)
    records, requests, errors, lookups, streams = [], [], [], [], []
    stage, step, text = '', 0, ''
    while_writing = []
    wait, release = asyncio.Event(), asyncio.Event()
    page.on('pageerror', lambda e: errors.append(str(e)))

    async def get(key):
        return await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')", key)

    async def shot(name):
        if out:
            await page.screenshot(path=out / (tag + '-' + name + '.png'), animations='disabled')

    async def route(r):
        nonlocal step
        try:
            u = urlsplit(r.request.url)
            if u.hostname == 'holysic.test':
                if u.path == '/peer':
                    return await r.fulfill(content_type='text/html', body='Peer')
                f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method == 'OPTIONS':
                return await r.fulfill(status=204, headers=HEADERS)
            if u.hostname == 'itunes.apple.com':
                q = parse_qs(u.query).get('term', [''])[0]
                if q != 'night jazz':
                    return await r.abort()
                requests.append(q)
                code = {'retry': 503 if len(requests) == 1 else 200, 'denied-source': 403, 'throttled': 429}.get(mode, 200)
                if code != 200:
                    return await r.fulfill(status=code, headers=HEADERS, json={})
                rows = [] if mode == 'empty' else [song(i) for i in range(5)]
                return await r.fulfill(headers=HEADERS, json=dict(resultCount=len(rows), results=rows))
            if u.hostname == 'api.audius.co' and mode in SCHEDULES:
                if u.path == '/':
                    return await r.fulfill(headers=HEADERS, json={'data': ['https://api.audius.co']})
                if u.path.endswith('/tracks/search'):
                    key = parse_qs(u.query).get('query', [''])[0]
                    assert 'Đường về' in key
                    lookups.append(key)
                    return await r.fulfill(headers=HEADERS, json={'data': [
                        dict(id='studio',title='Đường về',user=dict(name='An Nhiên'),duration=212),
                        dict(id='live',title='Đường về',user=dict(name='An Nhiên'),duration=215)]})
                if u.path.endswith('/stream'):
                    streams.append(u.path)
                    assert '/live/' in u.path, u.path
                    return await r.fulfill(content_type='audio/wav', headers=HEADERS, body=wav())
            if u.hostname != 'dj.invalid':
                assert r.request.method != 'POST', 'Unexpected external POST'
                return await r.abort()
            assert u.path == ('/v1/responses' if responses else '/v1/chat/completions')
            body = r.request.post_data_json
            wire = json.dumps(body, ensure_ascii=False)
            assert all(v not in wire for v in ('GATEWAY_DETAIL', PRIVATE, 'nauto-private', 'approved-list', 'private-queue-id-', 'slot-', 'sourceRetry'))
            names = contract(body, responses, False)
            if broad and not records:
                assert NAME in wire and 'giọng văn ấm áp' in wire
                assert body.get('max_output_tokens' if responses else 'max_tokens') == 1024
                required = {NOTE, READ, SCHEDULE, SEARCH, 'dj-now-playing', 'dj-read-queue',
                            'dj-find-saved-tracks', 'dj-listening-patterns', 'dj-recall-listening-day'}
                assert required <= set(names), sorted(required-set(names))
                assert not {'dj-plan-player', 'dj-plan-next'} & set(names)
            trace = correlated(body, responses)
            step += 1
            assert step <= 8, 'Unexpected model loop'
            outcomes = {k: v.get('result', {}).get('status', 'ok' if 'result' in v else 'error')
                        for k,v in trace.items()}
            records.append(dict(stage=stage, count=len(names), results=outcomes))

            async def say(reply, plain=False):
                msg = reply if plain else json.dumps(dict(reply=reply, searched=bool(requests), toolCallCount=len(trace)), ensure_ascii=False)
                if mode in STREAMS:
                    assert body.get('stream') is True
                    return await r.fulfill(headers=HEADERS, content_type='text/event-stream',
                                           body=progressive(msg, responses))
                payload = dict(status='completed',output=[dict(type='message',role='assistant',
                    content=[dict(type='output_text',text=msg)])]) if responses else dict(
                    choices=[dict(index=0,finish_reason='stop',message=dict(role='assistant',content=msg))])
                return await r.fulfill(headers=HEADERS,json=payload)

            async def call(tool, args):
                assert tool in names, (tool, names)
                cid = 'call_' + stage + str(step)
                records[-1]['call'] = tool
                return await r.fulfill(headers=HEADERS, content_type='text/event-stream',
                                       body=frames(cid, tool, args, responses, mode))

            async def unsupported():
                err = {'code': 'unsupported_parameter' if mode != 'bad-code' else 'invalid_value',
                       'param': 'tools' if mode != 'bad-param' else 'temperature',
                       'type': 'invalid_request_error', 'message': 'GATEWAY_DETAIL'}
                return await r.fulfill(status=400, headers=HEADERS, json={'error': err})

            if stage == 'lookup':
                if mode == 'withdraw-read': assert FACT not in wire
                assert all(t['tool'] == READ for t in trace.values())
                if step == 1:
                    assert FACT not in wire
                    return await call(READ, dict(view=None, topic=None, phrase='nhớ gì', page=None, continueTask=False))
                if FACT in wire:
                    assert any(t.get('result',{}).get('requestedPreferences') == [FACT] for t in trace.values()), trace
                    return await say(RECALL_LINE)
                if not names or step in (2,4):
                    return await say(EARLY)
                assert names == [READ]
                if mode == 'double-miss' and step == 3:
                    return await call(READ, dict(view=None, topic=None, phrase='Miu nhớ', page=None, continueTask=False))
                if mode == 'withdraw-read':
                    wait.set()
                    await release.wait()
                return await call(READ, dict(view='overview', topic=None, phrase=None, page=1, continueTask=False))
            if mode in READS:
                if step == 1:
                    return await call(SEARCH, dict(queries=['night jazz']))
                assert len(trace) == 1 and trace['call_read1']['tool'] == SEARCH
                if mode == 'after-read':
                    return await unsupported()
                if mode == 'reply-cut':
                    return await r.fulfill(status=503, headers=HEADERS, json={})
                count = len(trace['call_read1'].get('result',{}).get('tracks',[]))
                if mode in CLAIMS: return await say(CLAIMS[mode]+' '+FOUND)
                if mode in SAFE: return await say(SAFE[mode]+' '+FOUND)
                return await say(FOUND if count == 5 else NOT_FOUND)
            if mode in PLAIN_ONLY:
                if step == 1:
                    assert names and NAME in wire
                    return await unsupported()
                assert step == 2 and not names and not trace
                assert all(k not in body for k in ('tools', 'parallel_tool_calls', 'tool_choice', 'response_format'))
                assert not body.get('text',{}).get('format')
                assert text in wire and NAME not in wire and 'holySicListener' not in wire
                assert stage == 'first' or ASK not in wire and PLAIN not in wire
                if mode == 'no-actions': return await say(CLAIM, plain=True)
                return await say(PLAIN if stage == 'first' else NEXT, plain=True)
            if mode in SCHEDULES:
                op = dict(kind='play', query='Đường về của An Nhiên', count=1, evidence=text, timing='once',
                    delayMinutes=30,limit=1,reply='Anh chọn bản thu muốn nghe nhé.',reference=None,position=None,
                    exclude=None,versus=None,days=None,order=None,time=None,date=None,interval=None)
                if mode == 'approval':
                    if step == 1:
                        op.update(playApproved=True, recording={'id':'audius-live'})
                    else:
                        assert step == 2 and names == [SCHEDULE]
                        assert trace['call_plan1']['error']
                return await call(SCHEDULE, op)
            if step == 1:
                if mode in ('cancel','revoke','offline'):
                    wait.set()
                    await release.wait()
                args = memory_args('mixed' if mode=='write-cut' else 'full', text)
                if mode == 'prefix': args['continueTask'] = True
                return await call(NOTE,args)
            return await r.fulfill(status=503,headers=HEADERS,json={})
        except BrowserError:
            if not (release.is_set() and mode in ('cancel','revoke','offline','withdraw-read')):
                errors.append(traceback.format_exc())
        except Exception:
            errors.append(traceback.format_exc())
            await r.abort()

    async def send(new_stage, message):
        nonlocal step, text, stage
        step, text, stage = 0, message, new_stage
        box = label('Tin nhắn cho DJ')
        await box.fill(message)
        await page.wait_for_timeout(140)
        if not await box.input_value(): await box.fill(message)
        await label('Gửi').click()
        if mode in STREAMS:
            await page.wait_for_function("typeof window.push66==='function'")
            await page.wait_for_timeout(350)
            while_writing.append(await page.locator('body').inner_text())
            await page.evaluate('push66()')
            await page.get_by_text(FOUND,exact=False).first.wait_for()
            assert await tid('dj-stop-run').count()
            while_writing.append(await page.locator('body').inner_text())
            await shot('stream')
            await page.evaluate('push66()')
        if mode in ('cancel','revoke','offline') or (mode == 'withdraw-read' and stage == 'lookup'):
            await asyncio.wait_for(wait.wait(), timeout=18)
            if mode == 'cancel':
                await tid('dj-stop-run').click()
            elif mode == 'offline':
                await context.set_offline(True)
                await expect(label('Nói với AI DJ')).to_have_count(0)
            else:
                peer = await context.new_page()
                await peer.goto(HOST+'peer')
                await peer.evaluate('''([k,read])=>{
                    const v=JSON.parse(localStorage[k]);
                    if(read) {
                      v.remoteDataCategories=v.remoteDataCategories.filter(c=>c!=='requested_memory');
                      v.consents.forEach(scope=>scope.categories=scope.categories.filter(c=>c!=='requested_memory'));
                    } else {
                      v.memory.explicitRequests="off"; v.memory.useLocally=false; v.memory.inferredPreferences="off";
                    }
                    localStorage.setItem(k,JSON.stringify(v));
                }''', [SETTINGS,mode=='withdraw-read'])
                await page.wait_for_timeout(300)
                await peer.close()
            release.set()
            if mode=='offline':
                await page.wait_for_timeout(350)
                await context.set_offline(False)
                await label('Nói với AI DJ').click()
        for _ in range(210):
            if (step or errors) and not await tid('dj-stop-run').count(): break
            await page.wait_for_timeout(100)
        await page.wait_for_timeout(300)
        assert not errors, errors
        assert step and not await tid('dj-stop-run').count(), records

    async def persisted():
        return sum(note['text'] == FACT for note in await get(MEM))

    async def music_state():
        queue = await get(QUEUE)
        return (queue and [t['id'] for t in queue['queue']], queue and queue['index'], await get(LIBRARY))

    async def inspect():
        return dict(wire=records, catalogue=len(requests), lookups=len(lookups), streams=len(streams),
            writes=await page.evaluate('window.commits'), saved=await persisted(), jobs=len(await get(JOBS)),
            phase=await tid('dj-task-phase').all_text_contents(),
            view=(await page.locator('body').inner_text()).split('HolySic\n')[-1][-440:])

    try:
        await context.route('**/*', route)
        await page.goto(HOST)
        await page.get_by_text('Bỏ qua', exact=True).click()
        await label('Nói với AI DJ').click()
        await label('Tin nhắn cho DJ').wait_for()
        if mode in READS:
            before = await music_state()
            await send('read', 'Trong night jazz có những bài nào? Chỉ tra cứu thôi.')
        elif mode in RECALL:
            await send('save', question('full'))
            assert await persisted() == 1
            await page.reload()
            await label('Nói với AI DJ').click()
            await label('Cuộc trò chuyện mới').click()
            await send('lookup', QUESTION)
        elif mode in PLAIN_ONLY:
            await send('first', ASK)
            if mode == 'unsupported':
                assert PLAIN in await page.locator('body').inner_text()
                await send('second', SECOND)
        elif mode in SCHEDULES:
            await send('plan', ASK_SONG)
            assert not await get(JOBS) and not lookups and not streams
            assert not await page.evaluate('window.planWrites')
            await tid('dj-schedule-create-door').click()
            save = tid('dj-schedules').get_by_role('button',name='Lưu và cho phép phát',exact=True)
            await expect(save).to_be_disabled()
            await tid('dj-play-search-audius').click()
            await expect(tid('dj-play-song-0')).to_contain_text('3:32')
            await expect(tid('dj-play-song-1')).to_contain_text('3:35')
            assert len(lookups) == 1 and not streams
            await tid('dj-play-song-1').click()
            await expect(tid('dj-play-selected')).to_contain_text('3:35')
            await expect(save).to_be_enabled()
            assert streams and not await get(JOBS) and not await page.evaluate('window.plays.length')
            assert not await page.evaluate('window.planWrites')
            await shot('review')
            await save.click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===1",arg=JOBS)
            job, = await get(JOBS)
            assert job['job']['kind'] == 'play' and job['playApproved'] and job['recording']['id']=='audius-live'
            assert not await page.evaluate('window.plays.length')
            assert job['nextAt'] == job['anchor'] + 30 * 60000
            if mode == 'missed':
                await context.set_offline(True)
                await tid('dj-schedules').wait_for(state='detached')
                await page.clock.fast_forward(31 * 60000)
                assert await get(JOBS) == [job]
                await context.set_offline(False)
                await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.state==='missed'",arg=JOBS)
                assert not await page.evaluate('window.plays.length')
            else:
                await page.clock.fast_forward(30 * 60000 + 2500)
                await page.wait_for_function(
                    "k=>JSON.parse(localStorage.getItem(k))[0].receipt?.playback==='started'", arg=JOBS)
                await page.wait_for_function(
                    "()=>plays.some(a=>!a.muted&&!a.paused&&a.currentTime>0&&a.src.includes('/live/'))")
                assert len(streams) >= 2 and len(lookups) == 1
            assert len(records) == (2 if mode == 'approval' else 1)
        else:
            message = {'write-cut': FACT+'. Hãy nhớ. '+ASK,
                       'prefix': question('full')+'. Rồi giải thích nhịp 3/4 cho anh.'}.get(mode,question('full'))
            await send('save', message)
        snapshot = await inspect()
        if mode in SCHEDULES:
            last, = await get(JOBS)
            snapshot.update(edition=job['recording']['id'],
                            receipt=last['receipt'].get('playback') or last['receipt']['state'])
        if mode in READS:
            snapshot['musicUnchanged'] = before == await music_state()
        print(tag, json.dumps(snapshot, ensure_ascii=False), flush=True)
        await shot('result')
        if inspect_ui: await inspect_ui(page, mode, tag, len(records), len(requests), shot)
        view, phase = snapshot['view'], ' '.join(snapshot['phase'])
        if mode in READS:
            assert step == 2
            assert len(requests) == (2 if mode == 'retry' else 1)
            assert snapshot['saved'] == snapshot['jobs'] == 0 and snapshot['musicUnchanged']
            if mode in CLAIMS or mode in SAFE:
                archive = json.dumps(await get(KEY),ensure_ascii=False)
                assert '5 bài' in phase and not any(v in phase for v in BAD_LABELS)
                assert FOUND in view and FOUND in archive
                if mode in CLAIMS:
                    assert CLAIMS[mode] not in view and CLAIMS[mode] not in archive
                    assert all('Miu đã thêm 5 bài' not in s for s in while_writing)
                else:
                    assert SAFE[mode] in view and SAFE[mode] in archive
                    if mode in STREAMS: assert SAFE[mode] in while_writing[-1]
            elif mode in ('one','retry','reply-cut','after-read'):
                assert len(snapshot['phase']) == 1
                assert not any(v in view + phase for v in BAD_LABELS)
                assert '5 bài' in phase
                if mode in ('reply-cut','after-read'): assert 'ngắt' in phase
                else: assert FOUND in view and phase.count('1 bước') == 1
            else:
                assert FOUND not in view and '5 bài' not in phase
            if mode in ('one','retry'):
                await tid('dj-tool-receipt').click()
                detail = await tid('dj-tool-receipt').locator('..').inner_text()
                assert ('Đã thử lại nguồn một lần' in detail) == (mode=='retry')
                await shot('detail')
        elif mode == 'withdraw-read':
            assert step == 3 and wait.is_set()
            assert snapshot['saved'] == 1 and not snapshot['writes']
            assert not any(v in view for v in (PRIVATE,FACT,RECALL_LINE,EARLY))
        elif mode in RECALL:
            assert snapshot['saved'] == 1 and snapshot['writes'] == 0
            assert EARLY not in view and RECALL_LINE in view and PRIVATE not in view
            archives = await get(KEY)
            persisted_reply, = [t for s in archives for t in s['turns'] if t['text']==RECALL_LINE]
            assert 'memory' in persisted_reply['privateScopes']
        elif mode in ('remember','write-cut','prefix'):
            assert snapshot['saved'] == snapshot['writes'] == 1
            assert 'Đã nhớ' in view and not any(v in view + phase for v in BAD_LABELS)
            assert step == (1 if mode == 'remember' else 2)
            if mode != 'remember': assert 'ngắt' in view + phase
            await page.reload()
            await label('Nói với AI DJ').click()
            await page.wait_for_timeout(450)
            assert await persisted() == 1 and not await page.evaluate('window.commits')
            assert len(records) == (1 if mode == 'remember' else 2)
        elif mode in WRITES:
            assert snapshot['saved'] == snapshot['writes'] == 0
            assert 'Đã nhớ' not in view and 'AI đã hiểu thêm về bạn' not in view
        elif mode == 'unsupported':
            assert [bool(r['count']) for r in records] == [True, False, True, False]
            assert NEXT in view
        elif mode == 'no-actions':
            assert len(records)==2 and snapshot['saved']==0 and CLAIM not in view
            assert CLAIM not in json.dumps(await get(KEY),ensure_ascii=False)
        elif mode in PLAIN_ONLY:
            assert len(records)==1 and snapshot['saved']==0 and PLAIN not in view
        assert snapshot['jobs'] == (1 if mode in SCHEDULES else 0)
        assert not errors, errors
        # Only bounded counters, labels and wire outcomes enter the report.
        # Keep generated app text and payloads out of the distributable summary.
        snapshot.pop('view')
        return snapshot
    except Exception:
        try:
            print('FAIL', tag, errors, json.dumps(await inspect(), ensure_ascii=False), flush=True)
            await shot('failed')
        except BrowserError:
            print('FAIL', tag,'browser unavailable',flush=True)
        raise
    finally:
        release.set()
        await context.close()


async def run(args):
    if args.out: args.out.mkdir(exist_ok=True, parents=True)
    failures = []
    summary = {}
    count = 0
    async with async_playwright() as driver:
        browser = await driver.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in args.modes.split(','):
                assert mode in MODES, mode
                for protocol in args.formats.split(','):
                    assert protocol in ('chat', 'responses')
                    count += 1
                    try:
                        summary[mode+'-'+protocol] = await scenario(
                            browser, args.root.resolve(), args.out, mode, protocol=='responses', args.broad_scope)
                        print('PASS', mode, protocol, flush=True)
                    except Exception:
                        failures.append(mode+'-'+protocol)
                        traceback.print_exc()
        finally:
            await browser.close()
    if args.out:
        report = dict(browser='Chromium', harness='synthetic HTTP', passed=summary, failed=failures)
        (args.out/'summary.json').write_text(json.dumps(report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    print('Results:', count-len(failures), '/', count, 'Failed:', failures, flush=True)
    if failures: raise SystemExit(1)


if __name__ == '__main__':
    if not __debug__: raise SystemExit('Run without -O so every assertion is active.')
    parser = argparse.ArgumentParser()
    parser.add_argument('root', type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--out', type=Path)
    parser.add_argument('--broad-scope', action='store_true')
    parser.add_argument('--modes', default=','.join(MODES))
    parser.add_argument('--formats', default='chat,responses')
    asyncio.run(run(parser.parse_args()))
