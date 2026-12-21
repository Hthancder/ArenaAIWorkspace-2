"""Real collection → download options, no downloader or external service executed.
python scripts/tests/ordinary_collection_download_scope_smoke.py <web-export> --chromium /tmp/chromium [--baseline]
"""
import argparse,asyncio,base64,mimetypes,re,time
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ordinary_search_browser_smoke import wav
NAME='Bộ sưu tập thử'; TITLE='Chưa lưu cuối danh sách'; ART='Đen Vâu'; KEY='@holysic/downloads_v1'
async def run(root,exe,baseline):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        ctx=await b.new_context(viewport={'width':410,'height':860},service_workers='block')
        remote=[];errors=[];p=await ctx.new_page();p.set_default_timeout(9000);p.on('pageerror',lambda e:errors.append(str(e)))
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                if u.path=='/seed':return await r.fulfill(body='<title>Offline fixture</title>',content_type='text/html')
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            else:remote.append(r.request.url)
            await r.abort()
        await ctx.route('**/*',route)
        try:
            await p.goto('https://holysic.test/seed');data=wav();now=int(time.time()*1000)
            tracks=[dict(id=f'itunes-offline-scope-{i}',title=TITLE if i==50 else f'Fixture track {i:02}',artist=ART if i in (4,50) else 'Another fixture musician',source='itunes',artworkUrl='',durationSec=4,streamUrl=f'https://media.invalid/forbidden-{i}.wav') for i in range(51)]
            disk={t['id']:dict(track=t,localUri='blob:earlier-session',sizeBytes=len(data),downloadedAt=now) for t in tracks[:50]}
            playlist=dict(id='scope-playlist',name=NAME,trackIds=[t['id'] for t in tracks],tracks=tracks,createdAt=now-50,updatedAt=now)
            other=NAME+' mở rộng'
            extras=[dict(tracks[50],id=f'itunes-extra-{i}',title=f'Outside filter {i}',artist='Other fixture artist') for i in range(55)]
            expanded=tracks+extras
            larger=dict(playlist,id='larger-scope',name=other,tracks=expanded,trackIds=[t['id'] for t in expanded])
            await p.evaluate("""async ([key,disk,pl,raw])=>{localStorage.setItem(key,JSON.stringify(disk));localStorage.setItem('@holysic/playlists_v1',JSON.stringify(pl));const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));const cache=await caches.open('holysic-offline-audio-v1');for(const id of Object.keys(disk))await cache.put('/__holysic_offline__/'+id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));}""",[KEY,disk,[playlist,larger],base64.b64encode(data).decode()])
            await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click()
            await p.get_by_role('tab',name='Thư viện',exact=True).click();await p.get_by_label(re.compile('^'+NAME+',')).first.click()
            filt=p.get_by_placeholder(re.compile('^Lọc 51 bài'));await filt.wait_for()
            async def download():
                pattern=re.compile(r'^Tải (?:tất cả|tiếp|tối đa|[0-9])')
                # Prefer the direct named control. A previous action sheet may still be fading out.
                direct=p.get_by_role('button',name=pattern).filter(visible=True)
                if not baseline:
                    await direct.last.click()
                    return
                tap=p.get_by_text(pattern).filter(visible=True)
                if not await tap.count():
                    await p.get_by_label('Tuỳ chọn',exact=True).filter(visible=True).last.click()
                await tap.first.click()
            async def sheet():
                await p.get_by_text('Tải để nghe offline',exact=True).wait_for()
                await p.get_by_text(TITLE+' · '+ART,exact=True).wait_for()
                await p.get_by_role('button',name='Huỷ',exact=True).click()
            await download()
            if baseline:await p.get_by_text('Các bài này đã có sẵn offline',exact=True).filter(visible=True).first.wait_for()
            else:await sheet()
            await filt.fill('den vau')
            hit=p.get_by_text(TITLE,exact=True).filter(visible=True)
            if baseline:
                await p.wait_for_timeout(300);assert not await hit.count()
                print('BASELINE: 51 tracks, first 50 valid cached downloads. Download All incorrectly says all offline. ASCII artist filter also misses Đen Vâu.')
            else:
                await hit.first.wait_for();await p.get_by_text('Fixture track 04',exact=True).filter(visible=True).first.wait_for()
                assert not await p.get_by_text('Fixture track 05',exact=True).filter(visible=True).count()
                await download();await sheet()
                # With 56 eligible rows, the existing sheet must cap the unfiltered offer at 50,
                # yet filtering the same collection must still offer one, not the 55 other songs.
                await p.get_by_label('Quay lại',exact=True).filter(visible=True).last.click()
                await p.get_by_label(re.compile('^'+other+',')).first.click()
                await download();await p.get_by_text('Tải để nghe offline',exact=True).wait_for()
                await p.get_by_text('50 bài hát',exact=True).wait_for();await p.get_by_role('button',name='Huỷ',exact=True).click()
                await p.get_by_placeholder(re.compile('^Lọc 106 bài')).fill('den vau')
                await p.get_by_text(TITLE,exact=True).filter(visible=True).first.wait_for();await download();await sheet()
                assert await p.evaluate("k=>Object.keys(JSON.parse(localStorage.getItem(k))).length",KEY)==50
                assert not any('media.invalid' in x for x in remote) and not errors,(remote,errors)
                print('PASS: exact 51st actionable track appears in real download options both unfiltered and after ASCII filter; two matching artist rows, no media request or download mutation on cancel.')
        finally:await ctx.close();await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--baseline',action='store_true');v=a.parse_args();asyncio.run(run(v.export.resolve(),v.chromium,v.baseline))
