"""Actual 320×430 Chat-only grant, draft retention, reversible local memory and revoke. No online access."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY

async def exercise(root, chromium, evidence=None):
    data=seed(); data.pop(KEY); data[SETTINGS].update(consents=[],remoteDataCategories=[],memory={'useLocally':False,'shareWithProvider':False,'inferredPreferences':'review'})
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium,args=['--no-sandbox'])
        page=await browser.new_page(viewport={'width':320,'height':430},service_workers='block')
        page.set_default_timeout(12000)
        await page.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
        posts=[]; external=[]; errors=[]
        page.on('pageerror',lambda err:errors.append(str(err)))
        async def intercept(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            if u.hostname=='dj.invalid':
                headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
                if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=headers)
                posts.append(r.request.post_data_json)
                return await r.fulfill(headers=headers,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Nhịp swing có độ nảy.','searched':False,'toolCallCount':0})}}]})
            # Home fetches its public discovery shelves on startup; none may carry this Chat turn.
            external.append(unquote(r.request.url)+' '+(r.request.post_data or ''));await r.abort()
        await page.route('**/*',intercept)
        async def capture(name):
            if evidence:evidence.mkdir(parents=True,exist_ok=True);await page.screenshot(path=str(evidence/(name+'.png')))
        def getid(id):return page.get_by_test_id(id)
        async def cfg():return await page.evaluate('k=>JSON.parse(localStorage.getItem(k))',SETTINGS)
        await page.goto('https://holysic.test');await page.get_by_text('Bỏ qua',exact=True).click()
        await page.get_by_label('Nói với AI DJ',exact=True).click()
        box=page.get_by_label('Tin nhắn cho DJ',exact=True); ask='Giải thích nhịp swing cho mình.'
        await box.fill(ask)
        await getid('dj-allow-chat-only').wait_for(); assert await getid('dj-prompt-recipient').inner_text()=='https://dj.invalid/v1'
        await getid('dj-allow-chat-only').scroll_into_view_if_needed();await capture('01-allow-chat')
        await getid('dj-allow-chat-only').click()
        await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).consents.length===1",arg=SETTINGS)
        await getid('dj-allow-chat-only').wait_for(state='detached'); s=await cfg()
        assert not posts and await box.input_value()==ask
        assert s['remoteDataCategories']==['prompt'] and s['consents'][0]['categories']==['prompt'] and s['consents'][0]['featureId']=='ai-dj-agent'
        await page.get_by_label('Gửi',exact=True).click()
        await page.get_by_text('Nhịp swing có độ nảy.',exact=True).wait_for()
        assert len(posts)==1 and 'Keep instrumental picks' not in json.dumps(posts)
        assert 'dj-search-catalogue' not in [t['function']['name'] for t in posts[0].get('tools',[])]
        await getid('dj-context-menu').click()
        await page.get_by_label('Cài đặt AI & Quyền riêng tư',exact=True).click()
        await getid('ai-settings-door-memory').click()
        await getid('dj-memory-mode-review').wait_for()
        assert await getid('dj-memory-mode-review').get_attribute('aria-checked')=='true'
        await page.get_by_role('radio',name='Tự ghi nhớ',exact=True).click()
        await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).memory.explicitRequests==='automatic'",arg=SETTINGS)
        assert (await cfg())['remoteDataCategories']==['prompt']
        await capture('02-remember-choice')
        await page.get_by_role('button',name='Hoàn tác thay đổi',exact=True).click()
        await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).memory.explicitRequests===undefined",arg=SETTINGS)
        assert (await cfg())['memory']['inferredPreferences']=='review'
        await getid('ai-settings-detail-back').click();await getid('ai-settings-door-privacy').click()
        await page.get_by_text('Đã cho phép gửi nội dung Chat.',exact=False).wait_for()
        await page.get_by_role('button',name='Thu hồi',exact=True).click()
        await page.wait_for_function("k=>!JSON.parse(localStorage.getItem(k)).consents.some(c=>c.featureId==='ai-dj-agent')",arg=SETTINGS)
        await page.get_by_role('tab',name='Trang chủ',exact=True).click();await page.get_by_label('Nói với AI DJ',exact=True).click()
        await getid('dj-allow-chat-only').wait_for()
        assert len(posts)==1 and not errors,errors
        assert not any(ask.lower() in attempted.lower() or 'keep instrumental picks' in attempted.lower() for attempted in external)
        print('PASS 320x430: one recipient-specific Chat grant, draft unchanged, 0 requests before Send; 1 afterwards; no catalogue tool/notes. Legacy review unchanged; explicit local choice + Undo changed no grants; visible Chat-only revoke stopped next Send.')
        await browser.close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('--chromium',default='/tmp/chromium');p.add_argument('--evidence',type=Path);a=p.parse_args()
    asyncio.run(exercise(a.export.resolve(),a.chromium,a.evidence))
