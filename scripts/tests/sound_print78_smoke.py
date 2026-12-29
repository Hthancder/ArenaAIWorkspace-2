"""Matched R77/R78 captures using local audio. No image or lyrics services."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_reviews71_smoke as f

base=f.BASE.replace('lines:2,fp','lines:24,fp')
base=base.replace("put('preferences',prefs);", "prefs.miniPlayerAction='lyrics';put('preferences',prefs);")
base=base[:base.index("lines:[{id:'line-open'")]+"""lines:Array.from({length:24},(_,i)=>({
 id:'verse-'+i,text:['Cơn gió qua thềm','Mang theo mùa nắng cũ','Có con thuyền giấy','Ngủ quên ở bên hồ','Em cười nghiêng phố','Đèn chiều cũng lên theo'][i%6],
 startSec:i*5,endSec:i*5+4.6,endEstimated:false})).filter((_,i)=>![4,5,10,17,18].includes(i))}));
}"""
async def run(b,a,w,mode):
    f.BASE=base
    if mode=='missing':f.BASE=base.replace('artworkUrl:covers[i%4]',"artworkUrl:''")
    if mode=='broken':f.BASE=base.replace('artworkUrl:covers[i%4]',"artworkUrl:'data:image/png;base64,AAAA'")
    if mode=='clock':f.BASE=base.replace("put('preferences',prefs);","prefs.playerLooks={['song:'+track.id]:{seekPreview:'clock'}};put('preferences',prefs);")
    c,p,e=await f.player(b,a,w,True)
    t=p.get_by_test_id
    p.set_default_timeout(18000)
    async def go(name):await f.label(p,name).click()
    async def capture(name):await f.shot(p,a,mode+'-'+name+str(w))
    try:
        await p.evaluate('song.playbackRate=.2;song.currentTime=36;Math.random=()=>.33')
        await p.wait_for_timeout(800)
        await f.keep_sound(p)
        await capture('art')
        if not a.before:
            await expect(t('player-sleeve').get_by_test_id('sound-print')).to_have_count(int(mode in ['missing','broken']))
            await expect(t('lyric-rail')).to_have_count(int(mode!='clock'))
            if w==390 and mode!='clock':
                await expect(t('player-current-lyric')).to_have_text('Mang theo mùa nắng cũ')
                await t('player-current-lyric').click()
                await t('passage-open-loop').wait_for()
                await p.keyboard.press('Escape')
                await p.wait_for_timeout(400)
        if mode in ['clock','broken']:
            await f.same_sound(p)
            assert not e,e
            return
        await p.evaluate("window.fixtureOnline=false;dispatchEvent(new Event('offline'))")
        await go('Thu nhỏ trình phát')
        await p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=True).first.wait_for(state='hidden')
        await capture('home')
        if not a.before:
            hit=await t('home-pick-mixit').evaluate(f.HIT)
            assert hit[-1],hit
            assert (await t('app-bottom-dock').bounding_box())['height']<=120
        for name,tab in [('search','Tìm kiếm'),('library','Thư viện')]:
            await t('app-bottom-dock').get_by_role('tab',name=tab,exact=True).click()
            await p.wait_for_timeout(400)
            await capture(name)
        await f.same_sound(p)
        if mode=='missing' and w==390:
            # Seek to a gap, then back into a line on the same audio element.
            await p.evaluate('song.currentTime=22')
            if not a.before:
                await expect(t('mini-lyrics')).to_be_visible()
                await expect(t('mini-player-open')).to_contain_text('Ngân Hà')
            await capture('gap')
            await p.evaluate('song.currentTime=36')
            await expect(t('mini-caption') if not a.before else t('mini-lyrics')).to_contain_text('Mang theo mùa nắng cũ')
            if not a.before:
                await t('mini-player-open').click()
                await t('player-current-lyric').wait_for()
                await p.evaluate('song.currentTime=22')
                await expect(t('player-current-lyric')).to_have_text('Tìm đoạn')
                await capture('pause')
                assert await p.evaluate('song===audioAtStart&&!song.paused&&starts===playCalls')
        assert not e,e
        print(w,mode,'PASS')
    except Exception:
        print(e,(await p.locator('body').inner_text())[-450:])
        await capture('error')
        raise
    finally:await c.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',default='/tmp/chromium')
    ap.add_argument('--before',action='store_true')
    a=ap.parse_args()
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        for mode in ['missing','original','broken','clock']:
            for w in ([390,320] if mode=='missing' else [390]):await run(b,a,w,mode)
        await b.close()
if __name__=='__main__':asyncio.run(main())
