"""Open the real Style Studio, not a mock. R85 keeps preview in a short split."""
import argparse,asyncio,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as fixture
from player_fixture61 import player
from library_download_continuity_smoke import SCALE
fixture.SEED=fixture.SEED.replace("  put('preferences',prefs);","  put('preferences',prefs);put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});")

async def run(browser,args):
    ctx,p,errors=await player(browser,args.web.resolve(),390,timeout=18000)
    t=p.get_by_test_id
    label=lambda n:p.get_by_label(n,exact=True).filter(visible=True).last
    try:
        await p.wait_for_function('!song.paused&&song.currentTime>.5')
        await p.evaluate('window.oldStyleSound=song;window.styleStarts=starts')
        await label('Tuỳ chọn bài hát').tap()
        await p.get_by_text('Kiểu',exact=True).filter(visible=True).last.tap()
        heading=p.get_by_text('Kiểu trình phát',exact=True).filter(visible=True).last
        await expect(heading).to_be_visible()
        await p.set_viewport_size({'width':568,'height':320})
        await p.wait_for_timeout(220)
        await p.screenshot(path=args.out/'568-studio.png',animations='disabled')
        controls=label('Tùy chỉnh và mẫu')
        await controls.tap()
        await label('Chọn hiệu ứng cuối bài').scroll_into_view_if_needed()
        await p.screenshot(path=args.out/'568-studio-customize.png',animations='disabled')
        if args.before:
            # R84 preview is a 104px media gradient within the scrolling
            # settings rail, rather than a stable sibling of its scroll area.
            br=await p.evaluate('''()=>{
              const preview=[...document.querySelectorAll('div')].find(e=>e.style.height==='104px'&&e.querySelector('img')&&e.getBoundingClientRect().width>=150);
              if(!preview)return null;
              const r=preview.getBoundingClientRect();return {y:r.y,height:r.height};
            }''')
            print('R84 sample after opening Customize',br,flush=True);return
        br=await t('style-studio-sample').bounding_box()
        print('R85 sample after opening Customize',br,flush=True)

        assert br and br['y']>=0 and br['y']+br['height']<=320 and br['width']>=150,br
        await label('Tùy chỉnh và mẫu').tap()
        await label('Xem tất cả').tap()
        poster=label('Poster')
        await poster.tap()
        scope=p.get_by_label(re.compile('^(Áp dụng cho ·)')).filter(visible=True).last
        await expect(scope).to_be_visible()
        await expect(p.get_by_label(re.compile('^Áp dụng ·')).filter(visible=True).last).to_be_visible()
        before=await p.evaluate('localStorage.getItem("@holysic/preferences_v1")')
        await p.set_viewport_size({'width':320,'height':568})
        await expect(label('Hủy bản thử')).to_be_visible()
        await label('Hủy bản thử').tap()
        assert await p.evaluate('a=>a===localStorage.getItem("@holysic/preferences_v1")',arg=before)
        await label('Tuỳ chọn bài hát').tap()
        await p.get_by_text('Kiểu',exact=True).filter(visible=True).last.tap()
        await label('Xem tất cả').tap()
        poster=label('Poster')
        await p.locator('body').evaluate(SCALE)
        await poster.scroll_into_view_if_needed()
        await poster.focus();await poster.press('Enter')
        apply=p.get_by_label(re.compile('^Áp dụng ·')).filter(visible=True).last
        cancel=label('Hủy bản thử')
        for control in (apply,cancel):
            await expect(control).to_be_in_viewport()
            bound=await control.bounding_box()
            assert bound and bound['width']>=44 and bound['height']>=44,bound
        await apply.focus();await apply.press('Enter')
        await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks['song:itunes-nav61-3']?.style==='POSTER'")
        assert await p.evaluate('''prior=>{
          const old=JSON.parse(prior),fresh=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
          for(const k of ['playerLyricsShortcut','miniPlayerStyle','playerSeekSpectrum','fullCoverEffect','motionFx','themeMode','accentColor'])
            if(old[k]!==fresh[k])return false;
          return true;
        }''',arg=before)
        print('STYLE_EXPLICIT_APPLY_2X_PRESERVES_UNRELATED_SETTINGS',flush=True)
        assert await p.evaluate('song===oldStyleSound && !song.paused && starts===styleStarts')
        assert not errors,errors
        print('STYLE_PREVIEW_STAYS_VISIBLE_IN_SPLIT_AND_DRAFT_SCOPE_SURVIVES_ROTATION',flush=True)
    except:
        await p.screenshot(path=args.out/'studio-error.png',animations='disabled')
        print(errors,(await p.locator('body').inner_text())[-1200:],flush=True);raise
    finally:await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu'])
        await run(b,a);await b.close()

p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
p.add_argument('--before',action='store_true');a=p.parse_args();asyncio.run(main(a))
