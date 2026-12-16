"""Offline Chromium regression: 400 real Library entries, keyboard and touch.
python scripts/tests/playlist_shelf_smoke.py path/to/web-export [--chromium path/to/chromium]
"""
import argparse
import asyncio
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect


async def exercise(browser, root):
    page = await browser.new_page(viewport={"width": 320, "height": 640},
                                  has_touch=True, service_workers="block")
    errors = []
    page.on("pageerror", lambda err: errors.append(str(err)))

    async def serve(route):
        url = urlsplit(route.request.url)
        file = (root / (unquote(url.path).lstrip("/") or "index.html")).resolve()
        if url.hostname != "library.invalid" or not file.is_relative_to(root) or not file.is_file():
            return await route.abort()
        await route.fulfill(path=file, content_type=mimetypes.guess_type(file)[0] or "application/octet-stream")

    await page.route("**/*", serve)
    await page.add_init_script("""(() => {
      localStorage.setItem('@holysic/preferences_v1', JSON.stringify({language:'vi', launchAnimation:'off'}));
      const rows = Array.from({length:400}, (_,i) => {
        const song = {id:'itunes-'+(830000+i), title:'Bài '+i, artist:'Ngân Hà', source:'itunes', durationSec:180};
        return {id:'list-'+i, name:'Khoảnh khắc · '+String(i).padStart(3,'0'), createdAt:50000+i,
                updatedAt:60000+i, tracks:[song], trackIds:[song.id]};
      });
      localStorage.setItem('@holysic/playlists_v1', JSON.stringify(rows));
    })()""")
    await page.goto("https://library.invalid/")
    library = page.get_by_role("tab", name="Thư viện", exact=True)
    skip = page.get_by_text("Bỏ qua", exact=True)
    await skip.or_(library).first.wait_for()
    if await skip.is_visible():
        await skip.click()
    await library.click()
    await page.get_by_role("button", name="Danh sách phát", exact=True).click()

    by = lambda title: page.get_by_label(title, exact=True)
    label = lambda i: f"Khoảnh khắc · {i:03d}, 1 bài"
    shelf = page.get_by_test_id("library-playlist-list")
    rail = page.get_by_test_id("library-playlist-matches")
    await page.locator('[aria-label="Ghim"]').first.wait_for(state="attached")
    sort = by("Sắp xếp: Thứ tự của bạn")
    await sort.click()
    await expect(sort).to_have_attribute("aria-expanded", "true")
    await sort.click()
    await expect(sort).to_have_attribute("aria-expanded", "false")
    await by("Xem dạng Lưới").focus()
    await page.keyboard.press("Tab")
    await expect(by(label(0))).to_be_focused()
    await page.keyboard.press("Tab")
    await expect(by("Tuỳ chọn: Khoảnh khắc · 000")).to_be_focused()

    async def ends(list_view):
        await list_view.focus()
        for key, i in (("End", 399), ("Home", 0), ("End", 399)):
            await expect(list_view).to_be_focused()
            await page.keyboard.press(key)
            await expect(by(label(i))).to_be_in_viewport(ratio=0.85)
            # Chromium can make the target visible one frame before scrollend,
            # when it still ignores a new Home/End. Require the actual edge too.
            await page.wait_for_function("""([id, end]) => {
                const e = document.querySelector('[data-testid="' + id + '"]');
                const horizontal = id === 'library-playlist-matches';
                const max = horizontal ? e.scrollWidth - e.clientWidth : e.scrollHeight - e.clientHeight;
                const position = horizontal ? e.scrollLeft : e.scrollTop;
                return max > 0 && Math.abs(position - (end ? max : 0)) < 1;
            }""", arg=[await list_view.get_attribute("data-testid"), key == "End"], timeout=5000)
            await page.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
        assert await list_view.locator('[aria-label^="Khoảnh khắc · "]').count() < 100

    # Traverse the actual content, not just the endpoints. Each group must be
    # ordered and independently hit-testable above the bottom dock.
    await ends(shelf)
    await library.click()
    await expect(by(label(0))).to_be_in_viewport()
    step = await by(label(0)).evaluate("e => e.getBoundingClientRect().height")
    for first in range(0, 400, 4):
        await shelf.evaluate("(e, y) => { e.scrollTop = y }", step * first)
        await page.wait_for_function("""names => {
          let last = -1;
          return names.every(name => {
            const e = document.querySelector('[aria-label="'+name+'"]');
            if (!e) return false;
            const r=e.getBoundingClientRect(), y=r.y + r.height/2;
            if (y <= last || !e.contains(document.elementFromPoint(r.x + r.width/2, y))) return false;
            last = y; return true;
          });
        }""", arg=[label(i) for i in range(first, first + 4)], timeout=5000)
    await page.set_viewport_size({"width": 390, "height": 844})
    for name, mode in (("Gọn", "compact"), ("Lưới", "grid"), ("Danh sách", "list")):
        await library.click()
        control = by("Xem dạng " + name)
        await expect(control).to_be_in_viewport()
        await control.click()
        await expect(control).to_have_attribute("aria-selected", "true")
        await page.wait_for_function(
            "mode => JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playlistView === mode",
            arg=mode, timeout=5000,
        )
        await ends(shelf)

    query = by("Tìm trong thư viện")
    await query.fill("Khoảnh khắc")
    await ends(rail)
    await query.fill("khoanh khac 399")
    await expect(rail.locator('[aria-label^="Khoảnh khắc · "]')).to_have_count(1)
    await expect(by(label(399))).to_be_in_viewport()
    await query.fill("")
    await expect(by(label(2))).to_be_in_viewport()

    # A partial right swipe makes only this row's Pin actionable.
    cdp = await page.context.new_cdp_session(page)
    box = await by(label(2)).bounding_box()
    y = box["y"] + box["height"]/2
    for i in range(11):
        await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove" if i else "touchStart",
                                                    "touchPoints": [{"x": 50 + i * 8, "y": y}]})
    await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    pin = page.get_by_role("button", name="Ghim", exact=True)
    await expect(pin).to_have_count(1)
    await expect(pin).to_have_attribute("tabindex", "0")
    await pin.tap()
    await page.wait_for_function("""() => JSON.parse(localStorage.getItem('@holysic/playlists_v1'))
      .filter(x => x.pinnedAt).map(x => x.id).join() === 'list-2'""", timeout=5000)
    await expect(shelf.locator('[aria-label^="Khoảnh khắc · "]').first).to_have_attribute(
        "aria-label", "Khoảnh khắc · 002, đã ghim, 1 bài"
    )
    assert not errors, errors
    print("PASS 400/400 playlist hit targets, three layouts, End/Home, keyboard, search and touch pin.")


async def run(args):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium)
        try:
            await exercise(browser, args.export.resolve())
        finally:
            await browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("export", type=Path)
    parser.add_argument("--chromium")
    asyncio.run(run(parser.parse_args()))
