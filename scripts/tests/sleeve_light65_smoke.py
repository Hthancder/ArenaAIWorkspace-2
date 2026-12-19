"""Real playback, compositor progression and tint checks (Chromium, synthetic local media).
python scripts/tests/sleeve_light65_smoke.py WEB_EXPORT OUT --chromium PATH [--baseline]
"""
import argparse, asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright, expect
import player_fixture61 as fixture
from liquid_smoke import open_player
from full_cover38_smoke import enter_cover
from fullscreen_scene46_smoke import FIXTURE

# Only observe the browser API calls. Don't inject timing or audio values.
PROFILE = """async () => {
  const modal = document.querySelector('[role=dialog]');
  const rise = [...modal.querySelectorAll('div')].filter(e =>
    e.offsetHeight === innerHeight * 2 && e.style.transform.startsWith('translateY('));
  const art = modal.querySelector('[data-testid=player-sleeve]');
  const light = [...modal.querySelectorAll('svg')].find(s => s.querySelectorAll('radialGradient').length >= 5);
  const changes = new Set(), steps = rise.map(()=>new Set()), arrays = new Set();
  const hero = art.querySelector('img');
  const sample = AnalyserNode.prototype.getFloatFrequencyData;
  let reads = 0, writes = 0;
  const meter = new MutationObserver(rows => writes += rows.length);
  for (const el of rise) meter.observe(el,{attributes:true,attributeFilter:['style']});
  AnalyserNode.prototype.getFloatFrequencyData = function(bins) {
    reads++; arrays.add(bins); return sample.call(this, bins);
  };
  const first = performance.now(), time = song.currentTime, media = song, count = starts;
  try {
    for (let i=0; i<14; i++) {
      await new Promise(r=>setTimeout(r,110));
      rise.forEach((el,j)=>steps[j].add(getComputedStyle(el).transform));
      changes.add(light.getBoundingClientRect().width.toFixed(3));
    }
  } finally {
    meter.disconnect(); AnalyserNode.prototype.getFloatFrequencyData = sample;
  }
  const ratio = light.clientWidth * light.clientHeight / (art.clientWidth * art.clientHeight);
  return {durationMs:Math.round(performance.now()-first), writes,
    dustSteps:steps.map(x=>x.size),artSteps:changes.size,
    reads, arrays:arrays.size, playing:media===song && !song.paused && starts===count,
    delta:+(song.currentTime-time).toFixed(3), lightArea:+ratio.toFixed(3),
    sameImage:hero.isConnected, sourceWidth:hero.naturalWidth };
}"""

async def audible(browser, args):
    # Deliver a real alternating bass and treble WAV through the normal local
    # player. The analyser, energy, callbacks and DOM are the production ones.
    original = fixture.SEED
    try:
        fixture.SEED = original.replace('[220,277.18,329.63,415.3,329.63,277.18]',
                                        '[65.41,392,82.41,415.30,73.42,440]')
        assert fixture.SEED != original
        ctx, p, errors = await fixture.player(browser, args.app.resolve(), 390)
    finally:
        fixture.SEED = original
    try:
        await p.wait_for_timeout(1550)
        await p.screenshot(path=args.out/'meter.png')
        result = await p.evaluate(PROFILE)
        print('METER',json.dumps(result),flush=True)
        assert result['reads'] >= 14 and result['delta'] > 1.1 and result['playing'], result
        assert result['sourceWidth'] == 180 and result['sameImage'], result
        assert len(result['dustSteps']) == 3 and min(result['dustSteps']) > 5, result
        if not args.baseline:
            assert result['artSteps'] >= 3, result
            assert result['writes'] == 0 and result['arrays'] == 1, result
            assert result['lightArea'] < 2.70, result
        # Pause then resume the exact animations. No fresh layer or decoder.
        button = lambda label:p.get_by_label(label,exact=True).last
        await p.evaluate('''() => {
          window.prevSong=song;
          window.rise=[...document.querySelectorAll('[data-testid^=dust-sheet-]')];
          window.oldFx=rise.map(el=>el.getAnimations()[0]);
        }''')
        await button('Tạm dừng').tap()
        await p.wait_for_function('song.paused')
        await p.wait_for_timeout(850)
        paused = await p.evaluate("""async () => {
          const dust=[...document.querySelector('[role=dialog]').querySelectorAll('div')].filter(e =>
            e.offsetHeight===innerHeight*2&&e.style.transform.startsWith('translateY('));
          const sample=()=>dust.map(e=>getComputedStyle(e).transform);
          const before=sample();await new Promise(r=>setTimeout(r,480));
          return [oldFx.map(a=>a.playState),JSON.stringify(before)===JSON.stringify(sample())];
        }""")
        print('PAUSE',paused,flush=True)
        if not args.baseline:
            assert paused == [['paused']*3,True],paused
        await button('Phát').tap()
        await p.wait_for_function('!song.paused && song===prevSong')
        await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(530)
        await p.screenshot(path=args.out/'meter-wide.png')
        if not args.baseline:
            assert await p.evaluate("""rise.every((e,i)=>e.isConnected && e.getAnimations().length===1 &&
              e.getAnimations()[0]===oldFx[i] && oldFx[i].playState==='running' && e.offsetHeight===640)""")
            await button('Lời nhạc').tap()
            await expect(p.get_by_test_id('lyrics-page')).to_be_visible()
            await p.wait_for_timeout(250)
            assert await p.evaluate("oldFx.every(a=>a.playState==='idle') && !song.paused && prevSong===song")
        assert not errors,errors
    finally:
        await ctx.close()

