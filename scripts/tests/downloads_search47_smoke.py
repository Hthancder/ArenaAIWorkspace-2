"""Scoped offline Downloads, real app and browser, fixture media only.
python scripts/tests/downloads_search47_smoke.py WEB --chromium PATH [--proof DIR]
"""
import argparse
import asyncio
import mimetypes
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import CURRENT, HOST, SCALE, SEED, pcm

DOWNLOADS = '@holysic/downloads_v1'
FOLDER = 'Mưa cuối hạ'
PREFIX = 'itunes-r20-'
META = """async ([art,light])=>{
  const k='@holysic/downloads_v1',d=JSON.parse(localStorage.getItem(k));
  const audio=await caches.open('holysic-offline-audio-v1');
  const covers=await caches.open('holysic-offline-art-v1');
  const clip=await audio.match('/__holysic_offline__/itunes-r20-0');
  for(let i=0;i<5;i++){
    const id='itunes-r20-'+i;
    d[id].folder=i<3?'Mưa cuối hạ':'Đi đêm';
    d[id].track.album=i<2?'Góc hiên':'Bản Live';
    if(i===1)d[id].track.artist='Lam Sương';
    if(i>1)await audio.put('/__holysic_offline__/'+id,clip.clone());
    const data=Uint8Array.from(atob(art[i]),c=>c.charCodeAt(0));
    d[id].artworkBytes=data.length;
    d[id].artworkLocalUri='blob:saved-cover-'+i;
    await covers.put('/__holysic_offline_art__/'+id,new Response(data,{headers:{'Content-Type':'image/png'}}));
  }
  localStorage.setItem(k,JSON.stringify(d));
  const prefs='@holysic/preferences_v1', p=JSON.parse(localStorage.getItem(prefs));
  localStorage.setItem(prefs, JSON.stringify({...p,themeMode:light?'light':'dark',musicVideo:false,minimalHintSeen:true}));
  localStorage.removeItem('@holysic/playback_session_v1');
}"""
REPLACE = """async id=>{
  const k='@holysic/downloads_v1',d=JSON.parse(localStorage.getItem(k));
  const old=await (await caches.open('holysic-offline-audio-v1')).match('/__holysic_offline__/'+id);
  const copy='hs2-freshcopy-1-auditcopyonly';
  await (await caches.open('holysic-offline-audio-v1')).put('/__holysic_offline__/v2/'+copy,old);
  d[id]={...d[id],audioCopy:copy,downloadedAt:d[id].downloadedAt+500};
  localStorage.setItem(k,JSON.stringify(d));
}"""
ACTIVE = """() => window.testMedia && !testMedia.paused ? testMedia.currentTime : -1"""


