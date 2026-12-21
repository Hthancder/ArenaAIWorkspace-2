"""MiniPlayer palette handoff on a real offline A→B advance.
python scripts/tests/mini_spill65_smoke.py WEB --chromium PATH [--baseline]
A frame is observed, not synthesized. Opacity sums are compositing inputs,
not a brightness, GPU time, battery or frame-rate measurement.
"""
import argparse, asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright
import player_fixture61 as fixture

OBSERVE = """mini => {
  const bands=()=>[...mini.querySelectorAll('svg')].filter(s=>s.querySelectorAll('radialGradient').length===4);
  const palette=()=>bands().map(s=>getComputedStyle(s.querySelector('stop')).stopColor);
  const alpha=s=>{
    let v=1;
    for(let el=s.parentNode;el!==mini;el=el.parentNode)v*=+getComputedStyle(el).opacity;
    return v;
  };
  const values=[],before=palette(),media=song,count=starts;
  let writes=0;
  const observer=new MutationObserver(records=>{
    const lights=bands();
    for(const {target} of records){
      if(target!==mini&&target.style.opacity&&lights.some(l=>target.contains(l)))writes++;
    }
    if(lights.length===2)values.push(alpha(lights[0])+alpha(lights[1]));
  });
  observer.observe(mini,{subtree:true,attributes:true,attributeFilter:['style']});
  window.endSpill=()=>{
    observer.disconnect();
    return {before,after:palette(),writes,paired:values.length,peak:values.length?Math.max(...values):null,
      advanced:media!==song&&!song.paused&&starts===count+1};
  };
}"""

async def spill(browser,args,kind):
    saved=fixture.SEED
    try:
        options={'ambientSpill':kind!='disabled','motionFx':'off' if kind=='off' else 'medium'}
        marker="  put('preferences',prefs);"
        fixture.SEED=saved.replace(marker,f"  Object.assign(prefs,{json.dumps(options)});"+marker)
        assert saved!=fixture.SEED
        ctx,p,errors=await fixture.player(browser,args.app.resolve(),320,timeout=45000)
    finally:
        fixture.SEED=saved
    try:
        if kind=='reduce':await p.emulate_media(reduced_motion='reduce')
        if kind!='hidden':await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
        await p.wait_for_timeout(1350)
        mini=p.get_by_test_id('mini-player')
        assert (await mini.get_attribute('aria-hidden')=='true')==(kind=='hidden')
        await mini.evaluate(OBSERVE)
        await p.get_by_label('Bài tiếp',exact=True).last.tap()
        await p.wait_for_timeout(1750)
        result=await p.evaluate('endSpill()')
        print(kind,json.dumps(result),flush=True)
        assert not errors and result['advanced'],(result,errors)
        assert len(result['before'])==len(result['after'])==int(kind!='disabled'),result
        assert (result['before']!=result['after'])==(kind!='disabled'),result
        if args.baseline:return
        if kind=='visible':
            assert result['paired']>=2 and .99<=result['peak']<=1.01,result
        else:
            assert result['paired']==result['writes']==0,result
    finally:
        await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,
            args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for kind in args.case:await spill(browser,args,kind)
        await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('app',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--baseline',action='store_true')
    cases=['visible','off','disabled','hidden','reduce']
    p.add_argument('--case',nargs='+',choices=cases,default=cases)
    asyncio.run(main(p.parse_args()))
