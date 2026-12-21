"""R53: real 620-row collection, variable-height web viewport, complete exact selection/queue."""
import argparse,asyncio,mimetypes,re
from pathlib import Path
from urllib.parse import urlsplit,unquote
from library_download_continuity_smoke import SEED,HOST,pcm,SCALE
from playwright.async_api import async_playwright,expect

SEED_LARGE="""async ([covers,n,wav])=>{
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const saved=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
  const sample=Object.values(saved).map((d,i)=>Object.assign(d.track,{artworkUrl:'data:image/png;base64,'+covers[i%5],
    title:i===1?'Hai bản giống tên':'Bản mẫu đã tải '+i,artist:i===1?'Đặng Ngọc':'Tháng Tư'}));
  const tracks=Array.from({length:n},(_,i)=>i%60===0?sample[(i/60)%3]:({
    id:'itunes-stress-'+i,title:i===497?'Câu cuối có dấu':i===498?'Một nhan đề tiếng Việt rất dài không thể nằm gọn trên một dòng ở điện thoại cỡ nhỏ':'Tập nhạc '+('0000'+i).slice(-4),
    artist:i%15===0?'Đặng Ngọc':'Tháng Tư', album:i%2===0?'Bờ cỏ':'Cánh hoa', artworkUrl:'',source:'itunes',
    durationSec:120+i%35,
  }));
  const cache=await caches.open('holysic-offline-audio-v1');
  const bytes=Uint8Array.from(atob(wav),c=>c.charCodeAt(0));
  for(let i=1;i<=2;i++)await cache.put('/__holysic_offline__/'+sample[i].id,
    new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
  put('downloads',saved);
  put('playlists',[{id:'stress',name:'Bản phối dài',tracks,trackIds:tracks.map(x=>x.id),createdAt:80,updatedAt:100}]);
  put('preferences',{onboarded:true,openPlayerOnPlay:false,launchAnimation:'off',language:'vi',resumeQueue:true,
    minimalHintSeen:true,themeMode:'dark',homeLayout:{doors:['playlist:stress'],moods:false,insight:false,motion:false}});
  localStorage.removeItem('@holysic/playback_session_v1');
}"""
OBSERVE="""() => {
  window.probe={before:0,firstFrame:null,longest:0,closestMass:null,delayClickToRaf:null,start:0};
  addEventListener('click',e=>{
    if(e.target.closest('[aria-label="Chọn bài"]')){
      const r=window.probe;r.start=performance.now();
      requestAnimationFrame(()=>{ r.delayClickToRaf=performance.now()-r.start;r.firstFrame=document.querySelectorAll('[role=checkbox]').length;});
    }
  },true);
  if(window.PerformanceObserver) new PerformanceObserver(l=>{
    for(const e of l.getEntries()) if(window.probe.start && e.startTime+e.duration>window.probe.start){
      window.probe.longest=Math.max(window.probe.longest,e.duration);
    }
  }).observe({type:'longtask',buffered:true});
}"""
AUD='@holysic/playback_session_v1'

