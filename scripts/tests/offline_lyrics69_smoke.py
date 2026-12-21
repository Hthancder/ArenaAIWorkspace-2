"""R69: real Downloads batch, mixed lyrics receipts, cold offline Player.
No live providers. Run: python scripts/tests/offline_lyrics69_smoke.py WEB PROOF --chromium BIN
--playing: play the pending song and read the new lyrics immediately.
--inventory: leave the plan visible as the queue writes two new copies.
--width 320 --stress: 2× text landscape, interrupt + late HTTP + reconnect.
R67/68 negative control: add --before (same library and authored player, no new action).
"""
import argparse
import asyncio
import mimetypes
import re
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST, SCALE, SEED, pcm

MANUAL = 'Buổi sớm'
LIVE = 'Đèn ven sông (Live)'
STUDIO = 'Đèn ven sông (Studio)'
PLAIN = 'Gọi ngày mới'
DRAFT = 'Tờ nháp dưới hiên'
NONE = 'Chuyện không lời'
RETRY = 'Chuyến tàu trễ'
TITLES = [MANUAL, LIVE, STUDIO, PLAIN, DRAFT, NONE, RETRY]
LIVE_LINE = 'Ánh đèn lay trên mặt nước'
MANUAL_LINE = 'Mái hiên còn ướt mưa'
PLAIN_LINE = 'Mây qua khung cửa'
ARTIST = 'Nhật Hạ'

# A separate process restores this profile from disk. No test bridge in the app.
FIXTURE = r"""async ([titles,artist,manual,art])=>{
  const path=k=>'@holysic/'+k+'_v1', key=i=>'itunes-r20-'+i;
  const put=(k,v)=>localStorage.setItem(path(k),JSON.stringify(v));
  const downloads=JSON.parse(localStorage.getItem(path('downloads')));
  const cache=await caches.open('holysic-offline-audio-v1');
  const covers=await caches.open('holysic-offline-art-v1');
  const url=id=>'/__holysic_offline__/'+id, wav=await cache.match(url(key(0)));
  for(const [i,title] of titles.entries()){
    const id=key(i), d=downloads[id];
    d.track={...d.track,title,artist,artworkUrl:'data:image/png;base64,'+art[i%art.length]};
    d.withLyrics=false;
    const img=Uint8Array.from(atob(art[i%art.length]),c=>c.charCodeAt(0));
    await covers.put('/__holysic_offline_art__/'+id,new Response(img,{headers:{'Content-Type':'image/png'}}));
    await cache.put(url(id),wav.clone());
  }
  put('downloads',downloads);
  for(const k of ['history','playback_session','playlists'])localStorage.removeItem(path(k));
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('preferences',{onboarded:true,minimalHintSeen:true,themeMode:innerWidth===320?'light':'dark',
    language:'vi',launchAnimation:'off',openPlayerOnPlay:false,offlinePill:false,
    lyricsOffsets:{[key(0)]:2350,[key(1)]:-150},lyricsSources:{
      youlyplus:false,zing:false,lrclib:true,netease:false,kugou:false,lyricsovh:false}});
  const id=key(0),bodyId=id+'/rev-manual';
  put('lyrics_index',{
    [id]:{kind:'override',fp:'authored',provider:'User',savedAt:33,synced:true,lines:2,bodyId},
    [key(5)]:{kind:'none',fp:'none',provider:'None',savedAt:44,synced:false,lines:0}});
  localStorage.setItem(path('lyrics')+'/'+bodyId,JSON.stringify({
    trackId:id,synced:true,provider:'User',editText:'[00:01]'+manual+'\n[00:15]Giọt nắng',
    lines:[{id:'a',text:manual,startSec:1,endSec:11},{id:'b',text:'Giọt nắng',startSec:15,endSec:43}]}));
  localStorage.setItem(path('lyrics_draft')+'/'+key(4),
    JSON.stringify({format:'holysic-lyrics-draft-v2',text:'Bản viết dở',base:''}));
}"""

