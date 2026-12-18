"""Verify exact-occurrence hold and fresh tap in the iPod/Bedside Player layouts."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from queue_continuity45_smoke import player,TITLES

async def run(a,b,style):
    ctx,p,errors=await player(b,a.web.resolve(),390)
    try:
        await p.evaluate("""style=>{
          const k='@holysic/preferences_v1', x=JSON.parse(localStorage.getItem(k));
          localStorage.setItem(k,JSON.stringify({...x,playerStyle:style}));
        }""",style)
        await p.reload(wait_until='domcontentloaded')
        await p.get_by_test_id('mini-player-open').click()
        player_label=lambda label:p.get_by_role('dialog').last.get_by_label(label,exact=True).last
        if style=='IPOD':await p.get_by_text('Now Playing',exact=True).wait_for()
        else:await player_label('Đổi mặt đồng hồ').wait_for()
        await player_label('Phát').click()
        await p.wait_for_function('window.song&&!song.paused&&song.currentTime>.3')
        button=player_label('Bài tiếp')
        box=await button.bounding_box()
        await p.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
        await p.evaluate('window.note=song;song.currentTime=song.duration-1.45')
        await p.mouse.down()
        await p.wait_for_function('song!==note&&!song.paused')
        await p.evaluate('window.newRecording=song;window.newStarted=performance.now()')
        await p.wait_for_timeout(840)
        metrics=await p.evaluate("""()=>({
            elapsed:(performance.now()-newStarted)/1000,
            position:song.currentTime, same:song===newRecording,
        })""")
        await p.mouse.up()
        await expect(p.get_by_role('dialog').last.get_by_text(TITLES[4],exact=True).last).to_be_visible()
        assert metrics['same'] and metrics['position']<metrics['elapsed']+1,metrics
        await button.click()
        await expect(p.get_by_role('dialog').last.get_by_text(TITLES[5],exact=True).last).to_be_visible()
        assert not errors,errors
        print('PASS held gesture protected on',style,'B seconds',round(metrics['position'],3),flush=True)
    finally:
        await ctx.close()

async def main(a):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for style in ('IPOD','BEDSIDE'):
            await run(a,b,style)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('--chromium',required=True)
    asyncio.run(main(p.parse_args()))