async def run(browser, root, width, count, proof, baseline=False):
    context = await browser.new_context(viewport={'width': width, 'height': 825},
                                        service_workers='block', timezone_id='Asia/Ho_Chi_Minh')
    await context.add_init_script("""const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:'))window.testMedia=this;
        return play.apply(this,arguments);
      };""")
    p = await context.new_page()
    p.set_default_timeout(15000)
    errors, outside_search = [], []
    searching = False
    p.on('pageerror', lambda e: errors.append(str(e)))

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == 'listen.invalid':
            if u.path == '/seed':
                return await r.fulfill(body='<title>seed</title>', content_type='text/html')
            f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if searching:
            outside_search.append(u.hostname)
        await r.abort()

    await context.route('**/*', route)
    target = p.get_by_test_id
    rows = target('download-list')
    selection = target('download-selection')
    hidden = target('download-hidden-picks')
    search = p.get_by_label('Tìm trong Đã tải', exact=True)
    btn = lambda label: p.get_by_role('button', name=label, exact=True)
    check = lambda title: rows.get_by_role('checkbox', name=re.compile('^'+re.escape(title)+' ·'))
    found = lambda text: rows.get_by_text(text, exact=True)
    async def fill(query):
        nonlocal searching
        searching = True
        await search.fill(query)
    async def shot(label):
        if proof:
            proof.mkdir(exist_ok=True, parents=True)
            offline_banner=p.get_by_role('alert').filter(has_text='Ngoại tuyến')
            await offline_banner.wait_for(state='detached')
            await p.screenshot(path=proof / f'{label}-{width}.png', animations='disabled')
    async def chosen(n):
        await expect(selection.get_by_text(re.compile(rf'^{n} đã chọn( ·|$)'))).to_be_visible()
    async def download_map():
        return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))', DOWNLOADS)
    async def ask_trap(effect):
        loop = asyncio.get_running_loop()
        delivered = loop.create_future()
        async def confirm(dialog):
            try:
                await effect(dialog.message)
            except Exception as e:
                await dialog.dismiss()
                delivered.set_exception(e)
                return
            await dialog.accept()
            delivered.set_result(None)
        p.once('dialog',confirm)
        return delivered

    try:
        await p.goto(HOST+'/seed')
        art = await p.evaluate(SEED, [count, pcm()])
        await p.evaluate(META,[art,count>20])
        edit = await context.new_page()
        await edit.goto(HOST+'/seed')
        await p.bring_to_front()
        await p.goto(HOST+'/', wait_until='domcontentloaded')
        await btn('Bỏ qua').click()
        await context.set_offline(True)
        await p.get_by_role('tab',name='Thư viện',exact=True).click()
        await btn('Đã tải').click()
        if baseline:
            await found('Đường về nhà').wait_for()
            await btn('Chọn bài tải').click()
            await check('Đường về nhà').click()
            await check('Mưa qua phố').click()
            await p.get_by_label('Tìm trong thư viện',exact=True).fill('mua cuoi ha')
            await p.get_by_text('Không có “mua cuoi ha” trong thư viện',exact=True).wait_for()
            await expect(rows).to_have_count(0)
            await expect(selection).to_have_count(0)
            await shot('r46-folder')
            return
        await search.wait_for()
        await found('Đường về nhà' if count<20 else 'Chiều tháng 309').wait_for()

        if count < 20:
            await expect(rows.locator('img[src^="blob:"]').first).to_have_js_property('naturalWidth',128)
            await btn(FOLDER).click() # dedicated folder collapse, not a global search result
            await expect(found('Đường về nhà')).to_have_count(0)
            await fill('mua cuoi ha')
            await expect(found('Đường về nhà')).to_be_visible()
            await expect(found('Mưa qua phố')).to_have_count(0)
            await btn('Xoá tìm kiếm').click()
            await expect(found('Đường về nhà')).to_have_count(0)
            await btn(FOLDER).click()
            original = await rows.get_by_role('button', name=re.compile('^Đường về nhà ·')).bounding_box()
            assert original and 0 < original['y'] < 800
            await found('Đường về nhà').click()
            await p.wait_for_function(f"({ACTIVE})()>1")
            t0 = await p.evaluate(ACTIVE)
            await btn('Cách xem').click()
            await btn('Sắp xếp bài: Tên A–Z').click()
            await btn('Cách xem').click()
            await btn('Nhóm theo: Nghệ sĩ').click()
            await found('Nghệ sĩ').wait_for()
            await fill('goc hien lam')
            await expect(found('Những ngày xưa')).to_be_visible()
            await expect(found('Đường về nhà')).to_have_count(0)
            assert await p.evaluate(ACTIVE) > t0
            await btn('Xoá tìm kiếm').click()
            await btn('Cách xem').click()
            await btn('Nhóm theo: Thư mục').click()
            await btn('Cách xem').get_by_text('Thư mục',exact=True).wait_for()
            await fill('mua cuoi ha lam')
            await btn('Phát kết quả trong '+FOLDER).click()
            await p.wait_for_function(f"({CURRENT})()[1]===1 && ({CURRENT})()[2]==='{PREFIX}1'")
            await p.wait_for_function(f"({ACTIVE})()>0")
            await btn('Xoá tìm kiếm').click()
            await btn('Chọn bài tải').click()
            await check('Đường về nhà').click()
            await check('Mưa qua phố').click()
            await fill('mua cuoi ha')
            await chosen(1)
            await expect(hidden).to_have_text('1 đã chọn ngoài kết quả · Không áp dụng thao tác')
            await shot('r47-folder')
            await check('Đường về nhà').click()
            await check('Con đường ven biển').click()
            await fill('con duong ven bien')
            await chosen(1)
            await expect(hidden).to_have_text('1 đã chọn ngoài kết quả · Không áp dụng thao tác')
            await shot('scope')
            await btn('Bỏ chọn kết quả').click()
            await chosen(0)
            await expect(btn('Xoá')).to_have_count(0)
            await btn('Chọn mọi kết quả').click()
            await chosen(1)
            await fill('xyzzxyz')
            await expect(found('Không tìm thấy trong Đã tải')).to_be_visible()
            await chosen(0)
            await expect(hidden).to_contain_text('2 đã chọn')
            await btn('Xoá tìm kiếm').click()
            await chosen(2)
            await fill('con duong ven bien')
            async def detail(message):
                assert 'Xoá 1 bản tải?' in message and 'playlist' in message, message
            done = await ask_trap(detail)
            t1 = await p.evaluate(ACTIVE)
            await btn('Xoá').click()
            await asyncio.wait_for(done,5)
            await expect(found('Không tìm thấy trong Đã tải')).to_be_visible()
            await expect(hidden).to_contain_text('1 đã chọn')
            saved = await download_map()
            assert PREFIX+'2' not in saved and PREFIX+'3' in saved
            assert await p.evaluate(ACTIVE) > t1
            await btn('Xoá tìm kiếm').click()
            await chosen(1)
            await expect(check('Mưa qua phố')).to_have_attribute('aria-checked','true')
            await btn('Xong').click()
            await fill('nhung ngay xua')
            await rows.get_by_label('Tuỳ chọn thư mục',exact=True).click()
            picker = target('download-picker-body')
            await expect(picker.get_by_text('Áp dụng cho cả thư mục · 2 bản tải')).to_be_visible()
            await btn('Đổi tên').click()
            await expect(picker.get_by_role('heading',name='Đổi tên thư mục')).to_be_visible()
            await picker.get_by_role('textbox').fill('Hiên mùa gió')
            await picker.get_by_role('textbox').press('Enter')
            await expect(picker).to_have_count(0)
            await expect(btn('Hiên mùa gió')).to_be_visible()
            saved = await download_map()
            assert saved[PREFIX+'0']['folder']==saved[PREFIX+'1']['folder']=='Hiên mùa gió'
            # Global Library search still works when switching to All.
            await btn('Tất cả').click()
            await p.get_by_label('Tìm trong thư viện',exact=True).fill('lam suong')
            await expect(rows).to_have_count(0)
            await expect(p.get_by_text('Lam Sương',exact=True).first).to_be_visible()
            print('PASS Chromium offline: folder/title/album/artist, collapse+sort+group, exact group playback, hidden picks, delete and whole-folder rename',flush=True)
        else:
            count_mounted=await rows.get_by_label('Xếp vào thư mục',exact=True).count()
            assert 1<count_mounted<60,count_mounted
            await fill('chieu thang 309')
            await expect(found('Chiều tháng 309')).to_be_visible()
            await expect(found('Đường về nhà')).to_have_count(0)
            await expect(btn('constructor')).to_be_visible()
            await btn('Xoá tìm kiếm').click()
            await btn('Chọn bài tải').click()
            await check('Chiều tháng 309').click()
            await fill('mua cuoi ha')
            await btn('Chọn mọi kết quả').click()
            await chosen(3)
            await expect(hidden).to_contain_text('1 đã chọn')
            await shot('large')
            await selection.evaluate(SCALE)
            await expect(btn('Bỏ chọn kết quả')).to_be_in_viewport()
            await expect(hidden).to_be_in_viewport()
            assert await selection.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            await shot('large-2x')
            # Another tab publishes a fresh audio generation while the old
            # confirmation is open (paused before JavaScript can repaint).
            async def replace_while_open(message):
                assert 'Xoá 3 bản tải?' in message,message
                await edit.evaluate(REPLACE,PREFIX+'1')
            done=await ask_trap(replace_while_open)
            await btn('Xoá').click()
            await asyncio.wait_for(done,5)
            await p.get_by_text(re.compile('Chưa xóa được|Bản tải đã thay đổi')).first.wait_for()
            saved=await download_map()
            assert len(saved)==count
            assert all(PREFIX+str(x) in saved for x in range(5))
            assert saved[PREFIX+'1']['audioCopy']=='hs2-freshcopy-1-auditcopyonly'
            await chosen(2)
            await expect(check('Những ngày xưa')).to_have_attribute('aria-checked','false')
            await expect(hidden).to_contain_text('1 đã chọn')
            await p.set_viewport_size({'width':568,'height':320})
            await expect(btn('Xong')).to_be_in_viewport()
            await expect(hidden).to_be_in_viewport()
            await btn('Xong').click()
            await expect(rows).to_be_visible()
            await expect(found('Những ngày xưa')).to_be_visible()
            await shot('wide')
            print(f'PASS Chromium {width}px: {count_mounted}/{count} virtualized, 2× CSS text, rotation, cross-tab replacement rejected the entire delete (incl. unchanged companions)',flush=True)
        assert not errors,errors
        assert not outside_search,outside_search
    finally:
        await context.close()

async def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('web',type=Path)
    cli.add_argument('--chromium',type=Path,required=True)
    cli.add_argument('--proof',type=Path)
    cli.add_argument('--baseline',action='store_true',help='Capture the former global-search behavior on R46')
    cli.add_argument('--case',choices=['small','large','both'],default='both')
    args=cli.parse_args()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=str(args.chromium.resolve()),args=['--disable-dev-shm-usage'])
        if args.baseline:
            await run(browser,args.web.resolve(),390,8,args.proof,True)
            return
        if args.case!='large': await run(browser,args.web.resolve(),390,8,args.proof)
        if args.case!='small': await run(browser,args.web.resolve(),320,310,args.proof)

if __name__=='__main__': asyncio.run(main())
