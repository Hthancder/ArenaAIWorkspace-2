"""Real local WAV, editor, clipboard, persisted bytes, failure and concurrent-tab recovery (no online provider).
python scripts/tests/lyrics_editor_integrity_smoke.py <Expo web export> [--chromium binary] [--case privacy|edit|conflict|sidecar]
"""
import argparse,asyncio,io,mimetypes,re,wave
from pathlib import Path
from urllib.parse import unquote,unquote_plus,urlsplit
from playwright.async_api import async_playwright
HOST='https://holysic.test';ART='Private Lyric Artist';TITLE='Bản thử riêng tư';FILENAME=ART+' - '+TITLE+'.wav';ID='lf:'+FILENAME
IDX='@holysic/lyrics_index_v1'
RAW='[ar:Nhạc sĩ riêng]\n[xcustom:  Giữ nguyên 🎧  ]\n\n[00:01.235]<00:01.235>Xin <00:01.777>chào 🐈\nCâu chưa gắn giờ • 👩🏽‍🎤\n[00:10.345]Hai  khoảng trắng\n\n'
SHIFT=RAW.replace('01.235','01.335').replace('01.777','01.877').replace('10.345','10.445')
def wav():
    buf=io.BytesIO()
    with wave.open(buf,'wb') as a:a.setnchannels(1);a.setsampwidth(2);a.setframerate(8000);a.writeframes(b'\0\0'*8000*120)
    return buf.getvalue()

