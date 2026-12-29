"""Actual MiniPlayer on an Expo web export, using local audio/lyrics and a seeded download queue.
python scripts/tests/mini_player45_smoke.py WEB OUT --chromium PATH
"""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
import liquid_smoke as fixture
from library_download_continuity_smoke import SEED,pcm,HOST
fixture.TITLE='Ngày mưa qua ô cửa sổ'
fixture.FILE='Ngân Hà - '+fixture.TITLE+'.mp3'
LYRICS='[00:00]Qua mưa nhìn thành phố\n[00:20]Đường dài một bóng mây\n[00:40]Mặt trời vẫn chờ'

async def snapshot(p,out,n):
    await p.screenshot(path=str(out/(n+'.png')))

async def lyric_route(b,a,mode):
    width=390 if mode=='wide' else 320
    style='card' if mode in ('wide','card') else 'capsule'
    reduce=mode=='quiet'
    p,errors=await fixture.open_player(b,a.root.resolve(),a.out,width,'reduce' if reduce else 'day',sidecar=LYRICS,
        preferences={'miniPlayerStyle':style,'miniPlayerAction':'lyrics','showMiniLyricsTicker':True},has_touch=True)
    p.set_default_timeout(13000)
    mini=p.get_by_test_id('mini-player')
    label=lambda x:p.get_by_label(x,exact=True).last
    label_inside=lambda x:mini.get_by_label(x,exact=True)
    opener=label_inside('Mở trình phát')
    title=mini.get_by_test_id('mini-title')
    lyrics=mini.get_by_test_id('mini-lyrics')
    close=label('Thu nhỏ trình phát')
    await close.tap()
    await expect(opener).to_be_visible()
    await expect(lyrics).to_be_visible()
    await p.wait_for_timeout(480) # existing Player stack scale settles
    measure=await mini.evaluate("""e=>{
      const buttons=[...e.querySelectorAll('button,[role=button]')].filter(t=>t.getAttribute('aria-label'));
      return {title:e.querySelector('[data-testid="mini-title"]').getBoundingClientRect().width,
        widths:buttons.map(t=>Math.round(t.getBoundingClientRect().width)),
        heights:buttons.map(t=>Math.round(t.getBoundingClientRect().height)),
        nested:buttons.filter(t=>t.parentElement.closest('button,[role=button]')).length,
        count:buttons.length};
    }""")
    # At narrow widths Lyrics gets the utility slot; Like remains in the existing song menu.
    assert measure['nested']==0 and measure['count']==(5 if width==320 else 6) and min(measure['widths']+measure['heights'])>=44,measure
    if width==320:assert measure['title']>105,measure
    await snapshot(p,a.out,f'R45-{mode}-{width}')
    if reduce:assert await mini.evaluate("e=>getComputedStyle(e).transform==='none'")
    if mode=='wide':
        await p.set_viewport_size({'width':568,'height':320})
        await expect(mini).to_be_in_viewport()
        await snapshot(p,a.out,'R45-wide-landscape')
    if mode=='quiet':
        await mini.evaluate("""el=>{
          for(const node of el.querySelectorAll('[dir=auto]')){
            if(node.childElementCount||!node.textContent.trim())continue;
            const s=getComputedStyle(node);if(s.fontFamily.toLowerCase().includes('icon'))continue;
            node.style.fontSize=2*parseFloat(s.fontSize)+'px';node.style.lineHeight='1.18';
          }
        }""")
        await snapshot(p,a.out,'R45-capsule-320-large-text')
        for button in (opener,lyrics,label_inside('Tạm dừng'),label_inside('Bài tiếp')):
            r=await button.bounding_box()
            assert r and 0<=r['x'] and r['x']+r['width']<=320 and r['y']+r['height']<=568,r
        assert await title.evaluate('e=>e.clientWidth>0 && e.clientHeight>=27')
    queue_button=mini.get_by_test_id('mini-queue')
    await queue_button.focus()
    await p.keyboard.press('Tab')
    assert await opener.evaluate('e=>document.activeElement===e')
    focus_order=[lyrics, label_inside('Tạm dừng'), label_inside('Bài tiếp')]
    # A landscape side dock may intentionally use the inline compact lane.
    direct_like=await label_inside('Thích').count()>0
    if direct_like:focus_order.insert(1,label_inside('Thích'))
    for n in focus_order:
        await p.keyboard.press('Tab')
        assert await n.evaluate('e=>document.activeElement===e')
    await opener.press('Enter')
    await close.wait_for()
    await expect(mini).to_have_attribute('aria-hidden','true')
    assert await mini.evaluate('e=>e.inert && !e.contains(document.activeElement)')
    await expect(p.get_by_test_id('lyrics-reader-dock')).to_have_count(0)
    await close.tap()
    await close.wait_for(state='hidden')
    await lyrics.tap()
    await expect(p.get_by_test_id('lyrics-reader-dock')).to_be_visible()
    await close.tap()
    await close.wait_for(state='hidden')
    assert await p.evaluate('music===originalMusic&&!music.paused&&starts===startCount')
    if not direct_like:
        action=p.get_by_test_id('track-shortcuts')
        await opener.press('Shift+F10')
        await expect(action).to_be_visible()
        await action.get_by_role('button',name='Thích',exact=True).tap()
        await expect(action).to_have_count(0)
        await opener.press('Shift+F10')
        await expect(action.get_by_role('button',name='Đã thích',exact=True)).to_be_visible()
        await p.get_by_label('Đóng',exact=True).last.tap()
    else:
        like=label_inside('Thích')
        await like.tap()
        await expect(label_inside('Bỏ thích')).to_be_visible()
    await expect(close).to_have_count(0)
    await label_inside('Tạm dừng').tap()
    await p.wait_for_function('music.paused')
    await label_inside('Phát').tap()
    await p.wait_for_function('!music.paused&&music===originalMusic')
    assert not errors,errors
    await p.close()
    print('PASS layout, keyboard, separate player/lyrics, real Play & Like',mode,measure,flush=True)

