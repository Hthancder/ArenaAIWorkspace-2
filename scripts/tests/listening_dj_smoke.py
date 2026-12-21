"""Foreground DJ in the real web export. Real PCM playback; no external provider or user's files."""
import argparse
import asyncio
import base64
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import SETTINGS
from lyrics_editor_integrity_smoke import wav

ORIGIN='https://holysic.test'
SESSION='@holysic/playback_session_v1'
DOWNLOADS='@holysic/downloads_v1'
PREF='@holysic/preferences_v1'
CURRENT='Ngoài hiên mưa'

async def fixture(browser,root,width=390,height=844,*,prefs=None,enabled=True,upcoming=0,
                  offline=False,repeat='OFF',mascot=True,block=False,cover='',motion='no-preference',
                  play=True,extra=None,network_covers=True):
    root=Path(root).resolve()
    ctx=await browser.new_context(viewport={'width':width,'height':height},service_workers='block',reduced_motion=motion)
    errors=[]; attempts=[]
    async def serve(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/seed':return await r.fulfill(body='seed',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if r.request.method=='POST' or u.hostname=='not-for-dj.invalid':attempts.append(r.request.url)
        await r.abort()
    await ctx.route('**/*',serve)
    await ctx.add_init_script("""const realPlay=HTMLMediaElement.prototype.play;window.starts=[];
        HTMLMediaElement.prototype.play=function(){
            if(this.src.startsWith('blob:'))window.starts.push(this);
            return realPlay.apply(this,arguments);
        }""")
    page=await ctx.new_page()
    page.set_default_timeout(18000)
    page.on('pageerror',lambda e:errors.append(str(e)))
    await page.goto(ORIGIN+'/seed')
    config={'version':1,'masterEnabled':True,'enabledFeatureIds':['ai-dj','ai-dj-agent','ai-dj-search'],
            'listeningDj':dict(enabled=enabled,interval=15,pauseUntil=0,history=False,revision=1)}
    data={SETTINGS:config,'@holysic/dj_appearance_v1':dict(mascot=mascot),
          PREF:dict(language='vi',themeMode='dark',profileName='Hạ',launchAnimation='off',
                    minimalHintSeen=True,trackBanner=False,autoPlaySimilar=False,resumeQueue=True,
                    musicVideo=False,autoDownloadLyrics=False)}
    data[PREF].update(prefs or {})
    if extra:data.update(extra)
    await page.evaluate("""async ([data,key,session,encoded,upcoming,repeat,cover,block,networkCovers])=>{
        for(const [k,v] of Object.entries(data))localStorage.setItem(k,JSON.stringify(v));
        const c=await caches.open('holysic-offline-audio-v1'),downloads={},bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));
        const names=[['Ngoài hiên mưa','Mây Hồng','Đèn khuya'],['Hẹn ngày nắng','Mây Hồng','Đèn khuya'],
          ['Giọt sương','Lâm An','Mưa đầu mùa'],['Đường về','Duy Kha','Trôi'],['Đợi bình minh','Sương Mai','Mùa xa'],
          ['Nắng bên thềm','Lam','Mùa xuân'],['Ngoài hiên mưa','Mây Hồng','Đèn khuya']];
        // The artwork of the rows already in the user's queue is local.
        // Leave network sentinels on *all* potential DJ picks. Watching
        // the queue itself must not count as a DJ-side cover request.
        const rows=names.map(([title,artist,album],i)=>({id:'device'+i,title,artist,album,albumId:album,
            genre:'Acoustic',source:'itunes',durationSec:120,artworkUrl:!networkCovers||!i||i>=4&&i<4+upcoming?cover:'https://not-for-dj.invalid/'+i}));
        for(const [i,t] of rows.entries()){
            if(block&&i)continue;
            downloads[t.id]={track:t,localUri:'blob:previous',sizeBytes:bytes.length,qualityLabel:'PCM',downloadedAt:Date.now()-i};
            await c.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
        }
        localStorage.setItem(key,JSON.stringify(downloads));
        localStorage.setItem(session,JSON.stringify({queue:[rows[0],...rows.slice(4,4+upcoming)],index:0,positionSec:0,shuffle:false,repeat}));
    }""",[data,DOWNLOADS,SESSION,base64.b64encode(wav()).decode(),upcoming,repeat,cover,block,network_covers])
    await page.goto(ORIGIN)
    skip=page.get_by_text('Bỏ qua',exact=True).last
    mini=page.get_by_test_id('mini-player').get_by_text(CURRENT,exact=True).last
    await skip.or_(mini).first.wait_for()
    if await skip.is_visible():await skip.click()
    await mini.wait_for()
    if offline:await ctx.set_offline(True)
    if play:
        await mini.click()
        await page.get_by_label('Phát',exact=True).last.click()
        await page.get_by_label('Tạm dừng',exact=True).last.wait_for()
        await page.wait_for_function('starts.some(x=>!x.paused&&x.currentTime>0)')
    # Home already loads its own artwork before playback. Count only calls
    # from now on; the activity under test has not yet become eligible.
    assert not any(not url.startswith('https://not-for-dj.invalid/') for url in attempts),attempts
    attempts.clear()
    return ctx,page,errors,attempts

async def state(page):
    return await page.evaluate("""key=>{const s=JSON.parse(localStorage.getItem(key)),a=starts[0];
       return {ids:s.queue.map(t=>t.id),index:s.index,count:starts.length,time:a?.currentTime,
          playing:a?!a.paused:false,downloaded:s.queue.map(t=>!!t.savedAlbumAt)}}""",SESSION)

async def settings(page,out):
    tid=page.get_by_test_id
    await page.get_by_role('tab',name='HolySic',exact=True).click()
    await page.get_by_text('AI & Quyền riêng tư',exact=True).last.click()
    await tid('ai-settings-door-listening').click()
    await tid('listening-dj-settings').wait_for()
    await page.wait_for_timeout(440)
    if out:await page.screenshot(path=out/'settings-off.png')
    await tid('listening-dj-toggle').locator('input').click()
    await tid('listening-dj-history').wait_for()
    async def read():
        return await page.evaluate('k=>JSON.parse(localStorage.getItem(k))',SETTINGS)
    assert (await read())['listeningDj']['enabled']
    await page.get_by_text('5 phút',exact=True).last.click()
    await page.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).listeningDj.interval===5',arg=SETTINGS)
    await tid('listening-dj-history').locator('input').click()
    await page.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).listeningDj.history',arg=SETTINGS)
    if out:await page.screenshot(path=out/'settings-on.png')
    await page.get_by_text('Tạm nghỉ 1 giờ',exact=True).click()
    await page.get_by_text('Tiếp tục gợi ý',exact=True).click()
    await page.wait_for_function('k=>!JSON.parse(localStorage.getItem(k)).listeningDj.pauseUntil',arg=SETTINGS)
    saved=await read()
    assert not saved.get('remoteDataCategories') and not saved.get('consents') and saved['listeningDj']['revision']==6,saved
    await page.reload()
    await page.get_by_role('tab',name='HolySic',exact=True).click()
    await page.get_by_text('AI & Quyền riêng tư',exact=True).last.click()
    await tid('ai-settings-door-listening').click()
    await tid('listening-dj-history').wait_for()
    assert (await read())['listeningDj']==saved['listeningDj']
    await tid('listening-dj-toggle').locator('input').click()
    await tid('listening-dj-history').wait_for(state='detached')
    assert not (await read())['listeningDj']['enabled']

