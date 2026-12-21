"""Home Quick Picks × local files: fresh import and stable identity after rename.
Uses a private browser context with synthetic WAVs only; all non-fixture traffic is aborted.
"""
import argparse
import asyncio
import io
import json
import mimetypes
import wave
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright

ORIGIN = 'https://holysic.test'
PREF = '@holysic/preferences_v1'
SESSION = '@holysic/playback_session_v1'
ORIGINAL = 'Chiều hạ'
NEW_NAME = 'Mưa cuối hè'

def audio():
    buf = io.BytesIO()
    with wave.open(buf,'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(1)
        f.setframerate(8000)
        f.writeframes(bytes([128])*8000*20)
    return buf.getvalue()

async def exercise(browser, root, offline, rename):
    ctx = await browser.new_context(viewport={'width':390,'height':844}, service_workers='block')
    async def serve(r):
        u = urlsplit(r.request.url)
        if u.hostname == 'holysic.test':
            if u.path == '/seed':
                return await r.fulfill(body='Test fixture', content_type='text/html')
            f = (root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',serve)
    await ctx.add_init_script("""const play = HTMLMediaElement.prototype.play;
    window.starts = [];
    HTMLMediaElement.prototype.play = function() {
      if (this.src.startsWith('blob:')) window.starts.push(this);
      return play.apply(this,arguments);
    }""")
    page = await ctx.new_page()
    page.set_default_timeout(12000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    tab = lambda name: page.get_by_role('tab', name=name, exact=True).first
    text = lambda name: page.get_by_text(name, exact=True).last
    label = lambda name: page.get_by_label(name, exact=True).last
    try:
        await page.goto(ORIGIN+'/seed')
        hidden = ['resume','picks','library','mixes','memories','charts','albums','radio','explore']
        prefs = dict(language='vi', themeMode='dark', onboarded=True, profileName='Hạ',
                     launchAnimation='off',minimalHintSeen=True,trackBanner=False,
                     autoPlaySimilar=False, resumeQueue=True,
                     homeLayout=dict(habits=True, doors=['local','liked'], order=['quick']+hidden,
                                     hidden=hidden, folded=['radio'], coverStyle='vinyl',
                                     motion=False, moods=False, insight=False))
        await page.evaluate('([k,v])=>localStorage.setItem(k,v)',[PREF,json.dumps(prefs)])
        await page.goto(ORIGIN)
        skip = text('Bỏ qua')
        await skip.or_(tab('Thư viện')).first.wait_for()
        if await skip.is_visible():
            await skip.click()
        await tab('Thư viện').click()
        await label('Nhạc trên máy').click()
        async with page.expect_file_chooser() as chooser:
            await text('Chọn tệp…').click()
        await (await chooser.value).set_files([
            {'name':name+'.wav','mimeType':'audio/wav','buffer':audio()}
            for name in [ORIGINAL,'Dòng sông','Mây xanh']])
        await text(ORIGINAL).wait_for()
        target = ORIGINAL
        if rename:
            await label('Tuỳ chọn '+ORIGINAL).click()
            await text('Đổi tên tệp').click()
            await page.get_by_role('dialog').get_by_role('textbox',name='Tên tệp mới').fill(NEW_NAME)
            await text('Lưu').click()
            await text(NEW_NAME).wait_for()
            target = NEW_NAME
        await label('Quay lại').click()
        if offline:
            await ctx.set_offline(True)
        await tab('Trang chủ').click()
        picks = page.get_by_test_id('hs-personal-c-picks')
        if offline:
            await picks.get_by_text('Có sẵn trên máy', exact=True).wait_for()
        selected = picks.get_by_text(target, exact=True).first
        await selected.wait_for()
        assert await page.evaluate('starts.length') == 0
        await selected.click()
        await page.wait_for_function('starts.some(x=>!x.paused&&!x.muted&&x.currentTime>0)')
        await page.wait_for_function('k=>JSON.parse(localStorage.getItem(k)||"null")?.queue?.length',arg=SESSION)
        state = await page.evaluate('k=>JSON.parse(localStorage.getItem(k))',SESSION)
        current = state['queue'][state['index']]
        assert current['source']=='local' and current['id']=='lf:'+ORIGINAL+'.wav',current
        assert current['title']==target and current['localIdentity']
        assert not errors, errors
        print('PASS C×F exact local selection', 'offline' if offline else 'online', 'renamed' if rename else 'original', flush=True)
    except Exception:
        print('Case', offline, rename, (await page.locator('body').inner_text())[-330:], errors, flush=True)
        raise
    finally:
        await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium,
            args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        try:
            for offline, rename in [(False, False), (True, False), (True, True)]:
                await exercise(browser,args.export.resolve(),offline,rename)
        finally:
            await browser.close()

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium',default='/tmp/chromium')
    asyncio.run(main(parser.parse_args()))
