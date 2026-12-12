"""Real-browser test for the compact AI settings hub. No provider calls or live credentials.
Usage: python scripts/tests/ai_dj_settings_hub_smoke.py <expo-web-export> [--chromium path]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright

DOORS = ("memory", "privacy", "connection", "behavior", "data")


async def exercise(root, chromium):
    root = root.resolve()
    assert (root / "index.html").is_file()
    data = {
        "@holysic/ai/custom_provider_v1": {
            "version": 1, "label": "Fixture", "baseUrl": "https://fixture.invalid/v1",
            "allowInsecureHttp": False, "modelMode": "manual", "modelId": "test",
            "apiFormat": "chat_completions", "models": [], "customHeaderNames": [],
        },
        "@holysic/ai/settings_v1": {
            "version": 1, "masterEnabled": True, "modelId": "test", "providerProfileId": "custom-openai-compatible",
            "enabledFeatureIds": ["ai-dj", "ai-dj-search", "ai-dj-agent"], "consents": [], "remoteDataCategories": [],
        },
        "@holysic/ai/ai_dj_memory_v1": [
            {"id": "nfixture", "text": "I prefer slow jazz", "createdAt": 1767715200000, "updatedAt": 1768579200000}
        ],
    }
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=chromium, headless=True, args=["--disable-dev-shm-usage"])
        try:
            for width, height in ((390, 844), (320, 680)):
                ctx = await browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
                denied_provider = []
                async def route(r):
                    url = urlsplit(r.request.url)
                    if url.netloc != "app.invalid":
                        if url.netloc == "fixture.invalid":
                            denied_provider.append(url.path)
                        await r.abort()
                        return
                    path = (root / (unquote(url.path).lstrip("/") or "index.html")).resolve()
                    if path.is_relative_to(root) and path.is_file():
                        await r.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
                    else:
                        await r.fulfill(status=404, body="")
                await ctx.route("**/*", route)
                await ctx.add_init_script("for(const [k,v] of Object.entries("+json.dumps(data)+")) localStorage.setItem(k,JSON.stringify(v))")
                page = await ctx.new_page()
                page.set_default_timeout(12000)
                await page.goto("https://app.invalid/", wait_until="load")
                await page.get_by_text("Bỏ qua", exact=True).click()
                await page.get_by_label("Nói với AI DJ", exact=True).click()
                await page.get_by_text("Cài đặt AI & Quyền riêng tư", exact=True).click()
                # A consent remediation deep-links straight to its matching section, not the hub.
                await page.get_by_test_id("ai-settings-detail-privacy").wait_for()
                await page.get_by_test_id("ai-settings-detail-back").click()
                hub = page.get_by_test_id("ai-settings-hub")
                await hub.wait_for()
                cta = hub.get_by_role("button", name="Xem và xác nhận", exact=True)
                assert await cta.count() == 1
                assert "I prefer slow jazz" not in await hub.inner_text()
                assert (await cta.bounding_box())["y"] < height
                for door in DOORS:
                    row = page.get_by_test_id("ai-settings-door-"+door)
                    box = await row.bounding_box()
                    assert box["height"] >= 44 and box["x"] + box["width"] <= width + 2, box
                    await row.click()
                    await page.get_by_test_id("ai-settings-detail-"+door).wait_for()
                    assert not await hub.count()
                    if door == "memory":
                        await page.get_by_text("I prefer slow jazz", exact=True).wait_for()
                        assert "đã sửa" in await page.locator("body").inner_text()
                        review = page.get_by_test_id("dj-memory-mode-review")
                        await review.click()
                        await page.wait_for_function("JSON.parse(localStorage.getItem('@holysic/ai/settings_v1')).memory.inferredPreferences === 'review'")
                        saved = await page.evaluate("JSON.parse(localStorage.getItem('@holysic/ai/settings_v1'))")
                        assert not saved["memory"].get("shareWithProvider", False) and "memory" not in saved["remoteDataCategories"]
                        await page.get_by_test_id("dj-memory-mode-off").click()
                        await page.wait_for_function("JSON.parse(localStorage.getItem('@holysic/ai/settings_v1')).memory.inferredPreferences === 'off'")
                    await page.get_by_test_id("ai-settings-detail-back").click()
                    await hub.wait_for()
                await hub.get_by_label("Tìm cài đặt AI").click()
                await hub.get_by_label("Từ khoá cài đặt AI").fill("moc thoi gian")
                assert await page.get_by_test_id("ai-settings-door-memory").count() == 1
                assert not await page.get_by_test_id("ai-settings-door-data").count()
                await hub.get_by_label("Tìm cài đặt AI").click()
                await cta.click()
                await page.get_by_text("Cho phép và lưu", exact=True).wait_for()
                recall = page.get_by_role("checkbox", name="Nhớ lại nhạc đã nghe theo ngày", exact=True)
                assert await recall.get_attribute("aria-checked") == "false"
                await recall.click()
                assert await recall.get_attribute("aria-checked") == "true"
                await page.get_by_text("Để sau", exact=True).click()
                assert not denied_provider
                await ctx.close()
                print(f"PASS {width}×{height}: five doors, back, note date, accent-free search and direct consent; no provider traffic")
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("export_dir", type=Path)
    parser.add_argument("--chromium")
    args = parser.parse_args()
    asyncio.run(exercise(args.export_dir, args.chromium))
