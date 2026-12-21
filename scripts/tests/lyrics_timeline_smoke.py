"""Exercise fine word timing on a playing 120-line local track, offline."""
import re
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from lyrics_editor_integrity_smoke import HOST, FILENAME, TITLE, ID, wav

async def run(browser, root, width, output):
        async def capture(name):
            if output:
                await p.screenshot(path=f'{output}-{width}-{name}.png')
        raw='[00:00.00]<00:00.00>Đường <00:00.80>về <00:01.80>bên <00:02.60>hiên <00:03.30>nhà <00:04.00>em\n'+'\n'.join(f'[{i//12:02}:{i%12*5:05.2f}]Nắng qua thềm nhà' for i in range(1,120))
        ctx=await browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},service_workers='block')
        errors=[]
        prefs=dict(minimalHintSeen=True,lyricsOffsets={ID:1500},launchAnimation='off',language='vi')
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
            await r.abort()
        await ctx.route('**/*',route)
        async def setup():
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
            await p.get_by_test_id('music-search-input').fill(FILENAME)
            row=p.get_by_test_id('search-device-import')
            await row.get_by_text(TITLE,exact=True).click()
            await p.wait_for_function('window.music && music.duration===120 && !music.paused && music.currentTime>0')
            return p
        p=await setup()
        close=p.get_by_label('Thu nhỏ trình phát',exact=True)
        if not await close.is_visible():
            await p.get_by_test_id('mini-player').click()
        await close.wait_for()
        await expect(close).to_be_in_viewport()
        await p.wait_for_timeout(900)
        await p.get_by_label('Lời nhạc',exact=True).last.click()
        await p.get_by_label('Đổi hoặc sửa lời bài hát',exact=True).wait_for()
        await p.get_by_label('Đổi hoặc sửa lời bài hát',exact=True).click()
        await p.get_by_text('Soạn lời',exact=True).last.click()
        await p.get_by_role('tab').filter(has_text='Đồng bộ').click()
        await p.wait_for_timeout(900)
        await capture('lines')
        await p.get_by_test_id('lyrics-timing-list').get_by_label(re.compile('^Đường về bên hiên')).first.click()
        await p.get_by_role('tab').filter(has_text='Theo chữ').click()
        await p.wait_for_timeout(450)
        await capture('words')
        more=p.get_by_role('button',name='Thêm công cụ',exact=True)
        await expect(more).to_be_in_viewport(ratio=1)
        bounds=await more.bounding_box()
        assert bounds['width']>=44 and bounds['height']>=44, bounds
        # Real tap without scrolling the shortcut row. Closing returns to the same word timeline.
        await p.mouse.click(bounds['x']+22,bounds['y']+22)
        await expect(p.get_by_text('Công cụ dòng',exact=True)).to_be_in_viewport()
        await capture('tools')
        await p.get_by_label('Đóng công cụ',exact=True).last.click()
        await p.get_by_label('Phóng 2 lần',exact=True).click()
        await p.get_by_label(re.compile('^bên, ')).first.click()
        await p.wait_for_timeout(350)
        await capture('sel')
        handle=p.get_by_label('Kéo để dời lúc chữ bắt đầu',exact=True)
        print('bounds',await handle.bounding_box())
        more = p.get_by_label('Thêm công cụ',exact=True).last
        await expect(more).to_be_in_viewport(ratio=0.99)
        await more.click()
        await expect(p.get_by_text('Công cụ chữ “bên”',exact=True)).to_be_in_viewport()
        glue=p.get_by_role('button',name='Dính chữ sau',exact=True)
        await glue.scroll_into_view_if_needed()
        await expect(glue).to_be_in_viewport(ratio=.95)
        await expect(p.get_by_text('Công cụ chữ “bên”',exact=True)).to_be_in_viewport()
        await capture('word-tools')
        await p.get_by_label('Đóng công cụ',exact=True).last.click()
        b = await handle.bounding_box()
        assert b['y'] + b['height'] < (await more.bounding_box())['y'] - 28

        await p.evaluate('''()=>{const m=Array.prototype.map;window.maps=0;
         Array.prototype.map=function(...args){if(this.length===6&&this[2]?.text==='bên')window.maps++;return m.apply(this,args)}}''')
        box=await handle.bounding_box()
        x,y=box['x']+11,box['y']+22
        await p.mouse.move(x,y)
        await p.mouse.down()
        for j in range(1,21):
            await p.mouse.move(x+j*1.5,y)
            await p.wait_for_timeout(24)
        count = await p.evaluate('window.maps')
        print('maps during 20 moves',count)
        assert count < 40, 'whole line reprocessed on drag'
        target = '0:02.09' if width == 320 else '0:02.04'
        if width in (320,390):
            await expect(p.get_by_text(target,exact=True).last).to_be_visible()

        await capture('drag')
        await p.mouse.up()
        await p.wait_for_timeout(350)
        chip=p.get_by_label(re.compile('^bên, ')).first
        print('after drag',await chip.get_attribute('aria-label'),errors)
        assert '01.80' not in await chip.get_attribute('aria-label')
        if width in (320,390):
            await expect(chip).to_have_attribute('aria-label', 'bên, ' + target)
        await p.get_by_label('Hoàn tác',exact=True).last.click()
        await expect(chip).to_have_attribute('aria-label',re.compile('01.80'))
        # Edit a word, switch levels immediately and verify a single undo.
        await p.get_by_role('button',name='Sửa chữ',exact=True).last.click()
        await p.get_by_role('textbox',name='Sửa chữ').fill('trên')
        await p.get_by_role('tab').filter(has_text='Theo dòng').click()
        await expect(p.get_by_test_id('lyrics-timing-list').get_by_label(re.compile('^Đường về trên hiên')).first).to_be_visible()
        await p.get_by_label('Hoàn tác',exact=True).last.click()
        line = p.get_by_test_id('lyrics-timing-list').get_by_label(re.compile('^Đường về bên hiên')).first
        await line.click()
        await p.get_by_text('Sửa chữ',exact=True).last.click()
        await p.get_by_label('Sửa dòng',exact=True).fill('Đi qua thềm nhà')
        await p.get_by_role('tab').filter(has_text='Theo chữ').click()
        await expect(p.get_by_label(re.compile('^Đi, ')).first).to_be_visible()
        await p.get_by_label('Hoàn tác',exact=True).last.click()
        await expect(chip).to_have_attribute('aria-label',re.compile('01.80'))
        assert not errors,errors
        print('PASS drag, undo, immediate word and line edit across tabs',width)
        await ctx.close()
async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        try:
            for width in a.width or [320,390]:
                await run(b,a.export.resolve(),width,a.output)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('export',type=Path)
    a.add_argument('--chromium',default='/tmp/chromium')
    a.add_argument('--width',type=int,action='append')
    a.add_argument('--output')
    asyncio.run(main(a.parse_args()))
