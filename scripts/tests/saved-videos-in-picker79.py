"""Open a genuine saved audio track with two old MVs in cache and an unsaved current pick.
No internet, real local two-resolution video decode, and an unchanged audio clock.
"""
import argparse,asyncio,base64,mimetypes,os,re,sys
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_PLUS_FIXTURES',str(Path(__file__).parent)))
from library_download_continuity_smoke import HOST,SEED,SCALE,pcm

UNSAVED='aabbccdd001'
FIRST='aabbccdd002'
SECOND='aabbccdd003'
OTHER='aabbccdd004'
KEY='@holysic/mv_saved_v1'
PICKS='@holysic/mv_picks_v1'
SEED_VIDEO="""async ([wavs,ids])=>{
 const [unsaved,first,second,other]=ids;
 const dk='@holysic/downloads_v1', rows=JSON.parse(localStorage.getItem(dk)), a=rows['itunes-r20-0'].track;
 const b=rows['itunes-r20-1'].track, now=Date.UTC(2026,11,16,14,35);
 const pref='@holysic/preferences_v1',old=JSON.parse(localStorage[pref]);
 localStorage[pref]=JSON.stringify({...old,onboarded:true,minimalHintSeen:true,resumeQueue:false,musicVideo:true,
   videoAutoPlay:true,videoAudio:false,themeMode:'dark',videoAmbient:false,crossfadeSec:0,jukeboxMode:'off'});
 localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
      firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}));
 const index={}, store=await caches.open('holysic-mv-v1');
 for(const [id,t,i,h,age,name] of [[first,a,0,480,61000,'Sân khấu đêm hè'],
   [second,a,1,1080,1000,'Bản quay chính thức'],[other,b,0,480,60000,'Video bài khác']]){
    const bytes=Uint8Array.from(atob(wavs[i]),s=>s.charCodeAt(0));
    const file=location.origin+'/__holysic_mv__/saved-'+id+'.webm';
    await store.put(file,new Response(bytes,{headers:{'Content-Type':'video/webm','Content-Length':String(bytes.length)}}));
    index[id]={videoId:id,trackId:t.id,title:t.title,artist:t.artist,artworkUrl:'',file,
       height:h,bytes:bytes.length,label:h+'p',savedAt:now-age,videoTitle:name};
 }
 localStorage.setItem('@holysic/mv_saved_v1',JSON.stringify(index));
 localStorage.setItem('@holysic/mv_picks_v1',JSON.stringify({[a.id]:{id:unsaved,at:now,title:'Bản phát trực tuyến chưa lưu'}}));
}"""
BOOT="""(()=>{
 Object.defineProperty(navigator,'onLine',{get:()=>window.netUp===true,configurable:true});
 window.audioPlays=[];
 const go=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
      window.song=this;audioPlays.push(this.src);
   }
   return go.apply(this,arguments);
 };
 window.songVideos=()=>[...document.querySelectorAll('video')].filter(el=>el.videoHeight>0&&!el.paused);
})()"""

