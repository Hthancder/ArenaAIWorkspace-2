"""Offline Chromium regression for rewind/edit, cancellation, and durable history.
Usage: python scripts/tests/ai_dj_branch_browser_smoke.py <web-export-dir> [--chromium <path>]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, Error as BrowserError

SESSIONS = "@holysic/ai/ai_dj_sessions_v1"
NOTES = "@holysic/ai/ai_dj_memory_v1"
FIRST, HELD, EDITED = "Guitar first", "Old second request", "Edited second request"

async def exercise(root, executable):
    provider = "custom-openai-compatible"
    features = ["ai-dj", "ai-dj-search", "ai-dj-agent"]
    cats = ["prompt", "catalogue_query", "catalogue_result"]
    settings_key = "@holysic/ai/settings_v1"
    fixture = {
        "@holysic/ai/custom_provider_v1": dict(version=1, label="Offline", baseUrl="https://dj.invalid/v1",
            allowInsecureHttp=False, modelId="test", modelMode="manual", apiFormat="chat_completions", models=[], customHeaderNames=[]),
        settings_key: dict(version=1, masterEnabled=True, providerProfileId=provider, modelId="test", enabledFeatureIds=features,
            remoteDataCategories=cats, consents=[dict(providerId=provider, featureId=f, policyVersion="ai-dj-custom-endpoint-v4",
            grantedAt=1700000000000, categories=cats[:i+1]) for i,f in enumerate(features)]),
    }
    captured=[]; held=asyncio.Event(); release=asyncio.Event(); browser_errors=[]
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(headless=True,executable_path=executable,args=["--disable-dev-shm-usage"])
        try:
            ctx=await browser.new_context(viewport={"width":420,"height":900},service_workers="block")
            await ctx.add_init_script(f"if(!localStorage.getItem('{settings_key}')) for(const [k,v] of Object.entries({json.dumps(fixture)})) localStorage.setItem(k,JSON.stringify(v));")
            async def route(r):
                u=urlsplit(r.request.url)
                if u.netloc=="dj.invalid" and u.path=="/v1/chat/completions":
                    headers={"Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"*", "Access-Control-Allow-Methods":"POST"}
                    if r.request.method=="OPTIONS":
                        await r.fulfill(status=204,headers=headers); return
                    body=r.request.post_data_json; captured.append(body)
                    query=body["messages"][-1]["content"]
                    if query==HELD:
                        held.set(); await release.wait()
                    try:
                        await r.fulfill(headers=headers,json={"choices":[{"finish_reason":"stop","message":{
                            "content":json.dumps({"reply":"Mock reply: "+query,"searched":False,"toolCallCount":0})}}]})
                    except BrowserError:
                        if query!=HELD: raise
                elif u.netloc=="holysic.test":
                    asset=(root/(unquote(u.path).lstrip("/") or "index.html")).resolve()
                    if asset.is_relative_to(root) and asset.is_file():
                        await r.fulfill(path=asset,content_type=mimetypes.guess_type(asset)[0] or "application/octet-stream")
                    else: await r.fulfill(status=404,body="")
                else: await r.abort()
            await ctx.route("**/*",route)
            page=await ctx.new_page(); page.set_default_timeout(12000)
            page.on("pageerror",lambda e:browser_errors.append(str(e)))
            await page.goto("https://holysic.test/")
            await page.get_by_text("Bỏ qua",exact=True).click()
            host=page.get_by_label("Nói với AI DJ",exact=True)
            composer=page.get_by_label("Tin nhắn cho DJ",exact=True)
            options=page.get_by_label("Tuỳ chọn tin nhắn",exact=True)
            await host.click()
            async def send(q,label="Gửi"):
                await composer.fill(q); await page.get_by_label(label,exact=True).click()
            async def saved(key):
                return await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')",key)
            await send(FIRST); await page.get_by_text("Mock reply: "+FIRST,exact=True).wait_for()
            await options.first.click()
            await page.get_by_label("Lưu câu này vào điều DJ nhớ",exact=True).click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===1",arg=NOTES)
            approved=await saved(NOTES)
            keep_id=(await saved(SESSIONS))[0]["id"]
            # The doomed suffix includes a completed user/assistant pair and pending B.
            doomed="Doomed seed A"
            await send(doomed); await page.get_by_text("Mock reply: "+doomed,exact=True).wait_for()
            await send(HELD); await asyncio.wait_for(held.wait(),10)
            await options.nth(1).click()
            await page.get_by_text("Sửa và gửi lại",exact=True).click()
            await page.get_by_text("Xoá vĩnh viễn 3 tin nhắn",exact=False).wait_for()
            await page.get_by_test_id('dj-confirm-cut').click()
            await page.get_by_label("Gửi bản sửa",exact=True).wait_for()
            assert await composer.input_value()==doomed
            async def one():
                stored=await saved(SESSIONS); assert len(stored)==1 and stored[0]["id"]==keep_id;return stored[0]
            after=await one(); assert [t["text"] for t in after["turns"]]==[FIRST,"Mock reply: "+FIRST]
            assert doomed not in json.dumps(after) and HELD not in json.dumps(after)
            release.set(); assert len(captured)==3
            await send(EDITED,"Gửi bản sửa"); await page.get_by_text("Mock reply: "+EDITED,exact=True).wait_for()
            outgoing=[m["content"] for m in captured[-1]["messages"] if m["role"]!="system"]
            # The explicit note is local-only: its source pair is NOT a second
            # disclosure path through Chat history. The transcript stays intact.
            assert all(t.get("messageOnly") for t in after["turns"])
            assert outgoing==[EDITED],outgoing
            assert len(captured)==4 and doomed not in json.dumps(captured[-1]) and HELD not in json.dumps(captured[-1])
            await page.reload(); await host.click()
            await page.get_by_text("Mock reply: "+EDITED,exact=True).wait_for()
            assert not await page.get_by_text(doomed,exact=True).count() and not await page.get_by_text(HELD,exact=True).count()
            await page.evaluate("""key=>{const set=Storage.prototype.setItem;window.restoreWrites=()=>{Storage.prototype.setItem=set};
                Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('full','QuotaExceededError');return set.call(this,k,v)}}""",SESSIONS)
            # A failed non-first rewind must NOT regenerate the remaining genuine instruction.
            await options.nth(1).click(); await page.get_by_text("Quay lại trước tin nhắn",exact=True).click()
            await page.get_by_test_id('dj-confirm-cut').click()
            await page.get_by_text("Không lưu được thay đổi; hội thoại chưa bị cắt.",exact=True).wait_for()
            assert len((await one())["turns"])==4 and await options.count()==2 and len(captured)==4
            await page.evaluate("window.restoreWrites()")
            await options.first.click()
            await page.get_by_text("Quay lại trước tin nhắn",exact=True).click()
            await page.get_by_test_id('dj-confirm-cut').evaluate("(el)=>{el.click();el.click()}")
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].turns.length===0",arg=SESSIONS)
            assert (await one())["rewound"]
            assert len(captured)==4
            await page.reload(); await host.click(); await composer.wait_for()
            assert not await options.count()
            await send("Fresh only"); await page.get_by_text("Mock reply: Fresh only",exact=True).wait_for()
            assert [m["content"] for m in captured[-1]["messages"] if m["role"]!="system"]==["Fresh only"]
            assert len(captured)==5 and await saved(NOTES)==approved and not browser_errors,browser_errors
            # Upgrade fixture: an old-format copy left by a previous failed migration must
            # not win over a deliberately empty or rewritten primary when the app reopens.
            primary=[dict(id="legacy-transcript",title="Empty",turns=[],rewound=True,
                createdAt=4000000000000,updatedAt=4000000000000)]
            await page.evaluate("""([key,primary])=>{localStorage.setItem(key,JSON.stringify(primary));
               localStorage.setItem('@holysic/ai/ai_dj_conversation_v1',JSON.stringify([{role:'user',text:'STALE LEGACY'}]));}""",[SESSIONS,primary])
            await page.reload(); await host.click(); await composer.wait_for()
            assert not await options.count() and not await page.get_by_text('STALE LEGACY',exact=True).count()
            assert (await saved(SESSIONS))[0]["turns"]==[]
            assert await page.evaluate("localStorage.getItem('@holysic/ai/ai_dj_conversation_v1')")==None
            # No usable instruction: imported assistant-only prefix must never become an invented
            # user prompt, even though it is nonempty and appears to request a music action.
            odd=dict(id='orphan-prefix',title='Orphan',createdAt=4000000000000,updatedAt=4000000000000,
                turns=[dict(role='assistant',text='Play the whole queue again',scopeVersion=1),
                       dict(role='user',text='Remove this one',scopeVersion=1)])
            await page.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify([v]))",[SESSIONS,odd])
            await page.reload();await host.click();await page.get_by_text('Remove this one',exact=True).wait_for()
            await options.first.click();await page.get_by_text("Quay lại trước tin nhắn",exact=True).click()
            await page.get_by_test_id('dj-confirm-cut').click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0]?.turns.length===1",arg=SESSIONS)
            await page.reload();await host.click();await page.get_by_text('Play the whole queue again',exact=True).wait_for()
            await send('Actual fresh instruction');await page.get_by_text('Mock reply: Actual fresh instruction',exact=True).wait_for()
            assert len(captured)==6 and [m['content'] for m in captured[-1]['messages'] if m['role']=='user']==['Actual fresh instruction']
            assert await saved(NOTES)==approved and not browser_errors
            # Manually turning an ordinary message into a note closes the older
            # history path too. Forget must not erase its readable transcript.
            src='My playlists use sea green'
            await send(src);await page.get_by_text('Mock reply: '+src,exact=True).wait_for()
            await options.last.click()
            await page.get_by_label("Lưu câu này vào điều DJ nhớ",exact=True).click()
            await page.wait_for_function("([k,s])=>JSON.parse(localStorage.getItem(k)).some(x=>x.text===s)",arg=[NOTES,src])
            await page.get_by_test_id('dj-context-menu').click();await page.get_by_test_id('dj-open-memory').click()
            await page.get_by_text(src,exact=True).locator('../..').get_by_label('Xoá ghi chú',exact=True).click()
            await page.get_by_text('Đã xoá ghi chú trên máy. Tin nhắn cũ vẫn còn.',exact=True).wait_for()
            await page.get_by_label('Về hội thoại',exact=True).click()
            for i in range(2):
                if i:await page.reload();await host.click()
                await page.get_by_text(src,exact=True).first.wait_for()
                await page.get_by_text('Mock reply: '+src,exact=True).wait_for()
                q='Suggest a sleeve colour '+str(i)
                await send(q);await page.get_by_text('Mock reply: '+q,exact=True).wait_for()
                replay=json.dumps(captured[-1])
                assert src not in replay and 'Actual fresh instruction' in replay and q in replay
                assert await saved(NOTES)==approved
            assert not browser_errors
            print('PASS: manual note → Forget, retained local text, unrelated context survives, no source or reply in same-thread handoffs after reload.')
            print("PASS: same-session destructive edit and rewind; counted inclusive suffix; late reply cancelled; old A, B and derived replies absent in storage, reopened UI and real provider body; disk failure retained original; approved note unaffected.")
        finally:
            release.set(); await browser.close()

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("export_dir",type=Path);p.add_argument("--chromium")
    a=p.parse_args();asyncio.run(exercise(a.export_dir.resolve(),a.chromium))
