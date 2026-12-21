"""Real app, synthetic WAV/PNG fixtures; no external network or provider calls.
python scripts/tests/library_download_continuity_smoke.py WEB --chromium PATH [--proof DIR]
"""
import argparse
import asyncio
import base64
import io
import mimetypes
import re
import wave
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect

HOST = 'https://listen.invalid'
COVER = 'covers.invalid'
SEED = """async ([n,wav]) => {
  const titles=['Đường về nhà','Những ngày xưa','Con đường ven biển','Mưa qua phố','Hẹn tháng tư'];
  const tr=i=>({id:'itunes-r20-'+i,title:titles[i]||('Chiều tháng '+i),artist:'Nguyễn An',album:'Hạ',
    durationSec:45,artworkUrl:'https://covers.invalid/'+i+'.png',source:'itunes'});
  const downloads={},data=Uint8Array.from(atob(wav),c=>c.charCodeAt(0)),cache=await caches.open('holysic-offline-audio-v1');
  const now=Date.now();
  for(let i=0;i<n;i++){
    const track=tr(i),id=track.id;
    downloads[id]={track,qualityLabel:'WAV',localUri:'blob:previous',sizeBytes:data.length,
      downloadedAt:now-1000*i,folder:n>20&&i===n-1?'constructor':'Hạ'};
    const audio=i<2||i===n-1?data:data.slice(0,1500);
    await cache.put('/__holysic_offline__/'+id,new Response(audio,{headers:{'Content-Type':'audio/wav'}}));
  }
  const tracks=[tr(0),tr(1),tr(0)];
  const pl={id:'p1',name:'Mùa hạ',tracks,trackIds:tracks.map(x=>x.id),createdAt:1,updatedAt:1};
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  put('playlists',[pl]);put('downloads',downloads);
  put('preferences',{launchAnimation:'off',language:'vi',openPlayerOnPlay:false,resumeQueue:true});
  put('history',Array.from({length:n},(_,i)=>({id:'e'+i,track:tr(i),playedAt:now-(i+1)*60000,listenedSec:10})));
  put('playback_session',{queue:tracks.map((x,i)=>({...x,_playerRow:{key:'o'+i,playlist:'p1'}})),index:0,positionSec:11,shuffle:false,repeat:'OFF'});
  return Array.from({length:5},(_,i)=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle=['#cec690','#e3c49d','#446d64','#676986','#85544a'][i];ctx.fillRect(0,0,128,128);
    ctx.fillStyle=['#d85031','#52333a','#f1db9c','#ff9690','#f2b287'][i];
    ctx.beginPath();ctx.arc(73-8*i,57+3*i,29,0,Math.PI*2);ctx.fill();
    ctx.fillStyle=['#223f37','#96452c','#103936','#34345a','#462530'][i];
    ctx.beginPath();ctx.moveTo(0,58+5*i);ctx.lineTo(92,100);ctx.lineTo(128,75);ctx.lineTo(128,128);ctx.lineTo(0,128);ctx.fill();
    return canvas.toDataURL().split(',')[1];
  })
}"""
# Simulate 200% typography on text, not icons. Not a substitute for Dynamic Type.
SCALE = """node => {
  for(const e of node.querySelectorAll('[dir="auto"]')){
    if(e.dataset.stress||!e.textContent.trim()||e.childElementCount) continue;
    const style=getComputedStyle(e);if(style.fontFamily.toLowerCase().includes('icon')) continue;
    e.dataset.stress='1';e.style.setProperty('font-size',parseFloat(style.fontSize)*2+'px','important');
    e.style.setProperty('line-height','1.23','important');
  }
}"""
CURRENT = """() => {
  const s = JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));
  return [s.index,s.queue.length,s.queue[s.index]?.id];
}"""


