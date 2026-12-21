"""A second tab updates a downloaded catalogue slot while the old recording is playing."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f

async def main(a):
    old=f.BASE
    f.BASE=old.replace("put('preferences',prefs);","""
      Object.assign(track,{artworkUrl:'',albumId:'spring-2024',isrc:'VNHSX2400123',releaseYear:2024});
      put('preferences',prefs);""").replace("""  put('downloads',downloaded);""","""
      const row=downloaded[track.id];
      const cacheArt=await caches.open('holysic-offline-art-v1');
      const bytesOf=s=>Uint8Array.from(atob(s.split(',')[1]),v=>v.charCodeAt(0));
      const first=bytesOf(covers[3]),second=bytesOf(covers[0]);
      row.artworkCopy='hs2-oldcover-a-illustrated';row.artworkBytes=first.length;
      await cacheArt.put('/__holysic_offline_art__/v2/'+row.artworkCopy,new Response(first,{headers:{'Content-Type':'image/png'}}));
      await cacheArt.put('/__holysic_offline_art__/v2/hs2-newcover-a-illustrated',new Response(second,{headers:{'Content-Type':'image/png'}}));
      const audio=await cache.match('/__holysic_offline__/v2/'+row.audioCopy);
      await cache.put('/__holysic_offline__/v2/hs2-replaced-a-fixtureaudio',audio.clone());
      localStorage.fixtureIncomingArtBytes=second.length;
      put('downloads',downloaded);""")
    async with async_playwright() as v:
        b=await v.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        c,p,e=await f.player(b,a,390,False)
        try:
            artwork=p.get_by_test_id('player-sleeve')
            await expect(artwork.locator('img').first).to_be_visible()
            await p.wait_for_function("""()=>{const i=document.querySelector('[data-testid="player-sleeve"] img');return i.naturalWidth===180}""")
            await f.keep_sound(p)
            await p.evaluate("""()=>{
              const key='@holysic/downloads_v1',old=localStorage.getItem(key),d=JSON.parse(old),id='itunes-nav61-3',row=d[id];
              d[id]={...row,track:{...row.track,albumId:'winter-2012',isrc:'VNHSX1200123',releaseYear:2012},
                localUri:'blob:other-session',audioCopy:'hs2-replaced-a-fixtureaudio',
                artworkCopy:'hs2-newcover-a-illustrated',artworkBytes:+localStorage.fixtureIncomingArtBytes,downloadedAt:row.downloadedAt+2500};
              const next=JSON.stringify(d);localStorage.setItem(key,next);
              window.dispatchEvent(new StorageEvent('storage',{key,oldValue:old,newValue:next,storageArea:localStorage}));
            }""")
            await p.wait_for_timeout(700)
            count=await artwork.get_by_test_id('sound-print').count()
            await f.shot(p,a,'sleeve-during-edition-replace')
            if a.before:
                assert count==0,count
                assert await artwork.locator('img').first.evaluate('e=>e.naturalWidth===180')
            else:
                assert count==1,count
                await expect(artwork.locator('img')).to_have_count(0)
            await f.same_sound(p);assert not e,e
            print('ACTIVE_AUDIO_UNCHANGED_MISMATCHED_ART', 'R78 showed another cover' if a.before else 'R79 uses only the correct sleeve identity',flush=True)
        finally:await c.close();await b.close();f.BASE=old

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
