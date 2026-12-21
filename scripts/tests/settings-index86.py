import argparse, asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from queue_continuity45_smoke import player
from library_download_continuity_smoke import SCALE

async def run(b,a,width):
    ctx,p,errors=await player(b,a.web.resolve(),width)
    height=568 if width==320 else 844
    prefs='@holysic/preferences_v1'
    await p.evaluate("""([key,light])=>localStorage.setItem(key,JSON.stringify({
        ...JSON.parse(localStorage.getItem(key)),settingsMode:'basic',
        themeMode:light?'light':'dark',launchAnimation:'off',appBackdrop:'plain',
        motionFx:'off',profileName:'Minh'}))""",[prefs,width==390])
    await p.reload(wait_until='commit')
    await p.get_by_role('tab',name='HolySic',exact=True).tap()
    search=p.get_by_role('textbox',name='Tìm cài đặt')
    await expect(search).to_be_visible()
    await p.wait_for_timeout(300)
    await p.screenshot(path=a.out/f'{width}-first.png')
    row=p.get_by_test_id('setting-row-player')
    video=p.get_by_test_id('setting-row-video')
    depth=p.get_by_test_id('setting-row-motion')
    mode=p.get_by_role('button',name='Cài đặt nâng cao',exact=True)
    full=p.get_by_role('tab',name='Đầy đủ',exact=True) if a.before else mode
    basic=p.get_by_role('tab',name='Gọn',exact=True) if a.before else mode
    if not a.before:
        await expect(mode).to_have_attribute('aria-expanded','false')
        box=await search.bounding_box()
        await p.touchscreen.tap(box['x']+17,box['y']+box['height']/2)
        await expect(search).to_be_focused()
        await search.blur()
    first=await row.bounding_box()
    print('SETTINGS',width,'first Player row y',round(first['y'],1),flush=True)
    await expect(video).to_have_count(0)
    await full.press('Enter')
    if not a.before: await expect(mode).to_have_attribute('aria-expanded','true')
    await expect(video).to_be_visible()
    await expect(depth).to_be_visible()
    await p.screenshot(path=a.out/f'{width}-full.png')
    await basic.press('Enter')
    await expect(video).to_have_count(0)
    assert await p.evaluate('JSON.parse(localStorage.getItem("@holysic/preferences_v1")).settingsMode')=='basic'
    await search.fill('độ nét khi lưu mv')
    await expect(video).to_be_visible()
    await video.press('Enter')
    await p.get_by_test_id('settings-page-video').wait_for()
    await p.set_viewport_size({'width':568,'height':320})
    back=p.get_by_test_id('settings-back')
    await back.locator('..').evaluate(SCALE)
    await p.screenshot(path=a.out/f'{width}-wide.png')
    await back.press('Enter')
    await expect(search).to_have_value('độ nét khi lưu mv')
    await expect(video).to_be_focused()
    await p.get_by_role('button',name='Xoá',exact=True).tap()
    await expect(search).to_be_empty()
    await expect(video).to_have_count(0)
    await p.set_viewport_size({'width':width,'height':height})
    assert not errors,errors
    print('PASS Basic/Everything, search hidden advanced page, Back exact match and keyboard',width,flush=True)
    await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true');a=ap.parse_args();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:
            for w in (320,390):await run(b,a,w)
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
