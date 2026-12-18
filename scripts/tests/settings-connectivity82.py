"""Real Settings navigation while offline; same local audio and no title occlusion."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

async def run(browser,a,width):
    f.SEED=SEED.replace("  put('preferences',prefs);","""
      put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
        firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
      put('preferences',prefs);
    """)
    c,p,errors=await f.player(browser,a.app.resolve(),width,online=False,timeout=12000)
    t=p.get_by_test_id
    try:
        await p.evaluate('window.myOriginal=song')
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        await t('setting-row-player').tap()
        title=p.get_by_role('heading',name='Trình phát',exact=True).first
        await expect(title).to_be_visible()
        await t('settings-player-rail').wait_for()
        await p.wait_for_function('''()=>{
          const panel=document.querySelector('[data-testid="settings-page-player"]');
          return panel&&Number(getComputedStyle(panel).opacity)>.97;
        }''')
        mask=await title.evaluate('''node=>{
          const r=node.getBoundingClientRect(), x=r.x+r.width/2;
          return [.12,.32,.55,.8].map(f=>{
            const el=document.elementFromPoint(x,r.y+r.height*f);
            return el?.closest('[role="alert"]')?.textContent||null;
          });
        }''')
        if a.before:
            assert any(m and 'Ngoại tuyến' in m for m in mask),mask
            await p.screenshot(path=a.out/f'{width}-settings-before.png',animations='disabled')
            print('R81_OFFLINE_BANNER_COVERS_PLAYER_SETTINGS_TITLE',width,mask,flush=True)
            return
        assert not any(mask),mask
        opt=t('settings-network-header')
        await expect(opt).to_have_accessible_name('Ngoại tuyến. Nhạc đã tải vẫn phát.')
        await expect(t('settings-back')).to_be_visible()
        await p.screenshot(path=a.out/f'{width}-settings-after.png',animations='disabled')
        await t('settings-back').tap()
        await expect(t('settings-network-search')).to_be_visible()
        field=p.get_by_role('textbox',name='Tìm cài đặt',exact=True)
        await field.tap();await field.fill('phổ nhạc')
        await expect(field).to_be_focused()
        await expect(t('settings-results')).to_be_visible()
        await p.evaluate("fixtureOnline=true;window.dispatchEvent(new Event('online'))")
        await expect(t('settings-network-search')).to_have_count(0)
        assert await p.evaluate("song===myOriginal&&!myOriginal.paused") and not errors,errors
        print('INLINE_SETTINGS_KEEPS_TITLE_BACK_SEARCH_AND_AUDIO',width,mask,flush=True)
    except Exception:
        await p.screenshot(path=a.out/f'{width}-settings-error.png',animations='disabled')
        print((await p.locator('body').inner_text())[-1200:],errors,flush=True)
        raise
    finally:
        await c.close()

SEED=f.SEED
async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as api:
        b=await api.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        for width in map(int,a.widths.split(',')):await run(b,a,width)
        await b.close()

p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--widths',default='320,390');p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
