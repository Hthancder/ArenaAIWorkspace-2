"""Local audio and sidecar lyrics, with network requests intercepted."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from lyrics_editor_integrity_smoke import HOST, FILENAME, TITLE, ID, wav

LINES=['Mai qua phố nhỏ', 'Đường về, bên hiên', 'Bóng mây trên đồi', 'Chiều còn nắng', 'Gió nghiêng bên thềm',
       'Hẹn nhau mùa sau', 'Mùa mưa đã tới', 'Sáng nay trời xanh', 'Một hôm bên sông', 'Đường về bên hiên', 'Đêm nghe mưa rơi']
async def run(browser, root, plain, width, before, output):
        raw='\n'.join(('' if plain else f'[00:{i*5:02d}.00]')+line for i,line in enumerate(LINES))
        ctx=await browser.new_context(viewport={'width':width,'height':568 if width==320 else 763 if width==402 else 844},service_workers='block')
        attempts,errors=[],[]
        prefs=dict(lyricsOffsets={ID:1500},launchAnimation='off',language='vi')
        await ctx.add_init_script("""localStorage.setItem('@holysic/preferences_v1',%s);
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement)window.music=this;return play.apply(this,arguments)};""" % json.dumps(json.dumps(prefs)))
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname==urlsplit(HOST).hostname:
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            attempts.append(unquote(r.request.url)+' '+(r.request.post_data or ''))
            await r.abort()
        await ctx.route('**/*',route)
        async def setup(play):
            p=await ctx.new_page();p.set_default_timeout(10000);p.on('pageerror',lambda x:errors.append(str(x)));await p.goto(HOST)
            skip=p.get_by_text('Bỏ qua',exact=True);await skip.or_(p.get_by_label('Lối tắt và tuỳ chỉnh trang chủ',exact=True)).first.wait_for()
            if await skip.is_visible():await skip.click()
            await p.get_by_role('tab',name='Thư viện',exact=True).click()
            await p.get_by_label('Nhạc trên máy',exact=True).click()
            async with p.expect_file_chooser() as chooser:await p.get_by_text('Chọn tệp…',exact=True).click()
            files=[dict(name=FILENAME,mimeType='audio/wav',buffer=wav())]
            files.append(dict(name=FILENAME[:-4]+'.lrc',mimeType='text/plain',buffer=raw.encode('utf-8')))
            await (await chooser.value).set_files(files)
            await p.get_by_label('Quay lại',exact=True).click()
            await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
            await p.get_by_placeholder('Bài hát, nghệ sĩ, album…',exact=True).fill(FILENAME)
            row=p.get_by_test_id('search-device-import')
            if play:
                await row.get_by_text(TITLE,exact=True).click()
                await p.wait_for_function('window.music && music.duration===120 && !music.paused && music.currentTime>0')
            return p
        p=await setup(True)
        close=p.get_by_label('Thu nhỏ trình phát',exact=True)
        if not await close.is_visible():
            await p.get_by_test_id('mini-player').click()
        await close.wait_for()
        await expect(close).to_be_in_viewport()
        await p.wait_for_timeout(900)
        await p.get_by_role('button',name='Lời nhạc',exact=True).last.click()
        await p.get_by_label('Đổi hoặc sửa lời bài hát',exact=True).wait_for()
        await p.wait_for_timeout(3100)
        if output:await p.screenshot(path=output+str(width)+'-player.png')
        print('toolbar',await p.get_by_label('Đổi hoặc sửa lời bài hát',exact=True).bounding_box())
        if plain:
            scroller=await p.get_by_text(LINES[3],exact=True).last.evaluate_handle('''el=>{
              while (el && !['auto','scroll'].includes(getComputedStyle(el).overflowY)) el=el.parentElement;
              el.scrollTop=245;
              return el;
            }''')
            await p.wait_for_timeout(5200)
            top=await scroller.evaluate('el=>el.scrollTop')
            print('Plain reading after 5s',top)
            if not before:assert top>=225
        if before:
            assert not await p.get_by_label('Tìm trong lời',exact=True).count()
            print('BASELINE no in-song search')
            await ctx.close()
            return
        start=p.get_by_test_id('lyrics-find-open')
        await expect(start).to_be_in_viewport()
        badge=await p.get_by_label('Đổi hoặc sửa lời bài hát',exact=True).bounding_box()
        find=await start.bounding_box()
        assert abs((badge['y']+badge['height']/2)-(find['y']+find['height']/2)) < 1
        assert badge['x']+badge['width'] <= find['x'] and find['x']+find['width'] <= width
        await ctx.set_offline(True)
        if width==320:
            await p.get_by_role('dialog').get_by_label('Tạm dừng',exact=True).click()
            await p.wait_for_function('music.paused')
        pos=await p.evaluate('music.currentTime');print('clock',await p.evaluate('[music.currentTime,music.duration,music.paused, music instanceof HTMLAudioElement]'))
        if output:await p.screenshot(path=output+str(width)+('-plain' if plain else '-timed')+'-pane.png')
        await start.click()
        query=p.get_by_test_id('lyrics-find-input')
        await query.fill('private_nonmatch_7788')
        await expect(p.get_by_text('Không tìm thấy câu này. Thử ít từ hơn.',exact=True)).to_be_visible()
        await p.get_by_label('Xóa từ tìm',exact=True).click()
        await expect(query).to_have_value('')
        await query.fill('DUONG   ve ben hien')
        await expect(p.get_by_text('2 kết quả',exact=True)).to_be_visible()
        first=p.get_by_test_id('lyrics-hit-1')
        second=p.get_by_test_id('lyrics-hit-9')
        await expect(first).to_contain_text(LINES[2])
        await expect(second).to_contain_text(LINES[10])
        print('rows', await first.inner_text(),await second.inner_text())
        await p.get_by_label('Đóng tìm trong lời',exact=True).click()
        await start.click()
        await expect(query).to_have_value('')
        await query.fill('đường về')
        await expect(second).to_be_visible()
        await p.wait_for_timeout(1100)
        if output:await p.screenshot(path=output+str(width)+('-plain' if plain else '-timed')+'.png')
        assert await p.evaluate('music.currentTime') < 20
        assert not await p.evaluate("JSON.stringify(localStorage).includes('private_nonmatch_7788')")
        assert not any('private_nonmatch_7788' in u for u in attempts)
        await second.click()
        await expect(query).to_have_count(0)
        await p.wait_for_timeout(550)
        now,paused=await p.evaluate('[music.currentTime,music.paused]')
        print(width,plain,pos,now,paused,errors)
        assert paused==(width==320) and not errors
        if plain:
            assert abs(now-pos)<.1
            read=p.get_by_test_id('lyrics-reading-line')
            await expect(read).to_have_text(LINES[9])
            await expect(read).to_be_in_viewport()
        elif paused:assert abs(now-46.5)<0.05
        else:assert 46.45<=now<49
        if not plain:
            # Highlighted syllables can consist of several separate text nodes.
            line=p.get_by_role('button',name=LINES[9],exact=True)
            await expect(line).to_be_in_viewport()
            if paused:await expect(line).to_have_attribute('aria-current','time')
        print('PASS lyrics lookup', width, 'plain' if plain else 'timed')
        await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        try:
            for width,plain in [(402,False),(320,False),(320,True)]:
                await run(b,a.export.resolve(),plain,width,a.before,a.output)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('export',type=Path)
    a.add_argument('--chromium',default='/tmp/chromium')
    a.add_argument('--before',action='store_true')
    a.add_argument('--output')
    asyncio.run(main(a.parse_args()))
