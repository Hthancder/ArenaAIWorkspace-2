"""Production Expo Chromium, no external calls: held composer reasoning → hide/tab/reopen →
held catalogue → navigate → same completed preview, then explicit cancellation of a new run.
python scripts/tests/ai_dj_composer_navigation_smoke.py <web-export> [--chromium <executable>]
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit,parse_qs
from playwright.async_api import async_playwright, Error

async def main(root, executable,append=False,out=None):
    root=root.resolve(); endpoint='https://dj.invalid/v1'; provider='custom-openai-compatible'
    cats=['prompt','catalogue_query','catalogue_result']; features=['ai-dj','ai-dj-search','ai-dj-agent']
    seed={'@holysic/ai/custom_provider_v1':dict(version=1,label='Fixture',baseUrl=endpoint,modelId='test',modelMode='manual',apiFormat='chat_completions',allowInsecureHttp=False,models=[],customHeaderNames=[]),
          '@holysic/ai/settings_v1':dict(version=1,masterEnabled=True,providerProfileId=provider,modelId='test',enabledFeatureIds=features,remoteDataCategories=cats,
                consents=[dict(providerId=provider,featureId=f,policyVersion='ai-dj-custom-endpoint-v4',grantedAt=1700000000000,categories=cats[:i+1]) for i,f in enumerate(features)])}
    network=[]; search=[]; intents=0; errors=[]
    first=asyncio.Event(); first_answer=asyncio.Event(); searching=asyncio.Event(); tracks=asyncio.Event(); second=asyncio.Event(); release=asyncio.Event(); third=asyncio.Event(); last=asyncio.Event()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True,executable_path=executable,args=['--disable-dev-shm-usage'])
        try:
            ctx=await browser.new_context(viewport={'width':430,'height':900},service_workers='block')
            await ctx.add_init_script('if (!localStorage.getItem("@holysic/ai/settings_v1")) for (const [k,v] of Object.entries('+json.dumps(seed)+')) localStorage.setItem(k,JSON.stringify(v));')
            async def route(r):
                nonlocal intents
                u=urlsplit(r.request.url); headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'*'}
                try:
                    if r.request.method=='OPTIONS': return await r.fulfill(status=204,headers=headers)
                    if u.hostname=='dj.invalid':
                        body=r.request.post_data_json;network.append(body)
                        if body.get('tools'):
                            args=json.loads(body['messages'][-1]['content'])
                            msg={'tool_calls':[{'id':'fixture-call','type':'function','function':{'name':'search-ai-dj-catalog','arguments':json.dumps(args)}}]}
                            result={'choices':[{'finish_reason':'tool_calls','message':msg}]}
                        else:
                            intents+=1
                            if intents==1:first.set();await first_answer.wait()
                            elif intents==2:second.set();await release.wait()
                            else:third.set();await last.wait()
                            value=dict(summary='Navigation fixture plan',searchTerms=['fixture jazz'],proposedExclusions=[],uncertainties=[],needsClarification=False,clarificationQuestion=None)
                            result={'choices':[{'finish_reason':'stop','message':{'content':json.dumps(value)}}]}
                        return await r.fulfill(headers=headers,json=result)
                    if u.hostname=='itunes.apple.com' and u.path=='/search' and parse_qs(u.query).get('term')==['fixture jazz']:
                        search.append(u.query);searching.set();await tracks.wait()
                        return await r.fulfill(headers=headers,json={'resultCount':1,'results':[dict(wrapperType='track',kind='song',trackId=44444,trackName='Navigation kept result',artistName='Fixture artist',trackTimeMillis=180000)]})
                    if u.hostname=='holysic.test':
                        asset=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                        if asset.is_relative_to(root) and asset.is_file():return await r.fulfill(path=asset,content_type=mimetypes.guess_type(asset)[0] or 'application/octet-stream')
                        return await r.fulfill(status=404,body='')
                    await r.abort()
                except Error as e:
                    if not release.is_set():errors.append(str(e))
            await ctx.route('**/*',route)
            page=await ctx.new_page();page.set_default_timeout(12000)
            page.on('pageerror',lambda e:errors.append(str(e)))
            await page.goto('https://holysic.test/');await page.get_by_text('Bỏ qua',exact=True).click()
            async def open_editor():
                await page.get_by_label('Nói với AI DJ',exact=True).click()
                await page.get_by_test_id("dj-context-menu").click(); await page.get_by_text('Soạn một bản mix',exact=True).click()
            async def hide_and_tab():
                await page.get_by_label('Đóng AI DJ',exact=True).click()
                await page.get_by_role('tab',name='Thư viện',exact=True).click()
            async def home():
                await page.get_by_role('tab',name='Trang chủ',exact=True).click()
            async def no_effects():
                return await page.evaluate("""()=>['@holysic/playlists_v1','@holysic/playback_session_v1'].map(k=>localStorage.getItem(k))""")
            await open_editor(); before=await no_effects()
            await page.get_by_label('Mô tả mix, tối đa 500 ký tự').fill('fixture jazz')
            await page.get_by_text('Tạo mix',exact=True).click();await asyncio.wait_for(first.wait(),10)
            await hide_and_tab();await home();await open_editor()
            await page.get_by_text('Huỷ',exact=True).wait_for()
            assert await page.get_by_label('Mô tả mix, tối đa 500 ký tự').input_value()=='fixture jazz' and len(network)==1
            await hide_and_tab();first_answer.set();await asyncio.wait_for(searching.wait(),14)
            await home();await open_editor();await page.get_by_text('Huỷ',exact=True).wait_for()
            await hide_and_tab();tracks.set();await page.wait_for_timeout(700)
            await home();await open_editor();await page.get_by_text('Navigation kept result',exact=True).wait_for()
            assert [len(network),len(search)]==[2,1] and await no_effects()==before
            await hide_and_tab();await home();await open_editor();await page.get_by_text('Navigation kept result',exact=True).wait_for()
            assert len(network)==2 and await no_effects()==before
            if append:
                key='@holysic/playback_session_v1'
                async def queue():
                    return await page.evaluate('key=>JSON.parse(localStorage.getItem(key))?.queue||[]',key)
                async def shot(label):
                    if out:
                        out.mkdir(exist_ok=True,parents=True)
                        await page.wait_for_timeout(220)
                        await page.screenshot(path=out/f'composer-append-{label}.png')
                async def confirm(duplicates=False,rapid=False):
                    await page.get_by_text('Thêm vào hàng chờ',exact=True).click()
                    add=page.get_by_role('button',name='Thêm bài',exact=True)
                    await add.wait_for()
                    if duplicates:await page.get_by_label('Cho phép bài trùng với hàng chờ',exact=True).click()
                    if rapid:await add.evaluate('(button)=>{button.click();button.click()}')
                    else:await add.click()
                try:
                    await confirm(rapid=True)
                    await page.get_by_text('Đã thêm 1 bài.',exact=True).wait_for()
                    initial=await queue()
                    assert len(initial)==1
                    await confirm()
                    await page.get_by_text('Không có bài mới để thêm.',exact=True).wait_for()
                    assert initial==await queue()
                    await confirm(duplicates=True)
                    await page.get_by_text('Đã thêm 1 bài.',exact=True).wait_for()
                    repeated=await queue()
                    assert len(repeated)==2 and repeated[0]==initial[0] and repeated[1]['id']==initial[0]['id']
                    assert repeated[0]['_playerRow']['key']!=repeated[1]['_playerRow']['key']
                    await shot('approved')
                    await page.evaluate("""key=>{
                        const save=Storage.prototype.setItem;
                        Storage.prototype.setItem=function(k,v){if(k!==key)return save.call(this,k,v)};
                    }""",key)
                    await confirm(duplicates=True)
                    warning=page.get_by_text('Chưa xác nhận đã lưu lượt này.',exact=False)
                    await warning.wait_for()
                    await warning.scroll_into_view_if_needed()
                    assert repeated==await queue()
                    assert not await page.get_by_text('Đã thêm 1 bài.',exact=True).count()
                    assert len(network)==2 and len(search)==1 and not errors,errors
                    await shot('unconfirmed')
                    print('PASS Composer: double-tap once, default duplicate skipped, explicit duplicate distinct, dropped disk write never confirmed.',flush=True)
                except Exception:
                    print('FAIL composer',errors,(await page.locator('body').inner_text())[-890:],flush=True)
                    await shot('failure');raise
                return
            await page.get_by_text('Sửa cụm từ và nguồn tìm',exact=True).click()
            await page.get_by_label('Sửa yêu cầu',exact=True).click()
            await page.get_by_label('Mô tả mix, tối đa 500 ký tự').fill('another jazz')
            await page.get_by_text('Tạo mix',exact=True).click();await asyncio.wait_for(second.wait(),10)
            await page.get_by_text('Huỷ',exact=True).click();release.set()
            await page.get_by_text('Huỷ',exact=True).wait_for(state='hidden')
            await page.wait_for_timeout(500)
            assert len(network)==3 and len(search)==1 and await no_effects()==before and not errors,errors
            # Simulate a recipient switch from another tab while the hidden old response is outstanding.
            # Updating localStorage here cannot call the JS cancellation handler; post-hop validation
            # itself must reject this previously authorized response.
            await page.get_by_label('Mô tả mix, tối đa 500 ký tự').fill('fresh guarded jazz')
            await page.get_by_text('Tạo mix',exact=True).click();await asyncio.wait_for(third.wait(),10)
            await hide_and_tab()
            await page.evaluate("""()=>{const k='@holysic/ai/custom_provider_v1',c=JSON.parse(localStorage.getItem(k));c.baseUrl='https://changed.invalid/v1';localStorage.setItem(k,JSON.stringify(c));}""")
            last.set();await page.wait_for_timeout(500);await home();await open_editor()
            await page.get_by_text('Quyền hoặc endpoint đã đổi. Hãy tạo mix mới.',exact=True).wait_for()
            assert len(network)==4 and len(search)==1 and not await page.get_by_text('Navigation kept result',exact=True).count() and await no_effects()==before
            print('PASS composer: same live intent, catalogue stage and completed preview across sheet/tab navigation; explicit Cancel and a hidden recipient change prevented the next stage; no playlist or playback writes.')
        finally:
            first_answer.set();tracks.set();release.set();last.set();await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('export',type=Path);p.add_argument('--chromium')
    p.add_argument('--append',action='store_true');p.add_argument('--out',type=Path)
    a=p.parse_args();asyncio.run(main(a.export,a.chromium,a.append,a.out))
