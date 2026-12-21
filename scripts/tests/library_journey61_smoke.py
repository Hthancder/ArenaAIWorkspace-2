"""R61: real Library/Pins and abbreviated keyboard viewport, no live requests."""
import argparse, asyncio, base64, io, mimetypes, re, wave
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import HOST, SEED, SCALE
from search_collections56_smoke import CASE

def pcm():
    out=io.BytesIO()
    with wave.open(out,'wb') as wav:
        wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(8000)
        wav.writeframes(b'\0\0'*8000*120)
    return base64.b64encode(out.getvalue()).decode()

SETUP = """([covers,w])=>{
  const get=k=>JSON.parse(localStorage.getItem('@holysic/'+k+'_v1'));
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const downloads=get('downloads');
  const rows=Object.values(downloads).map(r=>({...r.track,durationSec:120}));
  for(const m of Object.values(downloads))m.track.durationSec=120;
  put('downloads',downloads);
  put('liked_tracks',rows.filter(r=>r.id==='itunes-r20-2'||r.id==='itunes-r20-0').reverse());
  put('playlists', [
    {id:'p1', name:'Những ngày êm', tracks:[rows[1],rows[0],rows[1]],
        trackIds:[rows[1].id,rows[0].id,rows[1].id],createdAt:1,updatedAt:1},
    {id:'p2', name:'Phố mùa mưa',tracks:[rows[3],rows[4]],
        trackIds:[rows[3].id,rows[4].id],createdAt:2,updatedAt:2}
  ]);
  put('preferences',{...get('preferences'),onboarded:true,language:'vi',
    themeMode:w===320?'dark':'light',motionFx:'off',homeLayout:{doors:['downloads','history','playlists','liked']},
    musicVideo:false});
}"""
async def run(b,a,width):
    ctx=await b.new_context(viewport={'width':width,'height':740},service_workers='block',
                          has_touch=True,reduced_motion='reduce')
    p=await ctx.new_page()
    p.set_default_timeout(45000)
    err=[]; outside=[]
    p.on('pageerror',lambda e:err.append(str(e)))
    await ctx.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      window.started=0;const f=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
        window.activeAudio=this;this.addEventListener('playing',()=>window.started++,{once:true});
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
    print('START',width,a.web,flush=True)
    await p.goto(HOST+'/seed',wait_until='commit')
    wav=pcm()
    covers=await asyncio.wait_for(p.evaluate(SEED,[10,wav]),50)
    await asyncio.wait_for(p.evaluate(CASE,[covers,width,wav]),50)
    await asyncio.wait_for(p.evaluate(SETUP,[covers,width]),30)
    print('SEEDED',width,flush=True)
    await p.goto(HOST,wait_until='commit')
    lib=p.get_by_role('tab',name='Thư viện',exact=True)
    home=p.get_by_role('tab',name='Trang chủ',exact=True)
    async def open_journal():
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        settings_query=p.get_by_placeholder('Tìm cài đặt',exact=True)
        if not await settings_query.is_visible():
            top=p.get_by_role('button',name='Tất cả',exact=True).filter(visible=True)
            if await top.count():await top.tap()
        await settings_query.fill('nhat ky')
        await p.get_by_test_id('settings-journal').tap()
        await expect(p.get_by_test_id('journal-day')).to_be_visible()
        await p.get_by_test_id('journal-back').tap()
        await expect(p.get_by_test_id('library-day-replay')).to_be_visible()
        await p.get_by_role('button',name='Tất cả',exact=True).filter(visible=True).tap()
    if width==390 and not a.before:await open_journal()
    try:await lib.tap()
    except Exception:
        print('ROOT',p.url,await p.locator('body').inner_text(),err,outside,flush=True);raise
    main=p.get_by_test_id('scene-library')
    field=p.get_by_label('Tìm trong thư viện',exact=True)
    await field.wait_for()
    print('OPEN LIBRARY',width,flush=True)
    await p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
    await p.wait_for_timeout(1500)
    thumb=main.get_by_text('Những ngày êm',exact=True)
    await thumb.wait_for()
    print('READY',width,flush=True)
    suffix=str(width)
    async def shot(n):
        if a.proof:
            a.proof.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=a.proof/f'{n}-{suffix}.png')
    await shot('shelf')
    dl=main.get_by_role('button',name='Đã tải',exact=True)
    shelf_box=await dl.bounding_box()
    if not a.before:
        assert shelf_box and shelf_box['x']+shelf_box['width']<=width+1,shelf_box
    await main.get_by_text('Vọng mưa',exact=True).first.tap()
    await p.wait_for_function('window.activeAudio?.currentTime>.2')
    await p.get_by_test_id('mini-player').wait_for()
    await p.evaluate('window.originalAudio=window.activeAudio; window.originalSource=activeAudio.currentSrc; window.originalPosition=activeAudio.currentTime')
    await field.focus()
    await p.set_viewport_size({'width':width,'height':360})
    await field.press_sequentially('cánh đồng',delay=50)
    album=main.get_by_test_id('library-album-match-0')
    await album.wait_for()
    await shot('keyboard')
    print('VIEWPORT',width,'input',await field.bounding_box(),'album',await album.bounding_box(),
          'mini',await p.get_by_test_id('mini-player').is_visible(),'value',await field.input_value(),'focused',
          await field.evaluate("n=>document.activeElement===n"),flush=True)
    if a.before:
        await p.set_viewport_size({'width':width,'height':740})
        await field.fill('')
        await field.blur()
        await home.tap()
        await p.get_by_test_id('scene-home').get_by_role('button',name=re.compile(r'^Tải xuống(?:,|$)')).first.tap()
        print('R60 home downloads generic collection; manager hidden:',
              await p.get_by_test_id('collection-scroll').is_visible(),not await p.get_by_test_id('download-list').is_visible(),flush=True)
        await shot('download-door')
        await ctx.close()
        return
    dock=p.get_by_test_id('app-bottom-dock')
    await expect(p.get_by_test_id('mini-player')).to_be_hidden()
    third=main.get_by_test_id('library-album-match-2')
    third_rect=await third.bounding_box()
    dock_rect=await dock.bounding_box()
    assert third_rect and dock_rect and third_rect['y']+third_rect['height']<=dock_rect['y']+3,(third_rect,dock_rect)
    await album.tap()
    detail=p.get_by_test_id('collection-scroll')
    await expect(detail).to_contain_text('Qua thềm cỏ')
    await expect(detail).not_to_contain_text('Vọng mưa')
    back=p.get_by_role('button',name='Quay lại',exact=True).filter(visible=True).last
    await back.tap()
    await expect(album).to_be_focused()
    await expect(field).to_have_value('cánh đồng')
    # Changes of size and pane must not restart the selected song.
    await p.set_viewport_size({'width':568,'height':320})
    await expect(field).to_have_value('cánh đồng')
    await expect(p.get_by_test_id('mini-player')).to_be_visible()
    await shot('landscape')
    # The permanent landscape dock stays available. Scroll before using a
    # lower target instead of claiming the translucent dock doesn't overlap.
    await p.mouse.move(186,134)
    await p.mouse.wheel(0,162)
    await p.wait_for_function("""() => {
      const row=document.querySelector('[data-testid="library-album-match-2"]');
      if(!row)return false;
      const r=row.getBoundingClientRect(), at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return !!at&&row.contains(at);
    }""")
    await shot('landscape-lower')
    await third.tap()
    await expect(detail).to_contain_text('Mùa xa')
    await expect(detail).not_to_contain_text('Qua thềm cỏ')
    await back.tap()
    await expect(third).to_be_focused()
    await p.set_viewport_size({'width':width,'height':740})
    await expect(field).to_have_value('cánh đồng')
    await main.get_by_test_id('library-chrome').evaluate(SCALE)
    more=main.get_by_role('button',name='Thêm playlist',exact=True)
    await more.focus()
    await p.keyboard.press('Enter')
    picker=p.get_by_test_id('library-actions-sheet')
    await expect(picker).to_be_visible()
    await picker.evaluate(SCALE)
    for btn in await picker.get_by_role('button').all():
        box=await btn.bounding_box()
        assert box and 0<=box['x'] and box['x']+box['width']<=width+1 and box['height']>=44,box
    await shot('actions-2x')
    await p.keyboard.press('Escape')
    await expect(picker).to_have_count(0)
    await expect(more).to_be_focused()
    await expect(field).to_have_value('cánh đồng')
    await more.press('Enter')
    await picker.get_by_role('button',name='Nhập playlist',exact=True).tap()
    await expect(p.get_by_text('Dán liên kết',exact=True)).to_be_visible()
    await p.get_by_label('Đóng',exact=True).filter(visible=True).last.tap()
    await expect(p.get_by_text('Dán liên kết',exact=True)).to_be_hidden()
    await expect(field).to_have_value('cánh đồng')
    await expect(more).to_be_focused()
    await p.keyboard.press('Enter')
    await picker.get_by_role('button',name='Tạo playlist mới',exact=True).tap()
    creator=p.get_by_label('Tên danh sách phát',exact=True)
    await expect(creator).to_be_focused()
    await p.keyboard.press('Escape')
    await expect(creator).to_have_count(0)
    await expect(more).to_be_focused()
    await p.keyboard.press('Enter')
    await picker.get_by_role('button',name='Tạo playlist mới',exact=True).tap()
    await expect(creator).to_be_focused()
    await creator.fill('Từ thư viện')
    await p.get_by_role('button',name='Tạo ngay',exact=True).tap()
    await expect(creator).to_have_count(0)
    await expect(field).to_have_value('cánh đồng')
    assert 1==await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).filter(p=>p.name==='Từ thư viện').length")
    await home.tap()
    await p.get_by_test_id('scene-home').get_by_role('button',name=re.compile(r'^Tải xuống(?:,|$)')).first.tap()
    await expect(p.get_by_test_id('download-list')).to_be_visible()
    await expect(p.get_by_test_id('collection-scroll')).to_have_count(0)
    download_field=p.get_by_label('Tìm trong Đã tải',exact=True)
    await expect(download_field).to_have_value('')
    await download_field.fill('Vọng mưa')
    await expect(p.get_by_test_id('download-list').get_by_text('Vọng mưa',exact=True)).to_be_visible()
    await shot('download-door')
    await home.tap()
    await p.get_by_test_id('scene-home').get_by_role('button',name=re.compile(r'^Đã thích(?:,|$)')).first.tap()
    await expect(p.get_by_test_id('liked-listening')).to_be_visible()
    await expect(field).to_have_value('')
    if width==390:await open_journal()
    assert await p.evaluate('window.started===1&&activeAudio===originalAudio&&activeAudio.currentSrc===originalSource&&activeAudio.currentTime>originalPosition')
    assert not outside and not err,(outside,err)
    print('PASS',width,'with actual audio: 3 reachable release rows in 360px keyboard frame, touch+back focus, rotation, 2× action menu, one draft creation and consistent themed Downloads/Liked from Home',flush=True)
    await ctx.close()
async def main(a):
    a.web=a.web.resolve()
    print('BROWSER launch',a.chromium,flush=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--renderer-process-limit=2'])
        print('BROWSER ready',flush=True)
        for width in map(int,a.widths.split(',')):
            await run(b,a,width)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--proof',type=Path)
    ap.add_argument('--widths',default='320,390')
    ap.add_argument('--before',action='store_true')
    asyncio.run(main(ap.parse_args()))