async def run(a):
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    c=await b.new_context(viewport={'width':a.width,'height':710 if a.width==320 else 844},has_touch=True,
      service_workers='block',reduced_motion='reduce')
    p=await c.new_page();p.set_default_timeout(50000);p.set_default_navigation_timeout(45000)
    expect.set_options(timeout=15000)
    errors=[];remote=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    await c.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      window.starts=0;const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
        window.activeSong=this;this.addEventListener('playing',()=>{window.starts++;},{once:true});
      }return play.apply(this,arguments)};""")
    async def route(r):
      u=urlsplit(r.request.url)
      if u.hostname=='listen.invalid':
        if u.path=='/seed':return await r.fulfill(body='<title>local only</title>',content_type='text/html')
        f=(a.root.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if f.is_relative_to(a.root.resolve()) and f.is_file():
          return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.fulfill(status=404)
      remote.append(u.hostname);return await r.abort()
    await c.route('**/*',route)
    async def shot(name):
      if a.proof:
        a.proof.mkdir(parents=True,exist_ok=True)
        await p.screenshot(path=a.proof/f'{name}-{a.width}.png')
    async def mounted(id):return await p.get_by_test_id(id).count()
    await p.goto(HOST+'/seed');wav=pcm()
    covers=await asyncio.wait_for(p.evaluate(SEED,[6,wav]),45)
    await asyncio.wait_for(p.evaluate(SEED_LARGE,[covers,a.count,wav]),45)
    print('FIXTURE ready',a.width,a.count,flush=True)
    await p.goto(HOST,wait_until='commit')
    tab=p.get_by_role('tab',name='Thư viện',exact=True)
    await tab.wait_for();await tab.evaluate('el=>el.click()')
    tile=p.get_by_label(re.compile(r'^Bản phối dài,')).filter(visible=True).first
    await tile.click()
    scroll=p.get_by_test_id('collection-scroll')
    query=p.get_by_label('Lọc bài trong danh sách',exact=True)
    ready=p.get_by_text('Tập nhạc 0001',exact=True)
    await scroll.wait_for();await ready.wait_for()
    await p.wait_for_timeout(550)
    songs=await mounted('collection-song-row')
    nodes=await scroll.evaluate("n=>n.querySelectorAll('*').length")
    assert 8<=songs<=max(55,a.count//3) and nodes<3200,(songs,nodes)
    print('BROWSE',a.width,a.count,songs,nodes,flush=True)
    # Direct scrollbar move exercises the real scroll extent, not a fake dataset.
    if a.count>=500:
      await scroll.evaluate("n=>n.scrollTop=n.scrollHeight")
      await expect(scroll.get_by_text('Tập nhạc '+str(a.count-1).zfill(4),exact=True)).to_be_in_viewport()
      print('END reached 619 without traversing intermediate rows',flush=True)
      await shot('tail')
      song=scroll.get_by_text('Hai bản giống tên',exact=True).last
      for visit in range(2):
        await song.evaluate("n=>n.scrollIntoView({block:'center'})")
        await p.wait_for_timeout(270)
        previous=await scroll.evaluate('n=>n.scrollTop')
        assert previous>28000,previous
        # Editable playlists have separate remove affordances instead of a
        # visible ellipsis. Use the actual song long-press menu.
        await song.click(delay=550)
        await p.get_by_test_id('track-discover').filter(visible=True).click()
        await p.get_by_text('Xem nghệ sĩ',exact=True).filter(visible=True).click()
        await expect(p.get_by_role('heading',name='Đặng Ngọc',exact=True)).to_be_visible()
        await p.get_by_label('Quay lại',exact=True).filter(visible=True).last.tap()
        await expect(p.get_by_role('heading',name='Bản phối dài',exact=True)).to_be_visible()
        await p.wait_for_function("y=>Math.abs(document.querySelector('[data-testid=collection-scroll]').scrollTop-y)<140",arg=previous)
        print('BACK visit',visit+1,round(previous),round(await scroll.evaluate('n=>n.scrollTop')),flush=True)
      await scroll.evaluate("n=>n.scrollTop=0")
      await expect(query).to_be_visible()
    await p.evaluate(OBSERVE)
    await p.get_by_label('Chọn bài',exact=True).click()
    await p.wait_for_function("()=>document.querySelectorAll('[role=checkbox]').length>3&&window.probe.firstFrame!==null")
    await p.wait_for_timeout(250)
    selects=await mounted('collection-selection-row')
    assert 4<=selects<=max(55,a.count//3),selects
    print('SELECT',a.width,a.count,selects,await p.evaluate('window.probe'),flush=True)
    first=p.get_by_test_id('collection-selection-row').get_by_role('checkbox').first
    if a.width==320:
      await scroll.evaluate(SCALE)
      box=await first.bounding_box()
      assert box and box['height']>=44 and box['x']>=0 and box['width']<=a.width,box
      assert await scroll.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
      await shot('select-large')
    if a.count>=500:
      await query.fill('cau cuoi co dau')
      last_song=scroll.get_by_role('checkbox',name='Câu cuối có dấu · Tháng Tư',exact=True)
      await expect(last_song).to_be_visible()
      await last_song.focus();await p.keyboard.press('Space')
      await expect(last_song).to_be_checked()
      await query.fill('nhan de tieng viet')
      await expect(scroll.get_by_role('checkbox',name=re.compile('Một nhan đề tiếng Việt'))).to_be_visible()
      await expect(p.get_by_label('1 đã chọn · 1 ngoài bộ lọc',exact=True)).to_be_visible()
      await p.get_by_label('Sắp xếp: Mặc định',exact=True).tap()
      await p.get_by_role('radio',name='Tên A–Z',exact=True).tap()
      await expect(p.get_by_label('Sắp xếp: Tên A–Z',exact=True)).to_be_visible()
      await expect(p.get_by_label('1 đã chọn · 1 ngoài bộ lọc',exact=True)).to_be_visible()
      await query.fill('cau cuoi co dau')
      await expect(last_song).to_be_checked()
      await query.fill('')
      await expect(p.get_by_text('1 đã chọn',exact=True).filter(visible=True).first).to_be_visible()
    await p.get_by_label('Xong',exact=True).click()
    # Playing matching copies must use the complete exact pocket of tracks,
    # not the smaller array of mounted rows. Start A, then insert duplicate B.
    await query.fill('ban mau da tai 0')
    await p.get_by_test_id('play-collection').tap()
    await p.wait_for_function("()=>window.activeSong?.currentTime>.3")
    await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue?.length>0",arg=AUD)
    initial=await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)",AUD)
    assert initial==['itunes-r20-0']*((a.count-1)//180+1),initial
    await tile.click();await expect(scroll).to_be_visible()
    await p.get_by_label('Chọn bài',exact=True).click()
    await query.fill('hai ban giong ten')
    rows=scroll.get_by_role('checkbox',name='Hai bản giống tên · Đặng Ngọc',exact=True)
    if a.count>61:
      await expect(rows.nth(0)).to_be_visible()
      # A repeated on-disk ID remains a distinct playlist occurrence.
      if a.count>240:
        await expect(rows.nth(1)).to_be_visible()
        await rows.nth(1).tap()
        await expect(rows.nth(0)).not_to_be_checked()
        await expect(rows.nth(1)).to_be_checked()
      else:await rows.nth(0).tap()
      if a.count>=500:
        await query.fill('cau cuoi co dau')
        await expect(p.get_by_label('1 đã chọn · 1 ngoài bộ lọc',exact=True)).to_be_visible()
      await p.get_by_test_id('collection-actions').get_by_label('Phát kế',exact=True).tap()
      await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.queue?.[1]?.id==='itunes-r20-1'",arg=AUD)
      current=await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)",AUD)
      assert current==initial[:1]+['itunes-r20-1']+initial[1:],current
    assert await p.evaluate('starts')==1 and not errors and not remote,(errors,remote)
    print('SELECTION and NEXT on exact eligible occurrence without interrupting audio passed',flush=True)
    if a.count==620:
      await p.get_by_label('Xong',exact=True).click()
      await query.fill('')
      if not await p.get_by_label('Sắp xếp: Mặc định',exact=True).count():
        await p.get_by_label(re.compile(r'^Sắp xếp:')).tap()
        await p.get_by_role('radio',name='Mặc định',exact=True).tap()
      await scroll.evaluate("n=>n.scrollTop=n.scrollHeight")
      await expect(scroll.get_by_text('Tập nhạc 0619',exact=True)).to_be_in_viewport()
      # Item 600 is 19 rows before the end. Scroll back as a listener would,
      # after the newly measured tail has settled, before resolving the row.
      await p.wait_for_timeout(320)
      before=await scroll.evaluate('n=>n.scrollTop')
      box=await scroll.bounding_box()
      assert box
      await p.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
      await p.mouse.wheel(0,-816)
      await p.wait_for_function("y=>document.querySelector('[data-testid=collection-scroll]').scrollTop<y-500",arg=before)
      after=await scroll.evaluate('n=>({top:n.scrollTop,height:n.scrollHeight,view:n.clientHeight})')
      print('TAIL revisit',round(before),after,flush=True)
      near_before=scroll.get_by_text('Tập nhạc 0599',exact=True)
      near_after=scroll.get_by_text('Tập nhạc 0601',exact=True)
      last_row=scroll.get_by_text('Tập nhạc 0619',exact=True)
      await expect(near_before).to_be_in_viewport()
      await expect(near_after).to_be_in_viewport()
      await p.mouse.wheel(0,816)
      await expect(last_row).to_be_in_viewport()
      await p.mouse.wheel(0,-816)
      await expect(near_before).to_be_in_viewport()
      await expect(near_after).to_be_in_viewport()
      tail=scroll.get_by_text('Hai bản giống tên',exact=True).last
      await expect(tail).to_be_in_viewport()
      start_count=await p.evaluate('starts')
      await tail.tap()
      await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))?.index===10",arg=AUD)
      now=await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",AUD)
      assert now['queue'][10]['id']=='itunes-r20-1' and len(now['queue'])==11,now['index']
      await p.wait_for_function("count=>window.starts===count+1&&window.activeSong?.currentTime>.25",arg=start_count)
      print('TAIL played occurrence at position 10/11 after both real wheel directions',flush=True)
    print('PASS',a.width,a.count, 'long-list end + 2x keyboard + exact duplicate Next' if a.count>=500 else 'ordinary short browse and real playback', 'uninterrupted active song',flush=True)
    await c.close();await b.close()
if __name__=='__main__':
  p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('--chromium')
  p.add_argument('--width',type=int,default=320);p.add_argument('--count',type=int,default=620)
  p.add_argument('--proof',type=Path);asyncio.run(run(p.parse_args()))
