"""Real Player, library and fullscreen MV paths against synthetic local media."""
import argparse,asyncio,os,re,sys,tempfile
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import urlsplit
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS80_FIXTURES',str(Path(__file__).parent)))
from mv_transfer69_smoke import Source,STUDIO,LIVE,fixture
from swipe79 import SETUP

async def trial(pw,a,clip,mode):
    source=Source(clip,clip,'switch')
    source.host='http://localhost:9173'
    with tempfile.TemporaryDirectory() as profile:
        c,p=await source.launch(pw,SimpleNamespace(chromium=a.chromium,root=a.app.resolve(),width=390),profile)
        p.set_default_timeout(12000)
        await p.add_init_script('('+SETUP+')()')
        await p.evaluate("""mode=>{
          const key='@holysic/preferences_v1', old=JSON.parse(localStorage[key]);
          localStorage[key]=JSON.stringify({...old,resumeQueue:false,openPlayerOnPlay:false,videoAutoPlay:!mode.startsWith('manual'),
            videoAmbientApp:mode==='ambient',pipVideo:mode==='pip',pipLyrics:true,pipCaptionPosition:'below'});
        }""",mode)
        await p.reload()
        t=p.get_by_test_id
        async def click(el):
            await el.wait_for(state='visible');await el.tap()
        paths=lambda id:[r for r in source.remote if r=='/streams/'+id or id in r and r.endswith('.mp4')]
        async def current(id):
            await p.wait_for_function("""id=>videos().some(([h,t,u,paused])=>h>=480&&t>.02&&u.includes(id)&&!paused)""",arg=id,timeout=16000)
        try:
            await click(p.get_by_role('tab',name='Thư viện',exact=True))
            await click(p.get_by_role('button',name='Đã tải',exact=True))
            initial='Phố sau mưa (Live)' if mode=='manual-full' else 'Phố sau mưa'
            await click(t('download-list').get_by_text(initial,exact=True))
            await p.wait_for_function('tunes.length===1&&!tunes[0].paused&&tunes[0].currentTime>.25')
            assert await p.evaluate('tone()')==(330 if mode=='manual-full' else 220)
            await p.evaluate('window.firstTune=tunes[0]')
            await expect(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True)).to_have_count(0)
            if mode=='ambient':
                await p.wait_for_function("""id=>videos().some(([h,t,u])=>h>=480&&u.includes(id))""",arg=STUDIO)
                assert paths(STUDIO) and await p.evaluate('tone()')==220,source.remote
                print('OPTED_IN_APP_AMBIENT_READY_WITHOUT_OPENING_PLAYER',source.remote,flush=True)
                return
            if mode=='manual-full':
                await click(t('mini-player-open'))
                await click(p.get_by_role('button',name='Phát MV',exact=True).last)
                await current(LIVE)
                await click(p.get_by_role('button',name='Tuỳ chọn bài hát',exact=True).last)
                await click(p.get_by_text('Toàn màn hình',exact=True).last)
                await expect(p.get_by_role('button',name='Thu nhỏ',exact=True).last).to_be_visible()
                await click(p.get_by_role('button',name='Bài tiếp',exact=True).last)
                await p.wait_for_function('tunes.length===2&&!tunes[1].paused')
                await current(STUDIO)
                assert await p.evaluate('tone()')==220
                print('MANUAL_FULLSCREEN_CONTINUES_TO_EXACT_NEXT',source.remote,flush=True)
                return
            if mode=='manual':
                close=p.get_by_role('button',name='Thu nhỏ trình phát',exact=True)
                play_mv=p.get_by_role('button',name='Phát MV',exact=True).last
                await click(t('mini-player-open'))
                await expect(play_mv).to_be_visible()
                assert not source.remote,source.remote
                await click(play_mv)
                await current(STUDIO)
                assert await p.evaluate('firstTune===tunes[0]&&!firstTune.paused')
                if not a.before:
                    requests=list(source.remote)
                    await click(close)
                    await expect(close).to_have_count(0)
                    await p.wait_for_function('videos().every(row=>row[3])')
                    await click(t('mini-player-open'))
                    await current(STUDIO)
                    assert source.remote==requests and await p.evaluate('firstTune===tunes[0]&&tunes.length===1')
                await click(close)
                await expect(close).to_have_count(0)
                await click(t('download-list').get_by_text('Phố sau mưa (Live)',exact=True))
                await p.wait_for_function('tunes.length===2&&!tunes[1].paused')
                await p.wait_for_timeout(950)
                assert not paths(LIVE),source.remote
                saved=len(source.remote)
                await click(t('download-list').get_by_text('Phố sau mưa',exact=True))
                await p.wait_for_function('tunes.length===3&&!tunes[2].paused')
                await p.wait_for_timeout(2300)
                hidden=source.remote[saved:]
                print('MANUAL_AUTO_OFF_REPLAY_REQUESTS',hidden,flush=True)
                if a.before:
                    assert hidden and any(STUDIO in x for x in hidden),source.remote
                    return
                assert not hidden,source.remote
                assert await p.evaluate('tone()')==220
                await click(t('mini-player-open'))
                await expect(play_mv).to_be_visible()
                assert not source.remote[saved:],source.remote
                await click(play_mv)
                await current(STUDIO)
                assert await p.evaluate('tunes.length===3&&!tunes[2].paused&&tunes[2].disruptions.length===0')
                print('ONLY_A_FRESH_MANUAL_TAP_OPENS_THIS_OCCURRENCE',flush=True)
                return
            # Allow the old eight-second lookahead to run before taking the census.
            await p.wait_for_timeout(8700 if mode=='audio' else 1900)
            before=list(source.remote)
            print('AUDIO_ONLY_LIBRARY_REQUESTS',before,await p.evaluate('mediaStatus()'),flush=True)
            if a.before:
                assert paths(STUDIO),source.remote
                assert any(x.endswith('.mp4') for x in paths(STUDIO)),source.remote
                return
            assert before==[],before
            await click(t('mini-player-open'))
            await current(STUDIO)
            assert await p.evaluate('firstTune===tunes[0]&&tunes.length===1&&!firstTune.paused&&firstTune.disruptions.length===0')
            opened=list(source.remote)
            assert paths(STUDIO),opened
            await click(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True))
            await expect(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True)).to_have_count(0)
            await expect(t('mini-player-open')).to_be_visible()
            await p.wait_for_function('videos().every(row=>row[3])',timeout=6000)
            if mode=='pip':
                await click(t('mini-player-open'))
                await current(STUDIO)
                # The existing on-screen turn into native Document PiP (no mock window).
                pip=p.get_by_role('button',name='Mở cửa sổ nổi (PiP)',exact=True).last
                await pip.wait_for(state='visible')
                async with c.expect_page(timeout=16000) as newwin:await pip.tap()
                win=await newwin.value
                await win.locator('.stage canvas').last.wait_for(timeout=18000)
                start=await p.evaluate('firstTune.currentTime')
                await click(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True))
                await expect(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True)).to_have_count(0)
                await current(STUDIO)
                await p.wait_for_function('t=>firstTune.currentTime>t+1',arg=start)
                assert not paths(LIVE)
                await click(t('download-list').get_by_text('Phố sau mưa (Live)',exact=True))
                await p.wait_for_function('tunes.length===2&&!tunes[1].paused')
                await current(LIVE)
                assert await p.evaluate('tone()')==330
                assert await win.locator('.stage canvas').count()>=1
                print('PIP_CONTINUES_AFTER_MINIMIZE_AND_NEXT',source.remote,flush=True)
                await win.close()
                return
            await click(t('mini-player-open'))
            await current(STUDIO)
            assert source.remote==opened,(opened,source.remote)
            await click(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True))
            await expect(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True)).to_have_count(0)
            await expect(t('mini-player-open')).to_be_visible()
            await click(t('download-list').get_by_text('Phố sau mưa (Live)',exact=True))
            await p.wait_for_function('tunes.length===2&&!tunes[1].paused')
            assert await p.evaluate('tone()')==330
            await p.wait_for_timeout(1250)
            assert not paths(LIVE),source.remote
            await click(t('mini-player-open'))
            await current(LIVE)
            assert paths(LIVE),source.remote
            assert await p.evaluate('tunes.length===2&&!tunes[1].paused&&tunes[1].disruptions.length===0')
            assert not source.errors,source.errors
            print('OPEN_REOPEN_NEXT_AND_EXACT_AUDIO_OK',opened,source.remote,flush=True)
        except Exception:
            print('TRACE',mode,source.remote,source.errors,await p.evaluate('[mediaStatus(),videos()]'),flush=True)
            print((await p.locator('body').inner_text())[-1100:],flush=True)
            raise
        finally:
            await c.close()

async def main(a):
    # Simulated 480p MP4 delivered by the fixture. No actual provider traffic.
    clip=fixture('854x480')
    async with async_playwright() as pw:
        for m in a.modes.split(','):await trial(pw,a,clip,m)
p=argparse.ArgumentParser()
p.add_argument('app',type=Path)
p.add_argument('--chromium',type=Path,required=True)
p.add_argument('--modes',default='audio')
p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