def pcm():
    out = io.BytesIO()
    with wave.open(out, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(8000)
        w.writeframes(b'\0\0' * 8000 * 45)
    return base64.b64encode(out.getvalue()).decode()


async def run(browser, root, width, count, proof):
    ctx = await browser.new_context(viewport={'width': width, 'height': 710 if width == 320 else 844},
                                    service_workers='block', timezone_id='Asia/Ho_Chi_Minh')
    p = await ctx.new_page()
    p.set_default_timeout(30000)
    p.set_default_navigation_timeout(60000)
    expect.set_options(timeout=15000)
    errors, fetches, offline_requests = [], [], []
    fail, offline = True, False
    p.on('pageerror', lambda e: errors.append(str(e)))

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == 'listen.invalid':
            if u.path == '/seed':
                return await r.fulfill(body='<title>seed</title>', content_type='text/html')
            f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname == COVER:
            if offline:
                offline_requests.append(u.path)
            elif r.request.resource_type == 'fetch':
                fetches.append(u.path)
                if fail and u.path == '/1.png':
                    return await r.fulfill(status=503, headers={'Access-Control-Allow-Origin': '*'})
                return await r.fulfill(body=art[int(Path(u.path).stem) % 5], content_type='image/png',
                                       headers={'Access-Control-Allow-Origin': '*'})
        await r.abort()

    await ctx.route('**/*', route)
    target = p.get_by_test_id
    library = p.get_by_role('tab', name='Thư viện', exact=True)
    downloads = target('download-list')
    repair = target('download-repair-artwork')
    btn = lambda label: p.get_by_role('button', name=label, exact=True)

    async def shot(label):
        if proof:
            proof.mkdir(exist_ok=True, parents=True)
            await p.screenshot(path=proof / f'{label}-{width}.png')

    async def show_downloads():
        await library.click()
        await btn('Đã tải').click()
        await downloads.get_by_text('Đường về nhà', exact=True).wait_for()

    async def reload():
        await p.reload()
        await library.wait_for()
        await target('mini-player').wait_for()

    async def art_count(scope, n):
        await expect(scope.locator('img[src^="blob:"]')).to_have_count(n)
        await expect(scope.locator('img[src^="blob:"]').first).to_have_js_property('naturalWidth', 128)

    try:
        await p.goto(HOST+'/seed')
        art = [base64.b64decode(s) for s in await p.evaluate(SEED, [count, pcm()])]
        # R42+ automatically repairs the playing copy on a cold start.
        # Model the genuine "previously exhausted" state for this explicit
        # repair test. Leave the shared SEED and all request assertions intact.
        await p.evaluate("""()=>{
          const key='@holysic/downloads_v1',rows=JSON.parse(localStorage.getItem(key));
          for (const row of Object.values(rows)) row.detailsPending=false;
          localStorage.setItem(key,JSON.stringify(rows));
        }""")
        await p.goto(HOST+'/')
        await p.get_by_text('Bỏ qua', exact=True).click()
        await show_downloads()
        await p.wait_for_timeout(350)
        if count > 20:
            await downloads.get_by_text('Chiều tháng 309', exact=True).wait_for()
            mounted = await downloads.get_by_label('Xếp vào thư mục', exact=True).count()
            assert 1 < mounted < 60, mounted
            print(f'{width}px mounted {mounted}/{count}: folder named constructor is accessible')
            await expect(repair).to_have_accessible_name('Bổ sung 12 ảnh bìa')
            await repair.click()
            await p.get_by_text('Đã lưu 11/12 ảnh bìa', exact=True).wait_for()
            # Outwait the automatic artwork repair pulse. A manual failure
            # must not silently issue a second network request on this link.
            await p.wait_for_timeout(1400)
            assert fetches == [f'/{i}.png' for i in range(12)], fetches
            await shot('batch')
            await repair.click()
            await p.get_by_text('Đã lưu 12/12 ảnh bìa', exact=True).wait_for()
            await p.wait_for_timeout(1400)
            assert fetches[12:] == [f'/{i}.png' for i in range(12, 24)], fetches
            print('PASS two opt-in 12-song batches, failure does not block or loop')
            for _ in range(3):
                await downloads.evaluate('el => el.scrollTop=el.scrollHeight')
                await p.wait_for_timeout(450)
            last = downloads.get_by_text('Chiều tháng 308', exact=True)
            await expect(last).to_be_in_viewport()
            await last.click(delay=600)
            await expect(target('download-selection')).to_be_in_viewport()
            await btn('Xong').click()
            await btn('Lịch sử nghe').click()
            history = target('library-track-list')
            for _ in range(3):
                await history.evaluate('el => el.scrollTop=el.scrollHeight')
                await p.wait_for_timeout(500)
            await history.get_by_text('Chiều tháng 309', exact=True).click()
            await p.wait_for_function("("+CURRENT+")()[2]==='itunes-r20-309'")
            await reload()
            await target('mini-player').get_by_text('Chiều tháng 309', exact=True).wait_for()
            print('PASS history >300 selects and reloads the intended track')
        else:
            assert not fetches, fetches
            await p.get_by_label('Chọn bài tải', exact=True).click()
            await downloads.get_by_role('checkbox', name=re.compile('^Đường về nhà')).click()
            await expect(repair).to_have_accessible_name('Bổ sung 1 ảnh bìa')
            await repair.click()
            await expect(repair).to_have_count(0)
            assert fetches == ['/0.png'], fetches
            await btn('Xong').click()
            await expect(repair).to_have_accessible_name('Bổ sung 4 ảnh bìa')
            await repair.click()
            await expect(repair).to_have_accessible_name('Bổ sung 1 ảnh bìa')
            assert fetches == [f'/{i}.png' for i in range(count)], fetches
            fail = False
            await repair.click()
            await expect(repair).to_have_count(0)
            await art_count(downloads, count)
            assert fetches[-1] == '/1.png' and len(fetches) == 6, fetches
            print(f'{width}px PASS single selected repair, partial batch, retry only failed artwork')
            await ctx.set_offline(True)
            offline = True
            await reload()
            await show_downloads()
            await art_count(downloads, count)
            await expect(repair).to_have_count(0)
            await p.wait_for_timeout(550)
            await p.get_by_role('alert').filter(has_text='Ngoại tuyến').wait_for(state='detached')
            await shot('covers')
            if width == 320:
                await downloads.evaluate(SCALE)
                await p.wait_for_timeout(400)
                await shot('large')
                assert await downloads.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
                await reload()
                await show_downloads()
                await downloads.get_by_label('Xếp vào thư mục', exact=True).first.click()
                await p.set_viewport_size({'width': 320, 'height': 420})
                picker = target('download-picker-body')
                await picker.evaluate(SCALE)
                await expect(picker.get_by_role('heading')).to_be_in_viewport()
                await p.wait_for_timeout(500)
                await shot('folder')
                field = picker.get_by_role('textbox')
                await field.fill('Khoảnh khắc')
                await field.press('Enter')
                await picker.wait_for(state='detached')
                await btn('Khoảnh khắc').wait_for()
                await p.set_viewport_size({'width': 320, 'height': 710})
                await reload()
                await show_downloads()
                await btn('Khoảnh khắc').wait_for()
                await art_count(downloads, count)
                print('PASS 320px 2x text, short folder editor, new folder and covers retained after reload')
            await p.get_by_role('tab', name='Tìm kiếm', exact=True).click()
            await target('music-search-input').fill('duong ve nha')
            await art_count(target('search-device-download'), 1)
            await shot('search')
            await library.click()
            await btn('Tất cả').click()
            await p.get_by_text('Mùa hạ', exact=True).filter(visible=True).first.click()
            listing = p.get_by_role('dialog')
            await listing.get_by_text('Đường về nhà', exact=True).last.click()
            await p.wait_for_function("("+CURRENT+")()[0]===2")
            await p.wait_for_timeout(800)
            assert await listing.get_by_text('Đường về nhà', exact=True).last.evaluate(
                '''el => {for (;el;el=el.parentElement) if (el.scrollLeft) return false; return true}''')
            await shot('duplicate')
            await reload()
            assert await p.evaluate(CURRENT) == [2, 3, 'itunes-r20-0']
            await target('mini-player').click()
            await p.get_by_label('Hàng chờ', exact=True).last.click()
            # Current queue rows intentionally have no Delete button.
            # Check the exact occurrence, not a similarly named sibling.
            await expect(target('queue-row-2')).to_have_accessible_name(re.compile('^Đường về nhà.*#3'))
            await expect(target('queue-remove-2')).to_have_count(0)
            await p.get_by_label('Xoá Đường về nhà khỏi hàng chờ, vị trí 1', exact=True).wait_for()
            await shot('queue')
            assert not offline_requests, offline_requests
            print(f'{width}px PASS cold offline covers, Search, second duplicate selects and restores index 2, Queue')
        assert not errors, errors
    except Exception:
        print((await p.locator('body').inner_text())[-480:], 'errors', errors, 'fetches', fetches)
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(args):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium, args=[
            '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'])
        try:
            for width, count in ((390, 5), (320, 5), (390, 310)):
                await run(browser, args.export.resolve(), width, count, args.proof)
        finally:
            await browser.close()


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('export', type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--proof', type=Path)
    asyncio.run(main(ap.parse_args()))