async def queue_route(b,a,restricted=False):
    p=await b.new_page(viewport={'width':320,'height':640},has_touch=True,service_workers='block',
        reduced_motion='reduce')
    p.set_default_timeout(15000)
    errs=[]
    p.on('pageerror',lambda e:errs.append(str(e)))
    await p.add_init_script("""const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){
      if(this.src.startsWith('blob:'))window.music=this;return play.apply(this,arguments)}""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
            f=(a.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='covers.invalid':return await r.fulfill(body=art[int(Path(u.path).stem)],content_type='image/png')
        return await r.abort()
    await p.route('**/*',route)
    await p.goto(HOST+'/seed')
    art=[base64.b64decode(s) for s in await p.evaluate(SEED,[5,pcm()])]
    await p.evaluate("""restricted=>{
      const k='@holysic/preferences_v1',prefs=JSON.parse(localStorage.getItem(k));
      localStorage.setItem(k,JSON.stringify({...prefs,playerStyle:'FLAGSHIP',miniPlayerStyle:'capsule',showMiniLyricsTicker:false,swipeToSkip:!restricted,autoPlaySimilar:false,minimalHintSeen:true}));
    }""",restricted)
    await p.goto(HOST+'/',wait_until='domcontentloaded')
    await p.get_by_text('Bỏ qua',exact=True).click()
    mini=p.get_by_test_id('mini-player')
    await mini.get_by_label('Phát',exact=True).tap()
    await p.wait_for_function('window.music&&!music.paused')
    await p.evaluate('window.first=music;window.before=music.currentTime')
    next_btn=mini.get_by_label('Bài tiếp',exact=True)
    await next_btn.click(delay=720)
    await p.wait_for_function('music.currentTime>before+4')
    assert await p.evaluate('music===first&&!music.paused')
    # Real browser touch events on the bar, even with movement disabled.
    client=await p.context.new_cdp_session(p)
    box=await mini.bounding_box()
    x,y=box['x']+120,box['y']+20
    async def touch(kind,coords):
        return await client.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':coords})
    await touch('touchStart',[{'x':x,'y':y}])
    for shift in (18,34,56,77,101):
        await touch('touchMove',[{'x':x-shift,'y':y}])
        await p.wait_for_timeout(24)
    await touch('touchEnd',[])
    if restricted:
        await p.wait_for_timeout(400)
        assert await p.evaluate('music===first&&!music.paused')
        await expect(mini.get_by_text('Đường về nhà',exact=True)).to_be_visible()
        await next_btn.tap()
    await expect(mini.get_by_text('Những ngày xưa',exact=True)).to_be_visible()
    await p.wait_for_function('music!==first&&!music.paused')
    await p.evaluate('window.second=music')
    await p.wait_for_timeout(440) # the existing swipe-to-click guard must elapse
    await next_btn.tap()
    await expect(mini.get_by_text('Đường về nhà',exact=True)).to_be_visible()
    await p.wait_for_function('music!==second&&!music.paused')
    await mini.get_by_label('Mở trình phát',exact=True).tap()
    await p.get_by_label('Hàng chờ',exact=True).last.tap()
    await p.get_by_role('heading',name='Hàng chờ phát',exact=True).wait_for()
    assert await p.evaluate('music!==first&&!music.paused') and not errs,errs
    await snapshot(p,a.out,'R45-gesture-off-to-queue' if restricted else 'R45-mini-to-queue')
    await p.close()
    print('PASS hold/Next and swipe preference (%s), continuing playback into Player → Queue'%('Off' if restricted else 'On'),flush=True)

async def main(a):
    a.root=a.root.resolve();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in a.case:
            if case in ('queue','gesture-off'):await queue_route(b,a,case=='gesture-off')
            else:await lyric_route(b,a,case)
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
    p.add_argument('--case',nargs='+',choices=['card','capsule','quiet','wide','queue','gesture-off'],default=['card','capsule','quiet','wide','queue','gesture-off'])
    asyncio.run(main(p.parse_args()))
