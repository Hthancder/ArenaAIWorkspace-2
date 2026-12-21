"""Queue exact pinned selection preservation while the browser is online."""
import argparse
import asyncio
import io
import wave
from pathlib import Path
from playwright.async_api import async_playwright, expect
import player_fixture61 as fixture

async def run(browser,args):
    fixture.SEED=fixture.SEED.replace("  put('preferences',prefs);", """
      put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
        firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});put('preferences',prefs);
    """,1).replace("  put('downloads',downloaded);","""
      const replacement={...downloaded[queue[3].id],track:{...queue[5]},downloadedAt:45};
      downloaded[queue[5].id]=replacement;
      await cache.put('/__holysic_offline__/'+queue[5].id,new Response(raw,{headers:{'Content-Type':'audio/wav'}}));
      queue[5]={...queue[5],savedAlbumAt:44};
      queue[4]={...queue[4],savedAlbumAt:downloaded[queue[4].id].downloadedAt};
      queue[6]={...queue[6],source:'radio',isLive:true,streamUrl:location.origin+'/fixture.wav'};
      put('downloads',downloaded);
    """,1)
    buf=io.BytesIO()
    with wave.open(buf,'wb') as wav:
        wav.setparams((1,2,8000,0,'NONE',''))
        wav.writeframes(bytes((0,3,0,253))*8000*10)
    cx,p,errors=await fixture.player(browser,args.web.resolve(),390,online=True,remote_audio=buf.getvalue(),timeout=38000)
    p.set_default_timeout(8000)
    try:
        await p.evaluate('window.held=song;window.heldAt=song.currentTime;window.heldSrc=song.currentSrc')
        await p.get_by_label('Hàng chờ',exact=True).last.tap()
        await p.get_by_label('Tìm trong hàng chờ',exact=True).last.tap()
        search=p.get_by_label('Tìm bài trong hàng chờ',exact=True).last
        await search.fill('mua qua pho studio')
        row=p.get_by_test_id('queue-focused-match')
        await expect(row).to_have_accessible_name('Mưa qua phố · Ngân Hà · Studio · Thiếu bản tải')
        assert await p.get_by_text('Cần mạng',exact=False).count()==0
        await row.tap()
        if args.before:
            await p.wait_for_timeout(1250)
            print('BEFORE online stale exact copy',await p.evaluate('[song===held,song.paused,song.hasAttribute("src"),song.currentTime]'),flush=True)
            await p.screenshot(path=args.out/'390-stale-before.png',animations='disabled')
            return
        await expect(p.get_by_text('Bản tải này không còn trên máy.',exact=True).last).to_be_visible()
        assert await p.evaluate("navigator.onLine&&song===held&&song.currentSrc===heldSrc&&!song.paused&&song.currentTime>heldAt")
        await p.screenshot(path=args.out/'390-stale-after.png',animations='disabled')
        print('PASS online pinned replacement rejected, same existing active decoder',flush=True)
        await search.fill('nang cuoi ngay')
        await p.get_by_label('Kết quả tiếp theo',exact=True).last.tap()
        await expect(p.get_by_test_id('queue-match-details')).to_contain_text('5. Nắng cuối ngày')
        await row.tap()
        await p.wait_for_function("song!==held&&!song.paused&&song.currentSrc.startsWith('blob:')&&song.currentTime>.45")
        await p.evaluate('window.pinned=song')
        print('PASS online matching pinned copy plays',flush=True)
        await search.fill('duong vang')
        await expect(p.get_by_test_id('queue-match-details')).to_contain_text('7. Đường vắng')
        await row.tap()
        await p.wait_for_function("song!==pinned&&!song.paused&&song.currentSrc.endsWith('/fixture.wav')&&song.currentTime>.45")
        assert not errors,errors
        print('PASS unpinned direct online audio plays',flush=True)
    except Exception:
        await p.screenshot(path=args.out/'390-pinned-failure.png',animations='disabled')
        raise
    finally:
        await cx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        try: await run(b,a)
        finally: await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true')
    asyncio.run(main(ap.parse_args()))
