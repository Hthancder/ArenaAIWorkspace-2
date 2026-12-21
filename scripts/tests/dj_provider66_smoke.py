"""App Chat -> provider contract negotiation -> same scoped queue lookup. All HTTP is intercepted.
python -B scripts/tests/dj_provider66_smoke.py EXPO_WEB_EXPORT --chromium CHROMIUM
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import KEY, SETTINGS
from dj_agent29_smoke import HOST, PREF, HEADERS, contract, correlated, tool_frames
from dj_agent31_audit import fixture, QUEUE, NOW

QUESTION='Cho mình xem những bài còn trong hàng chờ.'
ANSWER='Hàng chờ có bài Sông trăng.'
QUEUE_TOOL='dj-read-queue'
PROMPT={'prompt':'Ba phách.','digits':'3','false-read':'Miu vừa tìm trong thư viện của bạn.'}
CASES=('parallel','strict','format','revoked','protocol','generic','loop',*PROMPT)

async def scenario(browser,root,mode,resp):
    data=fixture('read-search',resp)
    data[PREF]['onboarded']=True  # Test chat, not the first-launch tour.
    ctx=await browser.new_context(viewport={'width':320 if resp else 390,'height':818},service_workers='block',
        timezone_id='Asia/Ho_Chi_Minh',reduced_motion='reduce')
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+
        json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
    page=await ctx.new_page()
    page.set_default_timeout(35000)
    await page.clock.install(time=NOW)
    errors=[]; posts=[]; responses=[]; offered=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    get=lambda key:page.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
            if u.hostname!='dj.invalid':
                if r.request.method=='POST':errors.append('Unexpected destination')
                return await r.abort()
            assert u.path==('/v1/responses' if resp else '/v1/chat/completions')
            body=r.request.post_data_json
            posts.append(body)
            n=len(posts)
            payload=json.dumps(body,ensure_ascii=False)
            assert not any(s in payload for s in ('PRIVATE_ERROR_BODY','nauto-private','private-queue-id-','slot-'))
            offered.append(contract(body,resp,n>1))
            responses.append(correlated(body,resp))
            if n==1 or mode=='loop':
                if mode=='revoked':
                    await page.evaluate("""k=>{
                      const s=JSON.parse(localStorage.getItem(k));
                      s.remoteDataCategories=s.remoteDataCategories.filter(c=>c!=='playback_context');
                      localStorage.setItem(k,JSON.stringify(s));
                    }""",SETTINGS)
                key={'strict':'tools[0].strict' if resp else 'tools[0].function.strict',
                     'format':'text.format' if resp else 'response_format',
                     'protocol':'response_format' if resp else 'text.format'}.get(mode,'tools' if mode in PROMPT else 'parallel_tool_calls')
                code='invalid_request_error' if mode=='generic' else 'unsupported_parameter'
                return await r.fulfill(status=422 if resp else 400,headers=HEADERS,
                    json={'error':{'param':key,'code':code,'message':'PRIVATE_ERROR_BODY'}})
            if mode in PROMPT:
                m=body.get('input',body.get('messages'))
                assert len(m)==2 and m[0]['role']=='system' and m[1]['content']=='Nhịp 3/4 có mấy phách?'
                assert not any(k in body for k in ('tools','tool_choice','response_format','text'))
            else:
                assert not any(k in body for k in ('response_format','text','parallel_tool_calls'))
                if n==2:
                    assert offered[0]==offered[1] and QUEUE_TOOL in offered[1]
                    return await r.fulfill(headers=HEADERS,content_type='text/event-stream',
                        body=tool_frames([('check-queue',QUEUE_TOOL,dict(view='tracks',query=''))],resp))
                assert n==3 and 'Sông trăng' in payload and responses[-1]['check-queue']['tool']==QUEUE_TOOL
            answer=PROMPT.get(mode,ANSWER)
            result={'status':'completed','output':[{'role':'assistant','type':'message','content':[{'type':'output_text','text':answer}]}]} if resp else {
              'choices':[{'index':0,'finish_reason':'stop','message':{'role':'assistant','content':answer}}]}
            return await r.fulfill(headers=HEADERS,json=result)
        except Exception as exc:
            errors.append(repr(exc))
            await r.fulfill(status=500,headers=HEADERS,body='Fixture mismatch')
    await ctx.route('**/*',route)
    try:
        await page.goto(HOST)
        await page.get_by_label('Nói với AI DJ',exact=True).click()
        initial=await get(QUEUE)
        composer=page.get_by_label('Tin nhắn cho DJ',exact=True)
        question='Nhịp 3/4 có mấy phách?' if mode in PROMPT else QUESTION
        await composer.fill(question)
        await page.wait_for_timeout(150)
        if not await composer.input_value():await composer.fill(question)
        await page.get_by_label('Gửi',exact=True).click()
        for _ in range(100):
            if posts and not await page.get_by_test_id('dj-stop-run').count():break
            await page.wait_for_timeout(100)
        await page.wait_for_timeout(400)
        text=await page.locator('body').inner_text()
        expected=1 if mode in ('revoked','protocol','generic') else 2 if mode in PROMPT or mode=='loop' else 3
        print(('responses' if resp else 'chat'),mode,len(posts),'POST, calls',[list(c) for c in responses],
              'err',errors,'visible',repr(text[-175:]),flush=True)
        assert not errors and 'PRIVATE_ERROR_BODY' not in text
        assert len(posts)==expected and not await page.get_by_test_id('dj-stop-run').count()
        assert initial==await get(QUEUE)
        if expected==3:assert ANSWER in text and 'có bước chưa xong' not in text.lower()
        if mode in PROMPT:
            assert not offered[1]
            if mode=='false-read':assert PROMPT[mode] not in text and 'không nhận công cụ' in text
            else:await page.get_by_text(PROMPT[mode],exact=True).last.wait_for()
    finally:
        await ctx.close()

async def main(a):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium)
        failures=[]
        for resp in ([False,True] if a.api=='both' else [a.api=='responses']):
            for mode in a.mode or CASES:
                try:await scenario(b,a.root.resolve(),mode,resp)
                except Exception as e:
                    print('FAIL',mode,resp,repr(e),flush=True)
                    failures.append([mode,resp])
        await b.close()
        assert not failures,failures
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--api',choices=('both','chat','responses'),default='both')
    parser.add_argument('--mode',nargs='+',choices=CASES)
    asyncio.run(main(parser.parse_args()))
