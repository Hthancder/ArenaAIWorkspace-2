"""Real production Chat, synthetic primary and intercepted transport only.

python scripts/tests/ai_dj_local_retention_smoke.py web-export --chromium /path/to/chromium [--out evidence]
"""
import argparse
import asyncio
import json
import mimetypes
import tempfile
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

MARKER = 'Hôm ấy mình nghe Phố không mùa ở ga Đà Lạt.'
ANSWER = 'Mình sẽ chọn những bài có tiếng guitar mộc, không thêm trống.'
LEGACY = '@holysic/ai/ai_dj_conversation_v1'
COUNT = 1_024
OLD_INDEX = 172


def archive():
    data = seed()
    main, other = data[KEY]
    main.update(title='Nhạc cho chuyến tàu đêm', localMessageCap=100)
    main['turns'] = [
        dict(role='assistant' if i % 2 else 'user', text='Bản phối số ' + str(i), scopeVersion=1)
        for i in range(COUNT)
    ]
    main['turns'][0]['text'] = 'PRIVATE-OLD-PREFIX'
    main['turns'][4]['text'] = 'Lặng yên. ' * 390
    exchange = [
        MARKER, 'Có phải bản thu mộc chỉ có guitar và giọng hát?',
        'Đúng rồi, tìm thêm vài bản nhẹ nhàng như vậy nhé.',
        'Bạn muốn giữ tiếng guitar xuyên suốt hay đổi sang piano ở đoạn cuối?',
        'Một chút piano cuối bài cũng hay.',
        'Mình sẽ dành phần cuối cho piano và guitar song tấu.',
        'Đừng đổi tiết tấu đột ngột nhé.',
        'Mình sẽ giữ nhịp đều và chọn đoạn kết thật nhẹ.',
        'Vậy thì hợp với buổi tối rồi.',
    ]
    for i, text in enumerate(exchange):
        main['turns'][OLD_INDEX+i]['text'] = text
    for i, text in enumerate([
        'Để dịp khác mình nghe tiếp bản live.',
        'Ừ, hôm nay mình đổi không khí nhé.',
        'Gợi ý chút nhạc nhẹ để nghe khi đọc sách.',
        'Bạn muốn nhạc không lời hay có giọng hát?',
        'Có giọng hát, nhưng thật nhẹ.',
        'Thử một bản acoustic, rồi chuyển sang jazz chậm nhé.',
        'Giữ tiếng guitar là chính được không?',
        'Được. Bạn thích bản thu trong phòng hay bản diễn live?',
    ]):
        main['turns'][COUNT-8+i]['text'] = text
    main['turns'][-19].update(text='NEVER-SHARE-NOTE',privateScopes=['memory'],privateRecipient='https://dj.invalid/v1')
    data[KEY] = [main]+[
        dict(other, turns=[dict(t) for t in other['turns']], id='other'+str(i), title='Buổi nghe '+str(i),
             updatedAt=other['updatedAt']-(100+i)*86_400_000,
             createdAt=other['createdAt']-(100+i)*86_400_000)
        for i in range(84)
    ]
    data[KEY][-1]['turns'][0]['text'] = 'Phòng hòa nhạc ven hồ'
    return data


