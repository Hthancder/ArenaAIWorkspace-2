"""Real cover failures and fixed-hue listening controls, with no network."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f

base=f.BASE
async def run(b,a,mode):
    f.BASE=base.replace("put('preferences',prefs);","prefs.musicColorMode='art';put('preferences',prefs);")
    if mode in ('missing','broken','fixed-broken'):
        source="''" if mode=='missing' else "'data:image/png;base64,AAAA'"
        # Keep other recordings' exact covers different. One decode failure
        # is not the next track's palette or a blanket source failure.
        f.BASE=f.BASE.replace('artworkUrl:covers[i%4]',f'artworkUrl:i===3?{source}:covers[i%4]')
    if mode.startswith('fixed-'):
        f.BASE=f.BASE.replace("prefs.musicColorMode='art';","prefs.musicColorMode='art';prefs.accentColor='#2184e8';")
    c,p,e=await f.player(b,a,390)
    try:
        await p.evaluate('song.playbackRate=.2;song.currentTime=6')
        await p.wait_for_timeout(700)
        pause=f.label(p,'Tạm dừng')
        color=await pause.evaluate('e=>getComputedStyle(e).backgroundColor')
        shell=p.get_by_test_id('player-sleeve')
        await expect(shell.get_by_test_id('sound-print')).to_have_count(int(mode in ('missing','broken','fixed-broken')))
        await f.shot(p,a,f'sleeve-{mode}')
        await f.keep_sound(p)
        await f.label(p,'Thu nhỏ trình phát').tap()
        await expect(p.get_by_test_id('mini-player-open')).to_be_visible()
        await f.same_sound(p)
        await f.shot(p,a,f'mini-{mode}')
        assert not e,e
        print('ART_COLOR',mode,color,flush=True)
        return color
    finally:await c.close()

async def main():
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
    a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as v:
        b=await v.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        colors={k:await run(b,a,k) for k in ('missing','broken','original','fixed-broken','fixed-original')}
        await b.close()
    assert colors['missing']!=colors['original'],colors
    if a.before:
        assert colors['missing']!=colors['broken'],colors
        assert colors['fixed-original']==colors['original'],colors
    else:
        assert colors['missing']==colors['broken'],colors
        assert colors['fixed-original']==colors['fixed-broken']!=colors['original'],colors
    print('ART79_PASS',colors,flush=True)
if __name__=='__main__':asyncio.run(main())