READ = """async ()=>{
  const read=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
  const id=i=>'itunes-r20-'+i, index=read('lyrics_index');
  const body=i=>localStorage.getItem('@holysic/lyrics_v1/'+index[id(i)]?.bodyId);
  const hashes=[];
  for (const type of ['audio','art']) {
    const cache=await caches.open('holysic-offline-'+type+'-v1');
    for (const r of await cache.keys()) {
      const bytes=await (await cache.match(r)).arrayBuffer();
      hashes.push([r.url,Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)))]);
    }
  }
  return {immutable:[index[id(0)],body(0),index[id(5)],
    localStorage.getItem('@holysic/lyrics_draft_v1/'+id(4)),read('preferences').lyricsOffsets,hashes.sort()],
    kinds:Object.keys(index).sort(),live:JSON.parse(body(1)),plain:JSON.parse(body(3))};
}"""

PROBE = """window.audioStarts=[];const play=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){
 if(this instanceof HTMLAudioElement){
   window.music=this;
   this.addEventListener('playing',()=>audioStarts.push(this.currentSrc),{once:true});
 }
 return play.apply(this,arguments)
}"""


async def exercise(a):
    errors, calls, other = [], [], []
    offline = recovered = False
    hold, release = asyncio.Event(), asyncio.Event()
    live_started, release_live = asyncio.Event(), asyncio.Event()
    interrupt = False
    root = a.web.resolve()
    a.out.mkdir(exist_ok=True, parents=True)
    live = dict(id=1, trackName=LIVE, artistName=ARTIST, albumName='Hạ', duration=45,
                syncedLyrics=f'[offset:100]\n[00:01.100][00:20.100]{LIVE_LINE}\n[00:34.000]Bờ xa')
    wrong = dict(live, id=2, trackName='Đèn ven sông', syncedLyrics='[00:01]Wrong edition')
    plain = dict(live, id=3, trackName=PLAIN, syncedLyrics='', plainLyrics=PLAIN_LINE)

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == urlsplit(HOST).hostname:
            if u.path == '/seed':
                return await r.fulfill(body='<title>Downloads fixture</title>',content_type='text/html')
            f = (root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname == 'lrclib.net' and not offline:
            q = parse_qs(u.query)
            name = q.get('q', q.get('track_name', ['']))[0]
            calls.append((u.path, name))
            headers = {'Access-Control-Allow-Origin':'*', 'Cache-Control':'no-store'}
            if LIVE in name:
                if a.playing or a.inventory or a.settings:
                    live_started.set()
                    await asyncio.wait_for(release_live.wait(),28)
                return await r.fulfill(json=[wrong, live], headers=headers)
            if STUDIO in name:
                return await r.fulfill(json=[live, wrong], headers=headers)
            if PLAIN in name:
                return await r.fulfill(json=plain if u.path.endswith('/get') else [plain], headers=headers)
            if RETRY in name and interrupt:
                hold.set()
                await asyncio.wait_for(release.wait(),12)
                return await r.fulfill(json=dict(live,id=4,trackName=RETRY,syncedLyrics='[00:01]Late copy'),headers=headers)
            if RETRY in name and recovered:
                return await r.fulfill(json=dict(live,id=4,trackName=RETRY,syncedLyrics='[00:01]Đã về nhà'),headers=headers)
            return await r.fulfill(status=503, json={}, headers=headers)
        other.append((u.hostname,u.path,r.request.resource_type))
        await r.abort()

    async with async_playwright() as pw:
        with tempfile.TemporaryDirectory() as profile:
            async def launch():
                ctx = await pw.chromium.launch_persistent_context(profile,executable_path=a.chromium,
                    viewport={'width':a.width,'height':844 if a.width>320 else 625},
                    has_touch=True,locale='vi-VN',service_workers='block',reduced_motion='reduce',
                    args=['--disable-dev-shm-usage','--disable-gpu','--autoplay-policy=no-user-gesture-required'])
                await ctx.route('**/*',route)
                if offline:
                    await ctx.set_offline(True)
                p = ctx.pages[0]
                p.set_default_timeout(15000)
                p.set_default_navigation_timeout(45000)
                expect.set_options(timeout=12000)
                p.on('pageerror',lambda e:errors.append(str(e)))
                await p.add_init_script(PROBE)
                return ctx,p

            async def shot(name):
                await p.screenshot(path=a.out/f'{a.width}-{name}.png',animations='disabled')

            async def enter(title):
                await p.goto(HOST,wait_until='domcontentloaded')
                await p.get_by_role('tab',name='Thư viện',exact=True).tap()
                await p.get_by_role('button',name='Đã tải',exact=True).tap()
                await p.get_by_role('button',name='Chọn bài tải',exact=True).wait_for()
                await p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
                await play(title)

            async def play(title):
                row = p.get_by_test_id('download-list').get_by_role('button',
                    name=re.compile('^'+re.escape(title)+' ·'))
                await row.tap()
                await p.wait_for_function("window.music?.currentTime>.2&&!music.paused&&music.currentSrc.startsWith('blob:')&&music!==window.first")
                await p.evaluate("window.first=music; window.start=music.currentTime")

            async def touch_target(locator):
                await locator.scroll_into_view_if_needed()
                width,height,hit = await locator.evaluate("""node=>{
                  const b=node.getBoundingClientRect();
                  return [b.width,b.height,node.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))];
                }""")
                assert min(width,height)>=43.5 and hit,(width,height,hit)

            async def enlarge(name):
                # Reflow text only. Not iPhone Dynamic Type.
                await p.locator('body').evaluate(SCALE)
                await p.wait_for_timeout(180)
                await touch_target(p.get_by_test_id('offline-close'))
                await touch_target(p.get_by_test_id(name))
                await shot('landscape-2x-'+name)

            async def cold_lyrics():
                await p.get_by_test_id('mini-player-open').tap()
                await p.get_by_label('Lời nhạc',exact=True).last.tap()
                line = MANUAL_LINE if a.before else LIVE_LINE
                await expect(p.get_by_test_id('lyrics-page').get_by_label(line,exact=True).first).to_be_visible()
                assert await p.evaluate('music===first&&!music.paused&&audioStarts.length===1')
                await shot('cold-offline')

            ctx,p = await launch()
            try:
                await p.goto(HOST+'/seed')
                art = await p.evaluate(SEED,[len(TITLES),pcm()])
                await p.evaluate(FIXTURE,[TITLES,ARTIST,MANUAL_LINE,art])
                pristine = await p.evaluate(READ)
                assert len(pristine['immutable'][-1]) == 2*len(TITLES)
                await enter(MANUAL)
                if a.settings:
                    await p.get_by_role('tab',name='HolySic',exact=True).tap()
                    await p.get_by_placeholder('Tìm cài đặt').fill('karaoke')
                    await p.get_by_role('button',name='Lời bài hát',exact=True).last.tap()
                    await p.get_by_test_id('offline-lyrics-settings').scroll_into_view_if_needed()
                else:
                    await p.get_by_role('button',name='Chọn bài tải',exact=True).tap()
                    await p.get_by_test_id('download-selection').get_by_role('button',name='Chọn tất cả',exact=True).tap()
                tag = p.get_by_test_id
                assert not calls, calls
                await shot('selection')
                if a.before:
                    await expect(tag('offline-add')).to_have_count(0)
                else:
                    await tag('offline-lyrics-settings' if a.settings else 'offline-add').tap()
                    await expect(tag('offline-lyrics')).to_have_attribute('aria-checked','true')
                    await expect(tag('offline-mv')).to_have_attribute('aria-checked','false')
                    await expect(tag('offline-inventory-itunes-r20-0')).to_contain_text('Đã chỉnh')
                    await expect(tag('offline-inventory-itunes-r20-4')).to_contain_text('Giữ nguyên lời')
                    await expect(tag('offline-inventory-itunes-r20-5')).to_contain_text('Giữ nguyên lời')
                    await expect(tag('offline-start')).to_contain_text('4 bài')
                    await shot('choices')
                    assert not calls, calls
                    if a.stress:
                        await p.set_viewport_size({'width':568,'height':320})
                        await p.wait_for_timeout(220)
                        await enlarge('offline-start')
                        await touch_target(tag('offline-lyrics'))
                        await tag('offline-lyrics').tap()
                        await expect(tag('offline-lyrics')).to_have_attribute('aria-checked','false')
                        await tag('offline-lyrics').tap()
                        await expect(tag('offline-start')).to_contain_text('4 bài')
                        assert not calls, calls
                    await tag('offline-start').tap()
                    if a.settings:
                        await asyncio.wait_for(live_started.wait(),6)
                        await tag('offline-close').tap()
                        await expect(tag('offline-lyrics-settings')).to_contain_text('đang tải lời')
                        await tag('offline-lyrics-settings').tap()
                        await expect(tag('offline-task-itunes-r20-1')).to_contain_text('Đang lấy')
                        await shot('settings-reopened')
                        release_live.set()
                    if a.inventory:
                        await asyncio.wait_for(live_started.wait(),6)
                        switch=tag('offline-switch')
                        if a.r86:
                            await expect(switch).to_have_attribute('role','tab')
                            await expect(switch).to_have_attribute('aria-selected','false')
                            current=tag('offline-current-view')
                            await expect(current).to_have_attribute('aria-selected','true')
                            snapshot_calls=list(calls)
                            await current.press('ArrowLeft')
                            await expect(tag('offline-current-view')).to_have_attribute('aria-label','Bổ sung')
                            await expect(tag('offline-current-view')).to_be_focused()
                            assert snapshot_calls==calls, calls
                        else: await switch.tap()
                        await expect(tag('offline-inventory-itunes-r20-0')).to_contain_text('Đã chỉnh')
                        await shot('inventory-while-pending')
                        release_live.set()
                        await expect(tag('offline-inventory-itunes-r20-1')).to_contain_text('Lời khớp thời gian')
                        await expect(tag('offline-inventory-itunes-r20-3')).to_contain_text('Lời thường')
                        await expect(tag('offline-start')).to_contain_text('2 bài')
                        await shot('inventory-after-save')
                        await tag('offline-switch').tap()
                        if a.r86:
                            await expect(tag('offline-current-view')).to_have_attribute('aria-label','Lượt tải')
                            await shot('tab-transfers')
                            print('R86_OFFLINE_EXPLICIT_TABS_AND_THROUGH_COMPLETION', flush=True)
                    if a.playing:
                        # Leave the queue while the result is pending; play that
                        # recording, then show the new copy without a second tap.
                        await asyncio.wait_for(live_started.wait(),6)
                        await tag('offline-close').tap()
                        await play(LIVE)
                        await tag('mini-player-open').tap()
                        await p.get_by_label('Lời nhạc',exact=True).last.tap()
                        await expect(tag('offline-lyrics-pending')).to_be_visible()
                        await expect(p.get_by_text('Hiện chưa tải được lời cho bài này.',exact=True)).to_have_count(0)
                        await expect(p.get_by_text('Tìm lại',exact=True)).to_have_count(0)
                        await shot('playing-before')
                        assert len(calls) == 1, calls
                        release_live.set()
                        await expect(tag('lyrics-page').get_by_label(LIVE_LINE,exact=True).first).to_be_visible()
                        await expect(tag('offline-lyrics-pending')).to_have_count(0)
                        assert len([q for _,q in calls if LIVE in q]) == 1, calls
                        await shot('playing-after')
                        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
                        await tag('offline-hub').tap()
                    for n, message in [(1,'Khớp thời gian'),(2,'Chưa tìm thấy'),(3,'Lời thường'),(6,'Chưa lưu được')]:
                        await expect(tag(f'offline-task-itunes-r20-{n}')).to_contain_text('Lời · '+message)
                    await expect(tag('offline-retry-all')).to_contain_text('2')
                    await shot('receipts')
                    assert ('/api/search',LIVE+' '+ARTIST) in calls, calls
                    assert ('/api/search',STUDIO+' '+ARTIST) in calls, calls
                    assert all(any(t in name for t in [LIVE,STUDIO,RETRY,PLAIN]) for _,name in calls), calls
                    assert any(RETRY in name for _,name in calls), calls
                    if a.stress:
                        await enlarge('offline-retry-all')
                        selected_retry = tag('offline-retry-itunes-r20-6')
                        await touch_target(selected_retry)
                        await shot('landscape-2x-last-retry')
                        # Drop connectivity while one lookup is in flight; resolve its old
                        # HTTP response after stopping. Reconnection must not restart it.
                        interrupt = True
                        await selected_retry.tap()
                        await asyncio.wait_for(hold.wait(),5)
                        count = len(calls)
                        await ctx.set_offline(True)
                        await p.wait_for_function('!navigator.onLine')
                        await expect(tag('offline-task-itunes-r20-6')).to_contain_text('Mất mạng')
                        await expect(tag('offline-retry-all')).to_be_disabled()
                        await expect(selected_retry).to_be_disabled()
                        await shot('interrupted')
                        interrupt = False
                        release.set()
                        await ctx.set_offline(False)
                        await expect(tag('offline-task-itunes-r20-6')).to_contain_text('Đã ngắt do mất mạng')
                        await expect(selected_retry).to_be_enabled()
                        await p.wait_for_timeout(320)
                        assert len(calls) == count, calls
                        assert 'itunes-r20-6' not in (await p.evaluate(READ))['kinds']
                        await shot('reconnected')
                    # Retry only the transient failure; no hidden sibling is touched.
                    recovered = True
                    count = len(calls)
                    await tag('offline-retry-itunes-r20-6').tap()
                    await expect(tag('offline-task-itunes-r20-6')).to_contain_text('Lời · Khớp thời gian')
                    await expect(tag('offline-retry-all')).to_have_count(0)
                    await expect(tag('offline-retry-itunes-r20-2')).to_be_enabled()
                    await expect(tag('offline-retry-itunes-r20-6')).to_have_count(0)
                    assert calls[count:] == [('/api/get',RETRY)], calls
                    await shot('recovered')
                assert await p.evaluate('first===music&&music.currentTime>start&&!music.paused')
                assert await p.evaluate('audioStarts.length') == (2 if a.playing and not a.before else 1)
                snapshot = await p.evaluate(READ)
                assert snapshot['immutable'] == pristine['immutable'], 'edit, draft, none, offsets or audio changed'
                if not a.before:
                    assert snapshot['kinds'] == ['itunes-r20-'+str(n) for n in (0,1,3,5,6)], snapshot['kinds']
                    saved = snapshot['live']
                    assert saved['trackId'] == 'itunes-r20-1' and saved['synced']
                    assert [l['startSec'] for l in saved['lines']] == [1,20,33.9]
                    assert saved['lines'][0]['text'] == LIVE_LINE
                    assert snapshot['plain']['lines'][0]['text'] == PLAIN_LINE and not snapshot['plain']['synced']
                assert not errors, errors
            except Exception:
                release.set()
                release_live.set()
                print('Online',calls,other[:16],errors,flush=True)
                await shot('failed-online')
                raise
            finally:
                await ctx.close()

            assert not [r for r in other if r[2]=='media'], other
            offline = True
            other.clear()
            ctx,p = await launch()
            try:
                await enter(MANUAL if a.before else LIVE)
                assert not await p.evaluate('navigator.onLine')
                await cold_lyrics()
                assert await p.evaluate(READ) == snapshot
                assert not errors,errors
                assert not [r for r in other if r[0]=='lrclib.net' or r[2]=='media'],other
                print('PASS',a.width,'negative control' if a.before else 'supplement; cold offline LRC',
                      'queries:',calls,'other offline:',other[:10],flush=True)
            except Exception:
                print('Cold',other[:16],errors,flush=True)
                await shot('failed-cold')
                raise
            finally:
                await ctx.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('web',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',required=True)
    variant = parser.add_mutually_exclusive_group()
    variant.add_argument('--settings',action='store_true')
    variant.add_argument('--playing',action='store_true')
    variant.add_argument('--inventory',action='store_true')
    variant.add_argument('--stress',action='store_true')
    variant.add_argument('--before',action='store_true')
    parser.add_argument('--width',type=int,default=390)
    parser.add_argument('--r86',action='store_true')
    asyncio.run(exercise(parser.parse_args()))
