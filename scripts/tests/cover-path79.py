"""Compare the original sleeve with the track/options headers. All audio and art local."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f

async def main(a):
    old=f.BASE
    f.BASE=old.replace("put('downloads',downloaded);","""
      const cached=covers[0],bytes=Uint8Array.from(atob(cached.split(',')[1]),c=>c.charCodeAt(0));
      const cover=await caches.open('holysic-offline-art-v1');
      await cover.put('/__holysic_offline_art__/v2/'+downloaded[track.id].audioCopy,new Response(bytes,{headers:{'Content-Type':'image/png'}}));
      downloaded[track.id].artworkCopy=downloaded[track.id].audioCopy;
      downloaded[track.id].artworkBytes=bytes.length;
      downloaded[track.id].track={...track,artworkUrl:'https://art.invalid/known-album.png'};
      put('downloads',downloaded);
      window.customExpected=covers[3];
      """)
    async with async_playwright() as v:
        b=await v.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        c,p,errors=await f.player(b,a,390)
        try:
            await f.keep_sound(p)
            image=p.get_by_test_id('player-sleeve').locator('img').first
            await image.wait_for()
            src=await image.get_attribute('src')
            assert src and src.startswith('data:image/png'),str(src)[:44]
            await f.shot(p,a,'cover-player')
            await p.get_by_role('button',name='Nắng cuối ngày · Ngân Hà',exact=True).last.tap()
            header=p.get_by_test_id('track-info-disclosure')
            menu=header.locator('img').first
            await menu.wait_for()
            seen=await menu.get_attribute('src')
            await f.shot(p,a,'cover-menu')
            assert seen and (seen!=src if a.before else seen==src),(src[:32],str(seen)[:32])
            await f.same_sound(p);assert not errors,errors
            print('PLAY_SLEEVE vs OPTIONS',src[:28],seen[:28],src==seen,flush=True)
        finally:
            await c.close();await b.close();f.BASE=old

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
