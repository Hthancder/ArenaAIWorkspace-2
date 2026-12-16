"""Real Chromium smoke: a Vietnamese listening question produces a *device-built* evidence card.
Run: python scripts/tests/ai_dj_listening_browser_smoke.py /path/to/expo-web-export [--chromium path]
Storage, provider and network are fixtures. No provider credentials and no external traffic.
"""
import argparse
import asyncio
import json
import mimetypes
from datetime import datetime, time, timedelta
from pathlib import Path
from urllib.parse import unquote, urlsplit
from zoneinfo import ZoneInfo
from playwright.async_api import async_playwright


async def run(root: Path, chromium: str | None):
    root = root.resolve()
    zone = ZoneInfo("Asia/Ho_Chi_Minh")
    day = datetime.now(zone).date() - timedelta(days=1)
    stamp = int(datetime.combine(day, time(20), tzinfo=zone).timestamp() * 1000)
    feature_ids = ["ai-dj", "ai-dj-search", "ai-dj-agent"]
    provider = "custom-openai-compatible"
    cats = ["prompt", "catalogue_query", "catalogue_result", "listening_history"]
    rows = [{"id": "evt-private-" + str(i), "playedAt": stamp + i * 1000, "listenedSec": sec,
             "track": {"id": f"file:///local/{i}", "title": name, "artist": "Fixture Artist", "source": "local",
                       "artworkUrl": "file:///private/art", "streamUrl": "file:///private/audio", "durationSec": 180}}
            for i, (name, sec) in enumerate([("Night Song", 73), ("Skipped Song", 1), ("Piano Night", 40)])]
    state = {
        "@holysic/history_v1": rows[::-1],
        "@holysic/ai/custom_provider_v1": {"version": 1, "label": "Test", "allowInsecureHttp": False,
            "baseUrl": "https://dj.invalid/v1", "modelId": "test", "modelMode": "manual",
            "apiFormat": "chat_completions", "models": [], "customHeaderNames": []},
        "@holysic/ai/settings_v1": {"version": 1, "masterEnabled": True, "providerProfileId": provider,
            "modelId": "test", "enabledFeatureIds": feature_ids, "remoteDataCategories": cats, "consents": [
                {"featureId": fid, "providerId": provider, "grantedAt": stamp, "policyVersion": "ai-dj-custom-endpoint-v4",
                 "categories": cs} for fid, cs in zip(feature_ids, [["prompt"], cats[:2], cats])]},
    }
    async with async_playwright() as p:
        browser = await p.chromium.launch(**({"executable_path": chromium} if chromium else {}))
        ctx = await browser.new_context(timezone_id=str(zone), viewport={"width": 430, "height": 900}, service_workers="block")
        await ctx.add_init_script("for (const [k,v] of Object.entries(" + json.dumps(state) +
                                  ")) localStorage.setItem(k,JSON.stringify(v))")
        calls, errors = [], []
        async def route(r):
            u = urlsplit(r.request.url)
            try:
                if u.hostname == "holysic.test":
                    f = (root / (unquote(u.path).lstrip("/") or "index.html")).resolve()
                    if f.is_file() and f.is_relative_to(root):
                        await r.fulfill(path=f, content_type=mimetypes.guess_type(f.name)[0] or "application/octet-stream")
                    else:
                        await r.fulfill(status=404, body="")
                elif u.hostname == "dj.invalid" and u.path == "/v1/chat/completions":
                    hdr = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS",
                           "Access-Control-Allow-Headers": "*"}
                    if r.request.method == "OPTIONS":
                        await r.fulfill(status=204, headers=hdr); return
                    b = r.request.post_data_json
                    w = json.dumps(b)
                    assert not any(x in w for x in ["evt-private-", "file:///", str(stamp), "Skipped Song"])
                    calls.append(b)
                    if len(calls) == 1:
                        assert "dj-recall-listening-day" in [x["function"]["name"] for x in b["tools"]]
                        reply = {"choices": [{"finish_reason": "tool_calls", "message": {"tool_calls": [
                            {"id": "c1", "type": "function", "function": {"name": "dj-recall-listening-day", "arguments": "{}"}}]}}]}
                    else:
                        assert len(calls) == 2
                        evidence = json.loads([m for m in b["messages"] if m["role"] == "tool"][-1]["content"])["result"]
                        assert evidence["date"] == day.isoformat() and evidence["playCount"] == 2
                        assert [t["title"] for t in evidence["tracks"]] == ["Night Song", "Piano Night"]
                        # Deliberately incorrect model prose must not replace the device evidence.
                        reply = {"choices": [{"finish_reason": "stop", "message": {"content": json.dumps(
                            {"reply": "Mock claim: 99 concert plays.", "searched": False, "toolCallCount": 1}, ensure_ascii=False)}}]}
                    await r.fulfill(headers=hdr, json=reply)
                else:
                    await r.abort()
            except Exception as exc:
                errors.append(str(exc)); await r.abort()
        await ctx.route("**/*", route)
        page = await ctx.new_page()
        page.set_default_timeout(12_000)
        try:
            await page.goto("https://holysic.test/")
            await page.get_by_text("Bỏ qua", exact=True).click()
            await page.get_by_label("Nói với AI DJ", exact=True).click()
            await page.get_by_label("Tin nhắn cho DJ", exact=True).fill("Hôm qua mình đã nghe những bài gì?")
            await page.get_by_label("Gửi", exact=True).click()
            expected = (f"Lịch sử đang lưu ghi nhận 2 lượt nghe đủ thời lượng vào {day.isoformat()}: "
                        "Night Song · Fixture Artist; Piano Night · Fixture Artist.")
            await page.get_by_text(expected, exact=True).wait_for()
            assert await page.get_by_text("Mock claim: 99 concert plays.", exact=False).count() == 0
            await page.get_by_text("Lịch sử đang lưu trên máy · " + day.isoformat(), exact=True).wait_for()
            for title in ["Night Song", "Piano Night"]:
                await page.get_by_text(title + " · Fixture Artist", exact=False).last.wait_for()
            assert len(calls) == 2 and not errors, errors
            print("PASS: real Chromium, Vietnamese request → opted-in local day → two chronological rows and device-built evidence; unqualified play omitted.")
        except BaseException:
            if errors: print("Offline fixture failures:", errors)
            raise
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("web_export", type=Path)
    parser.add_argument("--chromium")
    a = parser.parse_args()
    asyncio.run(run(a.web_export, a.chromium))
