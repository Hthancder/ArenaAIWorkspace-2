"""When same-named recordings share a compilation, identify each by its singer."""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from player_rail65_smoke import seed
import player_fixture61 as fixture

async def check(b,a):
    seed('dark')
    original=fixture.SEED
    fixture.SEED=original.replace('const track=queue[3]', '''[4,5,6].forEach((i,j)=>Object.assign(queue[i],{
      title:'Mưa',artist:['Hà My','Duy Linh','An'][j],
      album:'Đêm nhạc Hà Nội · Nhiều nghệ sĩ (Tuyển tập 2025)',artworkUrl:covers[0]
    }));
    const track=queue[3]''').replace('queue.slice(3,5)','queue.slice(3,6)')
    ctx,p,errors=await fixture.player(b,a.web.resolve(),390,timeout=30000)
    fixture.SEED=original
    p.set_default_timeout(6000)
    tag=p.get_by_test_id
    try:
        await p.evaluate('window.first=song;window.count=starts')
        await p.get_by_role('dialog').last.get_by_label('Hàng chờ',exact=True).press('Enter')
        await tag('queue-row-4').wait_for()
        for w,h in [(390,844),(320,568)]:
            await p.set_viewport_size(dict(width=w,height=h))
            await p.wait_for_timeout(530)
            offset=await tag('queue-tracks').evaluate('e=>e.getBoundingClientRect().top')
            for n,name in [(4,'Hà My'),(5,'Duy Linh'),(6,'An')]:
                row=tag(f'queue-row-{n}')
                await row.scroll_into_view_if_needed()
                await p.wait_for_timeout(350)
                await expect(row).to_be_in_viewport(ratio=.7)
                newOffset=await tag('queue-tracks').evaluate('e=>e.getBoundingClientRect().top')
                assert abs(newOffset-offset)<1, (w,offset,newOffset)
                if n==6:await expect(row).to_contain_text('Cần mạng')
                result=await row.evaluate("""(e,name)=>{
                  const line=Array.from(e.querySelectorAll('[dir=auto]')).find(t=>t.textContent.includes(name));
                  if(!line||line.firstChild.nodeType!==3)return null;
                  const r=line.getBoundingClientRect();
                  const idx=line.textContent.indexOf(name);
                  const range=new Range();
                  range.setStart(line.firstChild,idx);
                  range.setEnd(line.firstChild,idx+name.length);
                  const b=range.getBoundingClientRect();
                  return [Math.round(b.x-r.x),Math.round(b.right-r.x),Math.round(r.width),b.right<=r.right+1];
                }""",name)
                print(w,name,'left, right, available, fits:',result)
                assert result and result[-1] and result[0]>=0 and result[1]>result[0]
            await p.screenshot(path=a.out/f'{w}-singers.png')
        assert await p.evaluate('song===first&&!song.paused&&starts===count')
        assert not errors,errors
        print('PASS downloaded and network-only performances share a compilation, distinct singers, same audio')
    except Exception:
        await p.screenshot(path=a.out/'error.png')
        raise
    finally:await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    a=ap.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:await check(b,a)
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
