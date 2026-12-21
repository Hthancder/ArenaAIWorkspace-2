"""Run with an Expo web export and a Chromium binary, with no external requests."""
import asyncio,json,mimetypes,os,sys
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from lyrics_editor_integrity_smoke import HOST,FILENAME,TITLE,wav
root=Path(sys.argv[1]).resolve()
async def run(browser,width):
    errors=[]
    p=await browser.new_page(viewport={'width':width,'height':844 if width>320 else 640},service_workers='block')
    p.set_default_timeout(12500)
    p.on('pageerror',lambda e:errors.append(str(e)))
    prefs=dict(themeMode='dark',launchAnimation='off',musicVideo=False,language='vi',minimalHintSeen=True,autoPlaySimilar=False,playerStyle='POSTER')
    await p.add_init_script("if(!localStorage.getItem('@holysic/preferences_v1'))localStorage.setItem('@holysic/preferences_v1',"+json.dumps(json.dumps(prefs))+");const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.music=this;return play.apply(this,arguments)}")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    async def shot(tag):
        await p.wait_for_timeout(340)
        if os.getenv('SHOT_DIR'):await p.screenshot(path=str(Path(os.environ['SHOT_DIR'])/(tag+str(width)+'.png')))
    get=p.get_by_test_id
    def button(text):return p.get_by_role('button',name=text,exact=True).last
    async def book():return await p.evaluate("JSON.parse(localStorage.getItem('@holysic/spaces_v1'))")
    async def open_spaces():
        await p.get_by_role('tab',name='HolySic',exact=True).first.click()
        await p.get_by_text('Giao diện & màu sắc',exact=True).first.click()
        await get('space-entry').click()
    async def ready():await p.wait_for_timeout(400)
    try:
        await p.route('**/*',route)
        await p.goto(HOST)
        skip=p.get_by_text('Bỏ qua',exact=True)
        await skip.wait_for()
        if width==320:
            await p.wait_for_timeout(1900)
            await skip.click(timeout=1000)
        else:await skip.click()
        if width>320:
            await p.get_by_role('tab',name='Thư viện',exact=True).click()
            await p.get_by_label('Nhạc trên máy',exact=True).click()
            async with p.expect_file_chooser() as c:await p.get_by_text('Chọn tệp…',exact=True).click()
            await (await c.value).set_files([dict(name=FILENAME,mimeType='audio/wav',buffer=wav())])
            await p.get_by_label('Quay lại',exact=True).click()
            await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
            await get('music-search-input').fill(FILENAME)
            await get('search-device-import').get_by_text(TITLE,exact=True).click()
            await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
            if not await p.get_by_label('Thu nhỏ trình phát',exact=True).is_visible():await p.get_by_text(TITLE,exact=True).last.click()
            await ready()
            await p.evaluate('window.originalMusic=music;music.playbackRate=0.25;window.before=music.currentTime')
            await p.get_by_label('Thu nhỏ trình phát',exact=True).click()
        await open_spaces()
        await shot('intro')
        await get('template-night').click()
        await shot('edit')
        await get('space-field-homeCover').click()
        await button('Đĩa than').click()
        await p.get_by_label('Ưu tiên album trên bìa',exact=True).click()
        await get('space-save').click()
        await get('new-space').wait_for()
        data=await book()
        assert data['manual']=={'id':None}
        assert data['items'][0]['visual']['homeCover']=='vinyl' and data['items'][0]['visual']['preferAlbum']
        night=data['items'][0]['id']
        await get('pick-'+night).click()
        await ready()
        assert (await book())['manual']['id']==night
        if width>320:
            assert await p.evaluate('music===originalMusic&&!music.paused&&music.currentTime>before')
            await p.evaluate('music.pause();window.pausedAt=music.currentTime')
        await get('new-space').click()
        await get('template-day').click()
        await get('space-use').click()
        await get('pick-common').wait_for()
        await shot('day')
        if width>320:assert await p.evaluate('music===originalMusic&&music.paused&&Math.abs(music.currentTime-pausedAt)<0.05')
        await get('pick-common').click()
        await ready()
        assert await p.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).themeMode==='dark' && JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerStyle==='POSTER'")
        await get('space-rules').click()
        await get('add-rule').click()
        assert not await button('Bluetooth').count()
        await p.get_by_label('Đến',exact=True).fill('22:00')
        assert await get('rule-save').is_disabled()
        await p.get_by_label('Đến',exact=True).fill('06:00')
        await get('rule-save').click()
        await get('add-rule').click()
        await button('Ban ngày').click()
        await p.get_by_label('Từ',exact=True).fill('20:00')
        await p.get_by_label('Đến',exact=True).fill('23:00')
        await get('rule-save').click()
        await get('sim-open').wait_for()
        before=await book()
        await get('sim-open').click()
        await button('T6').click()
        await p.get_by_label('Giờ giả lập',exact=True).fill('22:30')
        await button('Bluetooth').click()
        await shot('test')
        assert '#1 · Đêm khuya' in await get('sim-result').inner_text()
        assert '#2 · Ban ngày' in await get('sim-result').inner_text()
        await get('sim-first-1').click()
        assert '#1 · Ban ngày' in await get('sim-result').inner_text()
        assert before==await book()
        await button('Quay lại').click()
        await button('Đưa lên Ban ngày').click()
        await ready()
        assert (await book())['rules'][1]['target']==night
        await button('Quay lại').click()
        await get('spaces-auto').click()
        await ready()
        assert (await book())['manual'] is None
        await p.get_by_label('Chỉ chọn tay trong 1 giờ',exact=True).click()
        await get('pick-common').click()
        await ready()
        assert (await book())['manual']['until']>await p.evaluate('Date.now()')
        await p.get_by_label('Lối tắt dưới lời chào',exact=True).click()
        await ready()
        assert (await book())['shortcut']
        await button('Đóng').click()
        await p.reload()
        await get('home-space').click()
        await button('Quản lý').click()
        await button('Sửa Đêm khuya').click()
        await p.get_by_label('Tên không gian',exact=True).fill('Đêm riêng')
        await get('space-save').click()
        await button('Sửa Đêm riêng').click()
        await button('Xóa không gian').click()
        await button('Xác nhận').click()
        await ready()
        assert len((await book())['rules'])==1
        await button('Sửa Ban ngày').click()
        await button('Tạo bản sao').click()
        await p.get_by_label('Tên không gian',exact=True).fill('Bản sao')
        await p.get_by_label('Dừng khi hết hàng chờ',exact=True).click()
        await get('space-save').click()
        await ready()
        assert (await book())['items'][-1]['stopAfterQueue']
        assert 'stopAfterQueue' not in (await book())['items'][0]
        await button('Sửa Bản sao').click()
        await p.get_by_label('Tên không gian',exact=True).fill('Tranh chấp')
        await p.evaluate("localStorage.setItem('@holysic/spaces_v1',JSON.stringify({version:42}))")
        await get('space-save').click()
        await button('Đọc lại').click()
        await button('Đặt lại Không gian').wait_for()
        assert await book()=={'version':42}
        await button('Đặt lại Không gian').click()
        await button('Xác nhận').click()
        await get('template-night').wait_for()
        assert (await book())['items']==[]
        if width==320:
            # Feed the same revision and failure marker used after two failed UI commits.
            data['manual']={'id':night}
            await p.evaluate('''b=>{
              localStorage.setItem('@holysic/spaces_v1',JSON.stringify(b));
              localStorage.setItem('@holysic/spaces_v1::failure',b.revision+'-2');
            }''',data)
            await p.reload()
            await open_spaces()
            await button('Tắt quy tắc và dùng Chung').click()
            await get('pick-common').wait_for()
            assert (await book())['manual']=={'id':None}
            assert len((await book())['items'])==1
        assert not errors,errors
        print('PASS',width)
    except Exception:
        print(errors,(await p.locator('body').inner_text())[-570:])
        await shot('fail')
        raise
    finally:await p.close()
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox'])
        await asyncio.gather(*(run(b,int(w)) for w in (sys.argv[3:] or [390,320])))
        await b.close()
asyncio.run(main())
