"""Exercise the Player entry, local planning, real audio preview, playlist save and queue commit."""
import argparse
import asyncio
import io
import mimetypes
import wave
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS


async def exercise(export, executable):
    root = export.resolve()
    audio = io.BytesIO()
    with wave.open(audio, 'wb') as out:
        out.setparams((1, 2, 8000, 0, 'NONE', ''))
        out.writeframes(bytes(32000))
    samples = []
    model_calls = []
    errors = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=executable, args=['--autoplay-policy=no-user-gesture-required'])
        ctx = await browser.new_context(viewport={'width': 375, 'height': 812}, service_workers='block')
        await ctx.add_init_script("""const originalPlay=HTMLMediaElement.prototype.play;
          window.sampleStarted=false;
          HTMLMediaElement.prototype.play=function(){
            if(this.src==='https://audio.itunes.apple.com/take.m4a')
              this.addEventListener('playing',()=>{window.sampleStarted=true},{once:true});
            if(this.src==='https://audio.itunes.apple.com/reserve.m4a')
              this.addEventListener('playing',()=>{window.comparisonAudio=this},{once:true});
            return originalPlay.apply(this,arguments);
          };""")
        page = await ctx.new_page()
        page.set_default_timeout(8500)
        page.on('pageerror', lambda e: errors.append(str(e)))

        async def route(req):
            url = urlsplit(req.request.url)
            if url.hostname == 'dj.invalid':
                model_calls.append(req.request.method)
            if url.hostname == 'audio.itunes.apple.com' and url.path in ('/take.m4a','/reserve.m4a'):
                samples.append(url.path)
                await req.fulfill(content_type='audio/wav', body=audio.getvalue(), headers={'Access-Control-Allow-Origin': '*'})
                return
            if url.hostname == 'holysic.test':
                if url.path == '/seed':
                    await req.fulfill(content_type='text/html', body='fixture')
                    return
                file = (root / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if file.is_relative_to(root) and file.is_file():
                    await req.fulfill(path=file, content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')
                    return
            await req.abort()

        await ctx.route('**/*', route)
        await page.goto('https://holysic.test/seed')
        await page.evaluate("""data => {
          for (const [key,value] of Object.entries(data)) localStorage.setItem(key, JSON.stringify(value));
          const song=(id,title,artist,durationSec) => ({id,title,artist,durationSec,source:'itunes',artworkUrl:''});
          const one=song('itunes-11','Afterglow','June',180);
          one.streamUrl='https://audio.itunes.apple.com/take.m4a';
          const queue=[song('itunes-10','Opener','May',200),one,song('itunes-12','You Again','June',240),
            song('itunes-13','Blue Window','River',225),{...one,title:'Afterglow (repeat)'},
            {...song('itunes-16','Reserve','June',245),streamUrl:'https://audio.itunes.apple.com/reserve.m4a'},
            song('itunes-17','You Again (Live)','June',306)];
          const liked=[song('itunes-14','Pacific','North',210),{...song('itunes-15','Unmeasured','West',400),durationEstimated:true}];
          localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue,index:0,positionSec:8,repeat:'OFF',shuffle:false}));
          localStorage.setItem('@holysic/liked_tracks_v1',JSON.stringify(liked));
        }""", {k:v for k,v in seed().items() if k==SETTINGS or 'custom_provider' in k})
        await page.goto('https://holysic.test/')
        await page.get_by_text('Bỏ qua',exact=True).click()
        await page.get_by_label('Nói với AI DJ',exact=True).click()
        composer = page.get_by_label('Tin nhắn cho DJ',exact=True)
        await composer.fill('Hàng chờ còn bao lâu?')
        await page.get_by_label('Tính trên máy',exact=True).click()
        await page.get_by_text('Các bài sau bài hiện tại: 22:56 đã biết.',exact=True).wait_for()
        await composer.fill('So sánh bản thu 30 phút')
        await page.get_by_label('Mở so sánh',exact=True).click()
        await page.get_by_test_id('session-studio').get_by_role('button',name='30 phút',exact=True).wait_for()
        await page.get_by_test_id('session-studio').get_by_text('So sánh bản thu',exact=True).wait_for()
        await page.get_by_test_id('session-studio').get_by_text('6 bài · 23:26',exact=True).wait_for()
        assert not model_calls, model_calls
        await page.get_by_label('Về trình phát',exact=True).click()
        await page.get_by_test_id('open-listening-session').click()
        studio = page.get_by_test_id('session-studio')
        rows = studio.get_by_test_id('session-track')
        # Both ends of the screen must be visible together, before browser auto-scroll
        # can accidentally mask a displaced modal when activating a later control.
        await page.wait_for_function("""()=>{const r=document.querySelector('[data-testid="session-studio"]')?.getBoundingClientRect();
            return r && r.x>=0 && r.y>=0 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1}""")
        assert await rows.count() == 5
        assert 'Blue Window' in await rows.nth(1).inner_text()
        await studio.get_by_role('button', name='15 phút',exact=True).click()
        assert await rows.count() == 4
        field = studio.get_by_label('Chỉnh phiên nghe bằng lời')
        await field.fill('Đổi bài thứ ba dài hơn')
        queue_before = await page.evaluate("localStorage.getItem('@holysic/playback_session_v1')")
        await studio.get_by_role('button', name='Ưu tiên bài thích',exact=True).click()
        await studio.get_by_text('Danh sách đã đổi · Chọn lại You Again',exact=True).wait_for()
        await field.press('Enter')
        assert await field.input_value() == 'Đổi bài thứ ba dài hơn'
        assert not await studio.get_by_test_id('session-replacements').count()
        await studio.get_by_text('Danh sách đã đổi · Chọn lại You Again',exact=True).click()
        await studio.get_by_text('Xem bài thay',exact=True).click()
        preview = studio.get_by_test_id('session-replacements')
        await preview.get_by_text('Reserve',exact=True).wait_for()
        await preview.get_by_text('Dùng bản này',exact=True).click()
        assert 'Reserve' in await rows.nth(2).inner_text()
        await studio.get_by_text('Hoàn tác đổi bài',exact=True).click()
        await field.fill('Replace track 3 with a longer song')
        await field.press('Enter')
        await preview.get_by_text('Dùng bản này',exact=True).click()
        await studio.get_by_label('Bỏ khỏi phiên: Reserve',exact=True).click()
        await studio.get_by_label('Chọn bài thay cho Pacific',exact=True).click()
        assert not await preview.get_by_label('So sánh với Reserve',exact=True).count()
        await preview.get_by_text('Giữ bài cũ',exact=True).click()
        await studio.get_by_text('Khôi phục bản nháp ban đầu (1)').click()
        await field.fill('Replace track 3 with a shorter song')
        await field.press('Enter')
        await studio.get_by_text('Chưa có bài thay phù hợp trong hàng chờ hoặc Yêu thích.',exact=True).wait_for()
        await field.fill('')
        assert await page.evaluate("localStorage.getItem('@holysic/playback_session_v1')") == queue_before
        assert not model_calls and not samples
        assert 'Pacific' in await rows.first.inner_text()
        await studio.get_by_label('Bỏ khỏi phiên: You Again').click()
        assert await rows.count() == 4 and 'Reserve' in await rows.last.inner_text()
        await studio.get_by_text('Khôi phục bài đã bỏ (1)').click()
        assert await rows.count() == 4
        opener = studio.get_by_label('Chọn bài thay cho You Again')
        await opener.click()
        comparison = studio.get_by_test_id('session-replacements')
        await comparison.get_by_label('So sánh với You Again (Live)',exact=True).click()
        await comparison.get_by_text('Vượt quỹ 0:21',exact=True).wait_for()
        assert await comparison.get_by_role('button',name='Dùng bản này',exact=True).is_disabled()
        assert await comparison.get_by_text('Chưa xác minh hai phiên bản có cùng bản thu',exact=True).is_visible()
        assert not samples and not model_calls
        await comparison.get_by_text('Giữ bài cũ',exact=True).click()
        await page.wait_for_function("document.activeElement.getAttribute('aria-label') === 'Chọn bài thay cho You Again'")
        await opener.click()
        await comparison.get_by_label('So sánh với Reserve',exact=True).click()
        await comparison.get_by_text('Vừa quỹ · còn 0:40',exact=True).wait_for()
        await page.set_viewport_size({'width':320,'height':700})
        box = await comparison.bounding_box()
        assert box and box['x']>=0 and box['x']+box['width']<=320
        assert not samples
        await comparison.get_by_text('Nghe thử · Reserve',exact=True).click()
        await comparison.get_by_text('Dừng nghe thử · Reserve',exact=True).wait_for()
        await page.wait_for_function("window.comparisonAudio && !window.comparisonAudio.paused")
        await comparison.get_by_role('button',name='Dùng bản này',exact=True).click()
        await page.wait_for_function("window.comparisonAudio.paused")
        await page.wait_for_function("document.activeElement.getAttribute('aria-label') === 'Chọn bài thay cho Reserve'")
        assert 'Reserve' in await rows.nth(2).inner_text()
        await studio.get_by_text('Hoàn tác đổi bài',exact=True).click()
        assert 'You Again' in await rows.nth(2).inner_text()
        assert samples == ['/reserve.m4a'] and not model_calls
        await opener.click()
        await comparison.get_by_label('So sánh với Reserve',exact=True).click()
        await comparison.get_by_role('button',name='Dùng bản này',exact=True).wait_for()
        await ctx.set_offline(True)
        await comparison.wait_for(state='detached')
        await ctx.set_offline(False)
        await opener.wait_for()
        assert await comparison.count() == 0 and not model_calls
        await studio.get_by_label('Nghe thử Afterglow',exact=True).click()
        await page.wait_for_function("()=>Array.from(document.querySelectorAll('[aria-label]')).some(el=>el.getAttribute('aria-label')==='Nghe thử Afterglow')")
        assert samples and await page.evaluate("()=>window.sampleStarted")
        for width,height in ((320,700),(768,390),(375,812)):
            await page.set_viewport_size({'width':width,'height':height})
            box=await studio.get_by_role('button',name='Xếp phát tiếp').bounding_box()
            assert box and box['x'] >= 0 and box['x'] + box['width'] <= width + 1 and box['y']+box['height'] <= height + 1
        await studio.get_by_role('button', name='Lưu playlist',exact=True).click()
        await studio.get_by_text('Đã lưu playlist vào Thư viện.').wait_for()
        saved=await page.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/playlists_v1')).find(p=>p.name==='Ưu tiên bài thích · 15 phút')""")
        assert saved['trackIds'] == ['itunes-14','itunes-11','itunes-12','itunes-13']
        await studio.get_by_role('button', name='Xếp phát tiếp',exact=True).click()
        await studio.wait_for(state='detached')
        for i,title in enumerate(['Opener','Pacific','Afterglow','You Again','Blue Window','Afterglow (repeat)','Reserve','You Again (Live)'],1):
            await page.get_by_label(f'Xoá {title} khỏi hàng chờ, vị trí {i}',exact=True).wait_for()
        await page.get_by_text('0:08',exact=True).first.wait_for()
        assert not errors, errors
        await browser.close()
        print('PASS Player: compare over-budget and fitting recordings, explicit sample, focus restore, single-row replace/undo, no model call, durable playlist and duplicate-safe queue.')

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium',default='/tmp/chromium')
    args=parser.parse_args()
    asyncio.run(exercise(args.export,args.chromium))
