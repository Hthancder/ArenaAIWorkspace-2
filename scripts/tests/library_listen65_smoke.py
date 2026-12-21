"""R65. Offline Home → Library → playlist visits under a live, audible WAV.
python scripts/tests/library_listen65_smoke.py WEB OUT --chromium BIN [--before] [--orders]
"""
import argparse
import asyncio
import base64
import mimetypes
import re
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright, expect
from library_journey61_smoke import CASE, HOST, SCALE, SEED, SETUP
from lyric_transition60_smoke import wav

FIXTURE="""()=>{
  const get=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const rows=Object.values(get('downloads')).map(r=>r.track).slice(0,9);
  const now=Date.now();
  put('history',rows.map((track,i)=>({id:'e'+i,track,playedAt:now-(i+1)*60000,listenedSec:32})));
  put('liked_tracks',[rows[2],rows[0],rows[4],rows[6],rows[8]]);
  const names=['Những ngày êm','Phố mùa mưa','Miền gió','Bình minh','Trên chuyến đi','Chạy bộ','Hà Nội','Khi làm việc'];
  put('playlists',names.map((name,i)=>{
    const tracks=i===1?Array.from({length:81},(_,j)=>rows[(i+j)%9]):[...rows.slice(i),...rows.slice(0,i)];
    return {name,id:'p'+(i+1),tracks,trackIds:tracks.map(t=>t.id),createdAt:now-i,
      updatedAt:now-i,pinnedAt:i===0?now:undefined};
  }));
  const playlists=get('playlists');
  for(let i=8;i<96;i++) {
    const song=rows[i%9];
    playlists.push({id:'p'+i+'x',name:'Bản nhạc '+i,tracks:[song],trackIds:[song.id],createdAt:now-i,updatedAt:now-i});
  }
  put('playlists',playlists);
  put('preferences',{...get('preferences'),offlinePill:false,profileName:'Minh'});
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
}"""
AUDIO="""() => {
  const a=window.activeAudio;
  return {starts:window.starts,t:a.currentTime,same:a===saved.audio&&a.currentSrc===saved.src,
    advanced:a.currentTime>saved.t,paused:a.paused,
    queue:saved.queue===JSON.stringify(JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue)};
}"""
KEEP="""()=>{
  window.saved={audio:activeAudio,src:activeAudio.currentSrc,t:activeAudio.currentTime,
    queue:JSON.stringify(JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue)};
}"""
HIT="""el=>{
  const b=el.getBoundingClientRect(), x=b.left+b.width/2,y=b.top+b.height/2;
  return {x:Math.round(x),y:Math.round(y),w:Math.round(b.width),h:Math.round(b.height),
    hit:el.contains(document.elementFromPoint(x,y))};
}"""


from playlist_view_tools import choose_shelf_layout