async def exercise(browser,root,case,out):
    options={
      'settings':dict(enabled=False,play=False,offline=False),
      'off':dict(enabled=False),
      'empty':dict(block=True),
      'one':dict(repeat='ONE'),
      'two_ahead':dict(upcoming=2),
      'apply':dict(upcoming=1),
      'online':dict(offline=False),
      'offline':dict(offline=True),
      # Home remounts saved covers on reconnect and on a track change.
      # Use a local-only library to isolate these four lifecycle cases;
      # apply, online, snooze and all other tests retain the network sentinels.
      'lost':dict(network_covers=False),
      'fade':dict(prefs={'crossfadeSec':10}),
      'skip':dict(upcoming=1,network_covers=False),
      'next':dict(upcoming=1,network_covers=False),
      'local':dict(block=True,play=False,offline=False),
      'cooldown':dict(upcoming=1,network_covers=False),
    }.get(case,{})
    ctx,p,errors,hits=await fixture(browser,root,**options)
    tid=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True).last
    tap=lambda name:tid('listening-dj-'+name).click()
    mark=tid('listening-dj-mark')
    async def open_queue():
        await tid('hs-personal-deck-queue').click()
        await tid('listening-dj-open').wait_for()
    async def present():
        await mark.wait_for(timeout=18000)
        await open_queue()
        await tap('open')
        await tid('listening-dj-review').wait_for()
    async def receipt():
        await tid('listening-dj-receipt').wait_for(timeout=5000)
    async def through(sec):
        await p.wait_for_function('n=>starts[0].currentTime>=n',arg=sec,timeout=22000)
    async def same():
        after=await state(p)
        assert after['ids']==before['ids'] and after['index']==before['index'],(before,after)
        assert after['count']==1 and not errors,(after,errors)
    async def hold_files():
        await p.evaluate("""()=>{window.reads=0;const old=CacheStorage.prototype.match;
          window.hold=new Promise(done=>window.release=done);
          CacheStorage.prototype.match=async function(...args){
            if(String(args[0]).includes('__holysic_offline__')){reads++;await hold;}
            return old.apply(this,args);
          };}""")
    try:
        if case=='settings':
            await settings(p,out)
            assert not errors,errors
            return
        if case=='local':
            await p.get_by_role('tab',name='Thư viện',exact=True).click()
            await label('Nhạc trên máy').click()
            async with p.expect_file_chooser() as chooser:
                await p.get_by_text('Chọn tệp…',exact=True).last.click()
            await (await chooser.value).set_files([{'name':'Dòng sông.wav','mimeType':'audio/wav','buffer':wav()}])
            await p.get_by_text('Dòng sông',exact=True).last.wait_for()
            await label('Quay lại').click()
            await p.get_by_test_id('mini-player').get_by_text(CURRENT,exact=True).click()
            await label('Phát').click()
            await p.wait_for_function('starts.some(x=>!x.paused&&x.currentTime>0)')
            hits.clear()
        before=await state(p)
        assert before['count']==1 and not await mark.count(),before
        if case in ['off','offline','empty','one','two_ahead','sleep','shuffle','fade','paused']:
            if case=='sleep':
                await label('Hẹn giờ').click()
                await p.get_by_text('Hết bài này',exact=True).last.click()
            if case=='shuffle':await label('Trộn bài').click()
            if case=='fade':await p.evaluate('starts[0].currentTime=102')
            if case=='paused':
                await through(4)
                await label('Tạm dừng').click()
            await p.wait_for_timeout(12400)
            assert not await mark.count() and not await tid('listening-dj-open').count()
            await same()
        elif case=='seek':
            await through(6)
            await p.evaluate('starts[0].currentTime=53')
            await through(59)
            assert not await mark.count()
            await mark.wait_for(timeout=9000)
            await p.evaluate('starts[0].currentTime=91')
            await mark.wait_for(state='detached',timeout=2500)
            await same()
        elif case=='mini':
            await through(1)
            await label('Thu nhỏ trình phát').click()
            await through(12)
            assert not await p.get_by_role('dialog').count()
            await p.get_by_test_id('mini-player').get_by_text(CURRENT,exact=True).click()
            await mark.wait_for(timeout=3500)
            await open_queue();await tap('open');await tap('dismiss')
            await tid('listening-dj-review').wait_for(state='detached')
            await p.get_by_text('Xong',exact=True).last.click()
            await p.evaluate('starts[0].currentTime=70')
            await through(82)
            assert not await mark.count()
            await p.evaluate('starts[0].currentTime=118')
            await p.wait_for_timeout(3450)
            await same()
            assert not (await state(p))['playing']
        elif case=='local':
            await present()
            assert 'Dòng sông' in await tid('listening-dj-review').inner_text()
            assert await tid('listening-dj-review').get_by_role('checkbox').count()==1
            await tap('apply')
            await receipt()
            await p.wait_for_timeout(600)
            after=await state(p)
            assert after['count']==1 and after['ids']==['device0','lf:Dòng sông.wav'],after
        elif case=='next':
            await through(3)
            await label('Bài tiếp').click()
            await p.wait_for_function('starts.length===2&&starts[1].currentTime>4')
            assert not await mark.count()
            await mark.wait_for(timeout=12000)
            after=await state(p)
            assert after['ids']==before['ids'] and after['index']==1 and after['count']==2,after
        elif case=='cooldown':
            await mark.wait_for()
            await label('Bài tiếp').click()
            await p.wait_for_function('starts.length===2&&starts[1].currentTime>11')
            assert not await mark.count(), '15-minute spacing ignored'
            after=await state(p)
            assert after['ids']==before['ids'] and after['index']==1 and after['count']==2
        elif case=='slow':
            await hold_files()
            await p.wait_for_function('reads>=1')
            await label('Tạm dừng').click()
            await p.evaluate('release()')
            await p.wait_for_timeout(350)
            await same()
            assert not await mark.count()
        elif case=='resume':
            await mark.wait_for()
            await label('Tạm dừng').click()
            await p.wait_for_timeout(3200)
            await label('Phát').click()
            await p.wait_for_timeout(1000)
            assert await mark.count(), 'review lost after a short pause'
            now=await state(p)
            assert now['ids']==before['ids'] and now['playing']
        else:
            await present()
            await same()
            if case=='apply' or case=='online':
                await tap('track-1')
                names=[]
                for i in (0,2):
                    names.append((await tid('listening-dj-track-'+str(i)).inner_text()).splitlines()[1])
                rows=await p.evaluate('k=>Object.values(JSON.parse(localStorage.getItem(k))).map(x=>x.track)',DOWNLOADS)
                chosen=[next(t['id'] for t in rows if t['title']==title) for title in names]
                pre=await state(p)
                await tid('listening-dj-apply').evaluate('(el)=>{el.click();el.click()}')
                await receipt()
                await p.wait_for_timeout(550)
                after=await state(p)
                assert after['ids']==before['ids']+chosen and after['index']==0 and all(after['downloaded'][-2:]),(pre,after,chosen)
                assert after['playing'] and after['count']==1 and after['time']>pre['time'],after
                if out:await p.screenshot(path=out/(case+'-confirmed.png'))
            if case=='lost':
                # A late local-file check must not make the AI entry reappear,
                # land the cover or complete a queue edit after disconnection.
                await hold_files()
                await tap('apply')
                await p.wait_for_function('reads>=1')
                await ctx.set_offline(True)
                await tid('listening-dj-state').wait_for(state='detached')
                await p.evaluate('release()')
                await p.wait_for_timeout(600)
                await same()
                await ctx.set_offline(False)
                await p.wait_for_timeout(900)
                assert not await p.locator('[data-testid^=listening-dj-],[data-testid=miu-queue-sleeve]').count()
                await same()
            if case=='skip':
                await hold_files()
                await tap('apply')
                await p.wait_for_function('reads>=1')
                await label('Bài tiếp').click()
                await p.wait_for_function('starts.length===2&&starts[1].currentTime>0.5')
                await p.evaluate('release()')
                await p.wait_for_timeout(1100)
                after=await state(p)
                assert after['ids']==before['ids'] and after['index']==1 and after['count']==2,after
                assert not await tid('listening-dj-receipt').count()
            if case=='expiry':
                await p.evaluate("()=>{const now=Date.now.bind(Date);Date.now=()=>now()+121000;}")
                await tid('listening-dj-review').wait_for(state='detached',timeout=2600)
                await same()
            if case=='background':
                await p.evaluate("""()=>{Object.defineProperty(document,'hidden',{get:()=>true,configurable:true});
                  document.dispatchEvent(new Event('visibilitychange'));}""")
                await tid('listening-dj-review').wait_for(state='detached',timeout=3500)
                await same()
            if case=='missing':
                await p.evaluate("""async()=>await(await caches.open('holysic-offline-audio-v1')).delete('/__holysic_offline__/device1')""")
                await tap('apply')
                await tid('listening-dj-state').get_by_text('Gợi ý này không còn phù hợp.',exact=True).wait_for(timeout=4500)
                await same()
            if case=='revoke':
                await hold_files()
                await tap('apply')
                await p.wait_for_function('reads>=1')
                # Another real document in the same browser revokes during an awaited file check.
                remote=await ctx.new_page()
                await remote.goto(ORIGIN+'/seed')
                await remote.evaluate('k=>{let s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;localStorage.setItem(k,JSON.stringify(s))}',SETTINGS)
                await p.evaluate('release()')
                await p.wait_for_timeout(1400)
                await same()
                assert not await mark.count() and not await tid('queue-options').count()
            if case=='withheld':
                # No storage event: stale control and primary changed within the same task.
                await tid('listening-dj-apply').evaluate("""(el,k)=>{let s=JSON.parse(localStorage.getItem(k));
                  s.listeningDj.enabled=false;s.listeningDj.revision++;
                  localStorage.setItem(k,JSON.stringify(s));el.click();}""",SETTINGS)
                await p.wait_for_timeout(1460)
                await same()
            if case=='snooze':
                await tap('snooze')
                await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).listeningDj.pauseUntil>Date.now()+3590000',arg=SETTINGS)
                await same()
                assert not await tid('listening-dj-open').count()
            if case=='edit':
                await tap('back')
                await p.get_by_text('Xong',exact=True).last.click()
                await label('Trộn bài').click()
                await mark.wait_for(state='detached')
                await same()
        assert not errors and not hits,(errors,hits)
    except Exception:
        print('FAIL',case,errors,hits,await state(p),(await p.locator('body').inner_text())[-420:])
        if out:await p.screenshot(path=out/('FAIL-'+case+'.png'))
        raise
    finally:
        await ctx.close()

CASES='settings off offline lost empty one two_ahead sleep shuffle fade paused seek mini slow resume apply online missing revoke withheld snooze edit local skip next cooldown expiry background'.split()
async def run(a):
    if a.out:a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        gate=asyncio.Semaphore(a.jobs)
        async def go(case):
            async with gate:
                await exercise(browser,a.root,case,a.out)
                print('PASS',case,flush=True)
        results=await asyncio.gather(*(go(case) for case in (a.cases or CASES)),return_exceptions=True)
        await browser.close()
        failures=[x for x in results if isinstance(x,Exception)]
        if failures:
            print('Failures:',len(failures))
            for x in failures:print(str(x)[:800])
            raise failures[0]
if __name__=='__main__':
    arg=argparse.ArgumentParser()
    arg.add_argument('root',type=Path)
    arg.add_argument('--chromium',default='/usr/bin/chromium')
    arg.add_argument('--out',type=Path)
    arg.add_argument('--jobs',type=int,default=2)
    arg.add_argument('--cases',nargs='+',choices=CASES)
    asyncio.run(run(arg.parse_args()))
