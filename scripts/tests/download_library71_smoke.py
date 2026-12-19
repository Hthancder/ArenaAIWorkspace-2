"""R71 Downloads: real local audio, sorted/filtered browsing, saved-parts inspection.

Run against a separate Expo Web export, then run with --before on exact R70
for matched photographs. All requests outside the fixture origin are aborted.
"""
import argparse
import asyncio
import base64
import mimetypes
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from library_listen65_smoke import AUDIO, CASE, FIXTURE, HIT, HOST, KEEP, SCALE, SEED, SETUP, wav


async def browse(browser, args, width):
    height = 568 if width == 320 else 844
    ctx = await browser.new_context(viewport={"width": width, "height": height}, has_touch=True,
                                    service_workers="block", timezone_id="Asia/Ho_Chi_Minh",
                                    reduced_motion="reduce")
    page = await ctx.new_page()
    page.set_default_timeout(16000)
    outside, errors = [], []
    page.on("pageerror", lambda err: errors.append(str(err)))
    await ctx.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      window.starts=0;const f=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
        window.activeAudio=this;this.addEventListener('playing',()=>window.starts++,{once:true});
      }return f.apply(this,arguments);}""")

    async def route(request):
        url = urlsplit(request.request.url)
        if url.hostname != urlsplit(HOST).hostname:
            outside.append(url.hostname)
            return await request.abort()
        if url.path == "/seed":
            return await request.fulfill(body="<title>Downloads fixture</title>", content_type="text/html")
        asset = (args.web / (unquote(url.path).lstrip("/") or "index.html")).resolve()
        if asset.is_relative_to(args.web) and asset.is_file():
            return await request.fulfill(path=asset, content_type=mimetypes.guess_type(asset)[0] or "application/octet-stream")
        return await request.fulfill(status=404)

    await ctx.route("**/*", route)
    library = page.get_by_test_id("scene-library")
    rows = library.get_by_test_id("download-list")
    dock = page.get_by_test_id("app-bottom-dock")
    launcher = library.get_by_test_id("download-view-launcher")
    hub = library.get_by_test_id("offline-hub")
    field = library.get_by_test_id("library-search")
    dialog = page.get_by_role("dialog").last
    first_song = rows.get_by_role("button", name=re.compile(r"^Con đường ven biển ·"))
    folder = rows.get_by_role("button", name="Xếp vào thư mục", exact=True).first
    more = rows.get_by_role("button", name="Thêm", exact=True).first

    def named(text, scope=library):
        return scope.get_by_role("button", name=text, exact=True)

    async def photo(label):
        # RN Web's orientation/theme update finishes after layout.
        await page.wait_for_timeout(380)
        await page.screenshot(path=args.out / f"{label}-{width}.png")

    async def verify_hit(control, whole=False):
        point = await control.evaluate(HIT)
        assert min(point["w"], point["h"]) >= 44 and point["hit"], point
        if whole:
            box, bottom = await control.bounding_box(), await dock.bounding_box()
            assert box and bottom and box["y"] + box["height"] <= bottom["y"], (box, bottom)
        return point

    async def touch(control, whole=False):
        point = await verify_hit(control, whole=whole)
        await page.touchscreen.tap(point["x"], point["y"])

    try:
        await page.goto(HOST + "/seed", wait_until="commit")
        audio = base64.b64encode(wav()).decode()
        covers = await page.evaluate(SEED, [10, audio])
        await page.evaluate(CASE, [covers, width, audio])
        await page.evaluate(SETUP, [covers, width])
        await page.evaluate(FIXTURE)
        await ctx.set_offline(True)
        await page.goto(HOST, wait_until="commit")
        await page.get_by_role("tab", name="Thư viện", exact=True).tap()
        await page.wait_for_timeout(1350)
        await library.get_by_text("Vọng mưa", exact=True).first.tap()
        await page.wait_for_function("window.activeAudio?.currentTime>.2")
        await page.get_by_test_id("mini-player").wait_for()
        await page.evaluate(KEEP)

        await named("Đã tải").tap()
        await rows.wait_for()
        await photo("dl-folder")
        await launcher.press("Enter")
        await named("Nhóm theo: Không nhóm", dialog).press("Enter")
        await expect(launcher).to_be_focused()
        await launcher.press("Enter")
        await named("Sắp xếp bài: Tên A–Z", dialog).press("Enter")
        await expect(launcher).to_be_focused()
        await photo("dl-sorted")
        if not args.before:
            await expect(launcher).to_contain_text("Không nhóm")
            await expect(launcher).to_contain_text("Tên A–Z")
            await verify_hit(first_song)
        await page.set_viewport_size({"width": 568, "height": 320})
        await photo("dl-wide")
        await hub.focus()
        for viewport in ({"width": width, "height": height}, {"width": 568, "height": 320}):
            await page.set_viewport_size(viewport)
            await page.wait_for_timeout(240)
            await expect(hub).to_be_focused()
        await hub.press("Enter")
        await dialog.wait_for()
        await photo("hub-wide")
        if args.before:
            await expect(dialog.get_by_text("Đang xem các phần đã lưu trên máy.", exact=True)).to_be_visible()
            await expect(dialog.get_by_role("checkbox")).to_have_count(3)
        else:
            await expect(dialog.get_by_text("Kết nối mạng để tải phần còn thiếu.", exact=True)).to_be_visible()
            await expect(dialog.get_by_role("heading", name="Phần đã lưu", exact=True)).to_be_visible()
            await expect(dialog.get_by_role("checkbox")).to_have_count(0)
            await expect(dialog.get_by_test_id("offline-start")).to_have_count(0)
            await expect(dialog.get_by_text("Con đường ven biển", exact=True)).to_be_in_viewport()
        await page.keyboard.press("Escape")
        await expect(hub).to_be_focused()

        await rows.evaluate(SCALE)
        await library.get_by_test_id("library-chrome").evaluate(SCALE)
        await photo("dl-wide-2x")
        song, bottom = await first_song.bounding_box(), await dock.bounding_box()
        point = await first_song.evaluate(HIT)
        print(f"{width}: 568×320 2× first recording y={song['y']:.1f}, dock y={bottom['y']:.1f}, hit={point['hit']}")
        if args.before:
            assert song["y"] >= bottom["y"] and not point["hit"], (song, bottom, point)
        else:
            await expect(launcher).to_contain_text("Tên A–Z")
            await expect(hub).to_have_attribute("aria-label", "Phần đã lưu")
            for target in (hub, library.get_by_test_id("download-repair-artwork"), named("Chọn bài tải"),
                           launcher, named("Trộn bài tải"), folder, more):
                await verify_hit(target, whole=True)
            await verify_hit(first_song)
            await touch(folder, whole=True)
            await expect(dialog.get_by_role("heading", name="Xếp 1 bài vào thư mục")).to_be_visible()
            await page.keyboard.press("Escape")
            await expect(dialog).to_have_count(0)
            await launcher.press("Enter")
            await expect(dialog.get_by_text("9 bài · 16.5 MB", exact=False)).to_be_visible()
            await page.keyboard.press("Escape")
            await expect(launcher).to_be_focused()

        await page.set_viewport_size({"width": width, "height": height})
        await field.fill("con duong ven bien")
        await field.blur()
        if not args.before:
            await expect(first_song).to_be_visible()
            await touch(hub)
            await expect(dialog.get_by_text("Con đường ven biển", exact=True)).to_be_visible()
            await expect(dialog.get_by_text("Vọng mưa", exact=True)).to_have_count(0)
            await page.keyboard.press("Escape")
            await expect(dialog).to_have_count(0)
        await field.fill("khong co bai nao")
        await field.blur()
        await photo("dl-none")
        await page.set_viewport_size({"width": 568, "height": 320})
        await photo("dl-none-wide")
        await expect(rows.get_by_text("Không tìm thấy trong Đã tải", exact=True)).to_be_in_viewport()
        await expect(hub).to_have_count(0)
        await expect(launcher).to_have_count(0)
        state = await page.evaluate(AUDIO)
        assert state["starts"] == 1 and not state["paused"] and all(state[k] for k in ("same","advanced","queue")), state
        assert not outside and not errors, (outside, errors)
        print(f"{width}: {state}; no requests outside fixture, no page errors")
    finally:
        await ctx.close()


async def main(args):
    args.web = args.web.resolve()
    args.out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as driver:
        browser = await driver.chromium.launch(executable_path=args.chromium,
            args=["--disable-gpu", "--disable-dev-shm-usage", "--renderer-process-limit=2"])
        try:
            for width in args.widths:
                await browse(browser, args, width)
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("web", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--chromium", required=True)
    parser.add_argument("--before", action="store_true")
    parser.add_argument("--widths", type=int, nargs="+", default=[320, 390])
    asyncio.run(main(parser.parse_args()))
