"""Exercise the real lyric picker and count covered UI work, with a local 120s WAV.
Run against an Expo Web export; --before records the identical R64 fixture.
Web text stress is a CSS simulation; it is not iOS Dynamic Type or a frame-rate test.
"""
import argparse, asyncio, mimetypes, base64
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
from lyric_transition60_smoke import SEED, OBSERVE, HOST,wav

async def exercise(browser,a,width,light=False,quiet=False, dense=False):
    ctx=await browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},
        has_touch=True,service_workers='block',reduced_motion='reduce' if quiet else 'no-preference',
        locale='vi-VN', color_scheme='light' if light else 'dark')
    p=await ctx.new_page()
    p.set_default_timeout(7500);p.set_default_navigation_timeout(60000)
    errors=[]
    p.on('pageerror',lambda exc:errors.append(str(exc)))
    base=a.web.resolve()
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<html></html>',content_type='text/html')
            f=(base/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(base) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route)
    await p.add_init_script(OBSERVE)
    await p.add_init_script("window.__HS_PERF__={}; Object.defineProperty(navigator,'onLine',{get:()=>false})")
    t=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True).last
    tab=lambda name:p.get_by_role('tab',name=name,exact=True)
    profile=('dense-' if dense else '')+str(width)+('-light' if light else '-dark')+('-quiet' if quiet else '')
    async def shoot(name):
        await p.wait_for_timeout(380)
        await p.screenshot(path=a.out/(profile+'-'+name+'.png'),timeout=25000)

    async def open_style():
        if await t('lyrics-tools-toggle').count():
            await t('lyrics-tools-toggle').tap()
        await t('lyrics-style-open').tap()
        await t('style-save').wait_for()
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED,[base64.b64encode(wav()).decode(),'cross',False])
        await p.evaluate("""(light)=>{
            localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',
            version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}));
            const k='@holysic/preferences_v1';
            localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),offlinePill:false,
            themeMode:light?'light':'dark',lyricPoints:0,lyricsEffect:'tonal'}));
        }""",light)
        if dense:
            await p.evaluate('''()=>{
                const k='@holysic/lyrics_v1/itunes-vocal60',l=JSON.parse(localStorage.getItem(k));
                l.lines=Array.from({length:600},(_,i)=>({id:'ln'+i,text:'Khúc nhạc '+i, startSec:i*.2}));
                localStorage.setItem(k,JSON.stringify(l));
                const ix='@holysic/lyrics_index_v1',r=JSON.parse(localStorage.getItem(ix));r['itunes-vocal60'].lines=600;
                localStorage.setItem(ix,JSON.stringify(r));
            }''')
        await p.goto(HOST)
        await t('mini-player').get_by_label('Phát',exact=True).tap(timeout=50000)
        await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
        await p.evaluate('window.original=music;window.originalPlays=plays')
        await t('mini-player-open').tap()
        await label('Thu nhỏ trình phát').wait_for()
        await label('Lời nhạc').tap()
        await t('lyrics-page').wait_for()
        await p.wait_for_timeout(440)

        async def audible():
            assert not errors,errors
            assert await p.evaluate('music===original&&plays===originalPlays&&!music.paused')
        async def prefs():
            return await p.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1'))")
        async def apply():
            await t('style-save').tap()
            await t('style-save').wait_for(state='detached')
            await p.wait_for_timeout(450)
            await audible()
        async def hit(el):
            # A bounding box alone misses overlaps with a modal or a sticky tab at 2×.
            await el.scroll_into_view_if_needed()
            await p.wait_for_timeout(100)
            ok=await el.evaluate('''e=>{
                const r=e.getBoundingClientRect(),a=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                return e.contains(a)&&r.width>=43.8&&r.height>=43.8&&r.right<=innerWidth+.1;
            }''')
            assert ok, (await el.bounding_box(), await el.inner_text())
        await open_style()
        sample=t('lyric-style-preview')
        if dense:
            await p.wait_for_timeout(650)
            await p.evaluate('window.__HS_PERF__={};window.begin=music.currentTime')
            await p.wait_for_timeout(4000)
            elapsed,counters=await p.evaluate('[music.currentTime-begin,window.__HS_PERF__]')
            print(profile,'4s covered',round(elapsed,2),counters)
            assert elapsed>3.25 and counters['lyricLine']>=16,counters
            if not a.before:
                for k in ('render:LyricsView','render:MiniPlayer'):
                    assert counters.get(k,0)<=2,(k,counters)
            await apply()
            if not a.before:
                # Check the *visible row*, not merely the timed DOM attribute.
                state=await p.evaluate('''()=>{
                    const row=document.querySelector('[data-testid="lyrics-page"] [aria-current="time"]');
                    if(!row)return {};
                    const n=Number(row.getAttribute('aria-label').split(' ').pop()), r=row.getBoundingClientRect();
                    return {n,at:music.currentTime/.2,visible:row.contains(document.elementFromPoint(
                        r.x+r.width/2,r.y+r.height/2))};
                }''')
                assert state.get('visible') and abs(state['at']-state['n'])<2,state
                print('PASS catch-up',state)
            await shoot('revealed')
            return

        await shoot('effects')
        if not a.before:
            first=await sample.get_attribute('aria-label')
            if quiet:
                await p.wait_for_timeout(2350)
                assert first==await sample.get_attribute('aria-label')
                await label('Mẫu tiếp theo').tap()
                assert first!=await sample.get_attribute('aria-label')
                assert not await label('Xem chậm một nửa').count()
            else:
                await expect(sample).not_to_have_attribute('aria-label',first,timeout=3500)
                await label('Xem chậm một nửa').tap()
                await label('Song ca').tap()
                await label('Xem lại').tap()
                # Compare the next screens at the same playback rate and voice as the original.
                await label('Song ca').tap()
                await label('Xem chậm một nửa').tap()
            await tab('Hiệu ứng').focus()
            await p.keyboard.press('ArrowRight')
            await expect(tab('Chuyển câu')).to_be_focused()
            await expect(t('style-cross')).to_have_attribute('aria-checked','true')
        await tab('Chuyển câu').tap()
        await shoot('lines')
        await tab('Kiểu chữ').tap()
        await shoot('text')
        await p.set_viewport_size(dict(width=568,height=320))
        await tab('Hiệu ứng').tap()
        await shoot('wide')
        await t('lyric-bubble').tap()
        await shoot('wide-bubble')
        shown=await sample.evaluate('''e=>{
            const r=e.getBoundingClientRect();
            return r.top>=0&&r.bottom<=innerHeight&&r.width>100&&r.height>=40;
        }''')
        await apply()
        print(profile,'last effect preview',shown,'size after saving an effect',(await prefs())['lyricPoints'])
        if a.before:return
        assert shown and (await prefs())['lyricPoints']==0
        assert (await prefs())['lyricsEffect']=='bubble'
        await p.set_viewport_size(dict(width=width,height=568 if width==320 else 844))
        await p.wait_for_timeout(430)
        await open_style()
        if width==320 and not dense:
            # A label that wraps could toggle its own compact layout every frame.
            await p.locator('body').evaluate(SCALE.replace('*2+', '*1.5+'))
            await p.wait_for_timeout(320)
            await p.evaluate('''()=>{
              window.tabChanges=0;
              const observer=new MutationObserver(ms=>{
                for(const m of ms)if(m.target.parentElement?.closest('[role=tab]'))window.tabChanges++;
              });
              observer.observe(document.body,{subtree:true,characterData:true});
            }''')
            for w in (520,510,465):
                await p.set_viewport_size(dict(width=w,height=320))
                await p.wait_for_timeout(450)
                h,changes=await t('style-options').evaluate('e=>[e.clientHeight,tabChanges]')
                print('1.5×',w,'options height',h,'label mutations',changes)
                assert h>=80 and changes<=3
            await p.set_viewport_size(dict(width=320,height=568))
        else:
            await p.locator('body').evaluate(SCALE)
        await p.wait_for_timeout(300)
        await hit(t('lyric-marker'))
        await t('lyric-marker').tap()
        await shoot('large')
        await hit(t('style-manage'))
        await t('style-manage').tap()
        box=t('lyric-bubble')
        await expect(box).to_have_attribute('aria-checked','true')
        await box.focus()
        await p.keyboard.down('Space')
        await p.keyboard.down('Space')
        await expect(box).to_have_attribute('aria-checked','true')
        await p.keyboard.up('Space')
        await expect(box).to_have_attribute('aria-checked','false')
        await t('style-manage').tap()
        await expect(t('lyric-bubble')).to_have_count(0)
        await p.keyboard.press('Escape')
        await t('style-save').wait_for(state='detached')
        target=t('lyrics-tools-toggle') if await t('lyrics-tools-toggle').count() else t('lyrics-style-open')
        await expect(target).to_be_focused(timeout=2500)
        assert (await prefs())['lyricsEffect']=='bubble'
        assert 'bubble' not in (await prefs())['hiddenLyricEffects']
        await open_style()
        await tab('Kiểu chữ').tap()
        await expect(t('style-caption')).to_have_text('Tự động')
        await t('style-song').press('Space')
        await expect(t('style-song')).to_have_attribute('aria-checked','true')
        await label('Tăng cỡ chữ').tap()
        await expect(t('style-caption')).to_have_text('26 pt')
        await t('style-serif').press('Space')
        await apply()
        key='song:itunes-vocal60'
        def local(saved):
            return saved['songLyricTypes'].get(key)
        saved=await prefs()
        assert local(saved)=={'size':26,'family':'serif'} and saved['lyricPoints']==0,saved.get('songLyricTypes')
        await open_style()
        await tab('Kiểu chữ').tap()
        await expect(t('style-song')).to_have_attribute('aria-checked','true')
        await t('style-all').tap()
        await label('Tăng cỡ chữ').tap()
        await label('Tăng cỡ chữ').tap()
        await apply()
        saved=await prefs()
        assert local(saved)['size']==26 and saved['lyricPoints']==27,saved.get('lyricPoints')
        await open_style()
        await tab('Kiểu chữ').tap()
        await p.get_by_text('Dùng lại kiểu chung',exact=True).tap()
        await t('style-all').tap()
        await t('style-auto').tap()
        await apply()
        saved=await prefs()
        assert not local(saved) and saved['lyricPoints']==0
        print('PASS', profile,'preview, keyboard, wrap, save/cancel, local 26 / global 27 → layout, audio')
    except Exception:
        await shoot('error')
        raise
    finally:await ctx.close()

async def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('web',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--before',action='store_true')
    parser.add_argument('--chromium',required=True)
    a=parser.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:
            for dense in (False,True):
                await exercise(browser,a,320,dense=dense)
                await exercise(browser,a,390,True,True,dense=dense)
        finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
