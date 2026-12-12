"""Compare actual 320px Composer / Chat disclosures to held first-party adapter requests. Mock only.
python scripts/tests/ai_dj_disclosure_browser_smoke.py <web-export> --chromium /tmp/chromium [--baseline]
"""
import argparse,asyncio,json,mimetypes,re
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,Error
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
HOST='https://holysic.test';NOTE='Keep instrumental picks';PROMPT='Instrumental swing rehearsal'
async def scenario(browser,root,kind,lang,baseline):
    vi=lang=='vi'; d=seed();d.pop(KEY,None);cfg=d[SETTINGS]
    d['@holysic/preferences_v1']={'language':lang}
    cfg['localPersonalization']='allowed'
    cfg['memory']=dict(useLocally=True,shareWithProvider=kind=='memory',inferredPreferences='off')
    if kind in ['memory','clock']:
        cat='memory' if kind=='memory' else 'local_preference';cfg['remoteDataCategories'].append(cat)
        for receipt in cfg['consents']:receipt['categories'].append(cat)
    req=[];pending=[];errors=[];remote=[]
    ctx=await browser.new_context(viewport={'width':320,'height':785},service_workers='block')
    await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(d)+'))localStorage.setItem(k,JSON.stringify(v));')
    async def route(r):
        url=urlsplit(r.request.url)
        if url.hostname=='holysic.test':
            asset=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if asset.is_relative_to(root) and asset.is_file():return await r.fulfill(path=asset,content_type=mimetypes.guess_type(asset)[0] or 'application/octet-stream')
        headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
        if url.hostname=='dj.invalid':
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=headers)
            assert url.path=='/v1/chat/completions'
            req.append(r.request.post_data_json);gate=asyncio.Event();pending.append(gate)
            await gate.wait()
            reply=dict(reply='Mock cadence response.',searched=False,toolCallCount=0)
            try:return await r.fulfill(headers=headers,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps(reply)}}]})
            except Error:return
        remote.append(unquote(r.request.url));await r.abort()
    await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(10000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def count(n):
        for _ in range(100):
            if len(req)==n:return
            await p.wait_for_timeout(65)
        raise AssertionError(('wire count',kind,len(req),(await p.locator('body').inner_text())[-550:]))
    try:
        await p.goto(HOST);skip=p.get_by_text('Bỏ qua' if vi else 'Skip',exact=True);await skip.click()
        await p.get_by_label('Nói với AI DJ' if vi else 'Talk to AI DJ',exact=True).click()
        if kind!='chat':
            await p.get_by_text('Hoặc mô tả một mix để xem trước từng bài' if vi else 'Or describe a mix and preview every track',exact=True).click()
            inp=p.get_by_label('Mô tả mix, tối đa 500 ký tự' if vi else 'Describe a mix, up to 500 characters')
            await inp.fill(PROMPT);await p.get_by_text('Tuỳ chỉnh mix' if vi else 'Mix preferences',exact=True).click()
            # Do not use provider body templates to infer what the UI said.
            sheet=(await p.locator('body').inner_text())
            wrong=('Chỉ yêu cầu của bạn được gửi tới model' if vi else 'Only your request is sent to the model') in sheet
            if baseline:assert wrong
            else:
                assert not wrong
                disclosure=await p.get_by_test_id('dj-composer-disclosure').inner_text()
                assert ('Dự kiến gửi' if vi else 'If you continue') in disclosure,disclosure
                expected_note='1 ghi chú' if vi else '1 saved note'
                assert (expected_note in disclosure)==(kind=='memory'),disclosure
                assert ('catalogue' in disclosure.lower() and ('xếp hạng trên máy' if vi else 'ranked on device') in disclosure),disclosure
                box=await p.get_by_test_id('dj-composer-disclosure').bounding_box();assert box and box['x']>=0 and box['x']+box['width']<=321,box
                assert (('giờ địa phương' if vi else 'local time') in disclosure.lower())==(kind=='clock'),disclosure
                assert ('tóm tắt gu nghe' if vi else 'taste summary') not in disclosure.lower() and NOTE not in disclosure,disclosure
            assert not req
            async with p.expect_request(lambda r:'dj.invalid/v1/chat/completions' in r.url and r.method=='POST'):
                await p.get_by_text('Tạo mix' if vi else 'Build my mix',exact=True).click()
            await count(1)
            payload=json.loads(req[0]['messages'][-1]['content']);assert payload['request']==PROMPT
            assert (payload.get('savedTasteNotes') or [])==([NOTE] if kind=='memory' else []),payload
            assert bool(payload.get('personalContext',{}).get('localTime'))==(kind=='clock'),payload
            assert 'tasteProfile' not in payload.get('personalContext',{}),payload
            await p.get_by_text('Huỷ' if vi else 'Cancel',exact=True).click();pending[0].set()
            assert not any(NOTE in v or PROMPT in v for v in remote),remote
            print(('BASELINE' if baseline else 'PASS')+f' composer {lang}/{kind}: before-send disclosure versus actual held planner POST, notes={len(payload.get("savedTasteNotes",[]))}, clock={kind=="clock"}',flush=True)
        else:
            msg=p.get_by_label('Tin nhắn cho DJ' if vi else 'Message to the DJ',exact=True)
            send=p.get_by_label('Gửi' if vi else 'Send',exact=True)
            if not baseline:
                await p.get_by_test_id('dj-context-menu').click()
                idle=p.get_by_test_id('dj-chat-disclosure');await idle.wait_for()
                assert not re.search('Đã chuẩn bị|Đã nhận phản hồi|Không xác nhận|Prepared on device|Response received|Delivery unconfirmed',await idle.inner_text(),re.I)
            assert not req
            if not baseline:await p.get_by_test_id('dj-context-menu').click()
            await msg.fill(PROMPT);await send.click();await count(1)
            assert any(x['role']=='user' and x['content']==PROMPT for x in req[0]['messages'])
            if baseline:
                await p.get_by_text(re.compile('^Lượt vừa rồi:' if vi else '^Last request:')).wait_for()
                await p.get_by_test_id('dj-stop-run').click();pending[0].set()
            else:
                await p.get_by_test_id('dj-context-menu').click()
                disclosure=p.get_by_test_id('dj-chat-disclosure');await disclosure.wait_for()
                assert ('Đã chuẩn bị trên máy' if vi else 'Prepared on device') in await disclosure.inner_text()
                pending[0].set();await p.get_by_text('Mock cadence response.',exact=True).wait_for()
                answered=await disclosure.inner_text();assert ('Đã nhận phản hồi' if vi else 'Response received') in answered,answered
                await msg.fill('Second interrupted request');await send.click();await count(2)
                await p.get_by_test_id('dj-context-menu').click()
                await p.get_by_test_id('dj-stop-run').click();pending[1].set()
                await p.wait_for_timeout(150);cancelled=await disclosure.inner_text()
                assert ('Không xác nhận được' if vi else 'Delivery unconfirmed') in cancelled,cancelled
                assert len(req)==2
            print(f'BASELINE chat {lang}: falsely labeled last request while every provider response was still held.' if baseline else f'PASS chat {lang}: neutral → prepared while held → response received with observed reply; second held + Stop → delivery unconfirmed.',flush=True)
        assert not errors,errors
    finally:
        for gate in pending:gate.set()
        await ctx.close()
async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for s in ([a.case] if a.case else ['none','memory','clock','chat']):
                await scenario(b,a.export.resolve(),s,a.lang,a.baseline)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--baseline',action='store_true');a.add_argument('--lang',choices=['vi','en'],default='vi');a.add_argument('--case',choices=['none','memory','clock','chat']);asyncio.run(main(a.parse_args()))
