"""Real 568×320 rotation and reachable transport panes; synthetic local music only.

python scripts/tests/player_landscape51_smoke.py EXPO_WEB OUT --chromium BIN [--baseline]
The optional 2× CSS fixture enlarges text, not icons. It is not iPhone Dynamic Type.
"""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
from queue_continuity45_smoke import player

CONTROLS = ['Thu nhỏ trình phát','Bài trước','Tạm dừng','Bài tiếp','Hàng chờ','Lời nhạc']
INSPECT = """(dialog,names) => {
  const all=[...dialog.querySelectorAll('[aria-label]')];
  return names.map(n=>{
    const e=all.find(z=>{
      const r=z.getBoundingClientRect();
      return z.getAttribute('aria-label')===n&&r.width>0&&r.height>0;
    });
    if(!e)return {n,missing:true};
    const r=e.getBoundingClientRect();
    const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return {n,x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1),
      onScreen:r.x>=-1&&r.y>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1,
      hit:!!hit&&e.contains(hit)};
  });
}"""


async def run(b,a,large):
    ctx,p,errors=await player(b,a.web.resolve(),320)
    p.set_default_timeout(13000)
    tag=p.get_by_test_id
    dialog=p.get_by_role('dialog').last
    control=lambda label:dialog.get_by_label(label,exact=True).last
    kind='large' if large else 'default'

    async def proof(suffix):
        await p.screenshot(path=a.out/(kind+'-'+suffix+'.png'),animations='disabled')

    async def scale():
        if large:
            await dialog.evaluate(SCALE)
            # The shallow landscape title is rich text (title + inline artist).
            # The generic fixture only scales leaves; stress the actual parent,
            # and let the artist inherit the same sizing rather than scaling it twice.
            await dialog.evaluate("""d=>{
              const title=d.querySelector('[data-testid="player-shallow-title"]');
              if(!title)return;
              if(!title.dataset.stress){
                title.style.setProperty('font-size',parseFloat(getComputedStyle(title).fontSize)*2+'px','important');
                title.style.setProperty('line-height','1.23','important');
                title.dataset.stress='1';
              }
              for(const child of title.children){
                child.style.setProperty('font-size','inherit','important');
                child.style.setProperty('line-height','inherit','important');
              }
            }""")

    async def same_media():
        assert await p.evaluate('song===rotatingMusic&&!song.paused'), 'rotating or switching pane restarted audio'
        await p.wait_for_function('song===rotatingMusic&&!song.paused&&song.currentTime>initialTime+.4')

    try:
        await scale()
        await p.evaluate('window.rotatingMusic=song;window.initialTime=song.currentTime')
        await p.set_viewport_size({'width':568,'height':320})
        await scale()
        await p.wait_for_timeout(730)
        await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden')
        await scale()
        found=await dialog.evaluate(INSPECT,CONTROLS)
        print(kind,'568x320',found,flush=True)
        await proof('landscape')
        assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        if a.baseline:
            assert any(not c.get('onScreen') or not c.get('hit') for c in found if c['n'] in ('Lời nhạc','Hàng chờ')),found
            await same_media()
            return
        assert all(c.get('onScreen') and c.get('hit') and min(c['h'],c['w'])>=43.5 for c in found),found
        targets={c['n']:c for c in found}
        deck=await tag('hs-personal-deck').last.bounding_box()
        title=await tag('player-shallow-title').bounding_box()
        pause,close=targets['Tạm dừng'],targets['Thu nhỏ trình phát']
        assert deck and title,(deck,title)
        play_gap=deck['y']-(pause['y']+pause['h'])
        title_gap=title['y']-(close['y']+close['h'])
        assert min(play_gap,title_gap)>=3,(kind,play_gap,title_gap,found)
        print(kind,'clearance above deck and below header',round(play_gap,2),round(title_gap,2),flush=True)
        await same_media()
        if large:
            # Focus the actual controls and send a browser Enter key, separate
            # from the real touch activations below.
            for label,outcome in (('Hàng chờ','queue-tracks'),('Lời nhạc','lyrics-page')):
                button=control(label)
                await button.focus()
                await expect(button).to_be_focused()
                await p.keyboard.press('Enter')
                await expect(tag(outcome)).to_be_visible()
                if outcome=='queue-tracks':
                    await p.get_by_text('Xong',exact=True).last.tap()
                else:
                    await control(label).tap()
                await expect(tag(outcome)).to_have_count(0)
        await control('Hàng chờ').tap()
        await expect(p.get_by_role('heading',name='Hàng chờ phát',exact=True)).to_be_visible()
        await expect(tag('queue-tracks')).to_be_visible()
        await proof('queue')
        await p.get_by_text('Xong',exact=True).last.tap()
        await expect(tag('queue-tracks')).to_have_count(0)
        await control('Lời nhạc').tap()
        await expect(tag('lyrics-page')).to_be_visible()
        await expect(tag('lyrics-page').get_by_role('button',name='Cơn gió qua thềm',exact=True).first).to_be_visible()
        await scale()
        await proof('lyrics')
        await same_media()
        await p.set_viewport_size({'width':320,'height':568})
        await scale()
        await expect(tag('lyrics-page')).to_be_visible()
        await expect(control('Thu nhỏ trình phát')).to_be_in_viewport()
        await same_media()
        assert not errors,errors
        await proof('upright')
        print('PASS',kind,'clear 44+ targets, actual Queue and Lyrics'+(' via touch and Enter' if large else '')+', upright rotation, same playing media',flush=True)
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for kind in a.cases:await run(b,a,kind=='large')
        await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--baseline',action='store_true')
    p.add_argument('--cases',nargs='+',choices=['default','large'],default=['default','large'])
    asyncio.run(main(p.parse_args()))
