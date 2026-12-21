"""Actual R62/R63 Search masthead check; no network outside the fixture."""
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
import argparse
import asyncio
import base64
import json
import mimetypes

from playwright.async_api import async_playwright, expect
from search_editions62_smoke import (HOST, TITLE, APPLE, MEDIA, STUDIO, LIVE, UNAVAILABLE, UNIQUE, SEED)
from download_offline_smoke import fixture


async def run(a):
    _, audio = fixture()
    async with async_playwright() as w:
        b = await w.chromium.launch(executable_path=a.chromium, args=['--disable-gpu', '--disable-dev-shm-usage',
            '--renderer-process-limit=2', '--autoplay-policy=no-user-gesture-required'])
        cases = [('320-dark', 320, 780, 'dark'), ('390-light', 390, 844, 'light'),
            ('568-short', 568, 320, 'dark'), ('320-light-2x', 320, 760, 'light')]
        for name, width, height, theme in cases:
            await case(b, a, name, width, height, theme, audio)
        await b.close()


async def case(b, a, name, width, height, theme, audio):
    c = await b.new_context(viewport=dict(width=width, height=height), has_touch=True,
        reduced_motion='reduce', service_workers='block', color_scheme=theme)
    p = await c.new_page()
    p.set_default_timeout(9500)
    search_calls, errs, media = [], [], []
    p.on('pageerror', lambda e: errs.append(str(e)))
    await c.add_init_script("""window.songs=[];
      const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement&&!songs.includes(this))songs.push(this);
        return play.apply(this,arguments);
      };""")

    async def route(r):
        u = urlsplit(r.request.url)
        args = parse_qs(u.query)
        if u.hostname == 'listen.invalid':
            if u.path == '/seed':
                return await r.fulfill(content_type='text/html', body='<title>Fixture</title>')
            file = (a.web / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if file.is_relative_to(a.web) and file.is_file():
                return await r.fulfill(path=file, content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname == APPLE and u.path == '/search':
            q = args.get('term', [''])[0]
            kind = args.get('entity', [''])[0]
            search_calls.append((q, kind))
            results = [STUDIO, LIVE, UNAVAILABLE, LIVE, UNIQUE] if q == 'canh dong' and kind == 'song' else []
            return await r.fulfill(json={'results': results}, headers={'Access-Control-Allow-Origin': '*'})
        if u.hostname == MEDIA:
            media.append(u.path)
            return await r.fulfill(body=audio, content_type='audio/mpeg', headers={'Access-Control-Allow-Origin': '*'})
        return await r.abort()
    await c.route('**/*', route)
    async def shot(suffix):
        if a.proof:
            a.proof.mkdir(parents=True, exist_ok=True)
            await p.screenshot(path=a.proof / f'{name}-{suffix}.png')
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED, [STUDIO, base64.b64encode(audio).decode()])
        await p.evaluate("""theme=>{const k='@holysic/preferences_v1',base=JSON.parse(localStorage.getItem(k));
            localStorage.setItem(k,JSON.stringify({...base,themeMode:theme,minimalHintSeen:true}));
            const t=Date.now();
            localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({
              schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
              firstSeenAt:t,lastLaunchAt:t,launches:1,notes:[] }));}""", theme)
        await p.goto(HOST, wait_until='domcontentloaded')
        await p.get_by_role('tab', name='Tìm kiếm', exact=True).tap()
        field = p.get_by_test_id('music-search-input')
        scope = p.get_by_test_id('search-scope-menu')
        if name.endswith('2x'):
            # Browser CSS text simulation, not device zoom or iPhone Dynamic Type.
            await p.add_style_tag(content="""
              [data-testid=music-search-input] { font-size:32px!important; }
              [data-testid=search-active-filter] { font-size:26px!important; }
              [data-testid=search-results] [role=heading] { font-size:36px!important; }
              [role=heading]:not([data-testid=search-results] *) { text-size-adjust:200%; }
            """)
        idle = await field.bounding_box()
        await field.tap()
        await expect(field).to_be_focused()
        await field.evaluate('e=>{window.firstSearchInput=e;}')
        await field.press_sequentially('canh dong')
        await expect(field).to_have_value('canh dong')
        assert await field.evaluate('e=>e===window.firstSearchInput')
        await field.press('Enter')
        remote = p.get_by_text(UNIQUE['trackName'], exact=True)
        await expect(remote).to_be_visible()
        saved = p.get_by_test_id('search-device-download').get_by_text(TITLE, exact=True)
        await expect(saved).to_have_count(1)
        search_heading = p.get_by_text('Kết quả bài hát (3)', exact=True)
        await expect(search_heading).to_be_visible()
        if not a.before:
            await expect(p.get_by_role('search', name='Tìm kiếm', exact=True)).to_be_visible()
        await shot('results')
        result = await field.bounding_box()
        scope_box = await scope.bounding_box()
        local = await saved.bounding_box()
        remote_heading = await search_heading.bounding_box()
        values = {'emptyInputY': round(idle['y']), 'inputY': round(result['y']),
          'localY': round(local['y']), 'remoteHeadingY': round(remote_heading['y']),
          'scope': [round(scope_box['width']), round(scope_box['height'])]}
        if name == '568-short':
            geometry = await saved.evaluate('''el=>{const action=el.closest('[data-testid=search-device-download]');
                const r=(action||el).getBoundingClientRect();
                const d=document.querySelector('[data-testid=app-bottom-dock]').getBoundingClientRect();
                return [Math.round(r.top),Math.round(r.bottom),Math.round(d.top)];}''')
            values['localTargetVsDock']=geometry
            if not a.before:
                assert geometry[1] <= geometry[2]+1, values
                assert await saved.evaluate('''el=>{const r=el.getBoundingClientRect(),action=el.closest('[data-testid=search-device-download]');
                    return action.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}''')
                await p.touchscreen.tap(local['x']+local['width']/2,local['y']+local['height']/2)
                await p.wait_for_function("songs.length===1&&!songs[0].paused&&songs[0].currentTime>.1")
        else:
            await saved.tap()
            await p.wait_for_function("songs.length===1&&!songs[0].paused&&songs[0].currentTime>.1")
            position = await p.evaluate("songs[0].currentTime")
            if name == '320-dark':
                mini=p.get_by_test_id('mini-player')
                await expect(mini).to_be_visible()
                await field.focus()
                await p.wait_for_timeout(160)
                await p.set_viewport_size(dict(width=320,height=340))
                await expect(mini).to_be_hidden()
                await expect(field).to_be_focused()
                assert await field.evaluate('''e=>{const r=e.getBoundingClientRect();return e===window.firstSearchInput &&
                   e===document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);}''')
                await shot('keyboard')
                await p.set_viewport_size(dict(width=width,height=height))
                await expect(mini).to_be_visible()
            await scope.focus()
            await scope.press('Enter')
            await p.get_by_test_id('search-source-itunes').tap()
            await p.get_by_test_id('search-apply').tap()
            await expect(scope).to_be_focused()
            await expect(p.get_by_test_id('search-active-filter')).to_have_text('Apple Music')
            if not a.before:
                await expect(scope).to_have_accessible_description('Apple Music')
                values['accessibleScope']='Apple Music'
            await expect(search_heading).to_be_visible()
            await shot('source')
            values['filterLabelY'] = round((await p.get_by_test_id('search-active-filter').bounding_box())['y'])
            assert await p.evaluate("(t)=>songs.length===1&&!songs[0].paused&&songs[0].currentTime>=t", position)
            assert await field.evaluate('e=>e===window.firstSearchInput') and not media and not errs
        assert result['width']>80 and scope_box['width']>=44 and scope_box['height']>=44
        if not a.before and height>500:
            assert result['y']<35 and idle['y']-result['y']>=30, values
        print(name, json.dumps(values), 'PASS', flush=True)
    except Exception:
        print(name, 'FAIL', search_calls, media, errs, (await p.locator('body').inner_text())[-900:], flush=True)
        await shot('failure')
        raise
    finally:
        await c.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('web', type=Path)
    parser.add_argument('--chromium', required=True)
    parser.add_argument('--proof', type=Path)
    parser.add_argument('--before', action='store_true')
    args = parser.parse_args()
    args.web = args.web.resolve()
    asyncio.run(run(args))
