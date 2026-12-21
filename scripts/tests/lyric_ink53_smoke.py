"""Timed text animation and wake budget on the actual lyrics screen.

python scripts/tests/lyric_ink53_smoke.py WEB OUT --chromium BIN
"""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player

ACCENT='o\u031b\u0301'
EMOJI='👩🏽‍🎤'
SCORE=f"""[00:01.00]<00:01.00>{ACCENT} <00:02.00>{EMOJI} <00:03.30>qua đêm<00:04.30>
[00:23.00]Mùa còn đợi bạn ở cuối đường
[00:35.00]Lời sau vẫn ở đây"""

async def run(b,a,mode,quiet=False):
    tag='quiet' if quiet else mode
    p,errors=await open_player(b,a.web.resolve(),a.out,390,'reduce' if quiet else 'day',
        sidecar=SCORE,preferences={'onboarded':True,'lyricsEffect':mode,'playerStyle':'FLAGSHIP'},
        has_touch=True,offline_fixture=True)
    try:
        await p.evaluate("""()=>{
          window.__HS_PERF__={};window.inkWakes=0;
          const timed=window.setInterval.bind(window);
          window.setInterval=(fn,ms,...args)=>timed(ms===50?function(...rest){window.inkWakes++;return fn(...rest)}:fn,ms,...args);
        }""")
        await p.get_by_label('Lời nhạc',exact=True).last.tap()
        page=p.get_by_test_id('lyrics-page')
        await expect(page).to_be_visible()
        await p.evaluate('window.inkMusic=music;music.currentTime=1.78')
        target=page.get_by_role('button',name=re.compile(r'qua đêm')).first
        await expect(target).to_be_visible()
        if not quiet and not a.baseline:
            await p.wait_for_function("(__HS_PERF__['render:TextInkLine']||0)>1", timeout=8000)
        # Inspect the individual spans, not concatenated text: a raw concatenation
        # can hide broken surrogate halves that the screen paints separately.
        risk=await target.evaluate("""async root=>{
          let corrupt=0,frames=0;const end=performance.now()+1320;
          while(performance.now()<end){
            const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
            let n;while(n=walker.nextNode()){
              const s=n.nodeValue||'';
              if (/^[\\uDC00-\\uDFFF\\u0300-\\u036F]|[\\uD800-\\uDBFF]$/.test(s))corrupt++;
            }
            frames++;await new Promise(r=>requestAnimationFrame(r));
          }
          return {frames,corrupt,same:inkMusic===music&&!music.paused};
        }""")
        await p.screenshot(path=a.out/(tag+'-verse.png'))
        await p.evaluate('music.currentTime=8')
        await p.wait_for_function('music.currentTime>8.15')
        await expect(target).to_be_visible()
        hud=await p.evaluate("""async()=>{
          const old=inkWakes,oldRender=__HS_PERF__['render:TextInkLine']||0,oldTick=__HS_PERF__['wake:TextInkLine']||0;
          const t=music.currentTime;
          const end=performance.now()+2500;
          while(music.currentTime-t<1.0&&performance.now()<end)await new Promise(r=>setTimeout(r,80));
          return {wakes:inkWakes-old,render:(__HS_PERF__['render:TextInkLine']||0)-oldRender,
            tick:(__HS_PERF__['wake:TextInkLine']||0)-oldTick,advance:music.currentTime-t,same:inkMusic===music};
        }""")
        print('MEASURE',tag,risk,hud,flush=True)
        assert risk['same'] and risk['frames']>=8 and hud['advance']>.65 and hud['same'] and not errors,(risk,hud,errors)
        if a.baseline and not quiet:
            assert hud['wakes']>=16,hud
        elif not a.baseline:
            assert risk['corrupt']==0 and hud['tick']==0 and hud['wakes']<5,(risk,hud)
            if not quiet:assert await p.evaluate("(__HS_PERF__['render:TextInkLine']||0)>2")
            else:assert not await p.evaluate("__HS_PERF__['render:TextInkLine']||0")
        print('BASE' if a.baseline else 'PASS',tag,'real lyrics, grapheme-safe render and idle work checked',flush=True)
    finally:await p.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for mode in a.cases:
            await run(b,a,'typewriter' if mode=='quiet' else mode,mode=='quiet')
        await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('web',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
 p.add_argument('--baseline',action='store_true')
 p.add_argument('--cases',nargs='+',choices=['typewriter','scramble','quiet'],default=['typewriter','scramble','quiet'])
 asyncio.run(main(p.parse_args()))
