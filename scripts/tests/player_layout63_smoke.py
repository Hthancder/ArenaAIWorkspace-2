"""Actual app Player at compact and tall sizes. Offline media; 200% CSS is not Dynamic Type."""
import argparse
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as fixture

ORIGINAL=fixture.SEED
CONTROLS=['Thu nhỏ trình phát','Bài trước','Tạm dừng','Bài tiếp','Hàng chờ','Lời nhạc','Tiến độ bài hát','Âm lượng']
MEASURE="""(d,names)=>{
  const r=e=>{if(!e)return null;const z=e.getBoundingClientRect(),a=[z.x,z.y,z.width,z.height];
    return a.map(v=>Math.round(v*10)/10)};
  const q=x=>d.querySelector(x);
  const l=s=>[...d.querySelectorAll('[aria-label]')].find(e=>e.getAttribute('aria-label')===s&&e.getBoundingClientRect().width>0);
  const targets=Object.fromEntries(names.map(s=>{const el=l(s),b=r(el),hit=b&&document.elementFromPoint(b[0]+b[2]/2,b[1]+b[3]/2);
     return [s,[b,!!el&&el.contains(hit)]]}));
  const albumTitle=q('[data-testid=player-track-title]')||q('[data-testid=player-shallow-title]')||
    l('Nắng cuối ngày · Ngân Hà')?.querySelector('[dir=auto]');
  let lines=[],caption=null;
  if(albumTitle){
    const range=document.createRange();range.selectNodeContents(albumTitle);
    lines=[...range.getClientRects()].map(z=>[z.left,z.top,z.right,z.bottom]);
    const z=albumTitle.getBoundingClientRect();
    caption={box:[z.left,z.top,z.right,z.bottom],lines,text:albumTitle.textContent};
  }
  return {art:r(q('[data-testid=player-sleeve]')),caption,
    title:r(l('Nắng cuối ngày · Ngân Hà')),footer:r(q('[data-testid=hs-personal-deck]')),targets,
    viewport:[innerWidth,innerHeight],docWidth:document.documentElement.scrollWidth};
}"""
async def one(b,a,width,theme):
    # Match the local build's persisted launch marker so its update notice
    # doesn't cover a control in either half of the comparison.
    fixture.SEED=ORIGINAL.replace("themeMode:'dark'","themeMode:'"+theme+"'",1).replace(
        "  put('preferences',prefs);",
        "  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',"
        "firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});put('preferences',prefs);",1)
    ctx,p,errors=await fixture.player(b,a.web.resolve(),width,timeout=36000)
    p.set_default_timeout(11000)
    d=p.get_by_role('dialog').last
    label=lambda name:d.get_by_label(name,exact=True).last
    tag=lambda name:d.get_by_test_id(name)
    async def capture(case,dimensions,large=False):
        await p.set_viewport_size({'width':dimensions[0],'height':dimensions[1]})
        await p.wait_for_timeout(450)
        if large:
            await d.evaluate(SCALE)
            await d.evaluate("""d=>{
              const title=d.querySelector('[data-testid="player-shallow-title"]');
              if(!title||title.dataset.stress)return;
              title.dataset.stress='1';title.style.setProperty('font-size',2*parseFloat(getComputedStyle(title).fontSize)+'px','important');
              title.style.setProperty('line-height','1.23','important');
              for(const ch of title.children){ch.style.setProperty('font-size','inherit','important');ch.style.setProperty('line-height','1.23','important');}
            }""")
            await p.wait_for_timeout(280)
        value=await d.evaluate(MEASURE,CONTROLS)
        print(theme,case,json.dumps(value,ensure_ascii=False),flush=True)
        await p.screenshot(path=a.out/f'{theme}-{case}.png',animations='disabled')
        assert await p.evaluate('original===song&&starts===originalStarts&&!song.paused')
        if not a.before:
            assert value['docWidth']<=dimensions[0]+1,value
            for name,(box,hit) in value['targets'].items():
                if name=='Âm lượng' and dimensions[1]==320:
                    assert box is None,value
                    continue
                assert hit and box,name
                assert box[0]>=0 and box[1]>=0 and box[0]+box[2]<=dimensions[0]+.7 and box[1]+box[3]<=dimensions[1]+.7,(name,box)
                minimum=38 if width==390 and name=='Thu nhỏ trình phát' else 44
                assert min(box[2:])>=minimum-.5,(name,box)
            if dimensions==[320,568]:
                art=value['art']
                assert art[2]>=(85 if large else 170),value
                edge=value['targets']['Thu nhỏ trình phát'][0]
                assert art[1]>=edge[1]+edge[3]+2 and art[1]+art[3]<=value['title'][1]-2,value
                pause=value['targets']['Tạm dừng'][0]
                volume=value['targets']['Âm lượng'][0]
                assert volume[1]>=pause[1]+pause[3]-.5 and volume[1]+volume[3]<=value['footer'][1]+.5,value
                caption=value['caption'];box=caption['box']
                assert caption['text']=='Nắng cuối ngày' and all(
                    ln[2]<=box[2]+.7 and ln[3]<=box[3]+.7 for ln in caption['lines']),caption
        return value
    try:
        await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=17000)
        await p.evaluate('window.original=song;window.originalStarts=starts;window.startedAt=song.currentTime')
        await capture(f'{width}',[width,568 if width==320 else 844])
        if width==320:
            await capture('568',[568,320])
            await capture('568-2x',[568,320],True)
            await capture('320-2x',[320,568],True)
        if not a.before:
            await label('Nắng cuối ngày · Ngân Hà').tap()
            song_sheet=p.get_by_label('Phát kế tiếp',exact=True).last
            await expect(p.get_by_role('dialog').filter(has=song_sheet)).to_be_visible()
            await p.keyboard.press('Escape')
            await expect(song_sheet).to_have_count(0)
            volume=label('Âm lượng')
            old_volume=int(await volume.get_attribute('aria-valuenow'))
            await volume.press('ArrowLeft')
            await expect(volume).to_have_attribute('aria-valuenow',str(max(0,old_volume-5)))
            await label('Hàng chờ').tap()
            await expect(tag('queue-tracks')).to_be_visible()
            await d.get_by_text('Xong',exact=True).last.tap()
            await expect(tag('queue-tracks')).to_have_count(0)
            await label('Lời nhạc').press('Enter')
            await expect(tag('lyrics-page')).to_be_visible()
            await label('Lời nhạc').tap()
            await expect(tag('lyrics-page')).to_have_count(0)
            await label('Thu nhỏ trình phát').tap()
            await expect(p.get_by_label('Thu nhỏ trình phát',exact=True)).to_have_count(0)
            await p.get_by_test_id('mini-player-open').tap()
            await expect(label('Thu nhỏ trình phát')).to_be_visible()
            await p.wait_for_function('song===original&&starts===originalStarts&&!song.paused&&song.currentTime>startedAt+.5')
            print(theme,'PASS actual Song actions, Volume, Queue, Lyrics and Close-reopen without decoder restart.',flush=True)
        assert not errors,errors
    except Exception:
        await p.screenshot(path=a.out/f'{theme}-failure.png',animations='disabled')
        raise
    finally:
        await ctx.close()
async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths: await one(b,a,width,'dark' if width==320 else 'light')
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true');ap.add_argument('--widths',nargs='+',type=int,default=[320,390])
    asyncio.run(main(ap.parse_args()))
