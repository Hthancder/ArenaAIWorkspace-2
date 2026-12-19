"""Changed-listening control geometry, not a blanket visual screenshot suite."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from library_download_continuity_smoke import SCALE

async def measurement(p,loc):
    return await loc.evaluate("""e=>{
      let r=e.getBoundingClientRect(),visible=0;
      for (const dy of [.16,.5,.84])
        for (const dx of [.16,.5,.84])
          if(e.contains(document.elementFromPoint(r.x+r.width*dx,r.y+r.height*dy)))visible++;
      return [r.x,r.y,r.width,r.height,visible].map(v=>Math.round(v*10)/10);
    }""")
async def run(b,a,width,style,dims=None,large=False):
    original=f.BASE
    f.BASE=original.replace("playerStyle:'FLAGSHIP'",f"playerStyle:'{style}'")
    try:ctx,p,errors=await f.player(b,a,width,False)
    finally:f.BASE=original
    p.set_default_timeout(8500)
    try:
        if dims:
            await p.set_viewport_size({'width':dims[0],'height':dims[1]})
        if large:
            await p.locator('body').evaluate(SCALE)
        await p.wait_for_timeout(580)
        t=p.get_by_test_id
        first=t('passage-open'); end=p.get_by_label('Hiện thời gian còn lại',exact=True).last
        slider=p.get_by_role('slider',name='Tiến độ bài hát').last
        if not await first.is_visible():
            print('CONTROL_UNAVAILABLE',style,width,dims,large,flush=True)
            return
        boxes=[await measurement(p,l) for l in (first,slider,end)]
        name=style.lower()+'-'+str(width)+('-wide' if dims else '')+('-2x' if large else '')
        print('CONTROL_BOXES',name,boxes,flush=True)
        await f.shot(p,a,'controls-'+name)
        if not a.before:
            assert all(x[2]>=43.9 and x[3]>=43.9 and x[4]>=7 for x in boxes),(name,boxes)
            await end.tap()
            await expect(p.get_by_label('Hiện tổng thời lượng',exact=True).last).to_be_visible()
            await first.tap()
            await expect(t('lyrics-find-input')).to_be_visible()
        assert not errors,errors
    finally:await ctx.close()

async def main():
    x=argparse.ArgumentParser()
    x.add_argument('web',type=Path);x.add_argument('out',type=Path)
    x.add_argument('--chromium',required=True);x.add_argument('--before',action='store_true')
    x.add_argument('--styles',default='POSTER,LIQUID,CINEMATIC')
    a=x.parse_args();a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for s in a.styles.split(','):
            for shape in [(320,None,False),(390,(568,320),True)]:await run(b,a,shape[0],s,shape[1],shape[2])
        await b.close()
if __name__=='__main__':asyncio.run(main())