async def run(root,exe,case):
    attempted=[];errors=[];held=asyncio.Event();release=asyncio.Event()
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        ctx=await browser.new_context(viewport={'width':375,'height':830},service_workers='block',permissions=['clipboard-read','clipboard-write'])
        await ctx.add_init_script("""window.lyrPlays=0;const play=HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play=function(){window.lyrPlays++;window.music=this;return play.apply(this,arguments)};
          const put=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.failLyrics&&k==='@holysic/lyrics_index_v1')throw new DOMException('full','QuotaExceededError');return put.call(this,k,v)};""")
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            attempted.append(unquote_plus(r.request.url)+' '+(r.request.post_data or ''))
            if case=='privacy' and u.hostname=='lrclib.net' and 'Public+chorus' in u.query.replace('%20','+'):
                held.set();await release.wait()
                try:await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json=[dict(id=42,trackName='LATE_LYRIC_RESULT',artistName='Mock',plainLyrics='Only late text',duration=120)])
                except Exception:pass # real AbortController may already have cancelled the route
            else:await r.abort()
        await ctx.route('**/*',route)
        async def setup(play):
            p=await ctx.new_page();p.set_default_timeout(10000);p.on('pageerror',lambda x:errors.append(str(x)));await p.goto(HOST)
            skip=p.get_by_text('Bỏ qua',exact=True);await skip.or_(p.get_by_label('Lối tắt và tuỳ chỉnh trang chủ',exact=True)).first.wait_for()
            if await skip.is_visible():await skip.click()
            await p.get_by_role('tab',name='Thư viện',exact=True).click()
            await p.get_by_label('Nhạc trên máy',exact=True).click()
            async with p.expect_file_chooser() as chooser:await p.get_by_text('Chọn tệp…',exact=True).click()
            files=[dict(name=FILENAME,mimeType='audio/wav',buffer=wav())]
            if case=='sidecar':files.append(dict(name=FILENAME[:-4]+'.lrc',mimeType='text/plain',buffer=RAW.encode('utf-8')))
            await (await chooser.value).set_files(files)
            await p.get_by_label('Quay lại',exact=True).click()
            await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
            await p.get_by_placeholder('Bài hát, nghệ sĩ, album…',exact=True).fill(FILENAME)
            row=p.get_by_test_id('search-device-import')
            if play:
                await row.get_by_text(TITLE,exact=True).click()
                await p.wait_for_function('window.music && !window.music.paused && window.music.currentTime>0')
                close=p.get_by_label('Thu nhỏ trình phát',exact=True)
                if await close.is_visible():await close.click()

            return p
        async def enter(p,write=True):
            row=p.get_by_test_id('search-device-import')
            await row.get_by_label('Tuỳ chọn '+TITLE,exact=True).first.click()
            await p.get_by_text('Lời bài hát…',exact=True).click()
            tab=p.get_by_role('tab',name=re.compile('Soạn lời'))
            await tab.wait_for()
            if write:await tab.click()
        async def code(p):
            inp=p.get_by_label('Lời bài hát dạng LRC',exact=True)
            if not await inp.count():
                await p.get_by_label('Thêm công cụ soạn lời',exact=True).click()
                await p.get_by_label('Hiện mã thời gian (LRC)',exact=True).click()
            await inp.wait_for();return inp
        async def saved(p):
            return await p.evaluate("""([k,id])=>{const row=JSON.parse(localStorage.getItem(k)||'{}')[id];
             return row?JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+(row.bodyId||id))||'{}').editText:null}""",[IDX,ID])
        async def save(p):await p.get_by_label('Lưu lời',exact=True).click()
        async def wait_saved(p,raw):
            await p.wait_for_function("""([k,id,raw])=>{const row=JSON.parse(localStorage.getItem(k)||'{}')[id];
             return row&&JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+(row.bodyId||id))||'{}').editText===raw}""",arg=[IDX,ID,raw])
        try:
            p=await setup(True);before=len(attempted);await enter(p)
            if case=='privacy':
                await p.get_by_role('tab',name=re.compile('Đồng bộ')).click()
                await p.wait_for_timeout(600)
                bad=[x for x in attempted[before:] if ART.lower() in x.lower() or TITLE.lower() in x.lower() or re.search('lrclib|kugou|netease|lyric',x,re.I)]
                assert not bad,('implicit online lyrics lookup',bad)
                await p.get_by_role('tab',name=re.compile('Tìm lời')).click()
                await p.get_by_role('textbox',name='Tìm lời',exact=True).fill('Public chorus')
                await p.get_by_test_id('lyrics-online-search').click();await asyncio.wait_for(held.wait(),5)
                explicit=attempted[before:];assert explicit and not any(FILENAME in x or TITLE in x or ART in x or RAW in x for x in explicit),explicit
                await p.get_by_text('Đóng',exact=True).last.click();await enter(p,False)
                release.set();await p.wait_for_timeout(250);assert 'LATE_LYRIC_RESULT' not in await p.locator('body').inner_text()
                assert not errors,errors
                print('PASS: real active import Find→Write→Sync: zero implicit lyric requests. Explicit typed keyword disclosed without private title/artist/path/raw text; late result did not populate reopened editor.');return
            raw=await code(p)
            if case=='pending-close':
                # Hold the actual origin-wide lock before editing. Don't release it until the
                # application has really queued its write AND the textbox accepted the second text.
                lock=await p.evaluate("id=>'@holysic/lyrics_draft_v1/'+encodeURIComponent(id)",ID)
                await p.evaluate("""name=>new Promise(entered=>{navigator.locks.request(name,()=>new Promise(end=>{
                  window.releaseDraftLock=end;entered();
                }));})""",lock)
                await raw.fill('first words A')
                await p.get_by_text('Đóng',exact=True).last.click()
                await p.wait_for_function("async n=>(await navigator.locks.query()).pending.some(x=>x.name===n)",arg=lock)
                await raw.fill('latest accepted B 🎼');assert await raw.input_value()=='latest accepted B 🎼'
                await p.evaluate('window.releaseDraftLock()')
                await raw.wait_for(state='hidden')
                await enter(p);again=await code(p)
                await p.wait_for_function("el=>el.value==='latest accepted B 🎼'",arg=await again.element_handle())
                assert await p.evaluate("key=>JSON.parse(localStorage.getItem(key)).text",lock)=='latest accepted B 🎼'
                assert await saved(p) is None
                print('PASS: Close waited for the latest accepted edit under a real held Web Lock; reopened draft and durable bytes match, no committed override.');return
            if case=='sidecar':
                observed=await raw.input_value();assert observed==RAW,('original sidecar lost',repr(observed))
                final=RAW+'Chỉnh tệp 🪶';await raw.fill(final);await save(p);await wait_saved(p,final)
                assert not errors,errors;print('PASS: actual LRC sidecar picked with WAV retains exact source, custom tags, emoji, timed and untimed lines; first edit saved intact.');return
            if case=='conflict':
                other=await setup(False);await enter(other);old=await code(other)
                await raw.fill('First independent revision 🐱');await save(p);await wait_saved(p,'First independent revision 🐱')
                await old.fill('New words from second tab 🎧');await save(other)
                await other.get_by_test_id('lyrics-data-error').wait_for()
                assert await old.input_value()=='New words from second tab 🎧' and await saved(p)=='First independent revision 🐱'
                await other.get_by_test_id('lyrics-overwrite-latest').click()
                assert await saved(p)=='First independent revision 🐱';await save(other)
                await wait_saved(other,'New words from second tab 🎧')
                assert not errors,errors
                print('PASS: stale editor kept local draft and did not overwrite the other tab without explicit approval.');return
            # Actual system clipboard and actual in-app Paste button.
            await p.evaluate('txt=>navigator.clipboard.writeText(txt)',RAW);await p.get_by_label('Dán lời từ bộ nhớ tạm',exact=True).click()
            assert await raw.input_value()==RAW
            start=await p.evaluate('window.music.currentTime')
            await p.get_by_role('tab',name=re.compile('Đồng bộ')).click();await p.get_by_label('Công cụ',exact=True).click()
            await p.get_by_text('+0.1s',exact=True).click()
            await p.get_by_role('tab',name=re.compile('Soạn lời')).click();raw=await code(p)
            shifted=await raw.input_value();assert shifted==SHIFT,('millisecond/source loss',repr(shifted))
            await p.get_by_label('Hoàn tác',exact=True).click();assert await raw.input_value()==RAW
            await p.get_by_label('Làm lại',exact=True).click();assert await raw.input_value()==SHIFT
            assert await p.evaluate("!window.music.paused && window.music.currentTime>"+str(start))
            await p.evaluate('window.failLyrics=true');await save(p);await p.get_by_test_id('lyrics-data-error').wait_for()
            assert await raw.input_value()==SHIFT and await saved(p) is None
            # The latest keystroke must win even if preview or draft persistence is pending.
            await p.evaluate('window.failLyrics=false');final=SHIFT+'Ghi chú cuối 🎶  \n'
            await raw.fill(final);await save(p);await wait_saved(p,final)
            await p.get_by_text('Đóng',exact=True).last.click()
            await enter(p);raw=await code(p);assert await raw.input_value()==final
            draft=final+'Chưa lưu 🪶';await raw.fill(draft);await p.get_by_text('Đóng',exact=True).last.click()
            await enter(p);raw=await code(p);assert await raw.input_value()==draft and await saved(p)==final
            assert not errors,errors
            bad=[x for x in attempted[before:] if ART.lower() in x.lower() or TITLE.lower() in x.lower() or 'Ghi chú cuối' in x]
            assert not bad,bad
            print('PASS: actual local WAV kept playing. Clipboard timed+untimed Vietnamese/emoji, custom metadata and whitespace survived +0.100s, Undo/Redo, checked failure/retry, latest edit and reopen byte-for-byte.')
        finally:release.set();await ctx.close();await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');ap.add_argument('--case',choices=['privacy','edit','conflict','sidecar','pending-close']);a=ap.parse_args()
    for c in ([a.case] if a.case else ['privacy','edit','conflict','sidecar','pending-close']):asyncio.run(run(a.export.resolve(),a.chromium,c))
