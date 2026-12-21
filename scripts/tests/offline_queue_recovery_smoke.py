"""Real offline Chromium audio, reconnect, and in-place queue recovery."""
import argparse
import asyncio
import base64
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from lyrics_editor_integrity_smoke import HOST, wav

SESSION = "@holysic/playback_session_v1"
DOWNLOADS = "@holysic/downloads_v1"


async def exercise(root, executable):
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=executable)
        ctx = await browser.new_context(viewport={"width": 375, "height": 812}, service_workers="block")
        page = await ctx.new_page()
        page.set_default_timeout(11000)
        errors, network_audio = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        await page.add_init_script("""const play=HTMLMediaElement.prototype.play;
          window.starts=0;
          HTMLMediaElement.prototype.play=function(){window.primary=this;window.starts++;return play.apply(this,arguments)};""")

        async def route(request):
            url = urlsplit(request.request.url)
            if url.hostname == urlsplit(HOST).hostname:
                if url.path == "/seed":
                    return await request.fulfill(content_type="text/html",body="<title>Fixture</title>")
                path = (root / (unquote(url.path).lstrip("/") or "index.html")).resolve()
                if path.is_relative_to(root) and path.is_file():
                    return await request.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or "application/octet-stream")
            if url.hostname == "media.invalid":
                network_audio.append(url.path)
            await request.abort()

        await ctx.route("**/*", route)
        await page.goto(HOST+"/seed")
        rows = [dict(id="queue-fixture-"+str(i), source="itunes", title=title, artist="Fixture", album=album, durationSec=120,
                     artworkUrl="", streamUrl=f"https://media.invalid/{i}.wav")
                for i,(title,album) in enumerate([("Current device track",""),("Same title","Studio"),
                  ("Same title","Live"),("Next device track",""),("Last online track","")])]
        await page.evaluate("""async ({rows,bytes,session,downloads})=>{
          localStorage.setItem(session, JSON.stringify({queue:rows,index:0,positionSec:0,shuffle:false,repeat:'OFF'}));
          localStorage.setItem('@holysic/preferences_v1',JSON.stringify({launchAnimation:'off',trackBanner:false}));
          const bin=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)), cache=await caches.open('holysic-offline-audio-v1'), saved={};
          for(const track of [rows[0],rows[3]]){
            await cache.put('/__holysic_offline__/'+track.id,new Response(bin,{headers:{'Content-Type':'audio/wav'}}));
            saved[track.id]={track,localUri:'blob:old',sizeBytes:bin.length,downloadedAt:Date.now()};
          }
          localStorage.setItem(downloads, JSON.stringify(saved));
        }""",dict(rows=rows,bytes=base64.b64encode(wav()).decode(),session=SESSION,downloads=DOWNLOADS))
        await page.goto(HOST)
        await page.get_by_text("Bỏ qua",exact=True).click()
        mini = page.get_by_test_id("mini-player")
        await mini.get_by_label("Phát",exact=True).click()
        await page.wait_for_function("window.primary?.currentTime>0.1")
        await mini.get_by_text("Current device track",exact=True).click()
        await page.get_by_text("Hàng chờ",exact=True).last.click()
        await page.get_by_text("Hàng chờ phát",exact=True).wait_for()
        await ctx.set_offline(True)
        card=page.get_by_test_id("queue-offline-recovery")
        await card.get_by_text("Ngoại tuyến",exact=False).wait_for()
        await page.evaluate("window.firstAudio=window.primary")
        await card.get_by_role("button",name="Nghe tiếp các bài trên máy",exact=True).click()
        await page.wait_for_function("window.primary!==firstAudio && !primary.paused && primary.currentTime>0.1")
        await page.get_by_text("4/5 · còn 1 bài",exact=True).wait_for()
        await card.get_by_role("button",name="Xem các bài đã bỏ qua khi mất mạng",exact=True).click()
        await card.get_by_text("Same title · Fixture · Studio",exact=True).wait_for()
        await card.get_by_text("Same title · Fixture · Live",exact=True).wait_for()
        restore=card.get_by_role("button",name="Đưa các bài đã bỏ qua vào phát tiếp",exact=True)
        await expect(restore).to_have_count(0)
        await ctx.set_offline(False)
        await page.evaluate("window.beforeRestore={audio:window.primary,time:window.primary.currentTime,starts:window.starts}")
        await restore.click()
        await page.get_by_text("2/5 · còn 3 bài",exact=True).wait_for()
        assert await page.evaluate("window.primary===beforeRestore.audio && !primary.paused && primary.currentTime>=beforeRestore.time && starts===beforeRestore.starts")
        assert not await restore.count()
        await page.wait_for_function("""k=>{const s=JSON.parse(localStorage.getItem(k));return s.index===1 &&
          s.queue.map(t=>t.id).join(',')==='queue-fixture-0,queue-fixture-3,queue-fixture-1,queue-fixture-2,queue-fixture-4'}""",arg=SESSION,timeout=16000)
        assert not network_audio and not errors,(network_audio,errors)
        await browser.close()
        print("PASS real offline cached playback, both editions restored in order, same active audio and position, no fallback requests.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("export", type=Path)
    parser.add_argument("--chromium", default="/tmp/chromium")
    args = parser.parse_args()
    asyncio.run(exercise(args.export.resolve(),args.chromium))
