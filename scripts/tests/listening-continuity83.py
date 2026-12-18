"""Exact playlist playback and bad download handoff. Chromium, local synthetic fixtures."""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from download_offline_smoke import fixture
from library_download_continuity_smoke import SEED as ARTS,pcm

HOST='https://listening83.holysic.test'
INIT="""(online)=>{
  Object.defineProperty(navigator,'onLine',{get:()=>online,configurable:true});
  window.players=[];window.startedUrls=[];window.loadEvents=[];window.checkedDecoders=new WeakSet();
  const play=HTMLMediaElement.prototype.play,load=HTMLMediaElement.prototype.load;
  const getReady=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'readyState');
  Object.defineProperty(HTMLMediaElement.prototype,'readyState',{configurable:true,get(){
    return window.heldCandidate===this&&window.freezeCandidate?0:getReady.get.call(this);
  }});
  const session=navigator.mediaSession,onAction=session?.setActionHandler;
  window.action83={};
  if(onAction)session.setActionHandler=function(key,handler){action83[key]=handler;return onAction.call(this,key,handler)};
  HTMLMediaElement.prototype.play=function(){
    if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
      if(!players.includes(this))players.push(this);
      window.last=this;startedUrls.push(this.src);
    }
    return play.apply(this,arguments);
  };
  HTMLMediaElement.prototype.load=function(){
    if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
      loadEvents.push(this.src);checkedDecoders.add(this);
      if(window.freezeCandidate&&!window.heldCandidate&&this!==window.last)window.heldCandidate=this;
    }
    return load.apply(this,arguments);
  };
  window.session83=()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'{}');
}"""
DATA="""async ([edition,sameSize,b64,art])=>{
  const bytes=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
  const saved=await caches.open('holysic-offline-audio-v1');
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  localStorage.removeItem('@holysic/playback_session_v1');
  const source='audius',base={source,durationSec:9,artist:'An Vũ'};
  const a={...base,id:edition?'reuse-83':'hold-83',title:edition?'Bên thềm':'Chiều xanh',
    album:edition?'Sân khấu 2012':'Bên hiên',albumId:'live-83',isrc:'old',releaseYear:2012,artworkUrl:'data:image/png;base64,'+art[0]};
  const b={...base,id:edition?a.id:'bad-83',title:edition?a.title:'Mưa qua cửa',
    album:edition?'Phòng thu 2024':'Mưa cuối mùa',albumId:'studio-83',isrc:'new',releaseYear:2024,artworkUrl:'data:image/png;base64,'+art[1]};
  const extra={...base,id:'extra-83',title:'Qua mùa gió',album:'Mùa',releaseYear:2022,artworkUrl:'data:image/png;base64,'+art[2]};
  const dead={...base,id:'gone-83',title:'Bức thư muộn',album:'Tĩnh',releaseYear:2023,artworkUrl:'data:image/png;base64,'+art[3]};
  const index={};
  for(const [i,t] of (edition?[b,extra]:[a,b,extra,dead]).entries()){
    const copy='hs2-v83m00-'+(i+1)+'-recording83test';
    const data=!edition&&t===b?new Uint8Array(bytes.length).fill(77):bytes;
    if(!edition&&typeof sameSize==='number'&&t===dead)continue;
    await saved.put('/__holysic_offline__/v2/'+copy,new Response(data,{headers:{'Content-Type':'audio/mpeg'}}));
    index[t.id]={track:t,localUri:'blob:saved',audioCopy:copy,qualityLabel:'MP3',sizeBytes:bytes.length,downloadedAt:Date.now()-i,
      artworkLocalUri:t.artworkUrl};
  }
  put('downloads',index);put('playlists',[{id:'editions83',name:'Đêm yên',tracks:[a,b,extra],
    trackIds:[a.id,b.id,extra.id],createdAt:1,updatedAt:1}]);
  if(edition)put('history',[{id:'prior-2012',track:a,playedAt:Date.now()-4000,
    listenedSec:8,playbackKind:'full'}]);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('preferences',{onboarded:true,language:'vi',themeMode:'dark',launchAnimation:'off',minimalHintSeen:true,
    resumeQueue:true,openPlayerOnPlay:false,musicVideo:false,aiDjEnabled:false,
    downloadIndicator:'off',crossfadeSec:0,autoPlaySimilar:false,jukeboxMode:'off',
    enabledModules:{audius:true}});
}"""
async def case(browser,a,width):
    c=await browser.new_context(viewport={'width':width,'height':844 if width==390 else 675},
      service_workers='block',has_touch=True,locale='vi-VN',reduced_motion='reduce')
    p=await c.new_page();p.set_default_timeout(14000)
    errors=[];unknown=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
            f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.app) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname not in ('covers.invalid','itunes.apple.com'):unknown.append(r.request.url)
        await r.abort()
    await c.route('**/*',route)
    await c.add_init_script(script=INIT.replace('(online)=>','(()=>').replace('window.session83=',f'const online={str(a.mode in ("edition","history")).lower()};window.session83=')+' )()')
    t=p.get_by_test_id
    async def shot(name):
        await p.screenshot(path=a.out/f'{width}-{name}.png',animations='disabled')
    try:
        await p.goto(HOST+'/seed')
        _,audio=fixture()
        art=await p.evaluate(ARTS,[4,pcm()])
        await p.evaluate(DATA,[a.mode in ('edition','history'),1,base64.b64encode(audio).decode(),art])
        await p.goto(HOST)
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        if a.mode in ('edition','history'):
            await p.get_by_role('button',name='Tất cả',exact=True).tap()
            await p.get_by_label('Đêm yên, 3 bài',exact=True).first.tap()
            panel=t('collection-scroll')
            query=p.get_by_role('textbox',name='Lọc bài trong danh sách',exact=True)
            await expect(query).to_be_visible()
            await expect(t('collection-song-row')).to_have_count(3)
            rows=t('collection-song-row')
            await rows.nth(1).get_by_text('Bên thềm',exact=True).tap()
            await p.wait_for_function("()=>players.length===1&&last.currentTime>1.35&&session83().index===1")
            assert await p.evaluate("session83().queue[1].albumId==='studio-83'&&session83().queue.length===3")
            await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/history_v1')).some(e=>e.track.albumId==='studio-83')")
            if a.mode=='history':
                ids=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')).map(e=>e.track.albumId)")
                assert ('live-83' not in ids) if a.before else (ids[:2]==['studio-83','live-83']),ids
                print('R82_DROPS_RECENT_OTHER_EDITION' if a.before else 'BOTH_EDITIONS_KEEP_DISTINCT_LISTENING_EVENTS',width,ids,flush=True)
                return
            if not a.before:
                await expect(rows.nth(0).get_by_text('2012',exact=False)).to_be_visible()
                await expect(rows.nth(1).get_by_text('2024',exact=False)).to_be_visible()
            await shot('duet')
            await query.fill('phong thu' if a.before else '2024')
            await expect(rows).to_have_count(1)
            await shot('filtered')
            await rows.first.get_by_text('Bên thềm',exact=True).tap()
            if a.before:
                await p.wait_for_function("players.length===2&&session83().queue.length===1")
                print('R82_CURRENT_FILTERED_VERSION_RESTARTS_AND_REBUILDS_QUEUE',width,await p.evaluate('last.currentTime'),flush=True)
                return
            await p.wait_for_function("players.length===1&&last.paused")
            at=await p.evaluate("last.currentTime")
            assert at>1.35 and await p.evaluate("session83().queue.length===3&&session83().index===1"),at
            await rows.first.get_by_text('Bên thềm',exact=True).tap()
            await p.wait_for_function("t=>players.length===1&&!last.paused&&last.currentTime>t+.15",arg=at)
            await query.fill('')
            await expect(rows).to_have_count(3)
            assert not errors,errors
            print('FILTERED_CURRENT_VERSION_TOGGLES_SAME_DECODER_NO_QUEUE_REBUILD',width,at,flush=True)
        else:
            await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
            shelf=t('download-list')
            await shelf.get_by_text('Chiều xanh',exact=True).tap()
            await p.wait_for_function("players.length===1&&!last.paused&&last.currentTime>1.1")
            await expect(shelf.get_by_text('Mưa qua cửa',exact=True)).to_be_visible()
            if a.mode=='late':
                await p.evaluate("window.freezeCandidate=true;window.original83=last;window.count83=players.length")
                await shelf.get_by_text('Qua mùa gió',exact=True).tap()
                await p.wait_for_function("window.heldCandidate&&heldCandidate.muted&&heldCandidate.paused")
                assert await p.evaluate("last===original83&&!original83.paused")
                await p.evaluate("action83.pause({action:'pause'});window.freezeCandidate=false")
                await p.wait_for_function("heldCandidate.paused&&!heldCandidate.hasAttribute('src')&&original83.paused")
                await p.wait_for_timeout(325)
                assert await p.evaluate("last===original83&&players.length===count83&&session83().queue[session83().index]?.id==='hold-83'")
                await shelf.get_by_text('Qua mùa gió',exact=True).tap()
                await p.wait_for_function("players.length===2&&last.currentTime>.2")
                print('PAUSE_DURING_THE_CHECK_RETIRES_LATE_DECODER_ONLY_NEW_TAP_CAN_SWITCH',width,flush=True)
                return
            await shot('playing')
            await p.evaluate("window.prior83=last;window.pos83=last.currentTime;window.savedQueue=JSON.stringify(session83().queue)")
            await shelf.get_by_text('Mưa qua cửa',exact=True).tap()
            if a.before:
                await p.wait_for_function("prior83.paused&&JSON.stringify(session83().queue)!==undefined&&session83().queue[session83().index]?.id==='bad-83'")
                await shot('bad-replaced')
                print('R82_SAME_SIZE_BAD_FILE_DISRUPTS_CURRENT_QUEUE_AND_AUDIO',width,flush=True)
                return
            await expect(p.get_by_text('Không thể đọc bản tải này. Bài đang nghe vẫn giữ nguyên.',exact=True)).to_be_visible()
            assert await p.evaluate("last===prior83&&!prior83.paused&&prior83.currentTime>=pos83&&JSON.stringify(session83().queue)===savedQueue&&session83().queue[session83().index].id==='hold-83'")
            await shot('kept')
            await shelf.get_by_text('Qua mùa gió',exact=True).tap()
            await p.wait_for_function("session83().queue[session83().index]?.id==='extra-83'&&players.length===2&&last.currentTime>.2")
            assert await p.evaluate('players.length===2&&players.every(p=>checkedDecoders.has(p))')
            assert not unknown and not errors,(unknown,errors)
            print('BAD_DOWNLOAD_CANNOT_TAKE_OVER_AND_VALID_COPY_STILL_PLAYS',width,flush=True)
    except:
        await shot('case-failed')
        if await p.evaluate('typeof players!=="undefined"'):
            print('WAV-LOG',await p.evaluate("()=>({start:startedUrls,loads:loadEvents,players:players.map(p=>[p.currentTime,p.duration,p.paused,p.muted,p.error?.code]),queue:session83().queue?.map(t=>t.id),position:session83().index})"),flush=True)
        print('TRACE',errors,unknown,(await p.locator('body').inner_text())[-1600:],flush=True)
        raise
    finally:await c.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        for width in map(int,a.widths.split(',')):await case(browser,a,width)
        await browser.close()

p=argparse.ArgumentParser()
p.add_argument('app',type=Path);p.add_argument('out',type=Path);p.add_argument('mode',choices=['edition','damaged','history','late'])
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true');p.add_argument('--widths',default='390')
a=p.parse_args();a.app=a.app.resolve();asyncio.run(main(a))
