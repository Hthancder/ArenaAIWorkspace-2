"""Space toggles only the focused switch, not playback or another switch."""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from player_rail65_smoke import seed, enter_cover
import player_fixture61 as fixture

async def run(browser, args):
    seed('dark')
    ctx,page,errors=await fixture.player(browser,args.web.resolve(),390,timeout=30000)
    page.set_default_timeout(6800)
    modal=page.get_by_role('dialog').last
    async def probe(label):
        target=modal.get_by_role('switch',name=label,exact=True).last
        before=await target.get_attribute('aria-checked')
        assert before in ('true','false'),label
        opposite='true' if before=='false' else 'false'
        await target.focus()
        await page.keyboard.down('Space')
        await page.keyboard.press('Tab')
        await page.keyboard.up('Space')
        await expect(target).to_have_attribute('aria-checked',before)
        await target.focus()
        await page.keyboard.down('Space')
        await page.keyboard.down('Space')
        await expect(target).to_have_attribute('aria-checked',before)
        await page.keyboard.up('Space')
        await expect(target).to_have_attribute('aria-checked',opposite)
        await target.press('Enter')
        await expect(target).to_have_attribute('aria-checked',before)
        assert await page.evaluate('song===original&&!song.paused&&starts===count')
        print('PASS',label,'Space once, canceled on Tab, Enter restores, same playing audio')
    try:
        await page.wait_for_timeout(440)
        await page.evaluate('window.original=song; window.count=starts')
        await probe('Trộn bài')
        await probe('Giao diện tối giản')
        await enter_cover(page)
        await page.keyboard.press('Tab')
        await probe('Phụ đề lời bài hát')
        assert not errors,errors
    except Exception:
        await page.screenshot(path=args.out/'error.png')
        raise
    finally:
        await ctx.close()

async def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('web',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--chromium',required=True)
    args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=str(Path(args.chromium).resolve()),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:await run(browser,args)
        finally:await browser.close()

if __name__=='__main__':asyncio.run(main())