async def subject(browser,a,width):
    height=320 if width==568 else 568 if width==320 else 844
    c=await browser.new_context(viewport={'width':width,'height':height},has_touch=True,service_workers='block',
        locale='vi-VN',timezone_id='Asia/Ho_Chi_Minh')
    await c.add_init_script(BOOT)
    errors=[];outside=[];externalMedia=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
            f=(a.app.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.app.resolve()) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.scheme in ('http','https'):
            outside.append(r.request.url)
            externalMedia.append((r.request.url,r.request.post_data or ''))
        return await r.abort()
    await c.route('**/*',route)
    p=await c.new_page();p.set_default_timeout(13000)
    p.on('pageerror',lambda err:errors.append(str(err)))
    t=p.get_by_test_id
    async def shot(name):
        await p.wait_for_timeout(270)
        await p.screenshot(path=a.out/(name+'-'+str(width)+'.png'),animations='disabled')
    async def tap(el):
        await el.wait_for(state='visible',timeout=26000)
        await el.tap()
    async def options():
        el=t('mv-discovery-pick')
        if await el.is_visible(): await tap(el)
        else:
            camera=p.get_by_role('button',name=re.compile(r'^(Hiện ảnh bìa|Hiện video|Phát MV)$')).last
            await camera.wait_for(state='visible')
            pos=await camera.bounding_box()
            assert pos
            cdp=await c.new_cdp_session(p)
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[
                {'x':pos['x']+pos['width']/2,'y':pos['y']+pos['height']/2,'id':1}]})
            await p.wait_for_timeout(410)
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
            await tap(t('mv-open-picker'))
        await expect(p.get_by_text('Chọn MV cho bài',exact=True)).to_be_visible()
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED,[5,pcm()])
        movies=[base64.b64encode(x.read_bytes()).decode() for x in (a.small,a.large)]
        await p.evaluate(SEED_VIDEO,[movies,[UNSAVED,FIRST,SECOND,OTHER]])
        await p.goto(HOST)
        await tap(p.get_by_role('tab',name='Thư viện',exact=True))
        await tap(p.get_by_role('button',name='Đã tải',exact=True))
        await tap(t('download-list').get_by_text('Đường về nhà',exact=True))
        await p.wait_for_function('window.song&&!song.paused&&song.currentTime>.25')
        await tap(t('mini-player-open'))
        await p.evaluate('window.originalAudio=song;window.starting=audioPlays.length')
        await expect(p.get_by_role('dialog').last).to_be_visible()
        await options()
        await shot('picker')
        picker=t('mv-picker-results')
        if a.before:
            await expect(picker.get_by_text('Kết nối mạng để tìm MV.',exact=True)).to_be_visible()
            await expect(picker.get_by_text('Sân khấu đêm hè',exact=True)).to_have_count(0)
            await expect(picker.get_by_text('Bản quay chính thức',exact=True)).to_have_count(0)
            actual=await p.evaluate("async keys=>{const c=await caches.open('holysic-mv-v1');return (await c.keys()).map(x=>x.url).filter(u=>keys.some(k=>u.includes(k))).length}",[FIRST,SECOND])
            assert actual==2,actual
            print('R79_HAS_TWO_COPIES_BUT_PICKER_OFFERS_NONE',width,flush=True)
        else:
            catalog=t('mv-saved-choices')
            await expect(catalog).to_be_visible()
            await expect(catalog).to_contain_text('Sân khấu đêm hè')
            await expect(catalog).to_contain_text('Bản quay chính thức')
            await expect(catalog).not_to_contain_text('Video bài khác')
            await expect(t('mv-picker-query')).to_have_count(0)  # two choices: no redundant filter bar
            if a.large_text:
                sheet=t('mv-picker-sheet')
                await sheet.evaluate(SCALE)
                first=t('mv-saved-choice-'+FIRST)
                done=sheet.get_by_role('button',name='Xong',exact=True)
                await first.scroll_into_view_if_needed()
                geometry=await sheet.evaluate('''node=>{
                  const main=node.getBoundingClientRect();
                  const content=node.querySelector('[data-testid="mv-picker-results"]').getBoundingClientRect();
                  const action=node.querySelector('[data-testid="mv-picker-alternative"]').getBoundingClientRect();
                  return {size:main.height,scroll:content.height,footer:action.bottom,control:action.height}
                }''')
                assert geometry['scroll']>36 and geometry['footer']<=height and geometry['control']>=44,geometry
                await done.focus()
                assert await done.evaluate('x=>document.activeElement===x')
                print('LOCAL_PICKER_LARGE_TEXT',width,geometry,flush=True)
            await shot('two-local-options')
            await t('mv-saved-choice-'+FIRST).tap()
            await expect(t('mv-saved-choices')).to_have_count(0)
            await p.wait_for_function('songVideos().length===1&&Math.abs(songVideos()[0].videoHeight-480)<=2&&songVideos()[0].currentTime>.03')
            await shot('local-480p')
            if a.reconnect:
                assert not outside,outside
                await p.evaluate("""()=>{
                  window.localBeforeReconnect=songVideos()[0];
                  window.localReconnectURL=localBeforeReconnect.currentSrc;
                  window.netUp=true;
                  window.dispatchEvent(new Event('online'));
                }""")
                await p.wait_for_timeout(2300)
                from urllib.parse import urlsplit as split
                remoteMv=[split(u).hostname for u in outside if any(k in (split(u).hostname or '') for k in (
                    'youtube','googlevideo','piped','invidious','cobalt','ytapi'))]
                forSelected=[split(url).hostname for url,body in externalMedia if FIRST in url or FIRST in body]
                print('RECONNECTED_VIDEO_HOSTS',width,list(dict.fromkeys(remoteMv)),flush=True)
                print('RECONNECTED_SELECTED_VIDEO_REQUESTS',width,list(dict.fromkeys(forSelected)),flush=True)
                preserved=await p.evaluate('songVideos()[0]===localBeforeReconnect&&songVideos()[0]?.currentSrc===localReconnectURL&&song===originalAudio&&!song.paused&&audioPlays.length===starting')
                print('RECONNECTED_SAME_LOCAL_DECODERS',width,preserved,flush=True)
                if a.reconnect=='check':
                    assert forSelected==[],forSelected
                    assert preserved
                    assert await p.evaluate("key=>JSON.parse(localStorage.getItem(key))['itunes-r20-0'].preferSaved===true",PICKS)
                    await p.wait_for_function('songVideos().length===1&&Math.abs(songVideos()[0].videoHeight-480)<=2&&songVideos()[0].currentTime>.03')
                return

            await options()
            await expect(t('mv-saved-choice-'+FIRST)).to_have_attribute('aria-selected','true')
            # A disk check may finish after the user closes the chooser.
            if width==320 and not a.large_text:
                await p.evaluate('''id=>{
                    window.beforeClosingMovie=songVideos()[0];
                    window.beforeCheck=Cache.prototype.match;
                    Cache.prototype.match=async function(input,...rest){
                        if(String(input).includes(id)){
                            window.closeCheckBegan=true;
                            await new Promise(resolve=>{window.finishCloseCheck=resolve});
                        }
                        return window.beforeCheck.call(this,input,...rest);
                    };
                }''',SECOND)
                await t('mv-saved-choice-'+SECOND).tap()
                await p.wait_for_function('window.closeCheckBegan===true')
                await t('mv-picker-sheet').get_by_role('button',name='Xong',exact=True).tap()
                await expect(t('mv-saved-choices')).to_have_count(0)
                await p.evaluate('Cache.prototype.match=window.beforeCheck;window.finishCloseCheck()')
                await p.wait_for_timeout(420)
                assert await p.evaluate("key=>JSON.parse(localStorage.getItem(key))['itunes-r20-0'].id",PICKS)==FIRST
                assert await p.evaluate('songVideos()[0]===beforeClosingMovie&&song===originalAudio&&audioPlays.length===starting')
                print('CLOSING_PICKER_DISCARDS_PENDING_CHECK',width,flush=True)
                await options()
            await t('mv-saved-choice-'+SECOND).tap()
            await p.wait_for_function('songVideos().length===1&&Math.abs(songVideos()[0].videoHeight-1080)<=2&&songVideos()[0].currentTime>.03')
            assert await p.evaluate('song===originalAudio&&!song.paused&&audioPlays.length===starting')
            assert await p.evaluate("key=>Object.keys(JSON.parse(localStorage.getItem(key))).length",KEY)==3
            print('OFFLINE_EXACT_480P_1080P',width,await p.evaluate('[song.currentTime,songVideos()[0].currentTime,audioPlays.length]'),flush=True)
            # Simulate the displayed file being removed from the other tab
            # during a real local Cache.match, after this tap has begun.
            await options()
            await expect(t('mv-saved-choice-'+FIRST)).to_be_visible()
            await p.evaluate("""id=>{
                window.currentMovie=songVideos()[0];
                const match=Cache.prototype.match;
                Cache.prototype.match=async function(input,...rest){
                    if(String(input).includes(id)&&!window.mvLookupReleased){
                        window.mvLookupBegan=true;
                        await new Promise(resolve=>{window.releaseLocalLookup=resolve});
                    }
                    return match.call(this,input,...rest);
                };
            }""",FIRST)
            await t('mv-saved-choice-'+FIRST).tap()
            await p.wait_for_function('window.mvLookupBegan===true')
            await p.evaluate("""async ([key,id])=>{
                const index=JSON.parse(localStorage.getItem(key)),file=index[id].file;
                delete index[id];localStorage.setItem(key,JSON.stringify(index));
                await (await caches.open('holysic-mv-v1')).delete(file);
                window.mvLookupReleased=true;window.releaseLocalLookup();
            }""",[KEY,FIRST])
            await expect(p.get_by_text('Tệp MV này không còn trên máy. Chọn bản khác nhé.',exact=True)).to_be_visible()
            await expect(t('mv-saved-choice-'+FIRST)).to_have_count(0)
            assert await p.evaluate("key=>JSON.parse(localStorage.getItem(key))['itunes-r20-0'].id",PICKS)==SECOND
            assert await p.evaluate('songVideos()[0]===currentMovie&&song===originalAudio&&!song.paused&&audioPlays.length===starting')
            print('OFFLINE_STALE_COPY_CANNOT_REPLACE_CURRENT_VIDEO',width,flush=True)

        assert outside==[],outside
        assert errors==[],errors
    except:
        await shot('error')
        print('DEBUG_MEDIA',await p.evaluate('''()=>({song:window.song&&[song.currentTime,song.paused,audioPlays.length],
          selected:JSON.parse(localStorage.getItem('@holysic/mv_picks_v1')||'{}'),
          videos:[...document.querySelectorAll('video')].map(v=>[v.videoWidth,v.videoHeight,v.duration,v.currentTime,v.paused,v.readyState,v.error?.message]),
          moviePlays:window.moviePlays?.slice(-20)})'''),flush=True)
        raise
    finally:await c.close()

async def main(a):
    async with async_playwright() as m:
        b=await m.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for width in map(int,a.widths.split(',')):await subject(b,a,width)
        await b.close()
p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--small',type=Path,required=True);p.add_argument('--large',type=Path,required=True)
p.add_argument('--large-text',action='store_true');p.add_argument('--before',action='store_true');p.add_argument('--widths',default='320,390');p.add_argument('--reconnect',choices=['observe','check'])
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
