"""Real Chromium schedule recovery after missing an occurrence while hidden."""
import argparse
import asyncio
import datetime
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed, SETTINGS

KEY = "@holysic/ai/music_schedules_v1"
LIKES = "@holysic/liked_tracks_v1"
LIBRARY = "@holysic/playlists_v1"
QUEUE = "@holysic/playback_session_v1"
HOST = "https://holysic.test"


async def exercise(root, chromium, baseline):
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=chromium)
        context = await browser.new_context(viewport={"width": 320, "height": 740},
                                            timezone_id="Asia/Ho_Chi_Minh", service_workers="block")
        page = await context.new_page()
        page.set_default_timeout(9000)
        provider_calls, errors = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))

        async def route(request):
            url = urlsplit(request.request.url)
            if url.hostname == "holysic.test":
                asset = (root / (unquote(url.path).lstrip("/") or "index.html")).resolve()
                if asset.is_relative_to(root) and asset.is_file():
                    return await request.fulfill(path=asset,content_type=mimetypes.guess_type(asset)[0] or "application/octet-stream")
            if url.hostname == "dj.invalid":
                provider_calls.append(request.request.url)
            await request.abort()

        await context.route("**/*", route)
        start = datetime.datetime(2026, 12, 12, 1, tzinfo=datetime.timezone.utc)
        clock = int(start.timestamp()*1000)
        due = clock + 60000
        first_track = dict(id="itunes-8172", source="itunes", title="Fixture recovery", artist="Fixture artist", durationSec=230, artworkUrl="")
        blocked_track = dict(first_track, id="itunes-8173", title="Excluded fixture", artist="Blocked artist")
        data = {k: v for k,v in seed().items() if k==SETTINGS or "custom_provider" in k}
        data[LIKES] = [first_track, blocked_track]
        data["@holysic/preferences_v1"] = {"blacklist": {"artists": ["Blocked artist"], "tracks": []}}
        data[KEY] = [dict(id="miss-fixture", rev=1, timing="daily", date="2026-12-12", zone="Asia/Ho_Chi_Minh",
                          time="08:01", interval=60, goal="five", limit=3, runs=0, anchor=clock,
                          nextAt=due, paused=False, expires=clock+3*86400000)]
        await page.add_init_script(f"""if(!localStorage.getItem('miss-fixture-seeded')){{
          for(const [k,v] of Object.entries({json.dumps(data)}))localStorage.setItem(k, JSON.stringify(v));
          localStorage.setItem('miss-fixture-seeded','1');
        }}
        window.scheduleHidden=false;
        Object.defineProperties(document,{{
          hidden:{{get:()=>window.scheduleHidden}},
          visibilityState:{{get:()=>window.scheduleHidden?'hidden':'visible'}}
        }});""")
        await page.clock.install(time=start)
        await page.goto(HOST)
        await page.get_by_text("Bỏ qua",exact=True).click()

        async def row():
            return await page.evaluate("k=>JSON.parse(localStorage.getItem(k))[0]", KEY)

        await page.evaluate("()=>{window.scheduleHidden=true;document.dispatchEvent(new Event('visibilitychange'));}")
        await page.clock.fast_forward(25*60000)
        assert (await row()).get("receipt") is None
        await page.evaluate("()=>{window.scheduleHidden=false;document.dispatchEvent(new Event('visibilitychange'));}")
        await page.wait_for_function("key=>JSON.parse(localStorage.getItem(key))[0].receipt?.state==='missed'",arg=KEY)
        missed = await row()
        assert missed["history"][0]["at"]==due and missed["nextAt"]==due+86400000
        playback_before = await page.evaluate("k=>localStorage.getItem(k)", QUEUE)

        await page.get_by_label("Nói với AI DJ",exact=True).click()
        await page.get_by_test_id("dj-context-menu").click()
        await page.get_by_label("Lịch DJ",exact=True).click()
        panel = page.get_by_test_id("dj-schedules")
        await panel.get_by_text("Đã bỏ lỡ",exact=False).wait_for()
        prepare = panel.get_by_role("button",name="Soạn bù ngay",exact=True)
        if baseline:
            assert not await prepare.count()
            await browser.close()
            print("PASS baseline: late foreground marks the run missed with no recovery action.")
            return

        # Withhold the local storage event, so React still knows the old source.
        await page.evaluate("([key,song])=>localStorage.setItem(key,JSON.stringify([song]))", [LIKES, blocked_track])
        await prepare.click()
        await panel.get_by_text("Chưa soạn bù được. Kiểm tra nguồn nhạc của lịch rồi thử lại.",exact=True).wait_for()
        assert await row()==missed
        await page.evaluate("([key,songs])=>localStorage.setItem(key,JSON.stringify(songs))", [LIKES, data[LIKES]])
        await prepare.click()
        await panel.get_by_text("Đã soạn bù trên máy.",exact=True).wait_for()
        await panel.get_by_text("1. Fixture recovery · Fixture artist",exact=True).wait_for()
        assert not await panel.get_by_text("Excluded fixture",exact=False).count()
        await expect(prepare).to_have_count(0)
        recovered = await row()
        assert recovered["receipt"]["recoveredFrom"]==due and recovered["receipt"]["at"]>due
        assert recovered["receipt"]["trackIds"]==["itunes-8172"]
        assert recovered["history"][0]==missed["history"][0] and recovered["history"][1]["recoveredFrom"]==due
        assert recovered["runs"]==missed["runs"] and recovered["nextAt"]==missed["nextAt"]
        assert not await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]').length",LIBRARY)
        await panel.get_by_role("button",name="Lưu playlist",exact=True).click()
        await panel.get_by_text("Đã lưu playlist.",exact=True).wait_for()
        assert await page.evaluate("k=>JSON.parse(localStorage.getItem(k)).map(p=>p.trackIds)",LIBRARY)==[["itunes-8172"]]
        assert playback_before==await page.evaluate("k=>localStorage.getItem(k)",QUEUE)
        assert not provider_calls and not errors,(provider_calls,errors)
        await browser.close()
        print("PASS late foreground, blocked-only source refusal, manual draft/playlist, original miss and next run preserved.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("export",type=Path)
    parser.add_argument("--chromium",default="/tmp/chromium")
    parser.add_argument("--baseline",action="store_true")
    args = parser.parse_args()
    asyncio.run(exercise(args.export.resolve(),args.chromium,args.baseline))
