"""Real app Home moods and Search, all I/O routed to disposable fixtures."""
import argparse, asyncio, base64, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, unquote_plus, urlsplit

from playwright.async_api import Error as PageError, async_playwright, expect
from download_offline_smoke import fixture
from search_editions62_smoke import HOST, APPLE, STUDIO, LIVE, UNIQUE, SEED

SEARCH='canh dong'
EMPTY_SEARCH='mua khong co loi'
MOOD='lofi chill beats study'
EMPTY='ambient piano focus Hans Zimmer'.lower()
MOOD_TITLE='Thư Giãn & Lo-Fi'
RETRY_TRACK={**UNIQUE,'trackId':7791,'trackName':'Gió thổi qua hiên','previewUrl':None}
LATE_HINT={**STUDIO,'trackId':7792,'trackName':'Gợi ý khác từ mạng','artistName':'Ngân Hà'}
HEADERS={'Access-Control-Allow-Origin':'*'}

async def scenario(browser,a,mode,width,height):
    ctx=await browser.new_context(viewport=dict(width=width,height=height),has_touch=True,
      reduced_motion='reduce',service_workers='block',locale='vi-VN')
    p=await ctx.new_page();p.set_default_timeout(12000)
    queries=[];errs=[];failed=[];suggested=asyncio.Event();release=asyncio.Event()
    main_requested=asyncio.Event();main_release=asyncio.Event()
    mood_requested=asyncio.Event();mood_release=asyncio.Event()
    suggest_hold=mode!='search-early';mood_status=503
    hold_main=mode=='search-early';hold_mood=mode=='home-pause'
    p.on('requestfailed',lambda request:failed.append((request.url,request.failure)))
    await ctx.add_init_script(r'''(()=>{
      window.discoveryDecoders=[];window.discoveryStarts=0;
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement){discoveryStarts++;if(!discoveryDecoders.includes(this))discoveryDecoders.push(this);}
        return play.apply(this,arguments);
      };
    })();''')
    p.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
        nonlocal hold_main,hold_mood,suggest_hold,mood_status
        u=urlsplit(r.request.url);q=parse_qs(u.query)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='fixture',content_type='text/html')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname==APPLE and u.path=='/search':
            term=q.get('term',[''])[0].casefold();kind=q.get('entity',[''])[0];limit=q.get('limit',[''])[0]
            queries.append((term,kind,limit))
            rows=[];code=200
            if term in (SEARCH,EMPTY_SEARCH) and kind=='song':
                if limit=='6':
                    if suggest_hold:suggested.set();await release.wait()
                    rows=[LATE_HINT]
                else:
                    if hold_main:
                        main_requested.set()
                        await main_release.wait()
                    rows=[STUDIO,LIVE,UNIQUE] if term==SEARCH else []
            if term==MOOD:
                if hold_mood:
                    mood_requested.set()
                    await mood_release.wait()
                code=mood_status if isinstance(mood_status,int) else mood_status.get(kind,200)
                if code==200 and kind=='song':rows=[RETRY_TRACK]
            try:return await r.fulfill(status=code,headers=HEADERS,json={'resultCount':len(rows),'results':rows})
            except PageError:
                if not r.request.failure:raise
                return
        return await r.abort()
    await ctx.route('**/*',route)
    async def shot(name):
        if a.out:
            a.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=a.out/f'{mode}-{width}x{height}-{name}.png',animations='disabled')
    T=p.get_by_test_id
    exact=lambda s:p.get_by_text(s,exact=True).filter(visible=True)
    tab=lambda s:p.get_by_role('tab',name=s,exact=True)
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED,[STUDIO,base64.b64encode(fixture()[1]).decode()])
        await p.evaluate("""theme=>{let k='@holysic/preferences_v1',o=JSON.parse(localStorage.getItem(k));
          localStorage.setItem(k,JSON.stringify({...o,themeMode:theme,minimalHintSeen:true,searchSuggestions:true}));
          const t=Date.now();localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',
            version:'1.0.0-beta.1',firstSeenAt:t,lastLaunchAt:t,launches:1,notes:[]}));}""", 'dark' if width==320 else 'light')
        await p.goto(HOST)
        if a.large:
            await p.add_style_tag(content='''[data-testid=home-mood-results] [dir=auto] {
              font-size:26px!important;line-height:33px!important;
            }''')
        skip=exact('Bỏ qua')
        if await skip.is_visible():await skip.click()
        if mode=='search':
            await tab('Tìm kiếm').click()
            box=T('music-search-input');await box.fill(SEARCH)
            await asyncio.wait_for(suggested.wait(),6)
            saved=T('search-device-download').get_by_text(STUDIO['trackName'],exact=True)
            public=exact(UNIQUE['trackName'])
            await public.wait_for();await saved.wait_for()
            await p.wait_for_timeout(180)
            b0,p0=await saved.bounding_box(),await public.bounding_box()
            await shot('before-late-hint')
            release.set();suggest_hold=False
            if a.before:await expect(T('search-suggestion')).to_have_count(1)
            else:await p.wait_for_timeout(700)
            b1,p1=await saved.bounding_box(),await public.bounding_box()
            delta=round(b1['y']-b0['y'],1); deltap=round(p1['y']-p0['y'],1)
            print('LATE_HINT_SHIFT',width,round(b0['y'],1),round(b1['y'],1),delta,deltap,flush=True)
            if a.before:assert abs(delta)>=28 and abs(deltap)>=28,(b0,b1,p0,p1)
            else:
                assert abs(delta)<=1 and abs(deltap)<=1,(b0,b1,p0,p1)
                await expect(T('search-suggestion')).to_have_count(0)
                # The same field and exact recordings are still usable.
                await expect(box).to_have_value(SEARCH)
            await shot('late-hint-resolved')
            if not a.before:
                pos=(b0['x']+b0['width']/2,b0['y']+b0['height']/2)
                assert await p.evaluate('([x,y])=>document.querySelector("[data-testid=search-device-download]").contains(document.elementFromPoint(x,y))',pos)
                await p.touchscreen.tap(*pos)
                await p.wait_for_function("discoveryDecoders.length===1&&!discoveryDecoders[0].paused&&discoveryDecoders[0].currentTime>.1&&discoveryDecoders[0].src.startsWith('blob:')")
                assert 'itunes-7701' in await p.evaluate("localStorage.getItem('@holysic/playback_session_v1')||''")
                print('EXACT_LOCAL_ROW_STILL_HITTABLE',width,flush=True)
        elif mode in ('search-early','search-alternatives'):
            await tab('Tìm kiếm').click()
            box=T('music-search-input')
            await box.fill(EMPTY_SEARCH if mode=='search-alternatives' else SEARCH)
            if mode=='search-alternatives':
                await T('search-status-empty').wait_for()
                release.set()
                await expect(T('search-suggestion')).to_have_count(1)
                await expect(T('search-status-empty')).to_be_visible()
                assert await T('search-device-download').count()==0
                print('EMPTY_STILL_SHOWS_ALTERNATIVES',width,flush=True)
            else:
                await asyncio.wait_for(main_requested.wait(),6)
                await expect(T('search-suggestion')).to_have_count(1)
                local=T('search-device-download').get_by_text(STUDIO['trackName'],exact=True)
                await local.wait_for()
                assert (await local.bounding_box())['y']<(await T('search-suggestion').bounding_box())['y']
                await shot('suggest-before-online')
                hold_main=False;main_release.set()
                await exact(UNIQUE['trackName']).wait_for()
                await expect(T('search-suggestion')).to_have_count(1)
                print('EARLY_HINT_PRESERVED_BELOW_LOCAL',width,flush=True)
        elif mode=='home-pause':
            await tab(MOOD_TITLE).click()
            await asyncio.wait_for(mood_requested.wait(),6)
            await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
            await p.wait_for_function("!!document.querySelector('[data-testid=music-search-input]')")
            await p.wait_for_timeout(420)
            attempts=lambda:sum(1 for term,kind,_ in queries if term==MOOD and kind=='song')
            assert attempts()==1,queries
            assert any(MOOD in unquote_plus(u).lower() and e and 'ABORTED' in e for u,e in failed),failed
            hold_mood=False;mood_release.set()
            await p.get_by_role('tab',name='Trang chủ',exact=True).click()
            tray=T('home-mood-results')
            await expect(tray.get_by_text('Lượt tìm đang tạm dừng.',exact=True)).to_be_visible()
            await p.wait_for_timeout(500)
            assert attempts()==1,queries
            mood_status={'album':503,'song':200}
            await T('home-mood-retry').click()
            await expect(tray.get_by_text(RETRY_TRACK['trackName'],exact=True)).to_be_visible()
            await expect(tray.get_by_text('Một số nguồn chưa phản hồi.',exact=True)).to_be_visible()
            assert attempts()==2,queries
            await shot('mood-partial-visible')
            mood_status=503
            await T('home-mood-retry').evaluate('(button) => {button.click(); button.click();}')
            await expect(tray.get_by_text('Chưa kết nối được nguồn nhạc.',exact=True)).to_be_visible()
            await expect(tray.get_by_text(RETRY_TRACK['trackName'],exact=True)).to_be_visible()
            assert attempts()==3 and await p.evaluate('discoveryDecoders.length')==0,queries
            print('MOOD_PAUSED_THEN_EXPLICIT_RETRY',width,attempts(),'partial tracks retained',flush=True)
        else:
            context=None
            if mode=='home-player':
                suggest_hold=False;release.set()
                await tab('Tìm kiếm').click()
                await T('music-search-input').fill(SEARCH)
                await T('search-device-download').get_by_text(STUDIO['trackName'],exact=True).click()
                await p.wait_for_function("discoveryDecoders.length===1&&discoveryDecoders[0].currentTime>.15")
                context=await p.evaluate("()=>({src:discoveryDecoders[0].src,at:discoveryDecoders[0].currentTime,starts:discoveryStarts})")
                await tab('Trang chủ').click()
            await tab(MOOD_TITLE).click()
            if a.before:
                await exact('Chưa tìm được bài nào').wait_for()
                assert not await exact('Thử lại').filter(has=p.locator('[data-testid=home-mood-retry]')).count()
                assert any(term==MOOD for term,_,_ in queries),queries
                print('MOOD_HTTP_503_SHOWN_AS_NO_TRACKS',width,flush=True)
                await shot('mood-failure')
            else:
                tray=T('home-mood-results')
                await expect(tray.get_by_text('Chưa kết nối được nguồn nhạc.',exact=True)).to_be_visible()
                retry=T('home-mood-retry')
                if mode!='home-player':await retry.scroll_into_view_if_needed()
                geometry=await retry.evaluate('''e=>{
                  const r=e.getBoundingClientRect(),t=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                  const dock=document.querySelector('[data-testid=app-bottom-dock]').getBoundingClientRect().top;
                  return [r.width,r.height,e.contains(t),r.bottom,dock]}''')
                assert min(geometry[:2])>=44 and geometry[2] and geometry[3]<=geometry[4]+.5,geometry
                await shot('mood-failure')
                mood_status=200
                await retry.focus()
                await p.keyboard.press('Enter')
                await tray.get_by_text(RETRY_TRACK['trackName'],exact=True).wait_for()
                await expect(tray.get_by_role('heading',name=MOOD_TITLE)).to_be_focused()
                await p.keyboard.press('Tab')
                await expect(tray.get_by_role('button',name='Phát tất cả',exact=True)).to_be_focused()
                await shot('mood-recovered')
                await tab('Tập Trung Sâu').click()
                await expect(tray.get_by_text('Chưa tìm được bài nào',exact=True)).to_be_visible()
                await expect(retry).to_have_count(0)
                await expect(tray.get_by_text(RETRY_TRACK['trackName'],exact=True)).to_have_count(0)
                assert any(term==EMPTY for term,_,_ in queries),queries
                await tab('Dành cho bạn').click()
                await expect(tray).to_have_count(0)
                print('MOOD_RECOVERY',width,geometry,'HTTP503 vs empty vs explicit retry OK',flush=True)
                if context:
                    reading=await p.evaluate("()=>({src:discoveryDecoders[0].src,at:discoveryDecoders[0].currentTime,starts:discoveryStarts,paused:discoveryDecoders[0].paused})")
                    assert reading['src']==context['src'] and reading['starts']==context['starts'] and reading['at']>context['at'] and not reading['paused'],(context,reading)
                    print('MOOD_SAME_LOCAL_DECODER',width,context['at'],reading['at'],reading['starts'],flush=True)
        assert not errs,errs
    except Exception:
        print('DISCOVERY_FAIL',mode,width,queries,errs,(await p.locator('body').inner_text())[:1900],flush=True)
        await shot('error')
        raise
    finally:
        release.set();main_release.set();mood_release.set();await ctx.close()

async def main(a):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        try:
            for mode in a.modes.split(','):
                for width in [int(x) for x in a.widths.split(',')]:
                    await scenario(b,a,mode,width,320 if a.large and width>=480 else 720 if width==320 else 844)
        finally:await b.close()

if __name__=='__main__':
    arg=argparse.ArgumentParser()
    arg.add_argument('web',type=Path);arg.add_argument('--chromium',required=True)
    arg.add_argument('--out',type=Path);arg.add_argument('--before',action='store_true')
    arg.add_argument('--large',action='store_true');arg.add_argument('--modes',default='search,home,search-early,search-alternatives,home-pause');arg.add_argument('--widths',default='320,390')
    a=arg.parse_args();a.web=a.web.resolve();asyncio.run(main(a))
