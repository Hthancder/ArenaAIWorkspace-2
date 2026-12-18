"""R62 Downloads edition + view controls; real Chromium and cached WAVs."""
import argparse, asyncio, mimetypes, re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST, SCALE, SEED, pcm
from search_collections56_smoke import CASE

KEY='@holysic/playback_session_v1'
DLS='@holysic/downloads_v1'
EXPECTED=['itunes-r20-1','itunes-r20-0']
ONLINE_AUDIO=re.compile(r'/(?:streams|track|music|playback|resolve|googlevideo)/',re.I)
UPDATE="""async(id)=>{
  const k='@holysic/downloads_v1',d=JSON.parse(localStorage.getItem(k));
  const cache=await caches.open('holysic-offline-audio-v1');
  const old=await cache.match('/__holysic_offline__/'+id);
  const copy='hs2-reedition-1-r62downloadv2';
  await cache.put('/__holysic_offline__/v2/'+copy,old);
  d[id]={...d[id], downloadedAt:d[id].downloadedAt+2000,audioCopy:copy,
    track:{...d[id].track,title:'Con đường ven biển · bản tải lại'}};
  localStorage.setItem(k,JSON.stringify(d));
}"""
PROBE="""window.audioStarts=[];window.reallyOnline=false;
Object.defineProperty(navigator,'onLine',{get:()=>reallyOnline});
const p=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){
 if(this instanceof HTMLAudioElement){window.music=this;this.addEventListener('playing',
    ()=>{if(!audioStarts.includes(this))audioStarts.push(this)},{once:true});}
 return p.apply(this,arguments);
};"""

