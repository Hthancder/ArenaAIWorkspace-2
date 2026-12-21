"""Offline browser regression for reviewed AI DJ memory suggestions.

Export the production web app; run with Python Playwright installed:
  python scripts/tests/ai_dj_memory_browser_smoke.py <export-dir> [--chromium <path>]
Only local exported assets and a scripted fake provider are allowed; nothing is uploaded.
This verifies the real inference/authority/write/UI contract, NOT a live model's semantic ability.
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright

NOTES = "@holysic/ai/ai_dj_memory_v1"
SETTINGS = "@holysic/ai/settings_v1"
QUOTE = "I prefer acoustic jazz"
EDITED = "I prefer piano jazz"
DISMISSED = "I enjoy quiet piano"
PENDING = "I like soft rock"
STALE = "I like quiet jazz"
OFF_PROBE = "I prefer mellow jazz"
MUTATION_PROBE = "Please find some jazz"
ARTIST = "Mỗi buổi ngồi vẽ của mình đều bắt đầu bằng tiếng cello"
STYLE = "Long hooks lose me; give me the chorus first"
ASK = "Giữ giúp mình điều này cho lần sau."
FACT = "Khi tập viết mình luôn mở một bản không lời"
DIRECT = FACT + ". " + ASK
FAKE = "Mình thích piano"
TEMP = 'Hôm nay bạn mình nói “Mình thích piano”'
ONCE = "Mình thích piano riêng tối nay thôi"
NO_TOOL = "Mình thích nhạc của Hà Anh Tuấn"
MIXED_QUOTE = "Mình thích nhạc của Mỹ Tâm"
MIXED = MIXED_QUOTE + ". Giải thích nhịp swing giúp mình."
OFF_CLAIM = "Mình thích nghe khi trời mưa"
LEFTOVER = "Một bản nhạc đang chờ bạn."
UNTRUE = "Bạn chưa cho quyền."
LOST_QUOTE = "Mình thích nhạc của Phương Ly"
LOST = LOST_QUOTE + ". Giải thích nhịp waltz giúp mình."
SUGGEST = "dj-suggest-memory"


RECALL = "dj-recall-personal-notes"
CONTEXT_Q = "Bạn còn nhớ thói quen khi ngồi vẽ của mình không nhỉ?"
STYLE_Q = "Mình từng bảo bạn trình bày câu trả lời ra sao ấy nhỉ?"
MIX_Q = "Nhắc lại thói quen khi ngồi vẽ và nói thêm một câu về cello."
POTTERY = "Khi nặn gốm mình nghe piano không lời."
UNRELATED = "Trên tàu mình nghe kèn gỗ."
RECOMMEND = "Gợi ý nhạc khi nặn gốm."
async def exercise(export, executable, review_only=False, screenshots=None, quiet_width=None, recall=False):
    assert (export / "index.html").is_file(), "Pass the production Expo web export directory"
    provider = "custom-openai-compatible"
    features = ["ai-dj", "ai-dj-search", "ai-dj-agent"]
    categories = ["prompt", "catalogue_query", "catalogue_result"]
    fixture = {
        "@holysic/ai/custom_provider_v1": {
            "version": 1, "label": "Offline fixture", "allowInsecureHttp": False,
            "baseUrl": "https://dj.invalid/v1", "modelId": "fixture", "modelMode": "manual",
            "apiFormat": "chat_completions", "models": [], "customHeaderNames": [],
        },
        SETTINGS: {
            "version": 1, "masterEnabled": True, "providerProfileId": provider, "modelId": "fixture",
            "enabledFeatureIds": features, "remoteDataCategories": categories,
            "localPersonalization": "allowed", "memory": {"useLocally": True, "shareWithProvider": False, "inferredPreferences": "off"},
            "consents": [
                {"providerId": provider, "featureId": f, "policyVersion": "ai-dj-custom-endpoint-v4",
                 "grantedAt": 1700000000000, "categories": categories[: i + 1]}
                for i, f in enumerate(features)
            ],
        },
    }
    if quiet_width or recall:fixture[SETTINGS]["memory"].update(inferredPreferences="review",explicitRequests="automatic")
    calls = []
    fatal = []
    followup = asyncio.Event()
    release = asyncio.Event()
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable, headless=True, args=["--disable-dev-shm-usage"])
        try:
            ctx = await browser.new_context(viewport={"width": quiet_width or 320, "height": 760 if quiet_width!=390 else 844}, service_workers="block")
            script = f"if(!localStorage.getItem('{SETTINGS}')) for(const [k,v] of Object.entries({json.dumps(fixture)})) localStorage.setItem(k, JSON.stringify(v));"
            await ctx.add_init_script(script)
            await ctx.add_init_script("window.addEventListener('storage',e=>{if(window.holdNoteEvents)e.stopImmediatePropagation()},true)")

            async def route(request):
                url = urlsplit(request.request.url)
                if url.netloc == "dj.invalid" and url.path == "/v1/chat/completions":
                    headers = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST"}
                    if request.request.method == "OPTIONS":
                        await request.fulfill(status=204, headers=headers)
                        return
                    body = request.request.post_data_json
                    calls.append(body)
                    last = body["messages"][-1]
                    utterance = next(m["content"] for m in reversed(body["messages"]) if m["role"] == "user")
                    suggestions_available = SUGGEST in [t["function"]["name"] for t in body.get("tools", [])]
                    if utterance in (NO_TOOL,TEMP,ONCE,DIRECT,FAKE,ARTIST,STYLE):
                        assert suggestions_available, "a word classifier hid the model tool"
                        spec=next(t["function"]["parameters"] for t in body["tools"] if t["function"]["name"]==SUGGEST)
                        assert {"action","quote","continueTask"}.issubset(spec["required"])
                    if utterance == OFF_PROBE and suggestions_available:
                        fatal.append("The app advertised local suggestion review before opt-in or after revocation.")
                    if last["role"] == "tool" and json.loads(last["content"]).get("tool") == SUGGEST:
                        assert json.loads(last["content"])["result"] == {"status": "handled_on_device"}
                    if recall and utterance == RECOMMEND:
                        wire=json.dumps(body['messages'],ensure_ascii=False)
                        assert UNRELATED not in wire and STYLE not in wire and ARTIST not in wire, "irrelevant or auto note entered request"
                        used=POTTERY in wire
                        msg={'content':json.dumps({'reply':'Đề xuất thử: piano không lời.' if used else 'Đề xuất chung, không có ghi chú.','searched':False,'toolCallCount':0})}
                        await request.fulfill(headers=headers,json={'choices':[{'finish_reason':'stop','message':msg}]});return
                    if recall and utterance in (CONTEXT_Q,STYLE_Q,MIX_Q):
                        assert ARTIST not in json.dumps(body,ensure_ascii=False) and STYLE not in json.dumps(body,ensure_ascii=False), "local note leaked across chats"
                        if last['role']=='tool':
                            assert utterance==MIX_Q and json.loads(last['content'])=={'tool':RECALL,'result':{'status':'handled_on_device'}}
                            msg={'content':json.dumps({'reply':'Cello fixture.','searched':False,'toolCallCount':1})}
                            finish='stop'
                        else:
                            assert RECALL in [t['function']['name'] for t in body.get('tools',[])], "missing real recall tool"
                            args={'topic':'interaction_style' if utterance==STYLE_Q else 'listening_context','continueTask':utterance==MIX_Q}
                            if utterance!=STYLE_Q:args['phrase']='ngồi vẽ'
                            msg={'tool_calls':[{'id':'lookup','type':'function','function':{'name':RECALL,'arguments':json.dumps(args)}}]}
                            finish='tool_calls'
                        await request.fulfill(headers=headers,json={'choices':[{'finish_reason':finish,'message':msg}]});return
                    if utterance == LOST and last["role"]=="tool":
                        await request.fulfill(status=503,headers=headers,json={"error":{"message":"offline fixture"}})
                        return
                    if utterance == MUTATION_PROBE:
                        assert last["role"] != "tool", "A changed note reached a later provider round"
                        await page.evaluate("k=>{const ns=JSON.parse(localStorage.getItem(k));ns[0].text='Updated preference';localStorage.setItem(k,JSON.stringify(ns))}", NOTES)
                        message = {"tool_calls": [{"id": "changed-note", "type": "function", "function": {
                            "name": SUGGEST, "arguments": json.dumps({"quote": "I prefer jazz"})}}]}
                        reason = "tool_calls"
                    elif last["role"] != "tool" and utterance in (QUOTE, DISMISSED, PENDING, STALE, ARTIST, STYLE, DIRECT, FAKE, MIXED, LOST):
                        if not suggestions_available:
                            fatal.append("The app did not expose the suggestion tool for this allowed request.")
                        message = {"tool_calls": [{"id": f"c{len(calls)}", "type": "function", "function": {
                            "name": SUGGEST, "arguments": json.dumps({"action":"save_requested" if utterance in (DIRECT,FAKE) else "remember_stated" if utterance in (ARTIST,STYLE) else "offer",
                            **({"subject":"listener","horizon":"durable","category":"listening_context" if utterance==ARTIST else "interaction_style"} if utterance in (ARTIST,STYLE) else {}),
                            "quote":{MIXED:MIXED_QUOTE, LOST:LOST_QUOTE,DIRECT:FACT}.get(utterance,utterance),
                            **({"requestEvidence":ASK if utterance==DIRECT else FAKE} if utterance in (DIRECT,FAKE) else {}),
                            "continueTask":utterance in (MIXED,LOST)})}}]}
                        reason = "tool_calls"
                    elif utterance in (NO_TOOL, MIXED, OFF_CLAIM):
                        if utterance == MIXED:
                            assert last["role"] == "tool" and MIXED_QUOTE not in last["content"]
                            followup.set()
                            await asyncio.wait_for(release.wait(), 20)
                        message = {"content": json.dumps({"reply": UNTRUE + (" "+LEFTOVER if utterance == MIXED else ""),
                                                          "searched": False, "toolCallCount": int(utterance == MIXED)})}
                        reason = "stop"
                    else:
                        message = {"content": json.dumps({"reply": "Fixture reply: " + utterance,
                                                         "searched": False, "toolCallCount": 0})}
                        reason = "stop"
                    await request.fulfill(headers=headers, json={"choices": [{"finish_reason": reason, "message": message}]})
                elif url.netloc == "holysic.test":
                    path = (export / (unquote(url.path).lstrip("/") or "index.html")).resolve()
                    if path.is_relative_to(export) and path.is_file():
                        await request.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
                    else:
                        await request.fulfill(status=404, body="")
                else:
                    await request.abort()
            await ctx.route("**/*", route)
            page = await ctx.new_page()
            page.set_default_timeout(12000)
            page.on("pageerror", lambda err: fatal.append(str(err)))
            await page.goto("https://holysic.test/")
            skip = page.get_by_text("Bỏ qua", exact=True)
            await skip.wait_for()
            await skip.click()
            host = page.get_by_label("Nói với AI DJ", exact=True)
            composer = page.get_by_label("Tin nhắn cho DJ", exact=True)
            suggestion = page.get_by_label("Sửa ghi chú được đề nghị", exact=True)
            async def send(text):
                await composer.fill(text)
                await page.get_by_label("Gửi", exact=True).click()
                if text in (QUOTE, DISMISSED, PENDING, STALE):
                    await suggestion.wait_for()
                else:
                    await page.get_by_text("Fixture reply: " + text, exact=True).last.wait_for()
            async def notes():
                return await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')", NOTES)
            async def fresh():
                await page.get_by_label("Cuộc trò chuyện mới", exact=True).click()
            async def open_memory_settings(tab):
                settings=tab.get_by_role("button",name="Cài đặt AI & Quyền riêng tư",exact=True)
                if not await settings.is_visible():await tab.get_by_test_id("dj-context-menu").click()
                await settings.click()
                await tab.get_by_text("Cá nhân hóa & ký ức", exact=True).click()
            async def set_review_in_settings(tab, enabled):
                # Stable id: the local review choice must not touch the remote sharing switch.
                await tab.get_by_test_id("dj-memory-mode-review" if enabled else "dj-memory-mode-off").click()
                value = "review" if enabled else "off"
                await tab.wait_for_function("([k,v])=>JSON.parse(localStorage.getItem(k)).memory.inferredPreferences===v", arg=[SETTINGS, value])
            async def switch_suggestion_review(tab, enabled):
                await open_memory_settings(tab)
                await set_review_in_settings(tab, enabled)
            async def back_to_chat():
                await page.get_by_role("tab", name="Trang chủ", exact=True).click()
                await host.click()
                await fresh()
            async def switch_memory_sharing(enabled):
                await open_memory_settings(page)
                toggle = page.get_by_text("Ghi chú DJ được nhớ và gửi đi", exact=True).locator("..").locator("input")
                await toggle.set_checked(enabled)
                await page.wait_for_function("([k,v])=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider===v", arg=[SETTINGS, enabled])
                await back_to_chat()
            if recall:
                await host.click()
                async def run(q):
                    await composer.fill(q)
                    async with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/chat/completions')):
                        await page.get_by_label('Gửi',exact=True).click()
                    await page.get_by_test_id('dj-stop-run').wait_for(state='detached')
                await run(ARTIST);await page.get_by_test_id('dj-auto-memory-receipt').wait_for();await fresh()
                await run(STYLE);await page.get_by_test_id('dj-auto-memory-receipt').wait_for()
                saved=await notes()
                assert [(n['text'],n['topic'],n['autoLocalOnly']) for n in saved]==[(STYLE,'interaction_style',True),(ARTIST,'listening_context',True)]
                await page.reload();await host.click();await fresh()
                card=page.get_by_test_id('dj-local-note-recall');detail=card.get_by_label('Ghi chú liên quan trên máy',exact=True)
                async def lookup(question,expected=None):
                    before=len(calls);await run(question);await detail.wait_for()
                    assert len(calls)==before+1,'standalone local result should not trigger a second POST'
                    if expected:
                        assert not await card.get_by_text(expected,exact=True).count()
                    await detail.click()
                    if expected:await card.get_by_text(expected,exact=True).wait_for()
                    assert len(calls)==before+1
                await lookup(CONTEXT_Q,ARTIST);assert not await card.get_by_text(STYLE,exact=True).count()
                await fresh();await lookup(STYLE_Q,STYLE);assert not await card.get_by_text(ARTIST,exact=True).count()
                await fresh();before=len(calls);await run(MIX_Q);await detail.wait_for();assert len(calls)==before+2
                assert '@holysic' not in calls[-1]['messages'][-1]['content']
                await detail.click();await card.get_by_text(ARTIST,exact=True).wait_for()
                await card.get_by_text('Quản lý bộ nhớ',exact=True).click()
                panel=page.get_by_test_id('dj-memory-panel');await panel.get_by_text(ARTIST,exact=True).wait_for()
                # Delete actual target in the management flow, not a same-named lookalike.
                await panel.get_by_label('Xoá ghi chú',exact=True).nth(1).click()
                await panel.get_by_text(ARTIST,exact=True).wait_for(state='detached')
                await page.get_by_label('Về hội thoại',exact=True).click()
                if not await card.get_by_text('Ghi chú hoặc quyền đã thay đổi. Hãy tra lại.',exact=True).is_visible():await detail.click()
                await card.get_by_text('Ghi chú hoặc quyền đã thay đổi. Hãy tra lại.',exact=True).wait_for()
                await fresh();await lookup(CONTEXT_Q);await card.get_by_text('Không thấy ghi chú đã lưu phù hợp với lần tra này.',exact=True).wait_for()
                assert [n['text'] for n in await notes()]==[STYLE]
                await page.get_by_test_id("dj-context-menu").click(); await page.get_by_label('Điều DJ nhớ',exact=True).click()
                for text in (POTTERY,UNRELATED):
                    await page.get_by_label('Nội dung ghi chú',exact=True).fill(text)
                    await page.get_by_label('Thêm ghi chú',exact=True).click()
                    await panel.get_by_text(text,exact=True).wait_for()
                await page.get_by_label('Về hội thoại',exact=True).click()
                await switch_memory_sharing(True)
                await run(RECOMMEND)
                await page.get_by_text('Đề xuất thử: piano không lời.',exact=True).last.wait_for()
                assert POTTERY in json.dumps(calls[-1]['messages'],ensure_ascii=False)
                await switch_memory_sharing(False);await run(RECOMMEND)
                await page.get_by_text('Đề xuất chung, không có ghi chú.',exact=True).last.wait_for()
                assert POTTERY not in json.dumps(calls[-1]['messages'],ensure_ascii=False)
                assert not fatal,fatal
                print('PASS: authorized matching listening note enters the real new request, unrelated and Auto notes stay out; switching off returns to generic.')
                print('PASS: real Auto commits 2 distinct typed preferences; reload/new conversations perform scoped on-device reads; private notes not sent; standalone one POST, mixed result constant; real deletion invalidates the old view, fresh lookup honest empty.')
                return
            if quiet_width:
                await host.click()
                activity=page.get_by_test_id('dj-auto-memory-announcer')
                receipt=page.get_by_test_id('dj-auto-memory-receipt')
                async def submit(q):
                    await composer.fill(q)
                    async with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/chat/completions')):
                        await page.get_by_label('Gửi',exact=True).click()
                    await page.get_by_test_id('dj-stop-run').wait_for(state='detached')
                async def quiet():
                    assert not await receipt.count() and not (await activity.inner_text()).strip()
                await quiet()
                await submit(NO_TOOL);await quiet();assert not await notes()
                await fresh()
                await activity.evaluate("""el=>{window.holyReceiptAnnouncements=[];new MutationObserver(()=>{const text=el.textContent.trim();if(text)window.holyReceiptAnnouncements.push(text)}).observe(el,{childList:true,characterData:true,subtree:true})}""")
                await submit(ARTIST);await receipt.wait_for()
                assert await receipt.get_by_text("Đã nhớ",exact=True).count()==1 and not await suggestion.count()
                assert [n['text'] for n in await notes()]==[ARTIST]
                assert await activity.get_attribute('aria-live')=='polite'
                assert await page.evaluate('window.holyReceiptAnnouncements')==['AI đã hiểu thêm về bạn.']
                assert not await receipt.evaluate('el=>el.contains(document.activeElement)')
                assert not await page.get_by_text("Yêu cầu ghi nhớ đã được xử lý trên máy.",exact=True).count()
                assert not await page.get_by_test_id("dj-tool-receipt").count()
                bounds=await receipt.bounding_box(); assert bounds and bounds['height']<=46 and bounds['width']<235,bounds
                if screenshots:
                    await receipt.scroll_into_view_if_needed();await page.screenshot(path=str(screenshots/f"Da-nho-{quiet_width}.png"))
                await receipt.get_by_role('button',name='Đã nhớ. Xem bộ nhớ trên máy',exact=True).click()
                await page.get_by_test_id('dj-memory-panel').get_by_text(ARTIST,exact=True).wait_for()
                await page.get_by_label('Về hội thoại',exact=True).click()
                await receipt.get_by_label('Hoàn tác lưu ghi chú',exact=True).click()
                await page.get_by_text('Đã hoàn tác lưu ghi chú.',exact=True).wait_for()
                assert not await notes() and not await receipt.count()
                await fresh();await submit(STYLE);await receipt.wait_for()
                await page.reload();await host.click();await quiet();assert [n['text'] for n in await notes()]==[STYLE]
                assert not fatal,fatal
                print(f'PASS {quiet_width}px: one small committed receipt, polite once, no focus jump; no tool = none; one tap to real note, Undo removes it; reload retains the note without announcing a new save.')
                return
            # Review local notes without a provider grant, transcript entry or model call.
            await page.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));window.sessionStorage.setItem('consents-before',JSON.stringify(s.consents));s.consents=[];localStorage.setItem(k,JSON.stringify(s))}", SETTINGS)
            await page.reload()
            await host.click()
            local_sessions = "@holysic/ai/ai_dj_sessions_v1"
            original = await page.evaluate("k=>localStorage.getItem(k)", local_sessions)
            await composer.fill("DJ nhớ gì về mình?")
            await page.get_by_label("Mở ghi chú", exact=True).click()
            await page.get_by_test_id("dj-memory-panel").wait_for()
            await page.get_by_label("Về hội thoại", exact=True).click()
            await composer.fill("Hãy nhớ rằng mình thích bản mộc")
            await composer.press("Control+Enter")
            editor = page.get_by_label("Nội dung ghi chú", exact=True)
            assert await editor.input_value() == "mình thích bản mộc"
            assert not await notes() and not calls
            await page.get_by_label("Thêm ghi chú", exact=True).click()
            await page.get_by_text("Đã lưu ghi chú trên máy.", exact=True).wait_for()
            assert [n["text"] for n in await notes()] == ["mình thích bản mộc"]
            await page.get_by_label("Xoá ghi chú", exact=True).click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===0", arg=NOTES)
            assert not calls and original == await page.evaluate("k=>localStorage.getItem(k)", local_sessions)
            # Use the actual Settings confirmation rather than restoring permission fixtures.
            await page.get_by_label("Về hội thoại",exact=True).click()
            await composer.fill("First after permission grant")
            settings=page.get_by_role("button",name="Cài đặt AI & Quyền riêng tư",exact=True)
            if not await settings.is_visible():await page.get_by_test_id("dj-context-menu").click()
            await settings.click()
            await page.get_by_text("Xem và xác nhận",exact=True).click()
            await page.get_by_text("Cho phép và lưu",exact=True).click()
            await page.get_by_test_id("dj-settings-return").click()
            await page.get_by_label("Gửi",exact=True).click()
            await page.get_by_text("Fixture reply: First after permission grant",exact=True).wait_for()
            assert len(calls)==1
            # A no-tool model must not present a false permission diagnosis, even with auto-review off.
            await composer.fill(OFF_CLAIM); await page.get_by_label("Gửi",exact=True).click()
            await page.get_by_text("Xem hoặc viết ghi chú trên máy",exact=True).wait_for()
            assert not await page.get_by_text(UNTRUE,exact=True).count() and not await notes()
            await send(OFF_PROBE)
            assert await suggestion.count() == 0 and not await notes()
            await switch_suggestion_review(page, True)
            assert not await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider", SETTINGS)
            await back_to_chat()
            # Real zero-grant → Settings → existing+fresh Chats, named artist and recurring
            # context, lying no-tool model, and a slow mixed goal. All notes await a local action.
            for q in (ARTIST, STYLE, DIRECT):
                before = len(calls)
                await composer.fill(q); await page.get_by_label("Gửi",exact=True).click()
                await suggestion.wait_for()
                assert await suggestion.input_value()==(FACT if q==DIRECT else q) and not await notes()
                assert len(calls)==before+1 and not await page.get_by_text(UNTRUE,exact=True).count()
                await page.get_by_label("Bỏ qua ghi chú đề nghị",exact=True).click()
                await suggestion.wait_for(state="detached")
            # No call, no note, even when the message contains old trigger words.
            before=len(calls)
            await composer.fill(NO_TOOL);await page.get_by_label("Gửi",exact=True).click()
            await page.get_by_text("Xem hoặc viết ghi chú trên máy",exact=True).last.wait_for()
            assert len(calls)==before+1 and not await suggestion.count() and not await notes()
            for text in (TEMP,ONCE):
                await send(text)
                assert not await suggestion.count() and not await notes()
            # Direct choice is made in real Settings, independent of remote note sharing.
            await open_memory_settings(page)
            await page.get_by_test_id("dj-memory-mode-direct").click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).memory.explicitRequests==='automatic'",arg=SETTINGS)
            await back_to_chat()
            before=len(calls)
            # No manual command, no confirmation tap. Both personally expressed
            # preferences have real model-tool selection (scripted model), host-mode
            # authorization and exactly one underlying local item, or nothing.
            for literal in (ARTIST,STYLE):
                await composer.fill(literal);await page.get_by_label("Gửi",exact=True).click()
                undo=page.get_by_label("Hoàn tác lưu ghi chú",exact=True)
                await undo.wait_for()
                assert [n["text"] for n in await notes()]==[literal] and (await notes())[0].get("autoLocalOnly") is True and not await suggestion.count()
                if screenshots and literal==ARTIST:
                    await undo.scroll_into_view_if_needed()
                    await page.screenshot(path=str(screenshots/"auto-receipt.png"))
                await undo.click()
                assert not await notes()
                await fresh()
            for literal in (TEMP,ONCE):
                await send(literal)
                assert not await suggestion.count() and not await notes()
            assert len(calls)==before+4
            before=len(calls)
            await composer.fill(FAKE);await page.get_by_label("Gửi",exact=True).click()
            await suggestion.wait_for()
            assert await suggestion.input_value()==FAKE and not await notes()
            await page.get_by_label("Bỏ qua ghi chú đề nghị",exact=True).click()
            await suggestion.wait_for(state="detached")
            await composer.fill(DIRECT);await page.get_by_label("Gửi",exact=True).click()
            undo=page.get_by_label("Hoàn tác lưu ghi chú",exact=True)
            await undo.wait_for()
            assert [n["text"] for n in await notes()]==[FACT] and len(calls)==before+2
            assert not await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider",SETTINGS)
            await undo.click()
            await page.get_by_text("Đã hoàn tác lưu ghi chú.",exact=True).wait_for()
            assert not await notes() and len(calls)==before+2
            await fresh()
            before=len(calls)
            await composer.fill(MIXED); await page.get_by_label("Gửi",exact=True).click()
            await asyncio.wait_for(followup.wait(),12)
            await suggestion.wait_for()
            assert await suggestion.input_value()==MIXED_QUOTE and not await notes()
            await page.get_by_label("Bỏ qua ghi chú đề nghị",exact=True).click()
            await suggestion.wait_for(state="detached")
            release.set()
            await page.get_by_text(LEFTOVER,exact=False).first.wait_for()
            assert len(calls)==before+2 and not await notes() and not await suggestion.count()
            assert not await page.get_by_text(UNTRUE,exact=True).count()
            # A failed next provider round cannot swallow a previously accepted
            # local capability, and confirmation is still the only mutation.
            await composer.fill(LOST); await page.get_by_label("Gửi",exact=True).click()
            await page.get_by_text("Phản hồi bị ngắt. Việc lưu ghi chú do bạn quyết định trên máy.",exact=True).wait_for()
            await suggestion.wait_for()
            assert await suggestion.input_value()==LOST_QUOTE and not await notes()
            await page.get_by_label("Bỏ qua ghi chú đề nghị",exact=True).click()
            await suggestion.wait_for(state="detached")
            await fresh()
            await send(QUOTE)
            await suggestion.wait_for()
            assert await notes() == [], "a tool call must not write a note"
            assert await suggestion.input_value() == QUOTE
            row=page.get_by_test_id("dj-tool-receipt").last
            assert await row.get_attribute("aria-expanded")=="false"
            previous_calls=len(calls)
            await row.click()
            await page.get_by_text("Kiểm tra đề nghị ghi nhớ",exact=True).wait_for()
            await row.click()
            assert await row.get_attribute("aria-expanded")=="false" and len(calls)==previous_calls
            if screenshots:
                await page.get_by_test_id("dj-memory-review-card").scroll_into_view_if_needed()
                await page.screenshot(path=str(screenshots/"review.png"))
            await suggestion.fill(EDITED)
            save = page.get_by_label("Lưu ghi chú đề nghị", exact=True)
            # Synchronous duplicate activation is stricter than two spaced human taps.
            await save.evaluate("(el)=>{el.click();el.click()}")
            await suggestion.wait_for(state="detached")
            assert [n["text"] for n in await notes()] == [EDITED], "exactly the approved edit is saved"
            await page.get_by_test_id("dj-memory-saved").wait_for()
            if screenshots:
                await page.get_by_test_id("dj-memory-saved").scroll_into_view_if_needed()
                await page.screenshot(path=str(screenshots/"receipt.png"))
            await page.get_by_label("Xem bộ nhớ đã lưu", exact=True).click()
            await page.get_by_test_id("dj-memory-panel").get_by_text(EDITED, exact=True).wait_for()
            if review_only:
                assert not fatal and not await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider",SETTINGS)
                await page.reload()
                await host.click()
                await page.get_by_test_id("dj-context-menu").click(); await page.get_by_label("Điều DJ nhớ",exact=True).click()
                await page.get_by_test_id("dj-memory-panel").get_by_text(EDITED,exact=True).wait_for()
                print("PASS: disabled -> Settings opt-in -> collapsed tool receipt -> editable proposal -> double Save once -> exact note reached in one tap and still present after reload. Share remained off.")
                return
            await page.get_by_label("Về hội thoại", exact=True).click()
            assert not await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider", SETTINGS)
            await send(DISMISSED)
            await suggestion.wait_for()
            await page.get_by_label("Bỏ qua ghi chú đề nghị", exact=True).evaluate("(el)=>{el.click();el.click()}")
            await suggestion.wait_for(state="detached")
            assert [n["text"] for n in await notes()] == [EDITED], "dismiss should never save"
            # An old card was reviewed against an earlier store. Suppress storage notifications so
            # success cannot depend on eager React refresh. Preserve its edited draft for a new
            # device-local review without mutating anything or asking the model again.
            await send(STALE)
            await suggestion.wait_for()
            await suggestion.fill("I like soft piano")
            await page.evaluate("window.holdNoteEvents=true")
            side = await ctx.new_page()
            await side.goto("https://holysic.test/")
            await side.get_by_label("Nói với AI DJ", exact=True).click()
            await side.get_by_test_id("dj-context-menu").click(); await side.get_by_label("Điều DJ nhớ", exact=True).click()
            await side.get_by_label("Nội dung ghi chú", exact=True).fill("Other tab's new note")
            await side.get_by_label("Thêm ghi chú", exact=True).click()
            await side.get_by_text("Đã lưu ghi chú trên máy.", exact=True).wait_for()
            await side.close()
            cutoff = len(calls)
            await save.click()
            await page.get_by_text("Danh sách ghi chú đã thay đổi. Đề nghị cũ chưa được lưu.", exact=True).wait_for()
            assert [n["text"] for n in await notes()]==["Other tab's new note",EDITED]
            await page.get_by_text("Xem ghi chú và bản nháp", exact=True).click()
            panel = page.get_by_test_id("dj-memory-panel")
            await panel.get_by_text("Other tab's new note", exact=True).wait_for()
            assert await editor.input_value()=="I like soft piano"
            await page.get_by_label("Thêm ghi chú", exact=True).click()
            await page.get_by_text("Đã lưu ghi chú trên máy.", exact=True).wait_for()
            assert [n["text"] for n in await notes()]==["I like soft piano","Other tab's new note",EDITED]
            for note in ("I like soft piano", "Other tab's new note"):
                await panel.get_by_text(note,exact=True).locator("../..").get_by_label("Xoá ghi chú",exact=True).click()
                await panel.get_by_text(note,exact=True).wait_for(state="detached")
            await page.get_by_label("Về hội thoại",exact=True).click()
            assert len(calls)==cutoff and [n["text"] for n in await notes()]==[EDITED]
            await page.evaluate("window.holdNoteEvents=false")
            # A second same-origin app page lets us revoke via real Settings while the first
            # tab still has a stale card. This must not rely on the first tab's React state.
            await send(PENDING)
            await suggestion.wait_for()
            other = await ctx.new_page()
            await other.goto("https://holysic.test/")
            await other.get_by_label("Nói với AI DJ", exact=True).click()
            await switch_suggestion_review(other, False)
            await page.bring_to_front()
            if await save.is_visible() and await save.is_enabled():
                await save.click()
                await page.wait_for_function(
                    """()=>!document.querySelector('[aria-label="Lưu ghi chú đề nghị"]') ||
                    document.body.textContent.includes('Đề nghị này đã hết hiệu lực')"""
                )
            assert [n["text"] for n in await notes()] == [EDITED], "removed review permission must invalidate a pending Save"
            await set_review_in_settings(other, True)
            if await save.is_visible() and await save.is_enabled():
                await save.click()
                await page.wait_for_function(
                    """()=>!document.querySelector('[aria-label="Lưu ghi chú đề nghị"]') ||
                    document.body.textContent.includes('Đề nghị này đã hết hiệu lực')"""
                )
            assert [n["text"] for n in await notes()] == [EDITED], "re-enabling must not revive an old review card"
            await set_review_in_settings(other, False)
            await other.close()
            await fresh()
            await send(OFF_PROBE)
            assert not await suggestion.count()
            await fresh()
            await send("First independent request")
            assert EDITED not in json.dumps(calls[-1]), "local note was sent while sharing was off"
            await switch_memory_sharing(True)
            await send("What music should I try?")
            assert EDITED in json.dumps(calls[-1]), "explicitly shared note missing"
            before = len(calls)
            await composer.fill(MUTATION_PROBE)
            await page.get_by_label("Gửi", exact=True).click()
            await page.get_by_text("Ghi chú dùng trong lượt này đã thay đổi hoặc không đọc được.", exact=False).wait_for()
            assert len(calls) == before + 1
            await switch_memory_sharing(False)
            await send("Another separate request")
            assert EDITED not in json.dumps(calls[-1]), "revoked note was sent on a later turn"
            await page.get_by_test_id("dj-context-menu").click(); await page.get_by_label("Điều DJ nhớ", exact=True).click()
            await page.get_by_label("Xoá ghi chú", exact=True).click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===0", arg=NOTES)
            assert not fatal, fatal
            print("PASS: inactive by default → actual local-review opt-in → editable suggestion → exactly one user-approved note; dismiss writes nothing; "
                  "stale Save rejected after local review is disabled; separately private until sharing is enabled, withheld after revocation, deleted on demand.")
        except Exception:
            if "page" in locals():
                print("Mock provider message tails:", [b["messages"][-1] for b in calls], flush=True)
                print("Browser errors:", fatal, flush=True)
                print("Visible UI:", (await page.locator("body").inner_text())[-1300:], flush=True)
            raise
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export_dir", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument('--review-only', action='store_true', help='Run the review, one-tap inspection and persistence journey only')
    parser.add_argument('--quiet-width',type=int,choices=(320,390),help='Check a committed automatic receipt and its negative controls')
    parser.add_argument('--recall',action='store_true',help='Verify on-device semantic recall across conversations')
    parser.add_argument('--screenshots',type=Path)
    options = parser.parse_args()
    if options.screenshots:options.screenshots.mkdir(parents=True,exist_ok=True)
    asyncio.run(exercise(options.export_dir.resolve(), options.chromium, options.review_only, options.screenshots, options.quiet_width, options.recall))
