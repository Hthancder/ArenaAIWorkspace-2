"""R42/R43 opt-in lyrics tail, independent cover close and actual app audio.
python scripts/tests/vocal_curtain43_smoke.py EXPO_WEB OUT --chromium BIN [--baseline R42_EXPORT].
Every request is local test data. Clock seeks only position the real playing media.
"""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from full_cover38_smoke import enter_cover
from liquid_smoke import open_player

DUET='[00:01]Giữa hai mùa\n[00:08]{agent:v1}<00:08>Bóng mây <00:13>trên đồi<00:17.00>\n[00:12.75]{agent:v2}{bg}<00:12.75>Mặt nước còn dịu<00:19.25>\n[00:23]♪'
GUESS='[00:01]Giữa hai mùa\n[00:08]<00:08>Câu chưa có mốc <00:13>kết thúc'
async def exercise(browser, root, out, case, width):
    base=case=='before'
    uncertain=case=='unknown'
    reduced=case=='reduce'
    picker=case=='after'
    variant='reduce' if reduced else 'day'
    p,errors=await open_player(browser,root.resolve(),out,width,variant,
        sidecar=GUESS if uncertain else DUET,has_touch=True,preferences={
           'playerStyle':'FLAGSHIP','fullCoverEffect':'both',
           'playerLooks':{'global':{'ending':True,'coverEnd':'iris',
             'vocalTail':'off' if picker else 'reprise' if base else 'curtain'}},
        })
    p.set_default_timeout(14000)
    tid=p.get_by_test_id
    button=lambda x:p.get_by_label(x,exact=True).last
    lyricPage=tid('lyrics-page')
    lyricCoda=tid('lyrics-curtain')
    fullCoda=tid('full-lyric-curtain')
    fullStage=tid('full-cover-stage')
    label=tid('lyrics-outro-label')
    top=tid('iris-top')
    drape=tid('lyrics-curtain-drape-top')
    async def shot(key):
        assert not errors,errors
        await p.screenshot(path=out/f'{case}-{width}-{key}.png',timeout=13000)
    async def at(t,wait=330):
        await p.evaluate('t=>music.currentTime=t',t)
        await p.wait_for_timeout(wait)
    def still_playing(check='music.currentTime>0'):
        return p.wait_for_function('!music.paused&&music===originalMusic&&starts===startCount&&'+check)
    async def visual_open(locator):
        return await locator.evaluate("""e=>{
          let a=e.getBoundingClientRect(),b=e.parentElement.getBoundingClientRect();
          return a.bottom-b.top;
        }""")
    async def no_stage():
        for loc in (lyricCoda,fullCoda):await expect(loc).to_have_count(0)
    async def chosen():
        await button('Giao diện tối giản').click(delay=680)
        await button('Tùy chỉnh và mẫu').click()
        await tid('ending-open').click()
        await tid('ending-vocalTail').click()
        await tid('ending-vocalTail-curtain').click()
        await expect(tid('ending-vocalTail-curtain')).to_have_attribute('aria-checked','true')
        assert await p.evaluate("Object.values(JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks).every(k=>k.vocalTail!=='curtain')")
        await shot('choose')
        await tid('ending-coverEnd').click()
        await expect(tid('ending-coverEnd-inherit')).to_have_attribute('aria-checked','true')
        await shot('final-choice')
        await p.get_by_text('Áp dụng · ',exact=False).last.click()
        await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
        look=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks")
        assert look['global']==dict(ending=True,coverEnd='iris',vocalTail='off'),look
        assert [v for k,v in look.items() if k.startswith('song:')]==[{'vocalTail':'curtain'}],look
        await button('Đóng').click()
    try:
        if picker:await chosen()
        await button('Lời nhạc').click()
        await lyricPage.wait_for()
        await p.evaluate('music.playbackRate=.25')
        await at(17.7)
        await no_stage() # the backing singer is still finishing
        if not reduced and not uncertain and not base:
            await expect(lyricPage).to_be_visible()
            await shot('singing')
        if picker:
            # A real moving drape, then the body settles. Do not infer
            # motion from a rendered JSX node or from its final screenshot.
            probe = await p.evaluate("""async ()=>{
              music.playbackRate=1;music.currentTime=19.72;
              const samples=[];const start=performance.now();
              while(performance.now()-start<1700){
                await new Promise(requestAnimationFrame);
                const t=document.querySelector('[data-testid=lyrics-curtain-drape-top]');
                if(t&&+getComputedStyle(t.parentElement).opacity>.12){
                  const x=t.getBoundingClientRect(),y=t.parentElement.getBoundingClientRect();
                  samples.push(Math.round(x.bottom-y.top));
                }
              }
              return {positions:[...new Set(samples)],same:music===originalMusic&&!music.paused};
            }""")
            assert probe['same'] and len(probe['positions'])>=3,probe
            print('PASS actual lyric drape moves',probe,flush=True)
            await expect(lyricCoda).to_be_visible()
            await drape.wait_for()
            await p.evaluate('music.playbackRate=.25')
        await at(22)
        if base:
            await expect(tid('lyrics-reprise')).to_be_visible()
            await no_stage()
            await shot('reprise')
        elif reduced or uncertain:
            await no_stage()
            await expect(lyricPage).to_be_visible()
            await shot('no-coda')
        else:
            await expect(lyricCoda).to_be_visible()
            await expect(label).to_have_text('Đoạn nhạc kết')
            await still_playing("music.currentTime>22")
            previous=await p.evaluate('music.currentTime')
            await shot('instrumental')
            await lyricCoda.tap()
            await expect(lyricCoda).to_have_count(0)
            await expect(lyricPage).to_be_visible()
            await still_playing(f"music.currentTime>={previous}&&music.currentTime<{previous}+4")
            await at(8)
            await no_stage()
            await at(22)
            await expect(lyricCoda).to_be_visible()
            # Pausing freezes music only; the coda restores/rewinds cleanly.
            await button('Tạm dừng').click()
            await p.wait_for_function('music.paused')
            await expect(lyricCoda).to_be_visible()
            await button('Tiến độ bài hát').press('Home')
            await p.wait_for_function('music.paused && music.currentTime<1')
            await no_stage()
            await button('Phát').click()
            await p.wait_for_function('!music.paused')
            await at(22)
            await expect(lyricCoda).to_be_visible()
            await p.evaluate('window.startCount=starts')
        # The final audio effect has a different geometry and clock from the
        # lyric transition. Even a song whose lyric ends were not measured
        # may close at its real audio endpoint.
        if not reduced:
            await top.wait_for()
            normal=await visual_open(top)
            await p.evaluate('music.currentTime=music.duration-.58')
            await p.wait_for_timeout(300)
            final=await visual_open(top)
            assert final>normal+20,(case,normal,final)
            await shot('lyric-final')
            await still_playing('music.duration-music.currentTime<1.15')
            await at(8)
            if await top.count():assert abs(await visual_open(top)-normal)<3
            else:assert base
        else:
            await p.evaluate('music.currentTime=music.duration-.61')
            await p.wait_for_timeout(300)
            assert not await top.count()
            await at(8)
        await button('Lời nhạc').click()
        await enter_cover(p)
        await fullStage.wait_for()
        await at(8)
        await no_stage()
        art=tid('full-cover-art')
        box=await art.bounding_box()
        assert box and box['width']>=100
        if not reduced: fullOpen=await visual_open(art.get_by_test_id('iris-top'))
        await at(22)
        if base or uncertain or reduced:
            await no_stage()
        else:
            await expect(fullCoda).to_be_visible()
            assert await art.bounding_box()==box
            # Clicking the coda only reveals subtitles, never toggles playback.
            await fullCoda.tap()
            await expect(fullCoda).to_have_count(0)
            await still_playing()
            await at(8)
            await at(22)
            await expect(fullCoda).to_be_visible()
            await shot('full-coda')
            if width==320:
                await p.set_viewport_size({'width':568,'height':320})
                await p.wait_for_timeout(470)
                await expect(fullCoda).to_be_visible()
                assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth')
                await shot('wide-coda')
        if not reduced:
            await p.evaluate('music.currentTime=music.duration-.55')
            await p.wait_for_timeout(280)
            assert await visual_open(art.get_by_test_id('iris-top'))>fullOpen+10
            await shot('full-final')
            await still_playing()
        else:
            assert not await art.get_by_test_id('iris-top').count()
        assert not errors,errors
        print('PASS',case,width,'same media, separate lyric and actual audio ending, player + fullscreen',flush=True)
    except:
        await p.screenshot(path=out/f'{case}-{width}-failure.png',timeout=15000)
        print('failure',case,width,errors,flush=True)
        raise
    finally:await p.close()

async def main(opts):
    opts.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=opts.chromium,args=[
            '--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for name in opts.cases:
            if name=='before' and opts.baseline:
                await exercise(b,opts.baseline,opts.out,'before',390)
            elif name!='before':
                await exercise(b,opts.root,opts.out,name,390 if name in ('after','unknown') else 320)
        await b.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path);parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',required=True);parser.add_argument('--baseline',type=Path)
    parser.add_argument('--cases',nargs='+',default=['before','after','small','unknown','reduce'])
    asyncio.run(main(parser.parse_args()))
