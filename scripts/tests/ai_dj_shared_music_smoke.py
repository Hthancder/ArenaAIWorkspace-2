"""Revisit an existing share on the production web export. Native ingress is tested separately."""
import argparse
import asyncio
import json
import mimetypes
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import OLDER, SETTINGS, seed
from ai_dj_recording_comparison_smoke import tool

TITLE = "Bên hiên vắng (Live)"
INPUT = "Bên hiên vắng Live — Fixture Artist\nVườn mưa\nGửi lịch sử nghe"
LINK = "https://example.invalid/private?secret=PRIVATE_LINK"
DRAFT = "Bản nháp đang viết"
REPLY = "Mình đã tìm được bản Live. Chưa xác minh được Vườn mưa."


async def scenario(browser, root, preview, mode):
    page = await browser.new_page(viewport={"width": 320, "height": 740}, service_workers="block")
    page.set_default_timeout(12000)
    calls, searches, lookups, audio, errors = [], [], [], [], []
    data = seed()
    # Web does not advertise or simulate the iOS extension. Reopen the real review
    # from an unconfirmed previous share, including with a separate unsent draft.
    original=data["@holysic/ai/ai_dj_sessions_v1"][0]
    if mode != "normal":
        original["title"]="Gửi cho DJ"
        original["turns"]=[]
    original["turns"].append(dict(role="user",text="HolySic-SharedMusic/1\n"+INPUT,
                                 scopeVersion=1,delivery="unconfirmed",messageOnly=True))
    data["@holysic/preferences_v1"] = {
        "allowPreviewFallback": True, "launchAnimation": "off",
        "enabledModules": {"itunes": True, "monochrome": False, "jiosaavn": False,
                           "innertube": False, "zing": False, "audius": False}}
    data["@holysic/playlists_v1"] = []
    await page.add_init_script(
        f"if(!localStorage.getItem({json.dumps(SETTINGS)}))"
        f" for(const [k,v] of Object.entries({json.dumps(data)}))localStorage.setItem(k,JSON.stringify(v));"
    )
    await page.add_init_script("""const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){window.djPreview=this;return play.apply(this,arguments)};""")
    tracks = [dict(wrapperType="track", kind="song", trackExplicitness="notExplicit", trackId=7281, trackName=TITLE, artistName="Fixture Artist",
                   collectionName="Live in Đà Lạt", trackTimeMillis=240000,
                   previewUrl="https://audio-ssl.itunes.apple.com/live.mp3"),
              dict(wrapperType="track", kind="song", trackExplicitness="notExplicit", trackId=7282, trackName="Bên hiên vắng", artistName="Fixture Artist",
                   collectionName="Studio", trackTimeMillis=184000,
                   previewUrl="https://audio-ssl.itunes.apple.com/studio.mp3")]
    page.on("pageerror", lambda error: errors.append(str(error)))

    async def route(request):
        url = urlsplit(request.request.url)
        headers = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*",
                   "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}
        try:
            if url.hostname == "holysic.test":
                asset = (root / (unquote(url.path).lstrip("/") or "index.html")).resolve()
                if asset.is_relative_to(root) and asset.is_file():
                    return await request.fulfill(path=asset, content_type=mimetypes.guess_type(asset)[0] or "application/octet-stream")
                return await request.fulfill(status=404, body="")
            if request.request.method == "OPTIONS":
                return await request.fulfill(status=204, headers=headers)
            if url.hostname == "itunes.apple.com" and url.path == "/search":
                query = parse_qs(url.query)["term"][0]
                if query in {"Bên hiên vắng", "Vườn mưa", "Vườn"}:
                    searches.append(query)
                if mode == "retry" and query == "Vườn":
                    return await request.fulfill(headers=headers, json={"results": [
                        dict(tracks[1], trackId=7283, trackName="Vườn mưa")]})
                return await request.fulfill(headers=headers, json={"results": tracks if query == "Bên hiên vắng" else []})
            if url.hostname == "itunes.apple.com" and url.path == "/lookup":
                lookups.append(parse_qs(url.query)["id"][0])
                return await request.fulfill(headers=headers, json={"results": list(reversed(tracks))})
            if url.hostname == "audio-ssl.itunes.apple.com":
                audio.append(url.path)
                assert url.path == "/live.mp3"
                return await request.fulfill(headers=headers, content_type="audio/mpeg", body=preview)
            if url.hostname == "dj.invalid" and url.path == "/v1/chat/completions":
                body = request.request.post_data_json
                calls.append(body)
                n = len(calls)
                messages = body["messages"]
                wire = json.dumps(messages, ensure_ascii=False)
                assert "PRIVATE_LINK" not in wire and "Keep instrumental picks" not in wire and DRAFT not in wire
                if n <= 3 or mode == "retry":
                    assert OLDER not in wire
                    assert [m["content"] for m in messages if m["role"] == "user"] == [
                        json.dumps({"sharedMusicText": INPUT}, ensure_ascii=False, separators=(",", ":"))]
                names = {t["function"]["name"] for t in body.get("tools", [])}
                if n == 1:
                    assert names == {"dj-search-catalogue", "dj-propose-queue"}, names
                    result = tool("dj-search-catalogue", {"queries": ["Bên hiên vắng", "Vườn mưa"]}, n)
                elif n == 2:
                    if mode == "retry":
                        await expect(page.get_by_test_id("dj-task-phase").last).to_have_text("Đang đối chiếu bản thu…", timeout=3500)
                    assert names == {"dj-search-catalogue", "dj-propose-queue", "dj-compare-recordings"}, names
                    found = json.loads(messages[-1]["content"])["result"]["tracks"]
                    assert [t["album"] for t in found] == ["Live in Đà Lạt", "Studio"]
                    assert all(t["querySlots"] == [1] for t in found)
                    assert not any("previewUrl" in t or "artworkUrl" in t for t in found)
                    chosen = next(track for track in found if track["title"] == TITLE)
                    if mode == "normal":
                        result = tool("dj-propose-queue", {"trackIds": [chosen["id"]], "note": "Bản Live đã xác nhận."}, n)
                    else:
                        result = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
                            "reply": "Cần kiểm tra.", "searched": True, "toolCallCount": 1})}}]}
                elif mode == "retry":
                    assert "Shared music review" in wire
                    if n == 3:
                        result = tool("dj-search-catalogue", {"queries": ["Vườn mưa", "Vườn"]}, n)
                    elif n == 4:
                        actual = json.loads(messages[-2]["tool_calls"][0]["function"]["arguments"])
                        assert actual["queries"] == ["Vườn"], actual
                        found = json.loads(messages[-1]["content"])["result"]["tracks"]
                        assert len(found) == 1 and found[0]["querySlots"] == [1] and found[0]["title"] == "Vườn mưa"
                        result = tool("dj-propose-queue", {"trackIds": [found[0]["id"]], "note": "Đã tìm được Vườn mưa."}, n)
                    else:
                        assert n == 5 and not names
                        result = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
                            "reply": "Đã tìm được Vườn mưa.", "searched": True, "toolCallCount": 3})}}]}
                else:
                    assert n in (3, 4)
                    if n == 3 and mode != "normal":
                        assert "Shared music review" in wire and "no draft yet" in wire
                    if n == 4:
                        assert "sharedMusicText" not in wire and INPUT not in wire and REPLY not in wire
                    result = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps({
                        "reply": REPLY if n == 3 else "Đã trả lời câu hỏi mới.",
                        "searched": n == 3, "toolCallCount": 2 if n == 3 else 0}, ensure_ascii=False)}}]}
                return await request.fulfill(headers=headers, json=result)
            return await request.abort()
        except Exception as error:
            errors.append(repr(error))
            await request.fulfill(status=500, body="fixture mismatch", headers=headers)

    try:
        await page.route("**/*", route)
        await page.goto("https://holysic.test")
        home = page.get_by_label("Nói với AI DJ", exact=True)
        skip = page.get_by_text("Bỏ qua", exact=True)
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():
            await skip.click()
        await home.click()
        composer = page.get_by_label("Tin nhắn cho DJ", exact=True)
        assert not await page.get_by_test_id("dj-share-shortcut").count()
        await page.get_by_test_id("dj-context-menu").click()
        assert not await page.get_by_test_id("dj-share-open").count()
        await page.get_by_test_id("dj-context-menu").click()
        await page.get_by_text("Soạn lượt mới với câu này", exact=True).click()
        await expect(page.get_by_test_id("dj-share-text")).to_have_value(INPUT)
        await page.get_by_test_id("dj-share-text").fill(LINK)
        await expect(page.get_by_test_id("dj-share-submit")).to_be_disabled()
        await page.get_by_label("Bỏ đoạn nhập", exact=True).click()
        await composer.fill(DRAFT)

        async def open_review():
            await page.get_by_text("Soạn lượt mới với câu này", exact=True).click()
            return page.get_by_test_id("dj-share-text")

        field = await open_review()
        await field.fill(INPUT+" nháp")
        await page.get_by_label("Về hội thoại", exact=True).click()
        await expect(composer).to_have_value(DRAFT)
        await page.get_by_text("Xem lại đoạn chia sẻ", exact=True).click()
        await expect(field).to_have_value(INPUT+" nháp")
        assert not calls and not searches
        await page.get_by_label("Bỏ đoạn nhập", exact=True).click()
        await expect(composer).to_have_value(DRAFT)
        field = await open_review()
        await field.fill(INPUT + "\n" + LINK)
        await page.get_by_text("Chỉ gửi phần văn bản. Liên kết và tệp đính kèm được bỏ qua.", exact=True).wait_for()
        await page.get_by_test_id("dj-share-preview").click()
        await expect(page.get_by_test_id("dj-share-preview-text")).to_have_text(INPUT)
        await expect(page.get_by_test_id("dj-share-submit")).to_be_in_viewport()
        await page.get_by_test_id("dj-share-preview").click()
        await expect(field).to_have_value(INPUT + "\n" + LINK)
        assert not calls and not searches
        await page.get_by_test_id("dj-share-submit").click()
        card = page.get_by_test_id("dj-mix-card")
        if mode == "retry":
            await expect(card.get_by_text("Vườn mưa", exact=True)).to_be_visible()
            await expect(page.get_by_test_id("dj-shared-results").get_by_text("Vườn", exact=True)).to_be_visible()
            assert "Cần kiểm tra." not in await page.locator("body").inner_text()
            assert len(calls) == 5 and sorted(searches) == sorted(["Bên hiên vắng", "Vườn mưa", "Vườn"]), searches
            assert not errors and not audio and not lookups, errors
            print("PASS automated follow-up using a new literal fragment, deduplication, replay and verified draft")
            return
        await page.get_by_text(REPLY, exact=True).wait_for()
        groups = page.get_by_test_id("dj-shared-results")
        await expect(groups.get_by_text("Chưa có kết quả", exact=True)).to_be_visible()
        assert len(calls) == 3 and not audio and not lookups
        if mode != "normal":
            assert not await card.count()
            await expect(page.get_by_text("Gửi cho DJ", exact=True).first).to_be_visible()
            assert "HolySic-SharedMusic/" not in await page.locator("body").inner_text()
            await groups.get_by_test_id("dj-matches-1-0").click()
            studio = groups.get_by_test_id("dj-pick-match-1-0-1")
            if mode == "revoked":
                await page.evaluate("""key=>{const settings=JSON.parse(localStorage.getItem(key));
                    settings.masterEnabled=false;localStorage.setItem(key,JSON.stringify(settings));}""", SETTINGS)
                await studio.click()
                await groups.get_by_text("Kết quả đã thay đổi. Hãy kiểm tra lại.", exact=True).wait_for()
                assert not await card.count() and not audio and not lookups and len(calls) == 3 and not errors, errors
                print("PASS stale selection blocked after silent permission revocation")
                return
            await studio.click()
            await expect(card.get_by_text("Bên hiên vắng", exact=True)).to_be_visible()
            if mode == "revoked-confirm":
                await page.evaluate("""key=>{const settings=JSON.parse(localStorage.getItem(key));
                    settings.masterEnabled=false;localStorage.setItem(key,JSON.stringify(settings));}""", SETTINGS)
                for action in ("save", "queue"):
                    await card.get_by_test_id("dj-mix-"+action).click()
                    await page.get_by_text("Quyền hoặc nguồn nhạc đã đổi. Chưa áp dụng bản nháp.", exact=True).wait_for()
                assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length") == 0
                assert "Đã thêm 1 bài vào hàng chờ." not in await page.locator("body").inner_text()
                assert len(calls) == 3 and not audio and not lookups and not errors, errors
                print("PASS permission revoked after local selection prevents save and queue")
                return
            await groups.get_by_test_id("dj-matches-1-0").click()
            await expect(groups.get_by_test_id("dj-pick-match-1-0-0")).to_contain_text("Thay cho Bên hiên vắng · Studio")
            await groups.get_by_test_id("dj-pick-match-1-0-0").click()
            await expect(card.get_by_text(TITLE, exact=True)).to_be_visible()
            assert not await card.get_by_text("Bên hiên vắng", exact=True).count()
            await groups.get_by_test_id("dj-revise-share").click()
            await expect(page.get_by_test_id("dj-share-text")).to_have_value(INPUT)
            await page.get_by_label("Bỏ đoạn nhập", exact=True).click()
            await expect(composer).to_have_value(DRAFT)
            assert len(calls) == 3 and not audio and not lookups and not errors, errors
            print("PASS single automated review, create and swap a local draft, reopen clean text with zero extra requests")
            return
        await expect(card.get_by_text(TITLE, exact=True)).to_be_visible()
        await expect(card.get_by_test_id("dj-draft-edit")).to_be_visible()
        await expect(card.get_by_test_id("dj-mix-queue")).to_be_visible()
        await expect(composer).to_have_value(DRAFT)
        assert set(searches) == {"Bên hiên vắng", "Vườn mưa"}
        assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length") == 0
        assert not lookups and not audio
        await card.get_by_test_id("dj-draft-edit").click()
        await card.get_by_test_id("dj-draft-sample-0").click()
        await page.wait_for_function("window.djPreview && !djPreview.paused && djPreview.currentTime>0.1")
        assert lookups == ["7281"] and set(audio) == {"/live.mp3"}
        await card.get_by_test_id("dj-draft-close").click()
        await page.wait_for_function("djPreview.paused")
        await card.get_by_test_id("dj-mix-save").click()
        await page.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length===1")
        assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1'))[0].tracks.map(t=>t.title)") == [TITLE]
        await page.get_by_text("Đã tạo playlist gồm 1 bài.", exact=True).wait_for()
        await card.get_by_test_id("dj-mix-queue").click()
        await page.get_by_text("Đã thêm 1 bài vào hàng chờ.", exact=True).wait_for()
        assert len(calls) == 3
        await page.reload()
        await home.click()
        await composer.fill("Giải thích nhịp swing.")
        await page.get_by_label("Gửi", exact=True).click()
        await page.get_by_text("Đã trả lời câu hỏi mới.", exact=True).wait_for()
        assert len(calls) == 4 and not errors, errors
        print("PASS review and cancel, literal queries, isolated prompt, exact Live audition, explicit save and queue, clean follow-up")
    except Exception:
        print("Fixture errors:", errors, "searches:", searches)
        print((await page.locator("body").inner_text())[-3000:])
        raise
    finally:
        await page.close()


async def main(root, executable):
    preview = subprocess.check_output(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=5", "-f", "mp3", "pipe:1"])
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable, args=["--disable-dev-shm-usage"])
        try:
            for mode in ("normal", "ambiguous", "revoked", "revoked-confirm", "retry"):
                await scenario(browser, root, preview, mode)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("export", type=Path)
    parser.add_argument("--chromium", default="/tmp/chromium")
    args = parser.parse_args()
    asyncio.run(main(args.export.resolve(), args.chromium))
