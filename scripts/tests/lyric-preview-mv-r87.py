"""Compare the exact app routes on the same synthetic local artwork, score, WAV and MV."""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from lyric_transition60_smoke import HOST,SEED,OBSERVE,wav
from mv_effects52_smoke import fixture_player
from library_download_continuity_smoke import SCALE

async def preview(b,a):
    ctx=await b.new_context(viewport={'width':390,'height':844},has_touch=True,service_workers='block',
        locale='vi-VN',reduced_motion='no-preference')
    p=await ctx.new_page();p.set_default_timeout(15000);errors=[]
    p.on('pageerror',lambda event:errors.append(str(event)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>Seed</title>',content_type='text/html')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    await ctx.route('**/*',route)
    await ctx.add_init_script(OBSERVE)
    await ctx.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false});")
    t=p.get_by_test_id
    async def open_shadow():
        await t('lyrics-tools-toggle').tap()
        await t('lyrics-style-open').tap()
        await t('style-save').wait_for()
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED,[base64.b64encode(wav()).decode(),'cross',False])
        await p.evaluate("""async()=>{
            localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',
              version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}));
            const k='@holysic/preferences_v1';
            localStorage[k]=JSON.stringify({...JSON.parse(localStorage[k]),lyricsEffect:'typewriter'});
            const song=JSON.parse(localStorage['@holysic/playback_session_v1']).queue[0];
            const key='@holysic/lyrics_v1/'+song.id;
            const data=JSON.parse(localStorage[key]);data.lines[0].words=[
              {text:'Mưa',startSec:1,endSec:2},{text:'trên',startSec:2,endSec:3},
              {text:'lá',startSec:3,endSec:4},{text:'rơi',startSec:4,endSec:5}];
            data.wordSynced=true;localStorage[key]=JSON.stringify(data);
            const sess=JSON.parse(localStorage['@holysic/playback_session_v1']);
            const alternate={...song,id:'itunes-vocal-r87-other',album:'Bản thu khác',albumId:'99101'};
            const map=JSON.parse(localStorage['@holysic/downloads_v1']);
            map[alternate.id]={...map[song.id],track:alternate,downloadedAt:Date.now()+100};
            localStorage['@holysic/downloads_v1']=JSON.stringify(map);
            sess.queue.push(alternate);localStorage['@holysic/playback_session_v1']=JSON.stringify(sess);
            const cache=await caches.open('holysic-offline-audio-v1');
            await cache.put('/__holysic_offline__/'+alternate.id,await cache.match('/__holysic_offline__/'+song.id));
        }""")
        await p.goto(HOST)
        await t('mini-player').get_by_label('Phát',exact=True).tap(timeout=45000)
        await p.wait_for_function('window.music&&!music.paused&&music.currentTime>1')
        await p.evaluate('window.audioOwner=music;window.ownerPlays=plays')
        await t('mini-player-open').tap()
        await p.get_by_label('Lời nhạc',exact=True).last.tap()
        await t('lyrics-page').wait_for()
        if a.r88Classic:
            page=t('lyrics-page')
            await p.get_by_label('Tạm dừng',exact=True).last.tap()
            await p.evaluate('music.currentTime=1.4')
            current=page.get_by_role('button',name='Mưa trên lá rơi',exact=True)
            await expect(current).to_have_attribute('aria-current','time')
            await open_shadow()
            await t('style-classic-group').tap()
            await t('lyric-glow').tap()
            await t('style-save').tap()
            bg=await current.evaluate('e=>getComputedStyle(e).backgroundColor')
            print('R88_CLASSIC_GLOW_ACTIVE_CUSHION',a.before,bg,flush=True)
            assert bg==('rgba(0, 0, 0, 0)' if a.before else 'rgba(255, 255, 255, 0.06)')
            await p.screenshot(path=a.out/'classic-glow.png')
            await open_shadow()
            if await t('style-classic-group').get_attribute('aria-expanded')!='true':
                await t('style-classic-group').tap()
            await t('lyric-depth').tap()
            await t('style-save').tap()
            await p.wait_for_timeout(450)
            factors=await page.evaluate("""e=>[...e.querySelectorAll('[role=button]')]
                .filter(n=>n.querySelector('div[style*="transform-origin"]'))
                .map(n=>[n.getAttribute('aria-label'),
                  Number(getComputedStyle(n.querySelector('div[style*="transform-origin"]')).opacity)])""")
            print('R88_CLASSIC_DEPTH_ATTENUATION',a.before,factors,flush=True)
            assert len(factors)>=5,factors
            assert factors[0][1]>.95 and .35<factors[1][1]<.6,factors
            assert (factors[-1][1]>.35 if a.before else factors[-1][1]<.16),factors
            await p.screenshot(path=a.out/'classic-depth.png')
            await p.keyboard.press('Escape')
            assert await p.evaluate('music===audioOwner&&music.paused')
            assert not errors,errors
            return
        await open_shadow()
        sample=t('lyric-style-preview')
        if a.r88Style:
            await t('lyric-rain').count()
            group=p.get_by_role('button',name='Hiệu ứng gốc',exact=True)
            if not await group.count():
                group=t('style-classic-group')
            await group.tap()
            await t('lyric-rain').tap()
            await p.get_by_role('tab',name='Kiểu chữ',exact=True).tap()
            await t('style-song').tap()
            await p.get_by_label('Tăng cỡ chữ',exact=True).tap()
            # One test-harness seek immediately before real WAV end. The
            # normal media pipeline advances the queue while the sheet is open.
            await p.evaluate('music.currentTime=music.duration-.15')
            await p.wait_for_function('music!==audioOwner&&!music.paused')
            if not a.before:
                await p.get_by_test_id('lyrics-style-stale-local').wait_for()
                assert await t('style-all').get_attribute('aria-checked')=='true'
            await p.screenshot(path=a.out/'scope-change.png')
            await t('style-save').tap()
            await p.wait_for_timeout(550)
            values=await p.evaluate("""()=>{const p=JSON.parse(localStorage['@holysic/preferences_v1']);
              return {effects:p.lyricsEffect,types:Object.keys(p.songLyricTypes)};}""")
            print('R88_STYLE_SCOPE_AFTER_REAL_AUTO_ADVANCE',a.before,values,flush=True)
            assert values=={'effects':'rain','types':['song:itunes-vocal60'] if a.before else []},values
            assert not errors,errors
            return
        if a.before:
            assert 'Mưa trên lá rơi' not in (await sample.get_attribute('aria-label') or '')
        else:
            await expect(sample).to_have_attribute('aria-label','Mưa trên lá rơi')
            assert await t('style-preview-source').inner_text()=='Lời bài đang mở'
        await p.get_by_label('Xem lại',exact=True).last.tap()
        await p.wait_for_timeout(550)
        await p.screenshot(path=a.out/'lyrics-typewriter.png')
        if a.before:return
        states=await sample.evaluate("""async e=>{
          const set=new Set();for(let i=0;i<12;i++){
            for(const n of e.querySelectorAll('span'))if(n.childNodes.length===1&&n.style.backgroundColor)
              set.add(n.textContent);
            await new Promise(r=>setTimeout(r,105));
          }return [...set];
        }""")
        assert len(states)>=3,states
        for name,code in [('Toả sáng','glow'),('Chiều sâu','depth'),('Lấy nét','focus'),('Mưa chữ','rain')]:
            classic=t('style-classic-group')
            if await classic.get_attribute('aria-expanded')!='true':await classic.tap()
            await t('lyric-'+code).tap()
            assert await t('lyric-'+code).get_attribute('aria-pressed')=='true'
        await p.screenshot(path=a.out/'lyrics-classic.png')
        await t('style-save').tap()
        assert await p.evaluate("""JSON.parse(localStorage['@holysic/preferences_v1']).lyricsEffect==='rain'""")
        await open_shadow()
        await p.get_by_label('Hủy',exact=True).last.click()
        assert not errors,errors
        assert await p.evaluate('music===audioOwner&&plays===ownerPlays&&!music.paused')
        print('PREVIEW_87_EXACT_CURRENT_LYRIC_CLASSIC_PERSIST_AND_AUDIO',states,flush=True)
        # A same-title second recording has no lyrics; never carry over the first.
        await p.get_by_label('Bài tiếp',exact=True).last.tap()
        await p.wait_for_function('music!==audioOwner && !music.paused')
        await p.set_viewport_size({'width':320,'height':568})
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        await t('setting-row-lyrics').tap()
        await t('settings-lyrics-style').tap()
        await expect(t('style-preview-source')).to_have_text('Lời mẫu')
        assert 'Mưa trên lá rơi' not in (await sample.get_attribute('aria-label') or '')
        print('PREVIEW_87_SAME_TITLE_OTHER_RECORDING_FALLBACK',flush=True)
    finally:await ctx.close()

async def mv(b,a):
    ctx,p,dialog,errors=await fixture_player(b,a,False)
    try:
        await dialog.get_by_label('Tuỳ chọn bài hát',exact=True).tap()
        await p.get_by_text('Toàn màn hình',exact=True).last.tap()
        await p.get_by_label('Hiện / ẩn điều khiển',exact=True).last.wait_for()
        await p.evaluate('window.currentWav=song;window.currentMovie=movies()[0];')
        if a.r88Fit:
            fit=p.get_by_label('Phóng đầy màn hình',exact=True).last
            await fit.wait_for();await fit.tap()
            raw=await p.evaluate("""()=>{const p=JSON.parse(localStorage['@holysic/preferences_v1']);return [p.mvFullFit,p.mvLandscapeFit]}""")
            print('R88_FULLSCREEN_PORTRAIT_CHANGE',a.before,raw,flush=True)
            assert raw==['cover','contain' if a.before else 'inherit'],raw
            await p.get_by_label('Xem trọn khung hình',exact=True).last.tap()
        await p.set_viewport_size({'width':568,'height':320})
        options=p.get_by_label('Tuỳ chọn MV',exact=True).last
        if not await options.is_visible():await p.get_by_label('Hiện / ẩn điều khiển',exact=True).last.tap()
        await options.tap()
        await p.get_by_test_id('mv-options-panel').wait_for()
        await p.add_style_tag(content=SCALE)
        timing=p.get_by_test_id('mv-timing-disclosure')
        await timing.scroll_into_view_if_needed();await timing.tap()
        assert await p.get_by_test_id('mv-timing-controls').is_visible()
        if not a.before:
            await p.wait_for_function('''()=>{
              const panel=document.querySelector('[data-testid="mv-options-scroll"]');
              const timing=document.querySelector('[data-testid="mv-timing-controls"]');
              const r=timing?.getBoundingClientRect(),p=panel?.getBoundingClientRect();
              return r&&p&&r.top<p.bottom-38&&r.bottom>p.top+35;
            }''')
        await p.wait_for_timeout(450)
        if a.r88Fit:
            target=p.get_by_role('button',name='Bài này · Sớm 0,05 s',exact=True)
            await target.evaluate("e=>{for(let i=0;i<8;i++)e.click()}")
            await p.wait_for_timeout(900)
            steps=await p.evaluate("""()=>Object.values(JSON.parse(localStorage['@holysic/preferences_v1']).mvOffsets)""")
            print('R88_MV_EIGHT_TIMING_PRESSES',a.before,steps,flush=True)
            assert steps==([50] if a.before else [400]),steps
        await p.screenshot(path=a.out/'mv-timing.png')
        await p.keyboard.press('Escape')
        await p.wait_for_timeout(420)
        remained=await p.get_by_test_id('mv-options-panel').is_visible()
        print('MV_FIRST_ESCAPE_KEEPS_PARENT',remained,flush=True)
        if a.before and not a.r88Fit:
            assert not remained
            return
        assert remained
        await expect(timing).to_be_focused()
        await expect(timing).to_have_attribute('aria-expanded','false')
        await p.get_by_test_id('mv-open-picker').tap()
        await p.get_by_test_id('mv-picker-sheet').wait_for()
        await p.keyboard.press('Escape')
        await p.get_by_test_id('mv-options-panel').wait_for()
        await expect(p.get_by_test_id('mv-open-picker')).to_be_focused()
        await p.keyboard.press('Escape')
        await p.get_by_test_id('mv-options-panel').wait_for(state='hidden')
        await expect(options).to_be_focused()
        assert await p.evaluate('song===currentWav&&movies().length===1&&movies()[0]===currentMovie&&!song.paused')
        assert not errors,errors
        print('MV_87_LAYERS_FOCUS_AND_EXACT_WAV_MV',flush=True)
    finally:await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    a.web=a.web.resolve()
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        for f in (preview,mv):
            if f.__name__ in a.cases:await f(b,a)
        await b.close()
if __name__=='__main__':
    q=argparse.ArgumentParser()
    q.add_argument('web',type=Path);q.add_argument('out',type=Path);q.add_argument('--chromium',required=True)
    q.add_argument('--fixture',type=Path,required=True);q.add_argument('--before',action='store_true');q.add_argument('--r88Fit',action='store_true');q.add_argument('--r88Style',action='store_true');q.add_argument('--r88Classic',action='store_true')
    q.add_argument('--cases',nargs='+',choices=['mv','preview'],default=['mv','preview'])
    asyncio.run(main(q.parse_args()))
