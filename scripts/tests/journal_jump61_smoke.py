"""A real Library link cannot discard a journal draft after a simulated write failure."""
import argparse, asyncio, mimetypes, re
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST

async def run(a):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--renderer-process-limit=2'])
        c=await b.new_context(viewport={'width':390,'height':820},has_touch=True,service_workers='block',reduced_motion='reduce')
        p=await c.new_page()
        p.set_default_timeout(32000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        await c.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false});
        const real=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
          if(window.failJournal&&String(k).startsWith('@holysic/journal_v1:'))
            throw new DOMException('Synthetic quota','QuotaExceededError');
          return real.call(this,k,v);
        };""")
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='listen.invalid':
                if u.path=='/seed':return await r.fulfill(body='<title>Fixture</title>',content_type='text/html')
                f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(a.web) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            return await r.abort()
        await c.route('**/*',route)
        await p.goto(HOST+'/seed',wait_until='commit')
        await p.evaluate("""()=>localStorage.setItem('@holysic/preferences_v1',JSON.stringify({
          onboarded:true,launchAnimation:'off',motionFx:'off',language:'vi',
          minimalHintSeen:true,homeLayout:{doors:['liked','downloads','history','playlists']}}))""")
        await p.goto(HOST,wait_until='commit')
        library=p.get_by_role('tab',name='Thư viện',exact=True)
        await library.tap()
        await p.get_by_role('button',name='Lịch sử nghe',exact=True).tap()
        await p.get_by_test_id('library-day-replay').tap()
        await p.get_by_test_id('journal-write').tap()
        note=p.get_by_test_id('journal-note')
        body='Ghi chú thử chưa lưu, không được làm mất'
        await p.evaluate('window.failJournal=true')
        await note.fill(body)
        await expect(p.get_by_test_id('journal-status')).to_contain_text('Chưa lưu được')
        home=p.get_by_role('tab',name='Trang chủ',exact=True)
        liked=p.get_by_test_id('scene-home').get_by_role('button',name=re.compile(r'^Đã thích(?:,|$)')).first
        await home.tap()
        await p.wait_for_timeout(550)
        await liked.tap()
        if a.before:
            await expect(note).to_have_count(0)
            await expect(p.get_by_text('Chưa có bài hát đã thích',exact=True)).to_be_visible()
            print('REPRO: shortcut after journal quota failure consumed the uncommitted editor',flush=True)
            await b.close()
            return
        await expect(note).to_be_visible()
        await expect(note).to_have_value(body)
        await expect(p.get_by_text('Nhật ký đang chỉnh sửa. Giữ nháp hoặc đóng bản sửa trước khi đổi mục.',exact=True)).to_be_visible()
        await p.evaluate('window.failJournal=false')
        await p.get_by_test_id('journal-retry').tap()
        await expect(p.get_by_test_id('journal-status')).to_contain_text('Đã lưu nháp')
        await p.get_by_test_id('journal-editor-back').tap()
        await expect(note).to_have_count(0)
        await home.tap()
        await liked.tap()
        await expect(p.get_by_text('Chưa có bài hát đã thích',exact=True)).to_be_visible()
        assert not errors,errors
        assert await p.evaluate("""s=>Object.keys(localStorage).some(k=>
          k.startsWith('@holysic/journal_v1:') && localStorage.getItem(k).includes(s))""",body)
        print('PASS actual journal write failure: frozen Home→Liked preserves the exact unsaved draft, reports what to do, write retry and subsequent canonical jump succeed',flush=True)
        await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    args=ap.parse_args();args.web=args.web.resolve()
    asyncio.run(run(args))