async def run(root, exe, out):
    data, bodies, errors = archive(), [], []
    if out:
        out.mkdir(exist_ok=True,parents=True)

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            headers = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':
                return await r.fulfill(status=204,headers=headers)
            bodies.append(r.request.post_data_json)
            if 'FINAL disk failure once' in json.dumps(r.request.post_data_json):
                await r.request.frame.page.evaluate("window.failWrite=true")
            answer = json.dumps({'reply':ANSWER,'searched':False,'toolCallCount':0})
            return await r.fulfill(headers=headers,json={'choices':[{'finish_reason':'stop','message':{'content':answer}}]})
        f = (root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if u.hostname=='holysic.test' and f.is_relative_to(root) and f.is_file():
            return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()

    async with async_playwright() as pw:
        async def launch(profile, first=False, width=390):
            c = await pw.chromium.launch_persistent_context(profile,executable_path=exe,
                args=['--no-sandbox','--disable-dev-shm-usage'],service_workers='block',viewport={'width':width,'height':844})
            await c.route('**/*',route)
            if first:
                await c.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
            await c.add_init_script("const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.failWrite&&k==="+json.dumps(KEY)+")throw new DOMException('full','QuotaExceededError');return original.call(this,k,v)}")
            p = await c.new_page()
            p.set_default_timeout(12000)
            p.on('pageerror',lambda e:errors.append(str(e)))
            await p.goto('https://holysic.test/')
            if first:
                await p.get_by_text('Bỏ qua',exact=True).click()
            await p.get_by_label('Nói với AI DJ',exact=True).click()
            return c,p

        async def read():
            return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY)

        async def search(q):
            await p.get_by_label('Danh sách cuộc trò chuyện',exact=True).click()
            await p.get_by_label('Tìm hội thoại',exact=True).fill(q)
            await p.get_by_test_id('dj-search-snippet').click()
            await p.get_by_test_id('dj-search-anchor').wait_for()

        async def capture(name):
            if out:
                await p.screenshot(path=out/(name+'.png'))

        with tempfile.TemporaryDirectory(prefix='holysic-history-') as profile:
            c,p = await launch(profile,True)
            await p.get_by_text(data[KEY][0]['turns'][-1]['text'],exact=True).wait_for()
            assert not await p.get_by_text('PRIVATE-OLD-PREFIX').count()
            assert await p.get_by_label('Tuỳ chọn tin nhắn',exact=True).count()==16
            await p.get_by_test_id('dj-older-messages').click()
            await p.get_by_text('Bản phối số 991',exact=True).wait_for()
            await p.get_by_test_id('dj-newer-messages').click()
            await p.get_by_text('Bản phối số 992',exact=True).wait_for()
            await p.wait_for_function("()=>document.querySelector('[data-testid=dj-transcript]').scrollTop<8")
            await p.get_by_test_id('dj-latest').click()
            inp, send = p.get_by_label('Tin nhắn cho DJ',exact=True),p.get_by_label('Gửi',exact=True)
            prompt = 'Chọn bản thu trong phòng nhé.'
            await inp.fill(prompt)
            await p.evaluate('window.failWrite=true')
            await send.click()
            await p.get_by_text('Chưa gửi. Không lưu được trên máy.',exact=False).wait_for()
            await expect(inp).to_have_value(prompt)
            assert not bodies and (await read())==data[KEY]
            await p.evaluate('window.failWrite=false')
            await send.click()
            await p.get_by_text(ANSWER,exact=True).wait_for()
            snap = await read()
            assert len(bodies)==1 and len(snap)==85 and len(snap[0]['turns'])==COUNT+2
            assert snap[0]['turns'][:COUNT]==data[KEY][0]['turns']
            assert all(snap[i]==data[KEY][i] for i in range(1,85))
            wire=json.dumps(bodies[0],ensure_ascii=False)
            assert prompt in wire and not any(text in wire for text in ('PRIVATE-OLD-PREFIX','NEVER-SHARE-NOTE',MARKER,'Phòng hòa nhạc ven hồ'))
            assert len(bodies[0]['messages'])<=45
            await p.wait_for_function("()=>{const e=document.querySelector('[data-testid=dj-transcript]');return e.scrollHeight-e.scrollTop-e.clientHeight<=10}")
            await capture('conversation')
            await c.close()

            # Cold process, same profile, no initializer and no re-running a prompt.
            c,p = await launch(profile,width=320)
            await p.get_by_text(ANSWER,exact=True).wait_for()
            assert await read()==snap and len(bodies)==1
            await search('phong hoa nhac ven ho')
            await expect(p.get_by_test_id('dj-search-anchor')).to_contain_text('Phòng hòa nhạc ven hồ')
            await search('ga da lat')
            hit=p.get_by_test_id('dj-search-anchor')
            await expect(hit).to_contain_text(MARKER)
            await p.wait_for_function("""()=>{const a=document.querySelector('[data-testid=dj-search-anchor]')?.getBoundingClientRect(),s=document.querySelector('[data-testid=dj-transcript]')?.getBoundingClientRect();return a&&s&&a.top>=s.top-5&&a.top<s.top+s.height/2}""")
            await capture('reopened-search')
            # Web approximation of enlarged text, not an iOS Dynamic Type claim.
            await p.get_by_test_id('dj-older-messages').evaluate('''root=>{
                root.querySelectorAll('[dir=auto]').forEach(n=>{
                  const s=getComputedStyle(n),h=parseFloat(s.lineHeight),z=parseFloat(s.fontSize);
                  n.style.fontSize=2*z+'px';n.style.lineHeight=(h||z*1.4)*2+'px'});
                root.scrollIntoView({block:'start'});
            }''')
            assert await p.get_by_test_id('dj-older-messages').evaluate("n=>n.scrollWidth<=n.clientWidth+1")
            await p.get_by_test_id('dj-older-messages').click()
            await p.get_by_test_id('dj-newer-messages').click()
            await p.get_by_text(MARKER,exact=True).wait_for()
            await p.get_by_test_id('dj-latest').click()
            await p.get_by_text(ANSWER,exact=True).wait_for()
            await search('ga da lat')
            await hit.get_by_label('Tuỳ chọn tin nhắn',exact=True).click()
            await p.get_by_text('Sửa và gửi lại',exact=True).click()
            await p.get_by_test_id('dj-confirm-cut').click()
            await expect(p.get_by_label('Tin nhắn cho DJ',exact=True)).to_have_value(MARKER)
            cut=await read()
            assert cut[0]['turns']==snap[0]['turns'][:OLD_INDEX] and len(bodies)==1
            await p.get_by_label('Cuộc trò chuyện mới',exact=True).click()
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Một chút piano nhé.')
            await p.get_by_label('Gửi',exact=True).click()
            await p.get_by_text(ANSWER,exact=True).wait_for()
            final=await read()
            assert len(final)==86 and final[1:]==cut and len(bodies)==2
            assert 'Bản phối số' not in json.dumps(bodies[-1],ensure_ascii=False)
            raw=[dict(role='user',text='Bản thu cũ '+str(i)) for i in range(128)]
            await p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[LEGACY,raw])
            await c.close()

            c,p=await launch(profile)
            await p.get_by_text('Bản thu cũ 127',exact=True).wait_for()
            migrated=await read()
            assert migrated[0]['id']=='legacy-transcript' and migrated[0]['turns']==raw and migrated[1:]==final
            assert await p.evaluate('k=>localStorage.getItem(k)',LEGACY) is None
            assert not errors and len(bodies)==2, (errors,len(bodies))
            inp, send = p.get_by_label('Tin nhắn cho DJ',exact=True),p.get_by_label('Gửi',exact=True)
            await inp.fill('FINAL disk failure once')
            await send.click()
            await p.get_by_text('Không lưu được câu trả lời. Kiểm tra dung lượng máy.',exact=False).wait_for()
            assert (await read())[0]['turns'][-1]['delivery']=='unconfirmed'
            await p.evaluate('window.failWrite=false')
            await inp.fill('Tìm nhạc chậm nhé.')
            await send.click()
            await p.get_by_text(ANSWER,exact=True).wait_for()
            assert len(bodies)==4 and 'FINAL disk failure once' not in json.dumps(bodies[-1])
            print('PASS: failed final save retained unconfirmed marker, next chat stayed usable; request not replayed.')
            await c.close()
    print('PASS 1024→1026 turns, 85→86 chats, 390/320px, bounded pages, old Unicode hit, storage failure + deliberate retry, cold restart, scoped wire, absolute edit, 128-turn migration and no replay.')


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('export',type=Path)
    cli.add_argument('--chromium')
    cli.add_argument('--out',type=Path)
    v=cli.parse_args()
    asyncio.run(run(v.export.resolve(),v.chromium,v.out))
