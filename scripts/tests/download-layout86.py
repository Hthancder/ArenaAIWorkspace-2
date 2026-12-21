"""Compare the Downloads and Cách xem chrome on the same actual saved songs."""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_listen65_smoke import AUDIO,CASE,FIXTURE,HIT,HOST,KEEP,SEED,SETUP,wav

async def run(b,a):
    c=await b.new_context(viewport={'width':320,'height':568},has_touch=True,
                          service_workers='block',reduced_motion='reduce')
    p=await c.new_page();p.set_default_timeout(13000)
    err=[]
    p.on('pageerror',lambda e:err.append(str(e)))
    await c.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      window.starts=0;const f=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
        window.activeAudio=this;this.addEventListener('playing',()=>window.starts++,{once:true});
      }return f.apply(this,arguments);}""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname!=urlsplit(HOST).hostname: return await r.abort()
        if u.path=='/seed':return await r.fulfill(body='<title>R86 fixture</title>',content_type='text/html')
        target=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if target.is_relative_to(a.web) and target.is_file():
            return await r.fulfill(path=target,content_type=mimetypes.guess_type(target)[0] or 'application/octet-stream')
        return await r.fulfill(status=404)
    await c.route('**/*',route)
    try:
        await p.goto(HOST+'/seed',wait_until='commit')
        raw=base64.b64encode(wav()).decode()
        art=await p.evaluate(SEED,[10,raw])
        await p.evaluate(CASE,[art,320,raw])
        await p.evaluate(SETUP,[art,320])
        await p.evaluate(FIXTURE)
        await c.set_offline(True)
        await p.goto(HOST,wait_until='commit')
        library=p.get_by_test_id('scene-library')
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await library.get_by_text('Vọng mưa',exact=True).first.tap()
        await p.wait_for_function('window.activeAudio?.currentTime>.2')
        await p.evaluate(KEEP)
        await library.get_by_role('button',name='Đã tải',exact=True).tap()
        first=library.get_by_test_id('download-list').get_by_text('Con đường ven biển',exact=True).first
        await expect(first).to_be_in_viewport()
        print('DOWNLOAD_FIRST_Y320',round((await first.bounding_box())['y'],1),flush=True)
        await p.screenshot(path=a.out/'phone.png')
        await p.set_viewport_size({'width':568,'height':320})
        view=library.get_by_test_id('download-view-launcher')
        await view.press('Enter')
        dialog=p.get_by_role('dialog').last
        await expect(dialog.get_by_text('Cách xem',exact=True)).to_be_visible()
        group=dialog.get_by_role('heading',name='Nhóm theo',exact=True)
        sort=dialog.get_by_role('heading',name='Sắp xếp bài',exact=True)
        await group.wait_for();await sort.wait_for()
        aa,bb=await group.bounding_box(),await sort.bounding_box()
        await p.screenshot(path=a.out/'wide.png')
        print('DOWNLOAD_VIEW_OPTIONS_BOXES',aa,bb,flush=True)
        if not a.before:
            await expect(dialog.get_by_test_id('picker-split-index')).to_be_visible()
            assert abs(aa['y']-bb['y'])<=1 and bb['x']>aa['x']+110,(aa,bb)
            for label in ('Nhóm theo: Không nhóm','Sắp xếp bài: Tên A–Z'):
                button=dialog.get_by_role('button',name=label,exact=True)
                position=await button.evaluate(HIT)
                assert min(position['w'],position['h'])>=44 and position['hit'],position
        await dialog.get_by_role('button',name='Nhóm theo: Không nhóm',exact=True).press('Enter')
        await expect(view).to_be_focused()
        await view.press('Enter')
        await dialog.get_by_role('button',name='Sắp xếp bài: Tên A–Z',exact=True).press('Enter')
        await expect(view).to_be_focused()
        await expect(view).to_contain_text('Tên A–Z')
        info=await p.evaluate(AUDIO)
        assert info['same'] and info['starts']==1 and not info['paused'],info
        assert not err,err
        print('DOWNLOAD_VIEW_OPTIONS_REAL_ROUTE',info,flush=True)
    finally:await c.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true')
    a=ap.parse_args();a.web=a.web.resolve();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:await run(b,a)
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
