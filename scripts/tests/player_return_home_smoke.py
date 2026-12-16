"""Real local WAV and repeated Player-to-Home transitions while playing and paused."""
import argparse
import asyncio
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright

from lyrics_editor_integrity_smoke import FILENAME, HOST, TITLE, wav

SESSION = "@holysic/playback_session_v1"


async def run(root, chromium):
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=chromium, args=['--disable-dev-shm-usage'])
        page = await browser.new_page(viewport={'width': 375, 'height': 812}, service_workers='block')
        page.set_default_timeout(12000)
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        await page.add_init_script("""const play = HTMLMediaElement.prototype.play;
          const pause = HTMLMediaElement.prototype.pause;
          window.fixturePauses=0;
          // The seeked task can be dispatched after playback has advanced under load.
          // Sample the actual media clock synchronously and require completion on that element.
          const clock=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
          const seeks=window.fixtureSeeks=new WeakMap();
          Object.defineProperty(HTMLMediaElement.prototype,'currentTime',{...clock,set(value){
            clock.set.call(this,value);
            const seek={target:value,actual:clock.get.call(this),done:false};
            seeks.set(this,seek);
            this.addEventListener('seeked',()=>{seek.done=true;},{once:true});
          }});
          HTMLMediaElement.prototype.pause = function(){
            window.fixturePauses++;window.fixturePausedAudio=this;return pause.apply(this,arguments);
          };
          HTMLMediaElement.prototype.play = function(){
            window.fixtureMusic=this;
            return play.apply(this,arguments);
          };
          if(!localStorage.getItem('@holysic/preferences_v1')){
            localStorage.setItem('@holysic/preferences_v1',JSON.stringify({themeMode:'dark',launchAnimation:'off'}));
          }""")

        async def route(request):
            url = urlsplit(request.request.url)
            path = (root / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if url.hostname == urlsplit(HOST).hostname and path.is_relative_to(root) and path.is_file():
                await request.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            else:
                await request.abort()

        await page.route('**/*',route)
        await page.goto(HOST)
        await page.get_by_text('Bỏ qua',exact=True).click()
        async def import_wav(decoy=False):
            await page.get_by_role('tab',name='Thư viện',exact=True).click()
            await page.get_by_label('Nhạc trên máy',exact=True).click()
            async with page.expect_file_chooser() as chosen:
                await page.get_by_text('Chọn tệp…',exact=True).click()
            payload=wav()
            if decoy:payload=payload[:44]+bytes(x ^ 73 for x in payload[44:])
            await (await chosen.value).set_files(dict(name=FILENAME,mimeType='audio/wav',buffer=payload))
            await page.get_by_label('Quay lại',exact=True).click()

        await import_wav()
        await page.get_by_role('tab',name='Tìm kiếm',exact=True).click()
        await page.get_by_test_id('music-search-input').fill(FILENAME)
        await page.get_by_test_id('search-device-import').get_by_text(TITLE,exact=True).click()
        await page.wait_for_function('window.fixtureMusic && !fixtureMusic.paused && fixtureMusic.currentTime>0')
        await page.get_by_role('tab',name='Trang chủ',exact=True).click()

        # The next periodic write is ten seconds away. Use the same visibility
        # event that React Native Web converts into AppState background.
        await page.wait_for_function('fixtureMusic.currentTime >= 2.5')
        await page.evaluate("""
          Object.defineProperty(document, 'visibilityState', {configurable:true, value:'hidden'});
          document.dispatchEvent(new Event('visibilitychange'));
        """)
        await page.wait_for_function(
            "key => (JSON.parse(localStorage.getItem(key))?.positionSec ?? 0) >= 2", arg=SESSION
        )
        saved = await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'null')", SESSION)
        assert saved and 2 <= saved['positionSec'] < 5, saved
        await page.reload()
        mini = page.get_by_test_id('mini-player')
        await mini.get_by_text(TITLE, exact=True).wait_for()
        assert not await page.evaluate('window.fixtureMusic && !fixtureMusic.paused')
        # Browser imports live in memory and must be reattached after a reload.
        # An early failed Play must not consume the saved offset.
        await mini.get_by_label('Phát', exact=True).click()
        await page.wait_for_timeout(320)
        assert not await page.evaluate('window.fixtureMusic && !fixtureMusic.paused')
        assert abs(await page.evaluate('k=>JSON.parse(localStorage.getItem(k)).positionSec',SESSION)-saved['positionSec'])<.35
        # Same label, header, byte count and duration, not the same recording.
        await import_wav(True)
        await page.get_by_role('tab', name='Trang chủ', exact=True).click()
        await mini.get_by_label('Phát', exact=True).click()
        await page.wait_for_timeout(900)
        assert not await page.evaluate('window.fixtureMusic')
        assert abs(await page.evaluate('k=>JSON.parse(localStorage.getItem(k)).positionSec',SESSION)-saved['positionSec'])<.35
        await page.reload()
        await mini.get_by_text(TITLE,exact=True).wait_for()
        await import_wav()
        await page.get_by_role('tab', name='Trang chủ', exact=True).click()
        await mini.get_by_label('Phát', exact=True).click()
        await page.wait_for_function(
            """offset => {
              const audio=window.fixtureMusic, seek=window.fixtureSeeks.get(audio);
              return seek?.done && !audio.paused && !audio.seeking &&
                Math.abs(seek.target-offset)<0.35 && Math.abs(seek.actual-offset)<0.35 &&
                audio.currentTime>offset+0.1;
            }""",
            arg=saved['positionSec'],
        )
        print('PASS early playback position is checkpointed on background and reopened paused; Play resumes the offset.')

        close = page.get_by_label('Thu nhỏ trình phát',exact=True)

        async def backdrop_drawable():
            await page.wait_for_function("""()=>{
              return ['app-tab-content','app-bottom-dock','mini-player'].every(id=>{
                let node=document.querySelector('[data-testid='+id+']');
                if(!node || !node.getBoundingClientRect().width || !node.getBoundingClientRect().height)return false;
                for(;node;node=node.parentElement){
                  const style=getComputedStyle(node);
                  if(style.display==='none'||style.visibility==='hidden'||Number(style.opacity)===0)return false;
                }
                return true;
              });
            }""")

        async def home_visible():
            await close.wait_for(state='hidden')
            await mini.get_by_text(TITLE,exact=True).wait_for()
            await backdrop_drawable()
            await page.get_by_label('Lối tắt và tuỳ chỉnh trang chủ',exact=True).wait_for()

        for settle in (False, True):
            await mini.get_by_text(TITLE,exact=True).click()
            await close.wait_for()
            if settle:
                await page.wait_for_timeout(800)
                await backdrop_drawable()
            await close.click()
            await home_visible()
            assert not await page.evaluate('fixtureMusic.paused')

        await mini.get_by_text(TITLE,exact=True).click()
        await close.wait_for()
        await page.wait_for_timeout(450)
        pause = page.get_by_role('dialog').get_by_label('Tạm dừng',exact=True)
        prior_pauses = await page.evaluate('fixturePauses')
        await pause.click()
        await page.get_by_role('dialog').get_by_label('Phát',exact=True).wait_for()
        await page.wait_for_function('prior=>fixturePauses>prior && fixturePausedAudio.paused',arg=prior_pauses)
        position = await page.evaluate('fixturePausedAudio.currentTime')
        await close.click()
        await home_visible()
        assert await page.evaluate('position=>fixturePausedAudio.paused && Math.abs(fixturePausedAudio.currentTime-position)<0.25',position)
        await mini.get_by_label('Phát',exact=True).click()
        await page.wait_for_function('!fixtureMusic.paused')
        assert not errors, errors
        print('PASS: Home and mini player stay drawable after quick, settled and paused Player closes; playback state is preserved.')
        await browser.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium', default='/tmp/chromium')
    args = parser.parse_args()
    asyncio.run(run(args.export.resolve(),args.chromium))
