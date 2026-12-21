"""Check the original Mesh choice and existing framing preferences via Settings."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SCALE
from queue_continuity45_smoke import player

async def run(b,a):
    ctx,p,errors=await player(b,a.web.resolve(),390)
    try:
        k='@holysic/preferences_v1'
        await p.evaluate("""k=>localStorage.setItem(k,JSON.stringify({
            ...JSON.parse(localStorage[k]),ambientIntroduced:false,playerBackground:'APPLE_MUSIC',
            mvFullFit:'contain',mvLandscapeFit:'inherit',musicVideo:false,
            language:'vi',lyricsEffect:'typewriter',hiddenLyricEffects:['focus'],onboarded:true,
        }))""",k)
        await p.reload(wait_until='commit')
        await p.wait_for_function("JSON.parse(localStorage['@holysic/preferences_v1']).ambientIntroduced===true")
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        s=p.get_by_role('textbox',name='Tìm cài đặt')
        await s.fill('đan màu')
        await p.get_by_test_id('setting-row-backdrop').press('Enter')
        mesh=p.get_by_test_id('settings-light-APPLE_MUSIC')
        await mesh.wait_for()
        await p.screenshot(path=a.out/'legacy-mesh.png')
        checked=await mesh.get_attribute('aria-checked')
        print('R88_MESH_SAVED_CHOICE_CHECKED',checked,flush=True)
        if a.before:
            assert checked=='false'
            await p.get_by_test_id('settings-back').press('Enter')
            await s.fill('khung ngang')
            await expect(p.get_by_test_id('setting-row-video')).to_have_count(0)
            await p.screenshot(path=a.out/'fit-search.png')
            return
        assert checked=='true'
        await p.get_by_test_id('settings-back').press('Enter')
        await expect(s).to_have_value('đan màu')
        await s.fill('khung ngang')
        await p.get_by_test_id('setting-row-video').press('Enter')
        fit=p.get_by_test_id('settings-mv-fit-panel')
        await fit.wait_for()
        await expect(p.get_by_test_id('mv-fit-landscape-inherit')).to_have_attribute('aria-checked','true')
        await p.get_by_test_id('mv-fit-portrait-cover').press('Enter')
        await expect(p.get_by_test_id('mv-fit-landscape-inherit')).to_have_attribute('aria-checked','true')
        await p.get_by_test_id('mv-fit-landscape-contain').focus()
        await p.keyboard.press('Space')
        await expect(p.get_by_test_id('mv-fit-landscape-contain')).to_have_attribute('aria-checked','true')
        await p.screenshot(path=a.out/'fit-phone.png')
        await p.set_viewport_size({'width':568,'height':320})
        await fit.evaluate(SCALE)
        await p.get_by_test_id('mv-fit-landscape-inherit').focus()
        await p.wait_for_function("""() => {
            const n=document.querySelector('[data-testid=mv-fit-landscape-inherit]');
            const rect=n?.getBoundingClientRect(),dock=document.querySelector('[data-testid=app-bottom-dock]');
            if(!rect)return false;
            const at=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
            return n.contains(at)&&(!dock||rect.y+rect.height/2<dock.getBoundingClientRect().top);
        }""")
        await p.screenshot(path=a.out/'fit-wide.png')
        await p.get_by_test_id('mv-fit-landscape-inherit').press('Enter')
        await p.wait_for_function("""() => {
            const p=JSON.parse(localStorage['@holysic/preferences_v1']);
            return p.playerBackground==='APPLE_MUSIC'&&p.mvFullFit==='cover'&&p.mvLandscapeFit==='inherit';
        }""")
        await p.get_by_test_id('settings-back').press('Enter')
        await s.fill('video âm nhạc')
        await p.get_by_test_id('setting-row-video').press('Enter')
        await p.get_by_role('switch',name='Video âm nhạc',exact=True).click()
        await p.get_by_role('button',name='Hình sớm hơn 0,05 giây',exact=True).evaluate(
          "e=>{for(let i=0;i<8;i++)e.click()}")
        await p.wait_for_function("JSON.parse(localStorage['@holysic/preferences_v1']).mvOffsetAll===400")
        print('R88_SETTINGS_EIGHT_VIDEO_STEPS_ACCUMULATED',flush=True)
        await p.get_by_test_id('settings-back').press('Enter')
        await s.fill('mua chu')
        await p.get_by_test_id('setting-row-lyrics').press('Enter')
        await p.get_by_test_id('style-classic-group').wait_for()
        await expect(p.get_by_test_id('lyric-rain')).to_be_visible()
        await expect(p.get_by_test_id('lyric-focus')).to_have_count(0)
        await p.keyboard.press('Escape')
        await p.get_by_test_id('settings-lyrics-style').wait_for()
        p0=await p.evaluate("JSON.parse(localStorage['@holysic/preferences_v1'])")
        assert p0['lyricsEffect']=='typewriter' and p0['hiddenLyricEffects']==['focus'],p0
        assert not errors,errors
        print('R88_SETTINGS_RESTORES_REACH_WITHOUT_DUPLICATE_OR_REMAP',flush=True)
    finally:await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        await run(b,a)
        await b.close()
if __name__=='__main__':
    q=argparse.ArgumentParser();q.add_argument('web',type=Path);q.add_argument('out',type=Path)
    q.add_argument('--chromium',required=True);q.add_argument('--before',action='store_true')
    asyncio.run(main(q.parse_args()))
