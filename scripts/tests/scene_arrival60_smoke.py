"""Settings → tabs → album mates, physical audio ending and fullscreen.
Usage: python scripts/tests/scene_arrival60_smoke.py WEB DIR --chromium BIN
Synthetic local WAV and images. No provider credentials or external traffic.
"""
import argparse,asyncio,base64,mimetypes,json
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED,pcm,HOST
from full_cover38_smoke import enter_cover

COLLECT="""()=>{
 window.trace=[];
 window.observe=(name)=>{
   const ticket=window.ticket=(window.ticket||0)+1;
   window.trace=[];
   const start=performance.now();
   function sample(){
     if(ticket!==window.ticket||performance.now()-start>18000)return;
     let node=document.querySelector('[data-testid="'+name+'"]');
     if(name.startsWith('scene-')&&!node)node=[...document.querySelector('[data-testid="app-tab-content"]')?.children||[]].find(n=>getComputedStyle(n).display!=='none');
     if(node){
       const s=getComputedStyle(node),m=new DOMMatrix(s.transform==='none'?'':s.transform);
       trace.push([Math.round(performance.now()-start),+s.opacity,m.m11,m.m42,window.music?.currentTime||0]);
     }
     requestAnimationFrame(sample)
   }
   sample()
 }
}"""
def metrics(rows):
    values=lambda i:[round(r[i],3) for r in rows] or [0]
    return dict(frames=len(rows),fade=len(set(x for x in values(1) if .01<x<.99)),
      zoom=max(values(2)),lift=max(values(3)),motion=len(set(values(3))))

