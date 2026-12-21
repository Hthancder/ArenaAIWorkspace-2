"""Actual local saved clip shortcuts in the Player, including stale/replacement guards."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f

KEY='@holysic/passages_v1:copy:hs2-player71-3-fixtureaudio'
book={'revision':1,'items':[{'start':4,'end':9},{'start':18,'end':26},{'start':31,'end':40}]}
base=f.BASE.replace("put('preferences',prefs);","""put('preferences',prefs);
  localStorage.setItem('@holysic/passages_v1:copy:hs2-player71-3-fixtureaudio',JSON.stringify({
    revision:1, items:[{start:4,end:9},{start:18,end:26},{start:31,end:40}]
  }));""")
baseline=f.BASE
async def loadout(b,a,w):
    f.BASE=base
    try:return await f.player(b,a,w,True)
    finally:f.BASE=baseline
def t(p,n):return p.get_by_test_id(n)
async def seek_before(p,sec):
    await p.evaluate('(t)=>{song.playbackRate=.2;song.currentTime=t}',sec)
    await p.wait_for_timeout(500)

async def go(b,a,w):
    c,p,e=await loadout(b,a,w)
    try:
        await seek_before(p,21)
        await f.keep_sound(p)
        await t(p,'passage-open').tap()
        await expect(t(p,'lyrics-find-input')).to_be_visible()
        if a.before:
            await expect(t(p,'passage-saved-quick')).to_have_count(0)
            await f.shot(p,a,f'book-{w}')
            assert not e,e
            print('BASE_NO_SHORTCUT',w,flush=True)
            return
        panel=t(p,'passage-saved-quick')
        await expect(panel).to_be_visible()
        await expect(t(p,'passage-saved-seek-0')).to_contain_text('0:18 – 0:26')
        await expect(t(p,'passage-saved-seek-1')).to_contain_text('0:31 – 0:40')
        await expect(panel).not_to_contain_text('0:04 – 0:09')
        await f.shot(p,a,f'book-{w}')
        all=t(p,'passage-saved-all')
        await expect(all).to_have_accessible_name('Xem cả 3 đoạn đã lưu')
        await all.press('Enter')
        await expect(t(p,'passage-saved-index')).to_be_visible()
        await expect(t(p,'passage-loop')).to_have_count(0)
        await expect(t(p,'passage-saved-4-9')).to_be_visible()
        await f.shot(p,a,f'book-all-{w}')
        await t(p,'passage-saved-4-9').tap()
        await expect(t(p,'passage-start')).to_contain_text('0:04')
        await f.same_sound(p)
        await t(p,'passage-back-to-search').tap()
        await expect(all).to_be_focused()
        await all.tap()
        await expect(t(p,'passage-saved-4-9')).to_be_visible()
        await p.evaluate("([key,v])=>localStorage.setItem(key,JSON.stringify(v))",[KEY,{'revision':2,'items':book['items'][1:]}])
        await t(p,'passage-play-4-9').tap()
        await expect(p.get_by_text('Đoạn đã đổi. Chọn lại nhé.',exact=True)).to_be_visible()
        await expect(t(p,'passage-saved-4-9')).to_have_count(0)
        await f.same_sound(p)
        await p.evaluate("([key,v])=>localStorage.setItem(key,JSON.stringify(v))",[KEY,book])
        await t(p,'passage-back-to-search').tap()
        await expect(t(p,'passage-saved-edit-0')).to_be_visible()
        print('BOOK_ALL_AND_STALE_PLAY_BLOCKED',w,flush=True)
        await t(p,'passage-saved-edit-0').tap()
        await expect(t(p,'passage-editor')).to_be_visible()
        await expect(t(p,'passage-start')).to_contain_text('0:18')
        await expect(t(p,'passage-end')).to_contain_text('0:26')
        await f.same_sound(p)
        await t(p,'passage-back-to-search').tap()
        await expect(panel).to_be_visible()
        # Exact revision can disappear from a different app view or tab.
        await p.evaluate("([key,v])=>localStorage.setItem(key,JSON.stringify(v))",[KEY,{'revision':2,'items':book['items'][::2]}])
        await t(p,'passage-saved-seek-0').tap()
        await expect(p.get_by_text('Đoạn đã đổi hoặc chưa đọc được. Chọn lại nhé.',exact=True)).to_be_visible()
        await expect(t(p,'passage-saved-seek-0')).not_to_contain_text('0:18')
        await f.same_sound(p)
        await p.evaluate("([key,v])=>localStorage.setItem(key,JSON.stringify(v))",[KEY,book])
        await p.keyboard.press('Escape')
        await expect(t(p,'lyrics-find-input')).to_have_count(0)
        if w==320:
            await f.label(p,'Tạm dừng').tap()
            await p.wait_for_function('song.paused')
        else:
            await f.same_sound(p)
        await t(p,'passage-open').tap()
        await expect(t(p,'passage-saved-seek-0')).to_contain_text('0:18 – 0:26')
        await t(p,'passage-saved-seek-0').tap()
        await expect(panel).to_have_count(0)
        await p.wait_for_function('song===audioAtStart&&Math.abs(song.currentTime-18)<.45')
        assert await p.evaluate('song.paused')==(w==320)
        assert await p.evaluate('writes.filter(([,n])=>Math.abs(n-18)<.3).length')==1
        assert not e,e
        print('BOOK_EXACT',w,'stale no seeking, explicit seek preserves paused/playing state',flush=True)
        # Follow the normal Next action to a different stored copy with the
        # same title. No cross-copy inheritance or fresh source query.
        await f.label(p,'Bài tiếp').tap()
        await p.wait_for_function('JSON.parse(localStorage.getItem("@holysic/playback_session_v1")).index===4')
        await t(p,'passage-open').tap()
        await expect(t(p,'lyrics-find-input')).to_be_visible()
        await p.wait_for_timeout(500)
        await expect(t(p,'passage-saved-quick')).to_have_count(0)
        print('BOOK_NO_WRONG_EDITION',w,flush=True)
    except Exception:
        await f.shot(p,a,f'book-error-{w}');raise
    finally:await c.close()

async def main():
    p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as v:
        b=await v.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for w in(320,390):await go(b,a,w)
        await b.close()
    print('BOOK79_PASS',flush=True)
if __name__=='__main__':asyncio.run(main())