async def scenes(browser,args,kind):
    width=320 if kind in ('reduce','off','missing') else 390
    enabled=kind!='off'
    p,errors=await open_player(browser,args.app.resolve(),args.out,width,kind,sidecar=FIXTURE,
        has_touch=True, offline_fixture=True, preferences={
          'playerStyle':'FLAGSHIP', 'ambientLight':'high' if kind=='bright' else 'medium' if enabled else 'off',
          'motionDust':enabled, 'playerBackground':'AMBIENT','fullCoverEffect':'both' if enabled else 'off'})
    try:
        tag=p.get_by_test_id
        audio="music===originalMusic&&!music.paused&&starts===startCount"
        await p.wait_for_timeout(580)
        assert await p.evaluate(audio)
        await p.screenshot(path=args.out/f'{kind}-player.png')
        if not args.baseline:
            await expect(tag('player-cover-light')).to_have_count(int(enabled))
            await expect(tag('player-light-room')).to_have_count(int(enabled))
            await expect(tag('dust-sheet-0')).to_have_count(int(enabled and kind!='reduce'))
        await enter_cover(p)
        await p.wait_for_timeout(440)
        glow=tag('full-cover-light')
        photo=tag('full-cover-art')
        mirror=tag('full-cover-reflection')
        await expect(glow).to_have_count(int(enabled))
        await expect(mirror).to_have_count(int(enabled and kind!='missing'))
        assert await p.evaluate(audio)
        await p.screenshot(path=args.out/f'{kind}-full.png')
        if enabled:
            projected=await glow.evaluate("""async el=>{
              const art=document.querySelector('[data-testid=full-cover-art]');
              const mirror=document.querySelector('[data-testid=full-cover-reflection]');
              const colours=[...el.querySelectorAll('radialGradient')].map(g=>getComputedStyle(g.firstChild).stopColor);
              const pairs=new Set(),dims=new Set();
              let writes=0;
              const ob=new MutationObserver(r=>writes+=r.length);
              ob.observe(el.parentElement,{subtree:true,attributes:true,childList:true});
              for(let i=0;i<8;i++){
                await new Promise(r=>setTimeout(r,105));
                pairs.add(getComputedStyle(el).transform);
                dims.add(art.getBoundingClientRect().width);
              }
              ob.disconnect();
              const area=el.offsetWidth*el.offsetHeight / (art.offsetWidth*art.offsetHeight);
              return {colours,writes,area:+area.toFixed(3),motion:pairs.size,dimensions:dims.size,
                 reflection:mirror?+getComputedStyle(mirror.firstChild).opacity:null,
                 sameSource:mirror?art.querySelector('img').src===mirror.querySelector('img').src:null};
            }""")
            print('SCENE',kind,json.dumps(projected),flush=True)
            assert projected['motion']==1 if kind=='reduce' else projected['motion']>3, projected
            assert projected['writes']==0 and projected['dimensions']==1, projected
            assert projected['sameSource']==(None if kind=='missing' else True), projected
            if not args.baseline:
                assert len(projected['colours'])==6 and projected['area']<2.65,projected
                if kind=='bright': assert projected['reflection']<.24,projected
                if kind=='night': assert projected['reflection']>.46,projected
        await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(530)
        await p.screenshot(path=args.out/f'{kind}-wide.png')
        a,l=await photo.bounding_box(),await tag('full-subtitles').bounding_box()
        assert a and l and a['x']+a['width']<l['x']
        assert await p.evaluate(audio) and not errors,errors
    finally:
        await p.close()

