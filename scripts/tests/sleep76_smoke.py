"""Hold an actual device read across simulated timer expiry. Assert no surprise autoplay."""
import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from player_reviews71_smoke import player, label, shot

async def run(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        ctx,p,errors=await player(b,a,390,True)
        p.set_default_timeout(6500)
        t=p.get_by_test_id
        try:
            await label(p,'Lời nhạc').click()
            await label(p,'Hẹn giờ').click()
            await label(p,'5 phút').click()
            await p.wait_for_timeout(500)
            print('Back in lyrics after timer:',await t('lyrics-page').count())
            if not a.before:await t('lyrics-page').wait_for()
            await p.evaluate("""()=>{
              const now=Date.now;window.delay=0;Date.now=()=>now()+delay;
              window.initialPlays=starts;window.oldSong=song;window.blocked=false;
              const hold=new Promise(done=>window.releaseRead=done);
              const read=window.fetch;
              window.fetch=async (req,...args)=>{
                if(String(req.url||req).startsWith('blob:')){window.blocked=true;await hold}
                return read(req,...args)
              }
            }""")
            await label(p,'Bài tiếp').click()
            await p.wait_for_function('window.blocked')
            print('Pending',await p.evaluate('({starts,paused:song.paused,blocked})'))
            assert await p.evaluate('starts===initialPlays')
            await p.evaluate('delay=301000')
            await p.wait_for_timeout(1550)
            await shot(p,a,'expiry')
            print('Expired',await p.evaluate('({starts,paused:song.paused,blocked})'))
            assert await p.evaluate('starts===initialPlays && song.paused')
            await p.evaluate('releaseRead()')
            await p.wait_for_timeout(2100)
            state=await p.evaluate('({initialPlays,starts,running:!song.paused,oldPaused:oldSong.paused})')
            print('After release',state,errors)
            if not a.before:
                assert state['oldPaused'] and not state['running'] and state['starts']==state['initialPlays'],state
                await label(p,'Phát').click()
                await p.wait_for_function('starts===initialPlays+1 && !song.paused && song!==oldSong && song.currentTime>.2')
                print('PASS explicit resume')
            assert not errors
        except Exception:
            print((await p.locator('body').inner_text())[-400:])
            await shot(p,a,'err')
            raise
        finally:
            await ctx.close()
            await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',default='/tmp/chromium')
    ap.add_argument('--before',action='store_true')
    a=ap.parse_args();a.out.mkdir(exist_ok=True,parents=True)
    asyncio.run(run(a))