async def check(browser,app,out,case):
    print('start',case,flush=True)
    old=case=='before'
    disabled=case in ('still','reduce')
    reduced=case=='reduce'
    mode='off' if case=='still' else 'low' if case=='quick' else 'medium'
    ctx=await browser.new_context(viewport={'width':390,'height':844},has_touch=True,
       reduced_motion='reduce' if reduced else 'no-preference',service_workers='block')
    p=await ctx.new_page();p.set_default_timeout(26000);p.set_default_navigation_timeout(80000)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    await p.add_init_script("""(()=>{const f=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.music=this;return f.apply(this,arguments)};})();""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
            f=(app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(app) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='covers.invalid':
            return await r.fulfill(body=arts[int(Path(u.path).stem)],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
        return await r.abort()
    await ctx.route('**/*',route)
    await p.goto(HOST+'/seed',timeout=18000,wait_until='domcontentloaded')
    arts=[base64.b64decode(x) for x in await p.evaluate(SEED,[5,pcm()])]
    await p.evaluate("""mode=>{
      const k='@holysic/preferences_v1',prefs=JSON.parse(localStorage.getItem(k));
      localStorage.setItem(k,JSON.stringify({...prefs,onboarded:true,minimalHintSeen:true,
        playerStyle:'FLAGSHIP',musicVideo:false,autoPlaySimilar:false,fullCoverEffect:'both',
        motionFx:mode,playerLooks:{global:{motion:true,ending:true,coverEnd:'iris'}}}));
      const a='@holysic/playback_session_v1',session=JSON.parse(localStorage.getItem(a));
      session.queue.forEach(t=>t.albumId='ha-2026');
      localStorage.setItem(a,JSON.stringify(session));
    }""", 'high' if case=='chooser' else mode)
    tag=p.get_by_test_id
    lab=lambda s:p.get_by_label(s,exact=True).last
    btn=lambda s:p.get_by_role('button',name=s,exact=True).last
    async def shot(name):
        await p.screenshot(path=out/(case+'-'+name+'.png'))
    async def observe(name):
        await p.evaluate('name=>observe(name)',name)
    async def read(name):
        rows=await p.evaluate('()=>{window.ticket++;return window.trace}')
        (out/(case+'-'+name+'.json')).write_text(json.dumps(rows))
        m=metrics(rows);print(case,name,m,flush=True);return m
    try:
        await p.goto(HOST,wait_until='domcontentloaded')
        await tag('mini-player').wait_for()
        await p.evaluate(COLLECT)
        if case=='chooser':
            await p.get_by_role('tab',name='HolySic',exact=True).click()
            await p.get_by_text('Giao diện & màu sắc',exact=True).last.click()
            await btn('Phong cách').click()
            await btn('Tinh chỉnh').click()
            await btn('Phản hồi').click()
            # The sample for the previously selected style also plays when
            # entering Feedback. Do not count it toward the next selection.
            await p.wait_for_timeout(800)
            for name in ('Tĩnh','Nhanh','Êm'):
                await observe('transition-preview')
                await btn(name).click()
                await p.wait_for_timeout(530)
                m=await read(name)
                if name=='Tĩnh':assert m['fade']==0
                else:assert m['fade']>0
            # The current font is already in use. A change only to transitions
            # must not introduce a new font acknowledgement or change type.
            await expect(btn('Cho phép phông hệ thống nếu thiếu phông')).to_have_count(0)
            await expect(btn('Dùng phong cách này')).to_be_enabled()
            await shot('settings')
            await btn('Dùng phong cách này').click()
            await p.wait_for_function("""()=>JSON.parse(localStorage.getItem('@holysic/preferences_v1')).motionFx==='medium'""")
            await p.reload(wait_until="domcontentloaded");await tag('mini-player').wait_for()
            await p.evaluate(COLLECT)
        await observe('scene-library')
        await p.get_by_role('tab',name='Thư viện',exact=True).click()
        await p.wait_for_timeout(750)
        m=await read('library')
        if disabled or old:assert m['fade']==0,m
        else:
            assert m['fade']>0, m
            if case=='quick':assert m['lift']==0,m
            else:assert m['lift']>0,m
        if case=='chooser':
            assert not errors,errors
            print('PASS chooser from Settings through persistent tab transition',flush=True)
            return
        await tag('mini-player-open').tap()
        await lab('Phát').tap()
        await p.wait_for_function('window.music&&!music.paused&&music.currentTime>.2')
        await p.wait_for_timeout(950)
        await p.evaluate('window.first=music;music.playbackRate=.5')
        if case=='soft':
            await lab('Giao diện tối giản').hover()
            await p.mouse.down()
            try: await lab('Tùy chỉnh và mẫu').wait_for(timeout=8000)
            finally: await p.mouse.up()
            await lab('Tùy chỉnh và mẫu').click()
            await tag('ending-open').click()
            await tag('ending-coverEnd').click()
            await tag('ending-coverEnd-iris').click()
            await tag('ending-coverEnd-iris').scroll_into_view_if_needed()
            await shot('choice')
            await p.get_by_text('Áp dụng · ',exact=False).last.click()
            await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
            await lab('Đóng').click()
            await p.wait_for_timeout(560)
        await observe('iris-top')
        await p.evaluate('music.playbackRate=.5;music.currentTime=43.48')
        await p.wait_for_function('music.currentTime>=44.48 && music===first')
        if not disabled and not old:await shot('end')
        m=await read('end')
        if old or disabled:assert not m['frames'],m
        else:assert m['motion']>=3,m
        await observe('player-sleeve-image')
        await p.wait_for_function('music!==first&&!music.paused')
        await p.wait_for_timeout(940)
        m=await read('arrival')
        if disabled:assert m['fade']==0,m
        if not (disabled or old):
            assert m['fade']>0,m
            if case=='soft':assert m['zoom']>1,m
        await expect(p.get_by_text('Những ngày xưa',exact=True).last).to_be_visible()
        assert await p.evaluate('first.paused&&!music.paused')
        if case=='soft':
            await enter_cover(p)
            await p.set_viewport_size({'width':844,'height':390})
            await p.wait_for_timeout(620)
            await p.evaluate('window.second=music;music.playbackRate=.5;music.currentTime=43.35')
            await observe('iris-top')
            await p.wait_for_function('music.currentTime>=44.53 && music===second')
            await shot('wide-end')
            m=await read('wide-end')
            assert m['motion']>=3,m
            await observe('full-art-image')
            await p.wait_for_function('music!==second&&!music.paused')
            await p.wait_for_timeout(1000)
            m=await read('wide-return')
            assert m['zoom']>1 and m['fade']>0,m
            await shot('wide-return')
        assert not errors,errors
        print('PASS',case,'real WAV sibling tracks, end and arrival',flush=True)
    except Exception as exc:
        print('EXC',str(exc)[:420],flush=True)
        print('FAIL',case,errors,(await p.locator('body').inner_text())[-650:],flush=True)
        await shot('failure')
        raise
    finally:await ctx.close()
async def main(args):
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in args.cases:await check(b,args.root.resolve(),args.out,case)
        await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser()
    a.add_argument('root',type=Path);a.add_argument('out',type=Path)
    a.add_argument('--chromium',required=True)
    a.add_argument('--cases',nargs='+',default=['soft','quick','still','reduce','chooser'])
    asyncio.run(main(a.parse_args()))
