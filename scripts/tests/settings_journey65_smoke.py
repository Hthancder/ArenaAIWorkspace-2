"""Settings entry points and persisted choices with synthetic local playback.
python scripts/tests/settings_journey65_smoke.py WEB OUT --chromium CHROMIUM [--baseline] [--override] or --english
"""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from queue_continuity45_smoke import player
from library_download_continuity_smoke import SCALE


async def visit(b, a, width):
    ctx, p, errors = await player(b, a.root.resolve(), width)
    p.set_default_timeout(30000)
    tag = p.get_by_test_id
    field = lambda t: p.get_by_label(t, exact=True).last
    bttn = lambda t: p.get_by_role('button', name=t, exact=True).last
    text = lambda t: p.get_by_text(t, exact=True).last
    search = p.get_by_placeholder('Tìm cài đặt')
    expect.set_options(timeout=14000)
    async def shot(name):
        await p.wait_for_timeout(400)
        await p.screenshot(path=a.out / f'{width}-{name}.png')
        assert not errors, errors
    async def open_settings():
        await p.get_by_role('tab', name='HolySic', exact=True).tap()
        await search.wait_for()
    async def open_page(term, name):
        await search.fill(term)
        await bttn(name).tap()
        await bttn('Cài đặt').wait_for()
    async def prefs(**values):
        await p.wait_for_function("""values=>{
          const s = JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
          return Object.entries(values).every(([k,v])=>s[k] === v);
        }""", arg=values)
    async def center(node):
        await node.evaluate("e=>e.scrollIntoView({block:'center'})")
        await p.wait_for_timeout(160)
    async def clipped(node):
        return await node.evaluate("""e=>[...e.querySelectorAll('[dir=auto]')].filter(t=>t.textContent.trim()
          && t.clientWidth>0 && t.scrollWidth>t.clientWidth+1).map(t=>[t.textContent,t.clientWidth,t.scrollWidth])""")
    async def looks():
        return await p.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks||{}""")
    try:
        await p.evaluate("""light=>{
          const key='@holysic/preferences_v1';
          localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),
            launchAnimation:'off',motionTabs:false,themeMode:light?'light':'dark',
            settingsMode:'basic',musicVideo:false,appBackdrop:'plain',appOrbParticles:false,
            videoQuality:1080,mvSaveQuality:0,motionFx:'medium',profileName:'Minh'}))
        }""", width == 390)
        if a.english:
            await p.evaluate("""()=>{
              const key='@holysic/preferences_v1';
              localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),
                language:'en',accentColor:'#FBBF24',musicColorMode:'theme'}));
            }""")
            await p.reload(wait_until='domcontentloaded')
            search = p.get_by_placeholder('Search settings')
            await open_settings()
            await search.fill('after vocals')
            row = tag('setting-row-player')
            for _ in range(4):
                await p.keyboard.press('Tab')
                if await row.evaluate('e=>e===document.activeElement'):
                    break
            await expect(row).to_be_focused()
            await p.keyboard.press('Enter')
            await expect(tag('ending-vocalTail')).to_have_attribute('aria-selected','true')
            await p.set_viewport_size({'width':568,'height':320})
            await tag('ending-vocalTail-line').tap()
            await shot('en-ending')
            editor = tag('ending-options-scroll')
            available = await editor.evaluate('e=>e.clientHeight')
            assert available >= 90, available
            await p.keyboard.press('Escape')
            await expect(search).to_have_value('after vocals')
            await expect(row).to_be_focused()
            assert not (await looks()).get('global')
            ratios = []
            for term, page in [('tilt','motion'), ('offline copies','video'),
                               ('cover depth','backdrop'), ('language','language')]:
                await search.fill(term)
                await tag('setting-row-'+page).tap()
                back = tag('settings-back')
                await back.locator('..').evaluate(SCALE)
                await tag('settings-page-'+page).evaluate(SCALE)
                await shot('en-'+page+'-wide')
                gap = await back.evaluate("""e=>e.nextSibling.getBoundingClientRect().left-e.getBoundingClientRect().right""")
                assert gap >= 8, (term,gap)
                active = tag('settings-page-'+page).locator('[role="tab"][aria-selected="true"], [role="radio"][aria-checked="true"]').first
                ratio = await active.evaluate("""e=>{
                  function lum(color) {
                    const [r,g,b] = color.match(/[0-9.]+/g).map(v=>Number(v)/255)
                      .map(v=>v<=0.04045?v/12.92:Math.pow((v+0.055)/1.055,2.4));
                    return .2126*r+.7152*g+.0722*b;
                  }
                  const bg = getComputedStyle(e).backgroundColor;
                  if (!bg.startsWith('rgb(')) return -1;
                  const base=lum(bg), ink=lum(getComputedStyle(e.querySelector('[dir=auto]')).color);
                  return (Math.max(base,ink)+.05)/(Math.min(base,ink)+.05);
                }""")
                assert ratio >= 4.5, (term, ratio)
                ratios.append(round(ratio,2))
                if page=='language':
                    await p.set_viewport_size({'width':width, 'height':568 if width==320 else 844})
                    await shot('en-language')
                    en=p.get_by_role('radio',name='English',exact=True)
                    vi=p.get_by_role('radio',name='Tiếng Việt',exact=True)
                    await expect(en).to_have_attribute('aria-checked','true')
                    await tag('settings-page-language').evaluate("""e=>{
                        window.picks=0;e.addEventListener('click',()=>window.picks++,true);
                    }""")
                    await vi.focus()
                    await p.keyboard.down('Space')
                    await en.focus()
                    await p.keyboard.up('Space')
                    assert await p.evaluate('picks===0')
                    await vi.focus()
                    await p.keyboard.down('Space')
                    await p.keyboard.down('Space')
                    assert await p.evaluate('picks===0')
                    await p.keyboard.up('Space')
                    await expect(vi).to_have_attribute('aria-checked','true')
                    assert await p.evaluate('picks===1')
                    await expect(back).to_have_attribute('aria-label','Cài đặt')
                    await vi.press('ArrowRight')
                    await expect(en).to_have_attribute('aria-checked','true')
                    await expect(back).to_have_attribute('aria-label','Settings')
                await back.tap()
                await expect(search).to_have_value(term)
            print(width, 'PASS English headers, Escape, Space hold/blur, ending height',available,'amber contrast',ratios,flush=True)
            return
        if a.override:
            song = await p.evaluate("""()=>{
              const key='@holysic/preferences_v1';
              const saved=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));
              const song='song:'+saved.queue[saved.index].id;
              localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),
                playerLooks:{[song]:{coverEnd:'ripple',vocalTail:'curtain'}}}));
              return song;
            }""")
            await p.reload(wait_until='domcontentloaded')
            await open_settings()
            await open_page('flagship','Trình phát')
            if a.baseline:
                await center(text('Flagship'))
                await text('Flagship').tap()
            else:
                await tag('settings-style').tap()
            await field('Tùy chỉnh và mẫu').tap()
            await tag('ending-open').tap()
            await tag('ending-coverEnd').tap()
            await tag('ending-coverEnd-iris').tap()
            await shot('override')
            assert (await looks())[song]['coverEnd']=='ripple'
            if a.baseline:
                await expect(tag('ending-override')).to_have_count(0)
                await expect(tag('style-playback-impact')).to_have_count(0)
                print(width, 'R64 missed song-specific override while previewing Everywhere', flush=True)
                return
            await expect(tag('ending-override')).to_contain_text('Gợn sóng')
            await expect(tag('style-playback-impact')).to_contain_text('Bài hát')
            await tag('ending-cancel').tap()
            await bttn('Đóng').tap()
            await tag('settings-ending').tap()
            await tag('ending-vocalTail').tap()
            await tag('ending-vocalTail-line').tap()
            await expect(tag('ending-override')).to_contain_text('Khép màn lời')
            await text('Áp dụng · Toàn ứng dụng').tap()
            await text('Đã lưu · Hoàn tác').wait_for()
            saved = await looks()
            assert saved['global']['vocalTail']=='line'
            assert saved[song]=={'vocalTail':'curtain','coverEnd':'ripple'}
            await text('Đã lưu · Hoàn tác').tap()
            await bttn('Đóng').tap()
            assert not (await looks()).get('global') and (await looks())[song]==saved[song]
            print(width, 'PASS correct scope & override; Apply/Undo leave song-specific choices intact', flush=True)
            return
        await p.reload(wait_until='domcontentloaded')
        await open_settings()
        await open_page('flagship','Trình phát')
        await shot('style')
        label = text('Như lần trước')
        await center(label)
        await shot('minimal')
        print(width, 'minimal label width', await label.evaluate('e=>[e.clientWidth,e.scrollWidth,e.parentElement.clientHeight]'), flush=True)
        if not a.baseline:
            assert await label.evaluate('e=>e.clientWidth===e.scrollWidth && e.parentElement.clientHeight>=44')
            group = p.get_by_role('radiogroup', name='Khi mở trình phát')
            await group.get_by_role('radio', name='Như lần trước').press('ArrowRight')
            await expect(group.get_by_role('radio', name='Đầy đủ')).to_be_focused()
            await prefs(minimalOpen='full')
            await group.get_by_role('radio', name='Đầy đủ').press('End')
            await prefs(minimalOpen='minimal')
            await tag('settings-page-player').evaluate(SCALE)
            await center(group)
            await shot('minimal-large')
            assert not await clipped(tag('settings-page-player')), await clipped(tag('settings-page-player'))
            await group.get_by_role('radio', name='Tối giản').press('Home')
            await prefs(minimalOpen='last')
        await bttn('Cài đặt').tap()
        await open_page('nghieng','Chiều sâu & chuyển động')
        await shot('motion')
        await bttn('Cài đặt').tap()
        await open_page('luu mv','Video âm nhạc')
        await shot('video')
        if not a.baseline:
            saved = tag('mv-save-quality-480')
            await expect(saved).to_be_visible()
            await expect(tag('mv-save-quality-0')).to_have_attribute('aria-checked','true')
            await center(saved)
            await saved.tap()
            await prefs(mvSaveQuality=480, videoQuality=1080, musicVideo=False)
            await tag('settings-page-video').evaluate(SCALE)
            await center(saved)
            await shot('video-large')
            assert not await clipped(tag('settings-page-video')), await clipped(tag('settings-page-video'))
            await p.set_viewport_size({'width':568,'height':320})
            await saved.press('ArrowRight')
            await prefs(mvSaveQuality=720)
            await tag('mv-save-quality-720').press('ArrowLeft')
            await prefs(mvSaveQuality=480)
            await shot('video-wide')
            await p.set_viewport_size({'width':width,'height':568 if width==320 else 844})
        await bttn('Cài đặt').tap()
        await open_page('karaoke','Lời bài hát')
        await shot('lyrics')
        await bttn('Cài đặt').tap()
        await search.fill('chuyen canh cuoi bai')
        await shot('ending-query')
        if a.baseline:
            await expect(bttn('Trình phát')).to_have_count(0)
            print(width, 'R64: Basic had no way to find end effects', flush=True)
            return
        row = tag('setting-row-player')
        await row.tap()
        await tag('ending-editor').wait_for()
        await shot('ending-open')
        await tag('ending-vocalTail').tap()
        await tag('ending-vocalTail-line').tap()
        await tag('ending-coverEnd').tap()
        await tag('ending-coverEnd-ripple').tap()
        await shot('ending-draft')
        await tag('ending-cancel').tap()
        assert not (await looks()).get('global')
        await expect(search).to_have_value('chuyen canh cuoi bai')
        await row.tap()
        await tag('ending-vocalTail').tap()
        await expect(tag('ending-vocalTail-inherit')).to_have_attribute('aria-checked','true')
        await tag('ending-coverEnd').tap()
        await expect(tag('ending-coverEnd-inherit')).to_have_attribute('aria-checked','true')
        await tag('ending-coverEnd-iris').tap()
        await text('Áp dụng · Toàn ứng dụng').tap()
        await text('Đã áp dụng · Hoàn tác').wait_for()
        await shot('ending-undo')
        assert (await looks())['global']['coverEnd']=='iris'
        await text('Đã áp dụng · Hoàn tác').tap()
        await bttn('Đóng').tap()
        assert not (await looks()).get('global')
        await expect(search).to_have_value('chuyen canh cuoi bai')
        for term, phase in [('khép màn lời','vocalTail'),('het bai','coverEnd')]:
            await search.fill(term)
            await row.tap()
            await expect(tag('ending-'+phase)).to_have_attribute('aria-selected','true')
            await shot('search-'+phase)
            await tag('ending-cancel').tap()
            await expect(search).to_have_value(term)
        await open_page('hieu ung mo app','Chiều sâu & chuyển động')
        await expect(tag('settings-scope-launch')).to_have_attribute('aria-selected','true')
        await expect(tag('motion-preview')).to_have_count(0)
        await shot('launch')
        await field('Tên của bạn').fill('Bình An')
        await tag('settings-scope-launch').press('ArrowLeft')
        await prefs(profileName='Bình An')
        await expect(tag('settings-scope-motion')).to_be_focused()
        await expect(tag('motion-preview')).to_be_visible()
        await shot('motion-arrow')
        await bttn('Cài đặt').tap()
        await search.fill('flagship')
        await search.press('Tab')
        for _ in range(3):
            if await row.evaluate('e=>e===document.activeElement'):
                break
            await p.keyboard.press('Tab')
        await expect(row).to_be_focused()
        await p.keyboard.press('Enter')
        await expect(tag('settings-back')).to_be_focused()
        await p.keyboard.press('Enter')
        await expect(row).to_be_focused()
        await expect(search).to_have_value('flagship')
        await open_page('flagship','Trình phát')
        await tag('settings-ending').tap()
        await tag('ending-vocalTail').tap()
        await tag('ending-vocalTail-curtain').tap()
        await tag('ending-cancel').tap()
        await expect(tag('settings-ending')).to_be_visible()
        assert not (await looks()).get('global')
        await bttn('Cài đặt').tap()
        await open_page('anh sang','Nền & hiệu ứng')
        await tag('settings-scope-player').press('ArrowRight')
        await expect(tag('settings-scope-cover')).to_be_focused()
        await tag('settings-light-mirror').tap()
        await prefs(fullCoverEffect='mirror')
        await p.reload(wait_until='domcontentloaded')
        await open_settings()
        await open_page('saved video quality','Video âm nhạc')
        await expect(tag('mv-save-quality-480')).to_have_attribute('aria-checked','true')
        await bttn('Cài đặt').tap()
        await open_page('reflection','Nền & hiệu ứng')
        await expect(tag('settings-light-mirror')).to_have_attribute('aria-checked','true')
        await prefs(profileName='Bình An',musicVideo=False,fullCoverEffect='mirror',mvSaveQuality=480,videoQuality=1080)
        print(width, 'PASS Basic VI/EN shortcuts, cancel/apply/undo, touch, arrows, 2x, reload', flush=True)
    except Exception:
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(exist_ok=True, parents=True)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(executable_path=a.chromium, args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.width:
            await visit(b,a,width)
        await b.close()


if __name__ == '__main__':
    p = argparse.ArgumentParser()
    p.add_argument('root', type=Path)
    p.add_argument('out', type=Path)
    p.add_argument('--chromium', required=True)
    p.add_argument('--width', type=int, nargs='+', default=[320,390])
    p.add_argument('--english', action='store_true', help='English narrow layout, amber contrast, keyboard hold and release')
    p.add_argument('--override', action='store_true', help='Exercise an existing track-specific override while editing Everywhere')
    p.add_argument('--baseline', action='store_true')
    args=p.parse_args()
    if args.english and (args.baseline or args.override):
        p.error('--english requires the current build and cannot be combined with --override')
    asyncio.run(main(args))