async def tray(browser,args):
    p,errors=await open_player(browser,args.app.resolve(),args.out,320,'day',sidecar=FIXTURE,
        has_touch=True,offline_fixture=True,preferences={
          'playerStyle':'FLAGSHIP','ambientLight':'off','fullCoverEffect':'auto'})
    try:
        p.set_default_timeout(7500)
        tag=p.get_by_test_id
        picker=tag('full-cover-effects')
        button=p.get_by_label('Hiệu ứng bìa', exact=True).last
        option=lambda name:tag('full-option-'+name)
        async def check(name):
            await expect(option(name)).to_have_attribute('aria-checked','true')
            await expect(picker.locator('[role=radio][aria-checked=true]')).to_have_count(1)
            await expect(tag('full-cover-light')).to_have_count(int(name in ('light','both')))
            await expect(tag('full-cover-reflection')).to_have_count(int(name in ('mirror','both')))
        await enter_cover(p)
        await button.tap()
        await expect(picker.locator('img')).to_have_count(0)
        await check('off' if args.baseline else 'auto')
        await option('both').tap()
        await check('both')
        await p.wait_for_timeout(420)
        await p.screenshot(path=args.out/'tray.png')
        if args.baseline:return
        sizes=await picker.get_by_role('radio').evaluate_all('els=>els.map(e=>[e.offsetWidth,e.offsetHeight])')
        assert len(sizes)==5 and min(min(r) for r in sizes)>=44,sizes
        await option('off').focus()
        await p.keyboard.press('Space')
        await check('off')
        await p.keyboard.press('ArrowRight')
        await check('light')
        await p.set_viewport_size({'width':568,'height':320})
        await p.add_style_tag(content='''[data-testid="full-cover-effects"] [dir="auto"]
            {font-size:24px!important;line-height:29px!important}''')
        await p.wait_for_timeout(480)
        for key,name in [('ArrowDown','mirror'),('ArrowRight','both'),('ArrowDown','auto')]:
            await p.keyboard.press(key)
            await check(name)
            await expect(option(name)).to_be_focused()
            await expect(option(name)).to_be_in_viewport(ratio=.94)
        await p.screenshot(path=args.out/'tray-wide-2x.png')
        # Only the deliberately clipped hills may extend past their masks.
        assert await picker.evaluate("""e=>[e,...e.querySelectorAll('[dir=auto],[role]')].every(
          x=>!x.clientWidth || x.scrollWidth<=x.clientWidth+1)""")
        await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).fullCoverEffect==='auto'")
        await picker.get_by_text('Xong',exact=True).tap()
        await expect(picker).to_have_count(0)
        await button.tap()
        await check('auto')
        assert await p.evaluate("music===originalMusic&&!music.paused&&starts===startCount") and not errors,errors
        print('TRAY touch, keyboard, auto, 2x, same media',sizes,flush=True)
    except Exception:
        await p.screenshot(path=args.out/'tray-failed.png')
        raise
    finally:
        await p.close()

async def main(args):
    args.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,
            args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for kind in args.case:
            if kind=='meter':await audible(browser,args)
            elif kind=='tray':await tray(browser,args)
            else:await scenes(browser,args,kind)
        await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('app',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--baseline',action='store_true')
    p.add_argument('--case',nargs='+',default=['meter','day','night','bright','reduce','off','missing','tray'])
    asyncio.run(main(p.parse_args()))
