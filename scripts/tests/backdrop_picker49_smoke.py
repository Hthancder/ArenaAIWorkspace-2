"""Real appearance picker on the playing app at 320/390 and landscape. Local fixtures only."""
from pathlib import Path
import argparse,asyncio
from playwright.async_api import async_playwright,expect
from queue_continuity45_smoke import player

async def one(b,a,w):
  ctx,p,errors=await player(b,a.app.resolve(),w)
  get=lambda s:p.get_by_label(s,exact=True).last
  tab=p.get_by_role('tab',name='HolySic',exact=True)
  grid=p.get_by_test_id('app-background-grid')
  tile=lambda name:grid.get_by_test_id('app-background-'+name)
  async def selected(name):
    await expect(tile(name)).to_have_attribute('aria-checked','true')
    assert await grid.get_by_role('radio',checked=True).count()==1
  async def in_bounds():
    data=await grid.evaluate("""el=> {
      const frame=el.getBoundingClientRect();
      return [...el.querySelectorAll('[role="radio"]')].map(r=>{
        const box=r.getBoundingClientRect(),t=r.querySelector('[dir="auto"]:last-child');
        const over=t&&t.clientWidth>0?t.scrollWidth-t.clientWidth:0;
        return {x:box.x,right:box.right,top:box.top,bottom:box.bottom,frame:[frame.x,frame.right],over};
      })
    }""")
    assert len(data)==6,data
    for m in data:
      x,right=m['frame']
      assert m['x']>=x-1 and m['right']<=right+1 and m['over']<=1,m
    return data
  try:
    await p.evaluate("""light=>{
      const k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k));
      Object.assign(v,{appBackdrop:'visualizer',themeMode:light?'light':'dark',appBgReactive:true});
      localStorage.setItem(k,JSON.stringify(v));
    }""",w==390)
    await p.reload(wait_until='domcontentloaded')
    await p.get_by_test_id('mini-player-open').tap()
    await get('Phát').tap()
    await p.wait_for_function('window.song&&!song.paused')
    await p.evaluate('window.beforePicker=song;window.startPick=song.currentTime')
    await get('Thu nhỏ trình phát').tap()
    await expect(get('Thu nhỏ trình phát')).to_have_count(0)
    audio='window.song===beforePicker&&!song.paused&&song.currentTime>startPick'
    await tab.click()
    await p.get_by_text('Nền & hiệu ứng',exact=True).first.click()
    await expect(grid).to_be_visible()
    await selected('visualizer')
    default=await in_bounds()
    assert all(m['top']>=0 and m['bottom']<= (568 if w==320 else 844) for m in default),default
    await p.screenshot(path=a.out/f'{w}-all-options.png')
    await tile('ambient').click()
    await selected('ambient')
    await p.wait_for_function("""()=>
      JSON.parse(localStorage.getItem('@holysic/preferences_v1')).appBackdrop==='ambient'""")
    await expect(p.get_by_test_id('app-album-backdrop')).to_have_count(1)
    await tile('media').click()
    await p.get_by_text('Chọn ảnh, GIF hoặc video',exact=True).first.wait_for()
    await p.get_by_text('Huỷ',exact=True).last.click()
    await p.get_by_text('Chọn ảnh, GIF hoặc video',exact=True).first.wait_for(state='detached')
    await selected('ambient')
    assert await p.evaluate(audio)
    await grid.evaluate("""node=>{
      for(const el of node.querySelectorAll('[role="radio"] > [dir="auto"]')){
        const style=getComputedStyle(el);
        el.style.fontSize=2*parseFloat(style.fontSize)+'px';
      }
    }""")
    await in_bounds()
    await p.screenshot(path=a.out/f'{w}-larger-text.png')
    await p.set_viewport_size({'width':844,'height':390})
    await expect(tile('ambient')).to_have_attribute('aria-checked','true')
    await p.wait_for_timeout(380)
    await in_bounds()
    await p.screenshot(path=a.out/f'{w}-wide.png')
    await tile('plain').click()
    await selected('plain')
    await expect(p.get_by_test_id('app-album-backdrop')).to_have_count(0)
    assert await p.evaluate(audio)
    assert not errors,errors
    print('PASS',w,'selected preset visible, six fixed options, ambient applied, editor cancel untouched, 2×/wide, Off, same audio',flush=True)
  finally:await ctx.close()

async def main(a):
 a.out.mkdir(parents=True,exist_ok=True)
 async with async_playwright() as pw:
   b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu','--autoplay-policy=no-user-gesture-required'])
   for w in a.width:await one(b,a,w)
   await b.close()

if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('app',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
 p.add_argument('--width',nargs='+',type=int,default=[320,390])
 asyncio.run(main(p.parse_args()))
