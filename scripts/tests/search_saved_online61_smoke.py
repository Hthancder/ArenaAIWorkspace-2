"""Honest saved vs online results in actual Search; exact-copy and failed catalogue fixtures."""
import argparse, asyncio, mimetypes
from pathlib import Path
from urllib.parse import parse_qs,unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import HOST,SEED,pcm
from search_collections56_smoke import CASE
from search_album_rail56_smoke import item

ALBUMS=[
    (281,'Cánh đồng','An Nhiên',2024,5),
    (282,'Cánh đồng','An Nhiên',2012,2),
    (286,'Cánh đồng','Vũ',2020,1),
    (901,'Cánh đồng','An Nhiên',1985,7),
]
PRE="""()=>{
  const d=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
  for(const m of Object.values(d))
    if(m.track.albumId==='286')m.track.albumPosition={disc:1,number:1,total:1};
  localStorage.setItem('@holysic/downloads_v1',JSON.stringify(d));
  const prefs=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
  localStorage.setItem('@holysic/preferences_v1',JSON.stringify({...prefs,themeMode:'dark',musicVideo:false}));
}"""
async def run(b,a,width):
    c=await b.new_context(viewport={'width':width,'height':830},has_touch=True,service_workers='block',reduced_motion='reduce')
    p=await c.new_page()
    p.set_default_timeout(45000)
    err=[];calls=[];queries=[];lookups=[];browse_failed=False
    p.on('pageerror',lambda e:err.append(str(e)))
    await c.add_init_script("""window.starts=0;const f=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
        window.currentAudio=this;this.addEventListener('playing',()=>window.starts++,{once:true});}
        return f.apply(this,arguments);};""")
    async def route(r):
        u=urlsplit(r.request.url)
        args=parse_qs(u.query)
        cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>Fixture</title>',content_type='text/html')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname not in ('localhost','127.0.0.1'):
            calls.append(u.hostname+u.path)
        if u.hostname=='itunes.apple.com':
            if u.path=='/search':
                q=args.get('term',[''])[0];entity=args.get('entity',[''])[0]
                queries.append((q,entity))
                if browse_failed and q=='canh dong 2024':return await r.fulfill(status=503,headers=cors)
                rows=[dict(item(row[:4]),artworkUrl100='',trackCount=row[4]) for row in ALBUMS] if q=='canh dong' and entity=='album' else []
                return await r.fulfill(json={'results':rows,'resultCount':len(rows)},headers=cors)
            if u.path=='/lookup':
                lookups.extend(args.get('id',[]))
                return await r.fulfill(json={'results':[],'resultCount':0},headers=cors)
        return await r.abort()
    await c.route('**/*',route)
    print('START',width,a.web,flush=True)
    await p.goto(HOST+'/seed',wait_until='commit')
    wav=pcm();covers=await asyncio.wait_for(p.evaluate(SEED,[10,wav]),50)
    await asyncio.wait_for(p.evaluate(CASE,[covers,width,wav]),50)
    await p.evaluate(PRE)
    await p.goto(HOST,wait_until='commit')
    try:
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
        await p.get_by_test_id('search-scope-menu').tap()
        await p.get_by_test_id('search-source-itunes').tap()
        await p.get_by_test_id('search-apply').tap()
        field=p.get_by_test_id('music-search-input')
        await field.fill('canh dong');await field.press('Enter')
        rail=p.get_by_test_id('search-album-rail')
        await expect(rail).to_be_visible()
        fields=p.get_by_test_id('search-device-collections')
        await p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
        if a.before:
            await expect(rail.get_by_test_id('search-catalogue-album')).to_have_count(4)
            await expect(fields).to_have_count(0)
            if a.proof:await p.screenshot(path=a.proof/'old-search-connected.png')
            print('R60: local track rows exist but exact saved release shelf missing online; all 4 remote editions',flush=True)
            return
        await expect(fields).to_be_visible()
        await expect(fields.locator('[data-testid^="search-album-match-"]')).to_have_count(3)
        await expect(rail.get_by_test_id('search-catalogue-album')).to_have_count(3)
        await expect(rail.get_by_role('heading',name='Album trên mạng',exact=True)).to_be_visible()
        assert not await rail.get_by_text('Vũ',exact=False).count()
        assert await rail.get_by_text('1985',exact=False).count()==1
        assert await rail.get_by_text('2024',exact=False).count()==1
        liked=p.get_by_role('button',name='Album, Cánh đồng, An Nhiên · 2024 · 2/5 bài đã tải',exact=True)
        await liked.focus()
        if a.proof:await p.screenshot(path=a.proof/'new-search-connected.png')
        start=list(lookups)
        await p.keyboard.press('Enter')
        collection=p.get_by_test_id('collection-scroll')
        await expect(collection).to_contain_text('Qua thềm cỏ')
        await expect(collection).not_to_contain_text('Vọng mưa')
        await p.get_by_test_id('play-collection').tap()
        await p.wait_for_function('window.currentAudio?.currentTime>.2')
        queue=await p.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(t=>t.id)""")
        assert queue==['itunes-r20-1','itunes-r20-0'],queue
        await expect(liked).to_be_focused()
        await expect(field).to_have_value('canh dong')
        assert lookups==start and await p.evaluate('window.starts')==1,(lookups,start)
        browse_failed=True
        await field.fill('canh dong 2024');await field.press('Enter')
        await expect(liked).to_be_visible()
        await expect(p.get_by_test_id('search-status-unavailable')).to_be_visible()
        await expect(p.get_by_test_id('search-status-empty')).to_have_count(0)
        assert ('canh dong','album') in queries
        assert not err,err
        print('PASS connected: 3 playable saved editions; only the verified full duplicate is hidden; partial + same-title distinct online editions retained; 2024 opens/plays cache in disc order, Back restores focus, 503 leaves it reachable',flush=True)
    except Exception:
        print('FAIL',width,err,calls[-25:],queries[-15:],(await p.locator('body').inner_text())[-2400:],flush=True)
        raise
    finally:await c.close()

async def main(a):
    a.web=a.web.resolve()
    if a.proof:a.proof.mkdir(parents=True,exist_ok=True)
    print('BROWSER launch',a.chromium,flush=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--renderer-process-limit=2'])
        print('BROWSER ready',flush=True)
        await run(b,a,a.width)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--proof',type=Path);ap.add_argument('--width',type=int,default=390)
    ap.add_argument('--before',action='store_true')
    asyncio.run(main(ap.parse_args()))
