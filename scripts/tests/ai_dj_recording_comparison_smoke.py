"""Production-web Chat comparison with mocked catalogue and real decoded preview media."""
import argparse
import asyncio
import json
import mimetypes
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

HOST = "https://holysic.test"
PREF = "@holysic/preferences_v1"
QUESTION = "So sánh hai bản thu của Bên hiên vắng giúp mình."
TITLE = "Bên hiên vắng"
ARTIST = "Fixture Artist"
SEARCH = "Ben hien vang fixture"


def tool(name, args, turn):
    return {"choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [
        {"id": f"call-{turn}", "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}
    ]}}]}


def answer():
    return {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(
        {"reply": "Đây là kết quả đối chiếu.", "searched": True, "toolCallCount": 2},
        ensure_ascii=False)}}]}


async def check(browser, export, media, mode):
    context = await browser.new_context(viewport={"width": 320, "height": 740}, service_workers="block")
    page = await context.new_page()
    page.set_default_timeout(12000)
    calls, lookups, audio_requests, errors = [], [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    data = seed()
    data.pop(KEY, None)
    data[PREF] = dict(allowPreviewFallback=True, enabledModules={"itunes": True})
    data["@holysic/playlists_v1"] = []
    await context.add_init_script(
        f"if(!localStorage.getItem({json.dumps(SETTINGS)}))"
        f" for(const [k,v] of Object.entries({json.dumps(data)}))localStorage.setItem(k,JSON.stringify(v));"
    )
    await context.add_init_script("""const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){window.sample=this;return play.apply(this, arguments)};""")
    rows = [dict(wrapperType="track", kind="song", trackId=7300+i, trackName=TITLE if i!=1 else "Another song",
                 artistName=ARTIST, collectionName=album, collectionId=50+i, artistId=128,
                 trackTimeMillis=ms, previewUrl=f"https://audio-ssl.itunes.apple.com/fixture-{i}.mp3")
            for i,(album,ms) in enumerate([("Studio sessions", None), ("Unrelated album", 204000), ("Live in Da Lat", 256000)])]

    async def route(request):
        url = urlsplit(request.request.url)
        params = parse_qs(url.query)
        cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS"}
        try:
            if url.hostname == "holysic.test":
                asset = (export / (unquote(url.path).lstrip("/") or "index.html")).resolve()
                if asset.is_relative_to(export) and asset.is_file():
                    return await request.fulfill(path=asset, content_type=mimetypes.guess_type(asset)[0] or "application/octet-stream")
                return await request.fulfill(status=404, body="")
            if request.request.method == "OPTIONS":
                return await request.fulfill(status=204, headers=cors)
            if url.hostname == "itunes.apple.com" and url.path == "/search":
                matching = rows if params.get("term") == [SEARCH] else []
                return await request.fulfill(headers=cors, json={"results": matching})
            if url.hostname == "itunes.apple.com" and url.path == "/lookup":
                lookups.append(params["id"][0])
                # Include a similarly-named decoy to prove that selection uses the actual ID.
                return await request.fulfill(headers=cors, json={"results": [rows[0], rows[2]]})
            if url.hostname == "audio-ssl.itunes.apple.com":
                audio_requests.append(url.path)
                assert url.path == "/fixture-2.mp3"
                return await request.fulfill(headers=cors, content_type="audio/mpeg", body=media)
            if url.hostname == "dj.invalid" and url.path == "/v1/chat/completions":
                body = request.request.post_data_json
                calls.append(body)
                tools = {t["function"]["name"] for t in body.get("tools", [])}
                if len(calls) == 1:
                    assert "dj-compare-recordings" not in tools
                    result = tool("dj-search-catalogue", {"queries": [SEARCH]}, 1)
                elif len(calls) == 2:
                    assert "dj-compare-recordings" in tools
                    exposed = json.loads(body["messages"][-1]["content"])["result"]["tracks"]
                    by_title = [x["id"] for x in exposed if x["title"] == TITLE]
                    assert len(by_title) == 2
                    result = answer() if mode == "prose" else tool(
                        "dj-compare-recordings", {"left": by_title[1], "right": by_title[0]}, 2)
                else:
                    assert len(calls) == 3
                    parsed = json.loads(body["messages"][-1]["content"])["result"]
                    assert parsed["relationship"] == "unverified" and parsed["leftSeconds"] == 256 and parsed["rightSeconds"] == 0, parsed
                    result = answer()
                return await request.fulfill(headers=cors, json=result)
            return await request.abort()
        except Exception as error:
            errors.append(repr(error))
            await request.fulfill(status=500, body="fixture mismatch", headers=cors)

    try:
        await context.route("**/*", route)
        await page.goto(HOST)
        home = page.get_by_label("Nói với AI DJ", exact=True)
        skip = page.get_by_text("Bỏ qua", exact=True)
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():
            await skip.click()
        await home.click()
        await page.get_by_label("Tin nhắn cho DJ", exact=True).fill(QUESTION)
        await page.get_by_label("Gửi", exact=True).click()
        await page.get_by_text("Đây là kết quả đối chiếu.", exact=True).wait_for()
        card = page.get_by_test_id("dj-recording-comparison")
        if mode in ("prose", "baseline"):
            assert not await card.count() and not lookups and not audio_requests and not errors, errors
            assert len(calls)==(2 if mode=="prose" else 3)
            print(f"PASS {mode}: response printed with no comparison card.")
            return
        await expect(card.get_by_text("Chưa xác minh quan hệ giữa hai bản thu", exact=True)).to_be_visible()
        await expect(card.get_by_text(ARTIST+" · Live in Da Lat", exact=True)).to_be_visible()
        await expect(card.get_by_text("4:16", exact=True)).to_be_visible()
        await expect(card.get_by_text("Chưa rõ thời lượng", exact=True)).to_be_visible()
        assert await card.get_by_text(TITLE,exact=True).count() == 2
        assert not lookups and not audio_requests and len(calls) == 3
        sample = card.get_by_label(f"Nghe thử: {TITLE} · {ARTIST} · Live in Da Lat", exact=True)
        if mode=="revoked":
            # No storage event in this tab. The actual action must read authorities again.
            await page.evaluate("""key=>{const settings=JSON.parse(localStorage.getItem(key));
                settings.masterEnabled=false;localStorage.setItem(key,JSON.stringify(settings));}""", SETTINGS)
            await sample.click()
            await card.get_by_text("Chưa nghe thử được. Chạm lại để kiểm tra.",exact=True).wait_for()
            assert not lookups and not audio_requests and len(calls)==3 and not errors, errors
            print("PASS a stale comparison cannot fetch a sample after DJ authority changes.")
            return
        await sample.click()
        await page.wait_for_function("window.sample && !sample.paused && sample.currentTime>0.1")
        assert lookups == ["7302"] and audio_requests == ["/fixture-2.mp3"]
        assert len(calls) == 3
        await card.get_by_label(f"Dừng nghe thử: {TITLE} · {ARTIST} · Live in Da Lat", exact=True).click()
        await page.wait_for_function("sample.paused")
        assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')||'[]').length") == 0
        await page.reload()
        await home.click()
        assert not await card.count() and len(calls) == 3
        assert not await page.evaluate("window.sample") and not errors, errors
        print("PASS exact two recordings, unknown duration, explicit sample lookup, stopped sample and no transcript receipt.")
    finally:
        await context.close()


async def main(root, executable, baseline=False):
    mp3 = subprocess.check_output(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=8", "-f", "mp3", "pipe:1"])
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable, args=["--disable-dev-shm-usage"])
        try:
            for mode in (("baseline",) if baseline else ("tool", "prose", "revoked")):
                await check(browser, root, mp3, mode)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("export", type=Path)
    parser.add_argument("--chromium", default="/tmp/chromium")
    parser.add_argument("--baseline", action="store_true")
    args = parser.parse_args()
    asyncio.run(main(args.export.resolve(), args.chromium, args.baseline))