async def journey(browser,args,width):
    pfx=f'{width}'
    cx=await browser.new_context(viewport={'width':width,'height':785},has_touch=True,
        service_workers='block',locale='vi-VN',reduced_motion='reduce')
    page=await cx.new_page()
    page.set_default_timeout(40000)
    errors,external=[],[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>Downloads fixture</title>',content_type='text/html')
            f=(args.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        else:
            external.append((u.hostname,u.path))
        await r.abort()
    await cx.route('**/*',route)
    await page.add_init_script(PROBE)
    rows=page.get_by_test_id('download-list')
    btn=lambda name,within=page:within.get_by_role('button',name=name,exact=True)
    async def shot(name):
        if args.proof:
            args.proof.mkdir(exist_ok=True,parents=True)
            await page.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
            await page.screenshot(path=args.proof/f'{pfx}-{name}.png',animations='disabled')
    async def preference_mode():
        await btn('Cách xem').click()
        return page.get_by_test_id('download-view-options')
    try:
        await page.goto(HOST+'/seed',wait_until='domcontentloaded')
        wav=pcm()
        artworks=await page.evaluate(SEED,[10,wav])
        await page.evaluate(CASE,[artworks,width,wav])
        writer=await cx.new_page()
        await writer.goto(HOST+'/seed')
        await page.bring_to_front()
        await page.goto(HOST,wait_until='domcontentloaded')
        notice=btn('Bỏ qua').filter(visible=True)
        if await notice.count():await notice.first.click()
        await page.get_by_role('tab',name='Thư viện',exact=True).tap()
        await btn('Đã tải').tap()
        await rows.wait_for()
        await btn('Chọn bài tải').wait_for()
        if args.before:
            await btn('Nhóm theo').tap()
            await btn('Nhóm theo').tap()
            await btn('Cánh đồng',rows).wait_for()
            await shot('before-one-group')
            assert await btn('Phát Cánh đồng',rows).count()==1
            await btn('Phát Cánh đồng',rows).tap()
            await page.wait_for_function('window.music?.currentTime>.2&&!music.paused')
            snapshot=await page.evaluate('(k)=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)',KEY)
            assert set(snapshot)=={'itunes-r20-0','itunes-r20-1','itunes-r20-2','itunes-r20-6'},snapshot
            print(f'BASE {width}: one same-title header makes four tracks from three distinct editions one queue: {snapshot}',flush=True)
            search=page.get_by_label('Tìm trong Đã tải',exact=True)
            await search.fill('con duong ven bien')
            await btn('Chọn bài tải').tap()
            await rows.get_by_role('checkbox',name=re.compile('^Con đường ven biển ·')).tap()
            await page.get_by_role('tab',name='Trang chủ',exact=True).tap()
            await page.get_by_test_id('scene-home').get_by_role('button',
                name=re.compile(r'^Tải xuống(?:,|$)')).first.tap()
            await expect(search).to_have_value('')
            await expect(page.get_by_test_id('download-selection').get_by_text(re.compile('^1 đã chọn'))).to_be_visible()
            await shot('before-home-retains-pick')
            print(f'BASE {width}: Home shortcut clears search but keeps an active old bulk selection',flush=True)
            return
        launcher=page.get_by_test_id('download-view-launcher')
        await launcher.press('Enter')
        options=page.get_by_test_id('download-view-options')
        await expect(options).to_be_visible()
        await btn('Nhóm theo: Album',options).tap()
        await expect(options).to_have_count(0)
        await expect(launcher).to_be_focused()
        await expect(rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · An Nhiên · 2024'))).to_be_visible()
        await expect(rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · An Nhiên · 2012'))).to_be_visible()
        await expect(rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · Vũ · 2020'))).to_be_visible()
        await shot('exact-albums')
        options=await preference_mode()
        await btn('Sắp xếp bài: Tên A–Z',options).click()
        await expect(options).to_have_count(0)
        await expect(launcher).to_be_focused()
        override=await rows.get_by_text('Con đường ven biển',exact=True).bounding_box()
        first=await rows.get_by_text('Qua thềm cỏ',exact=True).bounding_box()
        assert override and first and override['y']<first['y'],(override,first)
        options=await preference_mode()
        await btn('Sắp xếp bài: Thứ tự đĩa',options).tap()
        await expect(options).to_have_count(0)
        again=await rows.get_by_text('Con đường ven biển',exact=True).bounding_box()
        first=await rows.get_by_text('Qua thềm cỏ',exact=True).bounding_box()
        assert again and first and first['y']<again['y'],(again,first)
        await page.set_viewport_size({'width':568,'height':320})
        options=await preference_mode()
        await options.locator('..').evaluate(SCALE)
        close=page.get_by_role('button',name='Đóng',exact=True).filter(visible=True).last
        await expect(close).to_be_in_viewport()
        await btn('Nhóm theo: Album',options).scroll_into_view_if_needed()
        option_box=await btn('Nhóm theo: Album',options).bounding_box()
        assert option_box and option_box['height']>=44 and 0<=option_box['x'] and option_box['x']+option_box['width']<=569,option_box
        await shot('layout-landscape-large')
        last=btn('Sắp xếp bài: Dung lượng',options)
        await last.scroll_into_view_if_needed()
        await expect(last).to_be_in_viewport()
        await expect(close).to_be_in_viewport()
        await page.keyboard.press('Escape')
        await expect(options).to_have_count(0)
        await expect(launcher).to_be_focused()
        await page.set_viewport_size({'width':width,'height':785})

        # Visual ordering and playback both follow the chosen disc order.
        play=rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · An Nhiên · 2024'))
        await play.tap()
        await page.wait_for_function('window.music?.currentTime>.2&&!music.paused')
        data=await page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
        assert data['index']==0 and [t['id'] for t in data['queue']]==EXPECTED,data
        assert all(t.get('savedAlbumAt') for t in data['queue']),data
        await page.evaluate('window.original=music')
        # Filtering narrows a release, never changes the edition label nor selects other sections.
        search=page.get_by_label('Tìm trong Đã tải',exact=True)
        await search.fill('con duong ven bien')
        filtered=rows.get_by_role('button',name=re.compile(r'^Phát kết quả trong Cánh đồng · An Nhiên · 2024'))
        await expect(filtered).to_be_visible()
        assert await page.evaluate('music===original&&!music.paused'), 'Filtering must not restart audio'
        await filtered.tap()
        await page.wait_for_function('music!==original&&music.currentTime>.2&&!music.paused')
        narrowed=await page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
        assert narrowed['index']==0 and [t['id'] for t in narrowed['queue']]==[EXPECTED[1]],narrowed
        await page.evaluate('window.original=music')
        await btn('Chọn bài tải').click()
        checkbox=rows.get_by_role('checkbox',name=re.compile(r'^Cánh đồng · An Nhiên · 2024'))
        await checkbox.tap()
        await expect(page.get_by_test_id('download-selection').get_by_text(re.compile('^1 đã chọn'))).to_be_visible()
        # Home's explicit shortcut is a fresh browse entry, not a frame
        # that silently widens the scope of a previously filtered selection.
        await page.get_by_role('tab',name='Trang chủ',exact=True).tap()
        await page.get_by_test_id('scene-home').get_by_role('button',
            name=re.compile(r'^Tải xuống(?:,|$)')).first.tap()
        await expect(page.get_by_test_id('download-selection')).to_have_count(0)
        await expect(search).to_have_value('')
        await expect(btn('Chọn bài tải')).to_be_visible()
        assert await page.evaluate('music===original&&!music.paused'), 'Only browsing must not restart audio'
        if width==390:
            await play.tap()
            await page.wait_for_function('music!==original&&music.currentTime>.2&&!music.paused')
            await page.evaluate('window.original=music;window.legitimateStarts=audioStarts.length')
            # A sibling tab replaces the queued copy, then connectivity returns.
            # The old queue occurrence must not fall back to a streamed recording.
            await writer.evaluate(UPDATE,EXPECTED[1])
            await page.wait_for_function("""()=>JSON.parse(localStorage.getItem('@holysic/downloads_v1'))['itunes-r20-0'].audioCopy
                ==='hs2-reedition-1-r62downloadv2'""")
            await expect(rows.get_by_text('Con đường ven biển · bản tải lại',exact=True)).to_be_visible()
            await page.evaluate("window.reallyOnline=true;dispatchEvent(new Event('online'));")
            mini=page.get_by_test_id('mini-player')
            await mini.get_by_role('button',name='Bài tiếp',exact=True).tap()
            await page.wait_for_timeout(900)
            now=await page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
            assert now['index']==0 and now['queue'][1]['id']==EXPECTED[1],now
            assert await page.evaluate('audioStarts.length===legitimateStarts&&music===original')
            assert not [(host,path) for host,path in external if ONLINE_AUDIO.search(path)],external
        assert not errors,errors
        print(f'PASS {width}: exact same-title editions; direct view menu focus/landscape; disc order; filtered scope; same audio; pinned downloads',flush=True)
    finally:
        await cx.close()


V2_SETUP="""async art=>{
  const key='@holysic/downloads_v1',d=JSON.parse(localStorage.getItem(key));
  const audio=await caches.open('holysic-offline-audio-v1');
  const covers=await caches.open('holysic-offline-art-v1');
  for(const i of [0,1,2,3,6]){
    const id='itunes-r20-'+i,m=d[id];
    const copy='hs2-r62upgrade-'+i+'-recordingcopy',pic='hs2-r62upgrade-'+i+'-artworkcopy';
    const original='/__holysic_offline__/'+id;
    const kept=await audio.match(original);
    await audio.put('/__holysic_offline__/v2/'+copy,kept.clone());
    await audio.delete(original);
    const bytes=Uint8Array.from(atob(art[i%art.length]),c=>c.charCodeAt(0));
    await covers.put('/__holysic_offline_art__/v2/'+pic,new Response(bytes,{headers:{'Content-Type':'image/png'}}));
    Object.assign(m,{audioCopy:copy,artworkCopy:pic,artworkBytes:bytes.length,
      artworkLocalUri:'blob:old-chromium-document',detailsPending:false});
  }
  d['itunes-r20-0'].track.albumPosition={disc:2,number:1};
  d['itunes-r20-1'].track.albumPosition={disc:1,number:8};
  Object.assign(d['itunes-r20-3'].track,{title:'Cánh đồng không có mã ấn bản',album:'Cánh đồng',artist:'An Nhiên'});
  delete d['itunes-r20-3'].track.albumId;
  localStorage.setItem(key,JSON.stringify(d));
  const prefs='@holysic/preferences_v1';
  localStorage.setItem(prefs,JSON.stringify({...JSON.parse(localStorage.getItem(prefs)),
    playerStyle:'FLAGSHIP',autoPlaySimilar:false,musicVideo:false,aiDjEnabled:false}));
}"""
DIGEST="""async()=>{
  const out={};
  for(const name of ['holysic-offline-audio-v1','holysic-offline-art-v1']){
    const cache=await caches.open(name);
    out[name]={};
    for(const q of await cache.keys()){
      const res=await cache.match(q);
      const digest=await crypto.subtle.digest('SHA-256',await res.arrayBuffer());
      out[name][new URL(q.url).pathname]=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    }
  }
  return out;
}"""

async def upgrade(browser,args):
    served=args.upgrade_from.resolve()
    cx=await browser.new_context(viewport={'width':390,'height':825},has_touch=True,service_workers='block',
        locale='vi-VN',reduced_motion='reduce')
    page=await cx.new_page()
    page.set_default_timeout(38000)
    network,errors=[],[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>Before update</title>',content_type='text/html')
            f=(served/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(served) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        else:
            network.append(r.request.url)
        await r.abort()
    await cx.route('**/*',route)
    await page.add_init_script(PROBE)
    ids=page.get_by_test_id
    mini=ids('mini-player')
    rows=ids('download-list')
    book='@holysic/passages_v1:copy:hs2-r62upgrade-1-recordingcopy'
    btn=lambda label:page.get_by_role('button',name=label,exact=True).filter(visible=True).last
    async def shot(name):
        if args.proof:
            args.proof.mkdir(exist_ok=True,parents=True)
            await page.screenshot(path=args.proof/(name+'.png'),animations='disabled')
    async def show_downloads():
        await page.get_by_role('tab',name='Thư viện',exact=True).tap()
        await btn('Đã tải').tap()
        await rows.wait_for()
    async def metadata():
        return await page.evaluate("""key=>{
          const rows=JSON.parse(localStorage.getItem(key));
          for(const row of Object.values(rows)){
            for(const field of ['localUri','artworkLocalUri'])
              if(row[field]?.startsWith('blob:')) delete row[field];
            if(!row.detailsPending)delete row.detailsPending;
          }
          return rows;
        }""",DLS)
    async def pause_to_open():
        await page.wait_for_function('window.music?.currentTime>.2&&!music.paused')
        await mini.get_by_label('Tạm dừng',exact=True).tap()
        await page.wait_for_function('music.paused')
        await ids('mini-player-open').tap()
        await btn('Thu nhỏ trình phát').wait_for()
        assert await page.evaluate('music.paused')
    try:
        await page.goto(HOST+'/seed',wait_until='domcontentloaded')
        audio=pcm()
        art=await page.evaluate(SEED,[10,audio])
        await page.evaluate(CASE,[art,390,audio])
        await page.evaluate(V2_SETUP,art)
        cache=await page.evaluate(DIGEST)
        assert len(cache['holysic-offline-audio-v1'])==9
        await page.goto(HOST,wait_until='domcontentloaded')
        await show_downloads()
        print('R61 downloaded copies visible in existing profile',flush=True)
        await rows.get_by_text('Qua thềm cỏ',exact=True).tap()
        await pause_to_open()
        await ids('passage-open').tap()
        await ids('lyrics-find-input').fill('0:23')
        await ids('passage-commit').tap()
        await page.wait_for_function('music.paused&&Math.abs(music.currentTime-23)<.08')
        await ids('passage-open').tap()
        await ids('passage-open-loop').tap()
        await expect(ids('passage-start')).to_contain_text('0:08')
        await expect(ids('passage-end')).to_contain_text('0:23')
        await ids('passage-save').tap()
        await expect(ids('passage-saved-8-23')).to_be_visible()
        old=await page.evaluate('(k)=>localStorage.getItem(k)',book)
        assert old and '"start":8' in old and '"end":23' in old,old
        await shot('upgrade-r61-mark')
        print('R61 exact-copy A–B created through the player guide',flush=True)
        persisted=await metadata()
        cache=await page.evaluate(DIGEST)
        assert len(cache['holysic-offline-audio-v1'])==9

        served=args.root.resolve()
        await cx.set_offline(True)
        await page.reload(wait_until='domcontentloaded')
        await show_downloads()
        print('R62 loaded on the same origin and profile without connectivity',flush=True)
        await btn('Cách xem').tap()
        await btn('Nhóm theo: Album').tap()
        play=rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · An Nhiên · 2024'))
        await expect(play).to_be_visible()
        await expect(rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · An Nhiên · 2012'))).to_be_visible()
        await expect(rows.get_by_role('button',name=re.compile(r'^Phát Cánh đồng · Vũ · 2020'))).to_be_visible()
        art_row=rows.get_by_role('button',name=re.compile(r'^Qua thềm cỏ ·'))
        await expect(art_row.locator('img[src^="blob:"]')).to_have_js_property('naturalWidth',128)
        await shot('upgrade-r62-separate')
        await play.tap()
        await page.wait_for_function('window.music?.currentTime>.2&&!music.paused')
        q=await page.evaluate('(k)=>JSON.parse(localStorage.getItem(k))',KEY)
        assert [i['id'] for i in q['queue']]==EXPECTED and [i['albumPosition']['disc'] for i in q['queue']]==[1,2],q
        assert q['index']==0 and len(q['queue'])==2
        await pause_to_open()
        await ids('passage-open').tap()
        await ids('passage-open-loop').tap()
        await expect(ids('passage-saved-8-23')).to_be_visible()
        await expect(ids('passage-saved-8-23')).to_have_count(1)
        await shot('upgrade-r62-mark')
        await ids('passage-play-8-23').tap()
        await page.wait_for_function('!music.paused&&music.currentTime>8&&music.currentTime<12')
        assert await page.evaluate('(k)=>localStorage.getItem(k)',book)==old
        assert await page.evaluate('audioStarts.length===1')
        actual=await metadata()
        assert actual==persisted,{k:(persisted.get(k),actual.get(k)) for k in
            (actual.keys()|persisted.keys()) if actual.get(k)!=persisted.get(k)}
        assert await page.evaluate(DIGEST)==cache
        assert not network and not errors,(network,errors)
        print('PASS warm R61→R62 same origin offline: saved A–B mark at 8–23 on exact copy; album plays disc 1→2 only; unknown release excluded; identical cache bytes and metadata, no network or duplicate audio.',flush=True)
    except Exception:
        print('FAILED warm upgrade:',errors,(await page.locator('body').inner_text())[-1400:],flush=True)
        await shot('upgrade-failure')
        raise
    finally:
        await cx.close()

async def main(a):
    a.root=a.root.resolve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu',
            '--disable-dev-shm-usage','--renderer-process-limit=2','--autoplay-policy=no-user-gesture-required'])
        if a.upgrade_from:await upgrade(b,a)
        else:
            for w in map(int,a.widths.split(',')):await journey(b,a,w)
        await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('root',type=Path);p.add_argument('--proof',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--widths',default='320,390')
    p.add_argument('--before',action='store_true')
    p.add_argument('--upgrade-from',type=Path)
    asyncio.run(main(p.parse_args()))
