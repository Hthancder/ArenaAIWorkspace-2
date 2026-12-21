"""Mixed download intent with real app, persistent Chromium, generated MP3
and H.264 and intercepted music catalogues. No live media or service calls.
Use --requal check for a retry after changing the default; add --from-player
for the partial companion receipt or --cap-only for an affirmative cap change.

python -B scripts/tests/offline_batch69_smoke.py WEB_EXPORT OUT --chromium /path/to/chromium
"""
import argparse
import asyncio
from collections import Counter
from hashlib import sha256
import mimetypes
from pathlib import Path
import re
import subprocess
import tempfile
import time
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect
from download_offline_smoke import BASE, DL, NAME, ARTIST, ids, titles, cover
from mv_transfer69_smoke import fixture, OBSERVE

PICKS = ['hs69batch0'+str(i) for i in range(4)]
CORS = {'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
PREFS = dict(onboarded=True, launchAnimation='off', language='vi', downloadLyrics=False,
    downloadMv=False, downloadAsk=True, openPlayerOnPlay=False, minimalHintSeen=True,
    musicVideo=True, videoAudio=False, videoAutoPlay=False, videoQuality=1080, mvSaveQuality=480,
    aiDjEnabled=False, lyricsKeepOffline=False, offlinePill=False, downloadIndicator='off',
    themeMode='dark', lyricsSources=dict(lrclib=True, netease=False, youlyplus=False,
    kugou=False, lyricsovh=False, zing=False))
PROBE = """async ()=>{
  const read=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1')||'{}');
  const r={audio:[],art:[],video:[],m:read('mv_saved'),l:read('lyrics_index')};
  for(const [type,key] of [['audio','offline-audio'],['art','offline-art'],['video','mv']]){
    const c=await caches.open('holysic-'+key+'-v1');
    for(const req of await c.keys()){
      const f=await c.match(req),data=await f.arrayBuffer();
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
      r[type].push([req.url,data.byteLength,hash]);
    }
    r[type].sort();
  }
  return r;
}"""


async def run(a):
    if a.island:
        a.all_parts=True
        PREFS['downloadIndicator']='island'
    root, out = a.root.resolve(), a.out.resolve()
    out.mkdir(exist_ok=True, parents=True)
    mp3 = subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i',
          'sine=frequency=302:duration=65', '-id3v2_version','0','-f','mp3','-'])
    video = fixture('854x480')
    hi = fixture('1920x1080') if a.requal=='before' or a.cap_only else video
    artwork = [cover(color) for color in ('#ba4426','#157873','#333b85','#c95869')]
    now = int(time.time()*1000)
    songs = [dict(id=ids[i], title=titles[i], artist=ARTIST, durationSec=65, source='audius',
            streamUrl=f'https://media.invalid/{i}.mp3',artworkUrl=f'https://media.invalid/{i}.png') for i in range(4)]
    playlist = dict(id='rain', name=NAME, tracks=songs, trackIds=ids, createdAt=now, updatedAt=now)
    picks = {s['id']:dict(id=PICKS[i],at=now,title=s['title']) for i,s in enumerate(songs)}
    log, errors = [], []
    online = True
    recovering = a.all_parts or bool(a.requal)
    blocked, first, allow_audio, allow_video = (asyncio.Event() for _ in range(4))
    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/seed':return await r.fulfill(body='<title>Playlist</title>',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if not online:
            if u.hostname in ('media.invalid','lrclib.net') or u.path.startswith('/streams/'):
                log.append(('offline',u.path))
            return await r.abort()
        if u.hostname=='media.invalid':
            if u.path.endswith('.mp3'):
                log.append(('audio',u.path))
                if sum(t=='audio' for t,_ in log)>=2:blocked.set()
                await asyncio.wait_for(allow_audio.wait(),40)
                return await r.fulfill(headers=CORS,content_type='audio/mpeg',body=mp3)
            if u.path.endswith('.png'):
                log.append(('cover',u.path))
                return await r.fulfill(headers=CORS,content_type='image/png',body=artwork[int(u.path[1])])
            if u.path.endswith('.mp4'):
                key=Path(u.path).stem
                log.append(('video',key))
                if a.requal: log.append(('video-quality',u.path.split('/')[1]))
                first.set()
                await asyncio.wait_for(allow_video.wait(),40)
                if key==PICKS[1] and not recovering:
                    return await r.fulfill(status=503,headers=CORS,body='unavailable')
                return await r.fulfill(headers=CORS,content_type='video/mp4',body=hi if u.path.startswith('/1080/') else video)
        if 'piped' in (u.hostname or '') and u.path.startswith('/streams/'):
            vid=u.path.split('/')[-1]
            return await r.fulfill(headers=CORS,json={'videoStreams':[
                {'url':f'https://media.invalid/{h}/{vid}.mp4','quality':f'{h}p','mimeType':'video/mp4'}
                for h in ((1080,) if a.cap_only else (480,1080))]})
        if u.hostname=='lrclib.net':
            q=parse_qs(u.query)
            name=q.get('track_name',q.get('q',['']))[0]
            log.append(('lyrics', name))
            idx=next((i for i,t in enumerate(titles) if t in name),-1)
            if idx<0:return await r.fulfill(status=404,headers=CORS,json={})
            if a.from_player and idx==3:return await r.fulfill(status=503,headers=CORS,json={})
            record=dict(id=idx+1,trackName=titles[idx],artistName=ARTIST,duration=65,
              syncedLyrics='[00:01]Dưới mưa '+str(idx)+'\n[00:20]Gió đổi chiều')
            return await r.fulfill(headers=CORS,json=record if u.path.endswith('/get') else [record])
        return await r.abort()
    async with async_playwright() as pw:
      with tempfile.TemporaryDirectory() as profile:
        async def launch():
            c=await pw.chromium.launch_persistent_context(profile,executable_path=a.chromium,
              viewport={'width':a.width,'height':844 if a.width>=390 else 640},has_touch=True,
              args=['--disable-gpu','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'],
              reduced_motion='reduce',service_workers='block')
            await c.route('**/*',route)
            await c.add_init_script(OBSERVE)
            if not online:await c.set_offline(True)
            p=c.pages[0];p.on('pageerror',lambda e:errors.append(str(e)))
            p.set_default_timeout(18000);p.set_default_navigation_timeout(50000)
            return c,p
        async def library():
            await p.goto(BASE)
            await p.get_by_role('tab',name='Thư viện',exact=True).tap()
            await p.get_by_label(re.compile('^'+NAME+',')).first.tap()
            await p.get_by_test_id('collection-scroll').get_by_text(titles[0],exact=True).first.wait_for()
        async def shot(name):
            await p.wait_for_timeout(180)
            await p.screenshot(path=out/f'{a.width}-{name}.png',animations='disabled')
        def item(key):return p.get_by_test_id('offline-'+key)
        def requests(kind):return [path for t,path in log if t==kind]
        async def video_ready(n):
            await p.wait_for_function("n=>Object.keys(index()).length===n",arg=n)
        c,p=await launch()
        try:
            await p.goto(BASE+'/seed')
            await p.evaluate("""([pl,prefs,picks])=>{
              const save=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
              save('playlists',[pl]);save('preferences',prefs);save('mv_picks',picks);
              save('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
                firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
            }""",[playlist,PREFS,picks])
            await library()
            await p.get_by_role('button',name=re.compile('^Tải 4')).filter(visible=True).last.tap()
            await p.get_by_text('Tải để nghe offline',exact=True).wait_for()
            if not a.before:
                await expect(p.get_by_text(re.compile('12–30 MB mỗi bài'))).to_be_visible()
            if a.all_parts:
                await p.get_by_label('Kèm lời bài hát',exact=True).tap()
                await p.get_by_label('Kèm MV',exact=True).tap()
            await shot('new')
            await p.get_by_role('button',name=re.compile('Tải 4 bài')).filter(visible=True).last.tap()
            await asyncio.wait_for(blocked.wait(),18)
            await p.wait_for_timeout(500)
            count=len(requests('audio'))
            print('HELD audio',count,'of 4',flush=True)
            if not a.before:assert count==2,log
            if a.island:
                # An expanded receipt should not take over the tab, collection
                # or playback. It stays the same burst across audio handoffs.
                expanded=p.get_by_test_id('download-island-expanded')
                compact=p.get_by_test_id('download-island-compact')
                await expect(expanded).to_contain_text('0/4')
                await shot('island-expanded')
                await expanded.tap(timeout=3000)
                await expect(item('task-'+ids[0])).to_contain_text('Nhạc · Đang tải')
                await expect(item('task-'+ids[3])).to_contain_text('Nhạc · Chờ lượt')
                await shot('island-open')
                await item('close').tap()
                await expect(p.get_by_test_id('collection-scroll')).to_be_visible()
                await expect(compact).to_contain_text('0/4')
            if a.cut:
                await p.get_by_role('button',name='Quay lại',exact=True).first.tap()
                await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
                await item('hub').tap()
                await expect(item('task-'+ids[0])).to_contain_text('Nhạc · Đang tải')
                await expect(item('task-'+ids[2])).to_contain_text('Nhạc · Chờ lượt')
                await shot('holding')
                online=False
                await c.set_offline(True)
                await expect(item('retry-all')).to_be_disabled()
                await expect(item('retry-all')).to_contain_text('4')
                await expect(item('task-'+ids[0])).to_contain_text('Nhạc · Mất mạng')
                await shot('interrupted')
                # No contradictory success toast behind the status sheet.
                assert await p.get_by_text('4 bài cần xem lại',exact=True).count()==1
                allow_audio.set()
                await p.wait_for_timeout(400)
                assert not (await p.evaluate(PROBE))['audio']
                online=True
                await c.set_offline(False)
                await expect(item('retry-all')).to_be_enabled()
                await p.wait_for_timeout(850)
                assert len(requests('audio'))==count
                assert not (await p.evaluate(PROBE))['audio']
                await item('retry-all').tap()
                await p.wait_for_function("""([k,ids])=>{const d=JSON.parse(localStorage.getItem(k)||'{}');
                    return ids.every(id=>d[id]?.audioCopy&&d[id]?.artworkCopy)}""",arg=[DL,ids])
                await expect(item('retry-all')).not_to_be_visible()
                assert len(requests('audio'))==count+4,log
                assert not requests('video') and not requests('lyrics')
                assert not errors,errors
                await shot('recovered')
                print('PASS: disconnect 2 active + 2 queued; late bytes not published; no auto-transfer on reconnect; one explicit retry saved 4 audio + cover receipts.')
                return
            allow_audio.set()
            await p.wait_for_function("""([k,ids])=>{const d=JSON.parse(localStorage.getItem(k)||'{}');
              return ids.every(id=>d[id]?.audioCopy&&d[id]?.artworkCopy)}""",arg=[DL,ids])
            if a.all_parts:
                await asyncio.wait_for(first.wait(),18)
                if a.island:
                    await p.wait_for_timeout(6500)
                    assert not await p.get_by_text(re.compile('^Đã tải xong')).filter(visible=True).count()
                    await expect(compact).to_contain_text('0/4')
                    await expect(compact).to_have_attribute('aria-label',re.compile('MV'))
                    await expect(expanded).to_be_disabled()
                    box=await compact.bounding_box()
                    assert box and min(box['width'],box['height'])>=44,box
                    await shot('island-compact')
                    await compact.tap()
                else:
                    await p.get_by_role('button',name='Quay lại',exact=True).first.tap()
                    await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
                    await item('hub').tap()
                await p.wait_for_function("()=>Object.keys(JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')).length===4")
                assert len(requests('video'))==1 and len(requests('audio'))==4,log
                await shot('all-held')
                allow_video.set()
                await video_ready(4)
                for i in range(4):
                    entry=item('task-'+ids[i])
                    for label in ('Nhạc · Đã lưu','Bìa · Đã lưu','Lời · Khớp thời gian','MV · Đã lưu 480p'):
                        await expect(entry).to_contain_text(label)
                await shot('all-complete')
                if a.island:
                    await item('close').tap()
                    await expect(p.get_by_test_id('collection-scroll')).to_be_visible()
                    await expect(compact).to_have_count(0)
                    print('PASS island: expanded → details → same playlist; compact 0/4 through held MV after audio receipts expired, no premature success, single tap for details.')
                stored=await p.evaluate(PROBE)
                assert len(stored['audio'])==len(stored['art'])==len(stored['video'])==len(stored['l'])==4
                assert not errors,errors
                print('PASS all parts at download time: exact 4 audio, 4 covers, 4 timed lyric copies, 4 confirmed 480p MV. Single waiting video did not block other lanes.')
                return
            assert len(requests('audio'))==4 and not requests('video'),log
            pristine=await p.evaluate(PROBE)
            await p.wait_for_timeout(3000)
            await shot('stored')
            if a.before:
                assert count==4 and not await item('start').count()
                print('PASS baseline: four network transfers started concurrently; no extra-parts action on saved playlist.')
                return
            if a.requal:
                # The fourth song stays audible while its siblings' MV jobs
                # wait, get cut, and get retried.
                await p.get_by_test_id('collection-scroll').get_by_text(titles[3],exact=True).first.tap()
                await p.wait_for_function('tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>.15')
                current=await p.evaluate('tunes[0].currentTime')
                await p.get_by_role('button',name=re.compile('^Bổ sung lời, bìa và MV')).filter(visible=True).last.tap()
                await expect(item('mv')).to_be_enabled()
                await item('mv').tap()
                await item('start').tap()
                if a.cap_only:
                    for id in ids: await expect(item('task-'+id)).to_contain_text('MV · Chưa lưu được · 480p')
                    assert not requests('video-quality'),log
                else:
                    await asyncio.wait_for(first.wait(),18)
                    assert requests('video-quality')==['480'],log
                await p.wait_for_function("n=>Object.keys(JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')).length===n",
                    arg=3 if a.from_player else 4)
                before=await p.evaluate(PROBE)
                online=False
                await c.set_offline(True)
                if not a.cap_only:
                    await expect(item('retry-all')).to_be_disabled()
                    await expect(item('task-'+ids[0])).to_contain_text('Mất mạng')
                await shot('offline-480-intent')
                await item('close').tap()
                online=True
                await c.set_offline(False)
                await p.get_by_role('button',name='Quay lại',exact=True).first.tap()
                await p.get_by_role('tab',name='HolySic',exact=True).tap()
                field=p.get_by_placeholder('Tìm cài đặt')
                await field.fill('Video âm nhạc')
                await p.get_by_text('Video âm nhạc',exact=True).first.tap()
                toggle=p.get_by_test_id('mv-save-toggle')
                await toggle.scroll_into_view_if_needed();await toggle.tap()
                target=p.get_by_test_id('mv-save-quality-1080')
                await target.tap()
                await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).mvSaveQuality===1080")
                await shot('new-default-1080')
                if a.from_player:
                    await p.get_by_role('button',name='Cài đặt',exact=True).first.tap()
                    await p.get_by_test_id('mini-player-open').tap()
                    camera=p.get_by_label('Phát MV',exact=True).last
                    await expect(camera).to_be_in_viewport(ratio=1)
                    await p.wait_for_timeout(500)
                    await camera.hover()
                    await p.mouse.down()
                    try:await p.get_by_test_id('mv-options-panel').wait_for(timeout=4000)
                    finally:await p.mouse.up()
                    mv=p.get_by_test_id('mv-save-button')
                    await mv.scroll_into_view_if_needed()
                    await expect(mv).to_contain_text('Thử lại')
                    await shot('player-retry')
                    allow_video.set()
                    await mv.tap()
                    await p.wait_for_function("id=>!!index()[id]",arg=PICKS[3])
                    await p.get_by_role('button',name='Xong',exact=True).last.tap()
                    await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
                await p.get_by_role('tab',name='Thư viện',exact=True).tap()
                if await p.get_by_test_id('collection-scroll').is_visible():
                    await p.get_by_role('button',name='Quay lại',exact=True).first.tap()
                if not await item('hub').is_visible():
                    await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
                await item('hub').tap()
                if a.cap_only:
                    assert not requests('video-quality'),log
                    chosen=item('retry-cap-'+ids[0])
                    await expect(chosen).to_have_accessible_name('Thử riêng MV 1080p · '+titles[0])
                    await expect(item('retry-'+ids[0])).to_have_accessible_name('Thử lại · '+titles[0])
                    bounds=await chosen.bounding_box()
                    assert bounds and min(bounds['width'],bounds['height'])>=44,bounds
                    await shot('explicit-cap')
                    allow_video.set()
                    await chosen.tap()
                    await video_ready(1)
                    assert requests('video-quality')==['1080'],log
                    await expect(item('task-'+ids[0])).to_contain_text('MV · Đã lưu 1080p')
                    await expect(item('task-'+ids[1])).to_contain_text('MV · Chưa lưu được · 480p')
                    assert await p.evaluate("start=>tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>start+1&&JSON.stringify(tunes[0].disruptions)==='[]'",current)
                    print('ONLY_EXPLICIT_CHOICE_CHANGES_CAP',requests('video-quality'),flush=True)
                    return
                await expect(item('retry-all')).to_be_enabled()
                if a.from_player:
                    row=item('task-'+ids[3])
                    q='1080' if a.requal=='before' else '480'
                    assert requests('video-quality')==['480',q],log
                    await expect(row).to_contain_text('MV · Đã lưu '+q+'p')
                    if a.requal=='before':
                        await expect(row).not_to_contain_text('Lời')
                    else:
                        await expect(row).to_contain_text('Lời')
                    assert await p.evaluate("start=>tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>start+1&&JSON.stringify(tunes[0].disruptions)==='[]'",current)
                    after=await p.evaluate(PROBE)
                    assert after['audio']==before['audio'] and after['art']==before['art'] and after['l']==before['l']
                    assert not errors,errors
                    await shot('player-retry-receipt-'+q)
                    print('PLAYER_RETRIED_MV_AT',q,'LYRIC_RECEIPT_RETAINED',a.requal!='before','SAME_AUDIO',await p.evaluate('mediaStatus()'),flush=True)
                    return
                await p.wait_for_timeout(300)
                assert requests('video-quality')==['480'],log
                await shot('ready-to-retry')
                allow_video.set()
                baseline=Counter(log)
                await item('retry-all').tap()
                await video_ready(4)
                q='1080' if a.requal=='before' else '480'
                assert requests('video-quality')==['480',q,q,q,q],log
                snapshot=await p.evaluate(PROBE)
                assert all(x['height']==int(q) for x in snapshot['m'].values()),snapshot['m']
                assert snapshot['audio']==before['audio'] and snapshot['art']==before['art'] and snapshot['l']==before['l']
                assert ('audio','/0.mp3') not in Counter(log)-baseline
                assert len(requests('audio'))==4
                assert await p.evaluate("start=>tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>start+1&&JSON.stringify(tunes[0].disruptions)==='[]'",current)
                assert not errors,errors
                await shot('retried-'+q)
                print('RESUMED_MEDIA_QUALITY',q,'SAME_AUDIO',await p.evaluate('mediaStatus()'),flush=True)
                return
            if a.filtered:
                await p.get_by_role('button',name='Quay lại',exact=True).first.tap()
                await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
                await p.get_by_role('button',name='Chọn bài tải',exact=True).tap()
                await p.get_by_test_id('download-selection').get_by_role('button',name='Chọn tất cả',exact=True).tap()
                field=p.get_by_label('Tìm trong Đã tải',exact=True)
                await field.fill('muc tim')
                await expect(p.get_by_test_id('download-hidden-picks')).to_contain_text('3')
                await item('add').tap()
                await expect(item('inventory-'+ids[2])).to_be_visible()
                await expect(item('inventory-'+ids[1])).to_have_count(0)
                await expect(item('start')).to_contain_text('1 bài')
                await shot('select-one')
                await item('start').tap()
                await expect(item('task-'+ids[2])).to_contain_text('Lời · Khớp thời gian')
                await item('close').tap()
                await field.fill('')
                await expect(p.get_by_test_id('download-selection')).to_contain_text('3 đã chọn')
                await shot('after-select-one')
                data=await p.evaluate(PROBE)
                assert list(data['l'])==[ids[2]]
                assert data['audio']==pristine['audio'] and data['art']==pristine['art']
                assert len(requests('audio'))==4 and not requests('video')
                assert not errors,errors
                print('PASS: 4 picked, filter to one via unaccented title; only matching ID gets lyrics. 3 hidden picks survive.')
                return
            async def open_extras():
                await p.get_by_role('button',name=re.compile('^Bổ sung lời, bìa và MV')).filter(visible=True).last.tap()
                await expect(item('mv')).to_be_enabled()
            await open_extras()
            await expect(item('lyrics')).to_be_checked()
            await expect(item('cover')).to_be_disabled()
            await expect(item('mv')).not_to_be_checked()
            await item('mv').tap()
            await shot('extras')
            before=Counter(log)
            await item('close').tap()
            await p.wait_for_timeout(250)
            assert Counter(log)==before,log
            await open_extras()
            await expect(item('mv')).not_to_be_checked()
            await item('mv').tap()
            await item('start').tap()
            await asyncio.wait_for(first.wait(),18)
            await p.wait_for_function("""()=>Object.keys(JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')).length===4""")
            assert len(requests('video'))==1,log
            await shot('first-mv')
            print('HELD MV count=1; all four LRCs already available',flush=True)
            allow_video.set()
            await video_ready(3)
            await expect(item('retry-'+ids[1])).to_be_visible()
            partial=await p.evaluate(PROBE)
            assert set(partial['m'].keys())==set(PICKS)-{PICKS[1]},partial['m']
            assert all(m['synced'] for m in partial['l'].values()),partial['l']
            assert partial['audio']==pristine['audio'] and partial['art']==pristine['art']
            await shot('partial')
            assert await p.get_by_text('1 bài cần xem lại',exact=True).count()==1
            recovering=True
            before=Counter(log)
            await item('retry-'+ids[1]).tap()
            await video_ready(4)
            await expect(item('retry-'+ids[1])).not_to_be_visible()
            delta=Counter(log)-before
            assert delta==Counter({('video',PICKS[1]):1}),delta
            stored=await p.evaluate(PROBE)
            assert all(size==len(video) and hash==sha256(video).hexdigest() for _,size,hash in stored['video'])
            assert len(stored['video'])==4 and all(item['height']==480 for item in stored['m'].values())
            assert stored['audio']==pristine['audio'] and stored['art']==pristine['art']
            assert all(stored['m'][PICKS[i]]['trackId']==ids[i] for i in range(4))
            await shot('complete')
            print('PASS one MV 503 isolated; deliberate retry only fetched that 480p file. No repeated LRC, art or audio.',flush=True)
            await c.close()
            online=False
            c,p=await launch()
            await library()
            await p.get_by_role('button',name=re.compile('^Bổ sung lời, bìa và MV')).filter(visible=True).last.tap()
            await expect(item('inventory-'+ids[0])).to_contain_text('MV 480p')
            await expect(item('inventory-'+ids[0])).to_contain_text('Lời khớp thời gian')
            await expect(item('start')).not_to_be_visible()
            await shot('reopened-offline')
            await item('close').tap()
            await p.get_by_test_id('collection-scroll').get_by_text(titles[0],exact=True).first.tap()
            await p.wait_for_function("tunes.length>0&&!tunes[0].paused&&tunes[0].currentTime>.15")
            assert await p.evaluate(PROBE)==stored
            assert not errors and not requests('offline'),(errors,requests('offline'))
            print('PASS cold process, offline 4/4 complete receipts, audio playing, byte hashes unchanged, no media requests.')
        except Exception:
            print('FAILED',errors,log[-25:],(await p.locator('body').inner_text())[-1200:],flush=True)
            await shot('failure')
            raise
        finally:
            allow_audio.set();allow_video.set()
            await c.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path);parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',required=True)
    variant=parser.add_mutually_exclusive_group()
    variant.add_argument('--before',action='store_true')
    variant.add_argument('--requal',choices=('before','check'))
    variant.add_argument('--cut',action='store_true')
    variant.add_argument('--all-parts',action='store_true')
    variant.add_argument('--island',action='store_true')
    variant.add_argument('--filtered',action='store_true')
    parser.add_argument('--width',type=int,default=390)
    parser.add_argument('--from-player',action='store_true')
    parser.add_argument('--cap-only',action='store_true')
    options=parser.parse_args()
    if (options.from_player or options.cap_only) and not options.requal:
        parser.error('--from-player and --cap-only require --requal')
    asyncio.run(run(options))
