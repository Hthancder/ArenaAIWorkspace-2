"""Home Quick Picks × local files: fresh import and stable identity after rename.
Uses a private browser context with synthetic WAVs only; all non-fixture traffic is aborted.
"""
import argparse
import os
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

async def exercise(browser, root, offline, rename, mode="direct"):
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
        names=[ORIGINAL,'Dòng sông','Mây xanh']
        if mode in ('large','visible'):
            names.extend(f'Khúc {i:02d}' for i in range(1,16))
        await (await chooser.value).set_files([
            {'name':name+'.wav','mimeType':'audio/wav','buffer':audio()}
            for name in names])
        await text(ORIGINAL).wait_for()
        if mode!='direct':
            # A newer small selection must not be reported as part of the three-file batch.
            async with page.expect_file_chooser() as second:
                await label('Thêm bài từ Tệp').click()
            await (await second.value).set_files([dict(name='Nhập riêng.wav',mimeType='audio/wav',buffer=audio())])
            await text('Nhập riêng').wait_for()
        target = ORIGINAL
        if rename:
            await label('Tuỳ chọn '+ORIGINAL).click()
            await text('Đổi tên tệp').click()
            rename_field = text('Đổi tên tệp').locator('..').locator('input')
            await rename_field.wait_for()
            assert await rename_field.input_value() == ORIGINAL
            await rename_field.fill(NEW_NAME)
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
        if mode=='direct':
            selected = picks.get_by_text(target, exact=True).first
            await selected.wait_for()
            assert await page.evaluate('starts.length') == 0
            await selected.click()
        else:
            await picks.get_by_role('button').first.click()
            if offline:
                await text('Xem đợt nhập').click(timeout=5000)
            else:
                await text('Cùng đợt nhập').wait_for(timeout=5000)
            group=page.get_by_test_id('quick-batch-list')
            if mode=='large':
                # Delay page 2. Collapsing the list must invalidate the result.
                await page.evaluate('''() => {
                  const orig = window.fetch;
                  const wait = new Promise(resolve => window.resumeProbe = resolve);
                  window.fetch = async (url,...args) => {
                    if (String(url).startsWith('blob:')) { window.probing=true; await wait; }
                    return orig(url,...args);
                  };
                }''')
                await group.get_by_text('Xem thêm',exact=True).click()
                await page.wait_for_function('window.probing===true')
                await text('Cùng đợt nhập').click()
                await group.wait_for(state='hidden')
                await page.evaluate('window.resumeProbe()')
                await text('Xem đợt nhập').click()
                await group.get_by_text('Xem thêm',exact=True).click()
                await group.get_by_text(ORIGINAL,exact=True).wait_for()
            if mode=='visible':
                assert await group.get_by_role('button').count()==17  # 16 songs + Show more
                assert await page.get_by_test_id('quick-play-visible').get_attribute('aria-label')=='Phát 16 bài đang hiện'
            else:
                assert await group.get_by_role('button').count()==len(names)
            assert 'Không rõ nghệ sĩ' not in await group.inner_text()
            assert await page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            assert 'Nhập riêng' not in await group.inner_text()
            assert await page.evaluate('starts.length') == 0
            if mode=='batch' and not offline and os.getenv('BATCH_SCREEN'):
                await page.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden')
                await page.wait_for_timeout(900)
                await page.screenshot(path=os.environ['BATCH_SCREEN'])
            if mode=='dismiss':
                await page.evaluate('''() => {
                  const orig=window.fetch;
                  const wait=new Promise(resolve=>window.resumePlay=resolve);
                  window.fetch=async(url,...a)=>{
                    if(String(url).startsWith('blob:')){window.pendingPlay=true;await wait;}
                    return orig(url,...a);
                  };
                }''')
            if mode=='missing':
                await page.evaluate("""() => {
                  const orig=window.fetch;
                  window.fetch=(url,...args)=>String(url).startsWith('blob:') ?
                    Promise.reject(new Error('file missing')) : orig(url,...args);
                }""")
            if mode=='visible':
                await page.get_by_test_id('quick-play-visible').click()
            else:
                await group.get_by_text(target,exact=True).click()
            if mode=='dismiss':
                await page.wait_for_function('window.pendingPlay===true')
                await label('Đóng').click()
                await group.wait_for(state='hidden')
                await page.evaluate('window.resumePlay()')
                await page.wait_for_timeout(700)
                assert await page.evaluate('starts.length')==0
                assert not await page.evaluate('k=>JSON.parse(localStorage.getItem(k))?.queue?.length',SESSION)
                assert not errors,errors
                print('PASS: closing before verification cancels playback and queue change',flush=True)
                return
            if mode=='missing':
                await group.wait_for(state='hidden')
                await text('Chưa có bài nghe ngoại tuyến').wait_for()
                assert await page.evaluate('starts.length') == 0
                assert not errors, errors
                print('PASS: no fallback if a local file disappears',flush=True)
                return
        await page.wait_for_function('starts.some(x=>!x.paused&&!x.muted&&x.currentTime>0)')
        await page.wait_for_function('k=>JSON.parse(localStorage.getItem(k)||"null")?.queue?.length',arg=SESSION)
        state = await page.evaluate('k=>JSON.parse(localStorage.getItem(k))',SESSION)
        current = state['queue'][state['index']]
        if mode=='visible':
            assert state['index']==0 and current['localIdentity']
            assert [t['title'] for t in state['queue']]==list(reversed(names))[:16]
            assert not errors,errors
            print('PASS: one tap plays exactly the visible 16 rows, in order',flush=True)
            return
        assert current['source']=='local' and current['id']=='lf:'+ORIGINAL+'.wav',current
        assert current['title']==target and current['localIdentity']
        if mode!='direct':
            assert len(state['queue'])==len(names)
            assert [t['title'] for t in state['queue']]==[target if n==ORIGINAL else n for n in reversed(names)]
            assert 'arrival' not in json.dumps(state)
        assert not errors, errors
        print(mode,'PASS C×F exact local selection', 'offline' if offline else 'online', 'renamed' if rename else 'original', flush=True)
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
            for mode,offline,rename in [('batch',False,False),('batch',True,True),('large',True,False),('visible',False,False),('missing',True,False),('dismiss',True,False)]:
                await exercise(browser,args.export.resolve(),offline,rename,mode)
        finally:
            await browser.close()

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium',default='/tmp/chromium')
    asyncio.run(main(parser.parse_args()))