async def run(b,a,width):
    height=568 if width==320 else 844
    ctx=await b.new_context(viewport={'width':width,'height':height},has_touch=True,
          service_workers='block',timezone_id='Asia/Ho_Chi_Minh',reduced_motion='reduce')
    p=await ctx.new_page()
    p.set_default_timeout(18000)
    err=[];outside=[]
    p.on('pageerror',lambda e:err.append(str(e)))
    await ctx.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      window.starts=0;const f=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
        window.activeAudio=this;this.addEventListener('playing',()=>window.starts++,{once:true});
      }return f.apply(this,arguments);}""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>Fixture</title>',content_type='text/html')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        outside.append(u.hostname)
        return await r.abort()
    await ctx.route('**/*',route)
    await p.goto(HOST+'/seed',wait_until='commit')
    audio=base64.b64encode(wav()).decode()
    covers=await p.evaluate(SEED,[10,audio])
    await p.evaluate(CASE,[covers,width,audio])
    await p.evaluate(SETUP,[covers,width])
    await p.evaluate(FIXTURE)
    await ctx.set_offline(True)
    await p.goto(HOST,wait_until='commit')
    lib=p.get_by_role('tab',name='Thư viện',exact=True)
    home=p.get_by_role('tab',name='Trang chủ',exact=True)
    main=p.get_by_test_id('scene-library')
    front=p.get_by_test_id('scene-home')
    shelf=p.get_by_test_id('library-playlist-list')
    detail=p.get_by_test_id('collection-scroll')
    by=lambda text:p.get_by_label(text,exact=True).filter(visible=True).last
    btn=lambda text:main.get_by_role('button',name=text,exact=True)
    title=lambda text:main.get_by_text(text,exact=True).first
    back=p.get_by_role('button',name='Quay lại',exact=True).filter(visible=True).last
    async def shot(n):
        await p.wait_for_timeout(380)
        await p.screenshot(path=a.out/f'{n}-{width}.png')
    async def check(label,el,size=0):
        stat=await el.evaluate(HIT)
        print(width,label,stat,flush=True)
        if not a.before:assert stat['hit'] and min(stat['w'],stat['h'])>=size,stat
        return stat
    async def tap(el):
        xy=await el.evaluate(HIT)
        assert xy['hit'],xy
        await p.touchscreen.tap(xy['x'],xy['y'])
    async def safe(starts):
        stat=await p.evaluate(AUDIO)
        print(width,'audio',stat,'external',outside,'errors',err,flush=True)
        assert stat['starts']==starts and not stat['paused'] and all(stat[k] for k in ('same','advanced','queue'))
        assert not outside and not err,(outside,err)

    await lib.tap()
    await p.wait_for_timeout(1350)
    await title('Vọng mưa').tap()
    await p.wait_for_function('window.activeAudio?.currentTime>.2')
    await p.get_by_test_id('mini-player').wait_for()
    await p.evaluate(KEEP)
    if a.orders:
        # Choose without playing. Keep the queue and the checked mode stable
        # when using Escape; check the actual bounds above the live dock.
        tracklist=main.get_by_test_id('library-track-list')
        async def focus(name,el):
            await p.wait_for_timeout(180)
            stat=await el.evaluate(HIT)
            active=await el.evaluate('el=>document.activeElement===el')
            print(width,name,stat,'focused',active,flush=True)
            if not a.before:assert active and stat['hit'],(stat,active)
        async def control(el):
            if a.before:await el.press('Enter')
            else:await tap(el)
        for pin,step in [('Đã thích','liked'),('Lịch sử','history')]:
            await p.set_viewport_size({'width':width,'height':height})
            await home.tap()
            await front.get_by_role('button',name=re.compile('^'+pin+'(?:,|$)')).first.tap()
            await tracklist.wait_for()
            await shot(step)
            await p.set_viewport_size({'width':568,'height':320})
            await shot(step+'-wide')
            await check(step+' title',tracklist.get_by_text('Vọng mưa',exact=True).first)
            await check(step+' action',tracklist.get_by_label('Tuỳ chọn Vọng mưa',exact=True).first,44)
            if step=='liked':
                opener=main.get_by_test_id('liked-options')
                panel=main.get_by_test_id('liked-panel')
                await check('play likes',main.get_by_test_id('liked-play'),44)
                await opener.press('Enter')
                await panel.wait_for()
                if a.before:
                    await p.keyboard.press('Tab')
                    await p.keyboard.press('Tab')
                await focus('active mode',main.get_by_test_id('liked-saved'))
                await shot('liked-choice')
                await p.keyboard.press('ArrowDown')
                await focus('next mode',main.get_by_test_id('liked-rotation'))
                await p.keyboard.down('Space')
                await p.keyboard.down('Space')
                await p.keyboard.up('Space')
                await p.wait_for_timeout(220)
                print(width,'panel after held Space',await panel.count(),flush=True)
                if a.before and await panel.count():
                    await main.get_by_test_id('liked-rotation').press('Enter')
                await expect(panel).to_have_count(0)
                await expect(opener).to_contain_text('Nghe nhiều')
                await focus('order return',opener)
                await shot('liked-applied')
                if not a.before:
                    await opener.press('Space')
                    await focus('reopen',main.get_by_test_id('liked-rotation'))
                    await p.keyboard.down('Space')
                    await p.keyboard.press('ArrowDown')
                    await p.keyboard.up('Space')
                    await expect(panel).to_be_visible()
                    await focus('cancel held Space',main.get_by_test_id('liked-revisit'))
                    await panel.evaluate(SCALE)
                    await p.wait_for_timeout(240)
                    await p.keyboard.press('End')
                    await focus('last mode 2x',main.get_by_test_id('liked-variety'))
                    await p.keyboard.press('Home')
                    await focus('first mode 2x',main.get_by_test_id('liked-saved'))
                    await p.keyboard.press('Escape')
                    await expect(opener).to_contain_text('Nghe nhiều')
                    await focus('cancel order',opener)
                    await tap(opener)
                    await panel.wait_for()
                    await tracklist.evaluate("e=>e.scrollTop=e.querySelector('[data-testid=liked-revisit]').getBoundingClientRect().top-e.getBoundingClientRect().top")
                    await p.wait_for_timeout(260)
                    await tap(main.get_by_test_id('liked-revisit'))
                    await expect(opener).to_contain_text('Lâu chưa nghe')
                    await check('return after touch',opener,44)
            else:
                if not a.before:
                    for caption in ('Tất cả','Danh sách phát','Bài hát đã thích','Đã tải','Nghệ sĩ','Thẻ','Lịch sử nghe'):
                        await check('shelf tab',btn(caption),44)
                await check('daily journal',main.get_by_test_id('library-day-replay'),44)
                await check('saved sessions',main.get_by_test_id('sessions-library'),44)
            await safe(1)
        await btn('Danh sách phát').press('Enter')
        sort=main.get_by_test_id('playlist-view-launcher')
        if await sort.count():
            await sort.press('Enter')
            await focus('playlist layout selected',btn('Bố cục: Danh sách'))
            await p.keyboard.press('End')
            await focus('last order',btn('Sắp xếp: Thứ tự của bạn'))
            await p.keyboard.press('Escape')
            await focus('cancel layout picker',sort)
            await sort.press('Enter')
            await btn('Sắp xếp: Theo tên (A–Z)').press('Enter')
            await focus('shelf return',sort)
        else:
            old=btn('Sắp xếp: Thứ tự của bạn')
            await old.press('Enter')
            await btn('Theo tên (A–Z)').press('Enter')
            await focus('shelf return',btn('Sắp xếp: Theo tên (A–Z)'))
        first=shelf.get_by_role('button',name=re.compile('^Những ngày êm,'))
        await control(first)
        await detail.wait_for()
        filters=p.get_by_test_id('listening-filters')
        await by('Sắp xếp: Mặc định').press('Enter')
        saved=filters.get_by_test_id('listen-liked')
        await saved.press('Space')
        print('liked filter',await saved.get_attribute('aria-checked'),flush=True)
        if a.before and await saved.get_attribute('aria-checked')!='true':await saved.press('Enter')
        await expect(saved).to_be_checked()
        await expect(filters.get_by_test_id('show-filtered')).to_contain_text('Xem 5 bài')
        await filters.get_by_role('radio',name='Tên A–Z').press('Space')
        await p.wait_for_timeout(350)
        if a.before and await filters.count():await filters.get_by_role('radio',name='Tên A–Z').press('Enter')
        await expect(filters).to_have_count(0)
        await shot('filtered-playlist')
        await focus('after playlist filters',by('Sắp xếp: Tên A–Z'))
        await check('first filtered song',detail.get_by_text('Con đường ven biển',exact=True).first)
        await back.press('Enter')
        await expect(detail).to_have_count(0)
        await safe(1)
        await btn('Đã tải').press('Enter')
        launch=main.get_by_test_id('download-view-launcher')
        await launch.wait_for()
        await shot('downloads')
        await check('download selector',launch,44)
        await launch.press('Enter')
        await by('Nhóm theo: Không nhóm').press('Enter')
        await focus('after grouping',launch)
        await launch.press('Enter')
        await by('Sắp xếp bài: Tên A–Z').press('Enter')
        await focus('after download sort',launch)
        await shot('sorted-downloads')
        row=main.get_by_test_id('download-list').get_by_role('button',name=re.compile('^Con đường ven biển ·')).first
        result=await check('download song',row,44)
        if not a.before:
            dock=await p.get_by_test_id('app-bottom-dock').evaluate('e=>e.getBoundingClientRect().top')
            assert result['y']+result['h']/2<=dock+1
        await launch.press('Enter')
        await p.get_by_test_id('download-view-options').wait_for()
        await p.keyboard.press('Escape')
        await focus('cancel download sort',launch)
        if not a.before:
            chrome=main.get_by_test_id('library-chrome')
            downloads=main.get_by_test_id('download-list')
            await chrome.evaluate(SCALE)
            await downloads.evaluate(SCALE)
            await shot('downloads-2x')
            await focus('downloads at 2x',launch)
            assert await launch.evaluate('e=>e.getBoundingClientRect().bottom')<=dock+1
            assert await downloads.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
            await p.keyboard.press('Tab')
            await p.keyboard.press('Tab')
            await focus('song at 2x',row)
            await shot('song-2x')
            await btn('Lịch sử nghe').press('Enter')
            await tracklist.evaluate(SCALE)
            await shot('history-2x')
            await check('history tab at 2x',btn('Lịch sử nghe'),44)
            await check('journal at 2x',main.get_by_test_id('library-day-replay'),44)
            await check('sessions at 2x',main.get_by_test_id('sessions-library'),44)
            assert await tracklist.evaluate('el=>el.scrollWidth<=el.clientWidth+1')
        await safe(1)
        await ctx.close()
        return
    for k in ['','-wide']:
        if k:await p.set_viewport_size({'width':568,'height':320})
        await home.tap()
        await home.tap()
        for label in ('Đã cập nhật HolySic','Ngoại tuyến · nhạc trên máy vẫn phát'):
            await p.get_by_text(label,exact=False).filter(visible=True).first.wait_for(state='hidden')
        await shot('home'+k)
        for name in ['Tải xuống','Lịch sử','Playlist','Đã thích']:
            el=front.get_by_role('button',name=re.compile('^'+name+'(?:,|$)')).first
            await check('pin'+k+' '+name,el,44)
        await check('album'+k,front.get_by_role('button',name=re.compile('^Album trên máy,')).first,44)
        await lib.tap()
        await btn('Tất cả').tap()
        await lib.tap()
        await shot('library'+k)
        if not k:
            rail=p.get_by_test_id('library-playlist-overview')
            mounted=await rail.get_by_test_id('playlist-jacket').count()
            print(width,'overview mounted',mounted,'of 12',flush=True)
            if not a.before:assert 2<=mounted<10
            await rail.focus()
            await p.keyboard.press('End')
            await expect(title('Bản nhạc 11')).to_be_in_viewport(ratio=.8)
            await p.keyboard.press('Home')
            await expect(title('Những ngày êm')).to_be_in_viewport(ratio=.8)
            await check('liked',title('Vọng mưa'))
            await check('options',main.get_by_label('Tuỳ chọn Vọng mưa',exact=True).first,44)
        for text in ['Những ngày êm','Phố mùa mưa']:
            await check('shelf'+k,title(text))
        await btn('Danh sách phát').tap()
        await shot('lists'+k)
        await check('list'+k,title('Những ngày êm'))
        if not a.before or not k:
            await tap(title('Những ngày êm'))
        else:
            await shelf.get_by_role('button',name=re.compile('^Những ngày êm,')).first.press('Enter')
        await detail.wait_for()
        await shot('detail'+k)
        await check('first song'+k,detail.get_by_text('Con đường ven biển',exact=True).first)
        remove=by('Gỡ khỏi playlist: Con đường ven biển')
        await check('remove'+k,remove,44)
        if k and width==320:
            await remove.focus()
            # Chromium considers controls behind the fixed Back bar visible.
            # Check both directions without clicking Like or Remove.
            for key in ('Tab','Shift+Tab'):
                blocked=0
                for i in range(20):
                    await p.keyboard.press(key)
                    await p.wait_for_timeout(50)
                    hit=await p.evaluate("""()=>{
                      const el=document.activeElement, r=el.getBoundingClientRect();
                      const top=document.getElementById('collection-back').parentElement.getBoundingClientRect().bottom;
                      const x=r.left+r.width/2,y=r.top+r.height/2;
                      return y>top && y<innerHeight && el.contains(document.elementFromPoint(x,y));
                    }""")
                    if not hit:blocked+=1
                print(width,key,'under header',blocked,'of 20',flush=True)
                if not a.before:assert blocked==0
        await back.tap()
        await expect(detail).to_have_count(0)
    # The measured grid changes row shape on rotation. Test both targets
    # using real Tab, not just a remembered scroll offset.
    async def rotate(w,h):
        await p.set_viewport_size({'width':w,'height':h})
        await p.wait_for_timeout(640)

    await rotate(width,height)
    await choose_shelf_layout(p,'Lưới')
    await p.wait_for_timeout(500)
    await shelf.evaluate("""e=>{
      const first=e.querySelector('[aria-label^="Những ngày êm,"]');
      const next=e.querySelector('[aria-label^="Miền gió,"]');
      e.scrollTop=24*(next.getBoundingClientRect().top-first.getBoundingClientRect().top);
    }""")
    item=shelf.get_by_role('button',name=re.compile('^Bản nhạc 50,'))
    await item.focus()
    await p.keyboard.press('Tab')
    focus=btn('Tuỳ chọn: Bản nhạc 50')
    if width==320:
        await p.keyboard.press('Shift+Tab')
        focus=item
    await expect(focus).to_be_focused()
    await shot('grid-focus')
    for w,h in [(568,320),(width,height)]:
        await rotate(w,h)
        if not a.before:await expect(focus).to_be_focused()
        label=await p.evaluate("document.activeElement.getAttribute('aria-label')")
        print(width,'grid',w,h,label,await shelf.evaluate('e=>e.scrollTop'),flush=True)
        if not a.before:await check('grid focus',focus,44)
        await shot('grid-'+str(w))
    await safe(1)
    if a.before:
        await ctx.close()
        return
    await p.keyboard.press('Enter')
    if width==320:
        await expect(detail).to_contain_text('Bản nhạc 50')
        await back.tap()
    else:
        await expect(p.get_by_role('dialog')).to_contain_text('Bản nhạc 50')
        await p.keyboard.press('Escape')
        await expect(focus).to_be_focused()
    await shelf.evaluate('el=>{el.scrollTop=0}')
    await choose_shelf_layout(p,'Danh sách')
    await rotate(568,320)
    field=p.get_by_test_id('library-search')
    await tap(field)
    await expect(field).to_be_focused()
    await field.press_sequentially('mua',delay=30)
    await expect(field).to_have_value('mua')
    await expect(p.get_by_test_id('library-playlist-matches')).to_be_visible()
    await field.fill('')
    await field.press('Escape')
    await expect(btn('Danh sách phát')).to_be_visible()
    await p.wait_for_timeout(250)
    await shelf.evaluate(SCALE)
    await p.wait_for_timeout(350)
    await shelf.focus()
    for i in range(12):
        await p.keyboard.press('Tab')
        await p.wait_for_timeout(85)
        hit=await p.evaluate("()=>("+HIT+")(document.activeElement)")
        assert hit['hit'],(i,hit,await p.evaluate('document.activeElement.outerHTML.slice(0,190)'))
    await shot('tab-2x')
    await p.keyboard.press('Shift+Tab')
    await p.set_viewport_size({'width':width,'height':height})
    await p.wait_for_timeout(550)
    assert await p.evaluate("()=>("+HIT+")(document.activeElement).hit")
    await safe(1)

    await btn('Tất cả').tap()
    await btn('Danh sách phát').tap()
    await title('Phố mùa mưa').tap()
    await detail.wait_for()
    await detail.evaluate("el=>{el.scrollTop=el.scrollHeight}")
    await p.wait_for_timeout(950)
    rows=detail.get_by_test_id('collection-song-row')
    last=rows.last.get_by_text('Con đường ven biển',exact=True)
    await last.wait_for()
    await tap(last)
    await p.wait_for_function("()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===80 && activeAudio!==saved.audio && activeAudio.currentTime>.2")
    await p.evaluate(KEEP)
    if not await detail.count():await title('Phố mùa mưa').tap()
    await detail.evaluate("el=>{el.scrollTop=0}")
    await by('Tuỳ chọn').tap()
    await p.get_by_text('Đến bài đang nghe',exact=True).tap()
    await p.wait_for_timeout(850)
    await check('jump to occurrence 81/81',last)
    await shot('locate')
    await detail.evaluate("el=>{el.scrollTop=0}")
    await by('Lọc bài trong danh sách').fill('an nhien')
    await by('Tuỳ chọn').tap()
    await expect(p.get_by_text('Sửa playlist…',exact=True).last).to_be_visible()
    await expect(p.get_by_text('Đến bài đang nghe',exact=True)).to_have_count(0)
    await p.keyboard.press('Escape')
    await safe(2)
    await ctx.close()


async def main(a):
    a.web=a.web.resolve()
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        try:
            for width in map(int,a.widths.split(',')):
                await run(b,a,width)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--orders',action='store_true')
    ap.add_argument('--widths',default='320,390')
    asyncio.run(main(ap.parse_args()))
