"""Offline browser regression for reviewed AI DJ memory suggestions.

Export the production web app; run with Python Playwright installed:
  python scripts/tests/ai_dj_memory_browser_smoke.py <export-dir> [--chromium <path>]
Only local exported assets and a scripted fake provider are allowed; nothing is uploaded.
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
SUGGEST = "dj-suggest-memory"


async def exercise(export, executable):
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
    calls = []
    fatal = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable, headless=True, args=["--disable-dev-shm-usage"])
        try:
            ctx = await browser.new_context(viewport={"width": 320, "height": 760}, service_workers="block")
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
                    if utterance == OFF_PROBE and suggestions_available:
                        fatal.append("The app advertised local suggestion review before opt-in or after revocation.")
                    if last["role"] == "tool" and json.loads(last["content"]).get("tool") == SUGGEST:
                        assert json.loads(last["content"])["result"] == {"status": "submitted_for_local_review"}
                    if utterance == MUTATION_PROBE:
                        assert last["role"] != "tool", "A changed note reached a later provider round"
                        await page.evaluate("k=>{const ns=JSON.parse(localStorage.getItem(k));ns[0].text='Updated preference';localStorage.setItem(k,JSON.stringify(ns))}", NOTES)
                        message = {"tool_calls": [{"id": "changed-note", "type": "function", "function": {
                            "name": SUGGEST, "arguments": json.dumps({"quote": "I prefer jazz"})}}]}
                        reason = "tool_calls"
                    elif last["role"] != "tool" and utterance in (QUOTE, DISMISSED, PENDING, STALE):
                        if not suggestions_available:
                            fatal.append("The app did not expose the suggestion tool for this allowed request.")
                        message = {"tool_calls": [{"id": f"c{len(calls)}", "type": "function", "function": {
                            "name": SUGGEST, "arguments": json.dumps({"quote": utterance})}}]}
                        reason = "tool_calls"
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
                await page.get_by_text("Fixture reply: " + text, exact=True).last.wait_for()
            async def notes():
                return await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')", NOTES)
            async def fresh():
                await page.get_by_label("Cuộc trò chuyện mới", exact=True).click()
            async def open_memory_settings(tab):
                await tab.get_by_text("Cài đặt AI & Quyền riêng tư", exact=True).click()
                await tab.get_by_text("Cá nhân hóa & ký ức", exact=True).click()
            async def set_review_in_settings(tab, enabled):
                # Stable id: the local review choice must not touch the remote sharing switch.
                toggle = tab.get_by_label("Đề nghị lưu sở thích", exact=True)
                if not await toggle.count():
                    toggle = tab.get_by_text("Đề nghị lưu sở thích", exact=True).locator("..").locator("input")
                await toggle.set_checked(enabled)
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
            # Review local notes without a provider grant, transcript entry or model call.
            await page.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));window.sessionStorage.setItem('consents-before',JSON.stringify(s.consents));s.consents=[];localStorage.setItem(k,JSON.stringify(s))}", SETTINGS)
            await page.reload()
            await host.click()
            local_sessions = "@holysic/ai/ai_dj_sessions_v1"
            original = await page.evaluate("k=>localStorage.getItem(k)", local_sessions)
            await composer.fill("DJ nhớ gì về mình?")
            await page.get_by_label("Mở ghi chú", exact=True).click()
            await page.get_by_test_id("dj-memory-panel").wait_for()
            await page.get_by_label("Điều DJ nhớ", exact=True).click()
            await composer.fill("Ghi chú DJ: Ưu tiên bản mộc")
            await composer.press("Control+Enter")
            editor = page.get_by_label("Nội dung ghi chú", exact=True)
            assert await editor.input_value() == "Ưu tiên bản mộc"
            assert not await notes() and not calls
            await page.get_by_label("Thêm ghi chú", exact=True).click()
            await page.get_by_text("Đã lưu ghi chú trên máy.", exact=True).wait_for()
            assert [n["text"] for n in await notes()] == ["Ưu tiên bản mộc"]
            await page.get_by_label("Xoá ghi chú", exact=True).click()
            await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===0", arg=NOTES)
            assert not calls and original == await page.evaluate("k=>localStorage.getItem(k)", local_sessions)
            await page.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));s.consents=JSON.parse(window.sessionStorage.getItem('consents-before'));localStorage.setItem(k,JSON.stringify(s))}", SETTINGS)
            await page.reload()
            await host.click()
            await send(OFF_PROBE)
            assert await suggestion.count() == 0 and not await notes()
            await switch_suggestion_review(page, True)
            assert not await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider", SETTINGS)
            await back_to_chat()
            await send(QUOTE)
            await suggestion.wait_for()
            assert await notes() == [], "a tool call must not write a note"
            assert await suggestion.input_value() == QUOTE
            await suggestion.fill(EDITED)
            save = page.get_by_label("Lưu ghi chú đề nghị", exact=True)
            # Synchronous duplicate activation is stricter than two spaced human taps.
            await save.evaluate("(el)=>{el.click();el.click()}")
            await suggestion.wait_for(state="detached")
            assert [n["text"] for n in await notes()] == [EDITED], "exactly the approved edit is saved"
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
            await side.get_by_label("Điều DJ nhớ", exact=True).click()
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
            await page.get_by_label("Điều DJ nhớ",exact=True).click()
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
            await page.get_by_label("Điều DJ nhớ", exact=True).click()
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
    options = parser.parse_args()
    asyncio.run(exercise(options.export_dir.resolve(), options.chromium))
