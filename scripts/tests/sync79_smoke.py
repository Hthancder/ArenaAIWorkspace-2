"""Raw LRC editor under a real local WAV. Every request stays in the fixture."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from library_download_continuity_smoke import SCALE

def make_lrc():
    def stamp(t):
        return f'[{int(t)//60:02d}:{t%60:05.2f}]'
    rows=['[ar:Bản thử]','[x-note:Giữ nguyên]','[offset:100]']
    for k in range(640):
        time=.17*k
        name='Câu hiệu chỉnh '+str(k).zfill(4)
        if k==550:rows.append('Một câu chưa có mốc');continue
        tag=stamp(time)
        if k in (10,20,300):tag+=stamp(time+9.5)
        if k==590:tag+=stamp(126.4)
        if k%9==0:name='{agent:a}<'+stamp(time)[1:-1]+'>'+name
        rows.append(tag+name)
    return '\n'.join(rows)

async def open_sync(b,a,w):
    import json
    old=f.BASE
    f.BASE=old.replace("put('preferences',prefs);","put('preferences',prefs);"
        +"localStorage.setItem('@holysic/lyrics_draft_v1/'+encodeURIComponent(track.id),"+json.dumps(make_lrc(),ensure_ascii=False)+");")
    try:c,p,e=await f.player(b,a,w,False)
    finally:f.BASE=old
    await f.label(p,'Lời nhạc').tap()
    await f.label(p,'Đổi hoặc sửa lời bài hát').tap()
    await p.get_by_text('Soạn lời',exact=True).last.tap()
    await p.get_by_role('tab').filter(has_text='Đồng bộ').tap()
    await expect(p.get_by_test_id('lyrics-timing-list')).to_be_visible()
    return c,p,e

async def run(b,a,w):
    c,p,e=await open_sync(b,a,w)
    try:
        raw='@holysic/lyrics_draft_v1/'+ 'itunes-nav61-3'
        original=await p.evaluate('k=>localStorage.getItem(k)',raw)
        r=p.get_by_role('slider',name='Thanh tua').last
        await expect(r).to_be_visible()
        await p.wait_for_timeout(620)
        geometry=await r.bounding_box()
        def tick_count(locator):return locator.evaluate("""e=>Array.from(e.querySelectorAll('svg path')).reduce((n,p)=>n+((p.getAttribute('d')||'').match(/M(?=[0-9])/g)||[]).length,0)""")
        path=await tick_count(r)
        print('EDITOR_MARKS',w,round(geometry['width'],1),path,flush=True)
        if a.before:assert path>=638,path
        else:assert path<=int(geometry['width']/2)+2,path
        await f.shot(p,a,'sync-'+str(w))
        await f.keep_sound(p)
        # The device cancels this gesture after a move. Cancellation is not permission
        # to commit a seek where the thumb was hovering.
        cdp=await c.new_cdp_session(p)
        x=geometry['x']+geometry['width']*.48;y=geometry['y']+geometry['height']/2
        await cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y,'id':1}]})
        await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+30,'y':y,'id':1}]})
        await p.wait_for_timeout(170)
        await cdp.send('Input.dispatchTouchEvent',{'type':'touchCancel','touchPoints':[]})
        await p.wait_for_timeout(550)
        writes=await p.evaluate('writes.map(([,to])=>to)')
        print('EDITOR_CANCEL_SEEKS',w,writes,flush=True)
        if a.before:assert any(v>40 for v in writes),writes
        else:
            assert not writes,writes
            await f.same_sound(p)
            at=await p.evaluate('song.currentTime')
            await r.press('ArrowRight')
            await p.wait_for_function('t=>Math.abs(song.currentTime-t)<.7',arg=at+10)
            assert await p.evaluate('song===audioAtStart&&!song.paused&&starts===playCalls')
            await p.get_by_test_id('lyrics-timing-review').tap()
            await expect(p.get_by_test_id('timing-checks')).to_be_visible()
            await f.shot(p,a,'checks-'+str(w))
            await expect(p.get_by_role('button',name='Đóng kiểm tra',exact=True)).to_be_focused()
            await p.keyboard.press('Escape')
            await expect(p.get_by_test_id('timing-checks')).to_have_count(0)
            await expect(p.get_by_test_id('lyrics-timing-review')).to_be_focused()
            await p.keyboard.press('Enter')
            await expect(p.get_by_test_id('timing-checks')).to_be_visible()
            before=await p.evaluate('writes.length')
            await p.get_by_test_id('timing-jump-missing').tap()
            await expect(p.get_by_test_id('lyrics-selected-line').get_by_text('Một câu chưa có mốc',exact=True)).to_be_visible()
            assert await p.evaluate('writes.length')==before
            assert await p.evaluate('k=>localStorage.getItem(k)',raw)==original
            print('EDITOR_JUMP_PRESERVES_DRAFT_AUDIO',w,flush=True)
        assert not e,e
    except Exception:
        await f.shot(p,a,'error-'+str(w));raise
    finally:await c.close()
async def main():
    g=argparse.ArgumentParser();g.add_argument('web',type=Path);g.add_argument('out',type=Path)
    g.add_argument('--chromium',required=True);g.add_argument('--before',action='store_true')
    q=g.parse_args();q.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=q.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for width in (320,390):await run(b,q,width)
        await b.close()
    print('SYNC79_PASS',flush=True)
if __name__=='__main__':asyncio.run(main())
