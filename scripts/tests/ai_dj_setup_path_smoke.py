"""Exercise Chat → AI settings → Chat on a real Expo web export; no live traffic.

python -B scripts/tests/ai_dj_setup_path_smoke.py WEB --chromium CHROME [--out DIR] [--baseline]
The short viewport simulates available keyboard space. Text scaling is CSS, not iOS Dynamic Type.
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

PROVIDER = '@holysic/ai/custom_provider_v1'
PREFS = '@holysic/preferences_v1'
HOST = 'https://holysic.test/'
ENDPOINT = 'https://dj.invalid/v1'
DRAFT = 'Giữ hai bài đầu, đổi bài cuối sang guitar mộc nhé.'


async def exercise(browser, options, width, height, block, language='vi'):
    vi = language == 'vi'
    def t(v, e): return v if vi else e
    label = f'{width}-{language}-{block}'
    data = seed()
    data[PREFS] = dict(language=language, launchAnimation='off', themeMode=t('dark','light'))
    data[SETTINGS].update(consents=[], remoteDataCategories=[])
    if block == 'endpoint':
        data.pop(PROVIDER)
    if block == 'model':
        data[SETTINGS].pop('modelId')
    rows = data[KEY][0]
    rows['title'] = t('Một chiều Hà Nội', 'A quiet afternoon')
    rows['turns'] *= 2
    rows['turns'][-4:] = [dict(role=role, text=text, scopeVersion=1) for role, text in (
        ('user', 'Mình muốn nghe nhạc khi vẽ.'),
        ('assistant', 'Bạn thích mở đầu bằng cello hay piano?'),
        ('user', 'Cello nhé, rồi chuyển dần sang guitar.'),
        ('assistant', 'Bạn thích guitar mộc hay guitar điện ở đoạn cuối?'),
    )]
    calls, errors = [], []
    ctx = await browser.new_context(viewport=dict(width=width, height=height), service_workers='block')
    await ctx.add_init_script("for(const [k,v] of Object.entries("+json.dumps(data)+")) localStorage.setItem(k,JSON.stringify(v))")

    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == 'holysic.test':
            path = (options.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(options.web) and path.is_file():
                return await r.fulfill(path=path, content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
        if u.hostname == 'dj.invalid' or r.request.method == 'POST':
            calls.append((r.request.method, u.hostname))
        await r.abort()

    await ctx.route('**/*', route)
    p = await ctx.new_page()
    p.on('pageerror', lambda e:errors.append(str(e)))
    p.set_default_timeout(15000)
    get = p.get_by_test_id
    settings = p.get_by_label(t('Cài đặt AI & Quyền riêng tư', 'AI & Privacy settings'), exact=True)
    field = p.get_by_label(t('Tin nhắn cho DJ', 'Message to the DJ'), exact=True)
    send = p.get_by_role('button', name=t('Gửi','Send'), exact=True)
    transcript, back, scroll = get('dj-transcript'), get('dj-settings-return'), get('ai-settings-scroll')

    async def shot(name):
        if options.out:
            await p.screenshot(path=options.out/f'{label}-{name}.png')

    async def tail():
        await p.wait_for_function("""()=>{const e=document.querySelector('[data-testid=dj-transcript]');
            return e && e.clientHeight>0 && Math.abs(e.scrollHeight-e.scrollTop-e.clientHeight)<3}""")

    async def onscreen(loc):
        # A button can pass is_visible while clipped by a scrollport, or behind the bottom dock.
        # On this legacy fixture, the dismissible update toast can cover Back
        # for longer than the outgoing sheet animation. Wait out that one banner.
        # Wait for the *actual* hit, not just visibility, and still assert it below.
        await p.wait_for_function("""e=>{
          const r=e.getBoundingClientRect();
          return e.isConnected && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
        }""", arg=await loc.element_handle(), timeout=6000 if loc is back else 2500)
        b = await loc.bounding_box()
        assert b and b['height']>=43 and b['x']>=-1 and b['x']+b['width']<=width+1, (label,b)
        assert await loc.evaluate("""e=>{const r=e.getBoundingClientRect();
          return r.top>=-1 && r.bottom<=innerHeight+1 && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"""), (label,b)

    async def enlarge():
        await p.evaluate("""()=>document.querySelector('[role=dialog],[data-testid=ai-settings-scroll]').querySelectorAll('[dir=auto],input,textarea').forEach(e=>{
          if(e.dataset.enlarged || e.querySelector('svg'))return;
          const s=getComputedStyle(e), f=parseFloat(s.fontSize), l=parseFloat(s.lineHeight)||f*1.35;
          if(!f || /ionicons/i.test(s.fontFamily))return;
          e.style.setProperty('font-size',f*2+'px','important');
          e.style.setProperty('line-height',l*2+'px','important');e.dataset.enlarged='y'
        })""")
        await p.wait_for_timeout(250)

    async def local():
        return await p.evaluate('keys=>keys.map(k=>localStorage.getItem(k))',[SETTINGS,PROVIDER,KEY])

    async def swipe(start):
        cdp=await ctx.new_cdp_session(p)
        try:
            await cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':True,'maxTouchPoints':1})
            for step in range(11):
                await cdp.send('Input.dispatchTouchEvent',{
                    'type':'touchMove' if step else 'touchStart',
                    'touchPoints':[dict(x=start+step*21,y=244)]})
                await p.wait_for_timeout(22)
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
            await p.wait_for_timeout(350)
        finally:
            await cdp.send('Emulation.setTouchEmulationEnabled',{'enabled':False})
            await cdp.detach()

    try:
        await p.goto(HOST)
        await p.get_by_text(t('Bỏ qua','Skip'),exact=True).click()
        await p.get_by_label(t('Nói với AI DJ','Talk to AI DJ'),exact=True).click()
        await field.wait_for()
        await p.get_by_text(rows['turns'][-1]['text'], exact=True).wait_for()
        await settings.wait_for()
        await p.wait_for_timeout(4200 if options.out else 600)
        before = await local()
        await field.fill(DRAFT)
        await field.press('Control+Enter')
        await expect(send).to_be_disabled()
        await p.wait_for_timeout(220)
        position = await settings.bounding_box()
        if not options.baseline:
            await tail()
            await onscreen(settings)
            if block=='consent':
                await expect(get('dj-prompt-recipient')).to_have_text(ENDPOINT)
                await onscreen(get('dj-allow-chat-only'))
        await shot('chat')
        await p.set_viewport_size(dict(width=width, height=356 if width==320 else 523))
        await p.wait_for_timeout(240)
        gap = await transcript.evaluate('e=>e.scrollHeight-e.scrollTop-e.clientHeight')
        if not options.baseline:
            await tail()
            await onscreen(settings)
            await onscreen(field)
            await expect(field).to_be_focused()
            await field.press('End')
            await field.press('Enter')
            await field.press_sequentially('Guitar')
            await expect(field).to_have_value(DRAFT+'\nGuitar')
            await field.fill(DRAFT)
        await shot('keyboard')
        print(label, 'settings y:', round(position['y']), 'keyboard gap:', gap, flush=True)
        await enlarge()
        if not options.baseline:
            await tail()
            await onscreen(settings)
            await onscreen(field)
        await shot('large')
        await p.set_viewport_size(dict(width=width,height=height))
        await settings.press('Enter')
        await back.wait_for()
        if options.baseline:
            await p.wait_for_timeout(650)
            if await get('ai-settings-detail-back').count():
                await get('ai-settings-detail-back').click()
        else:
            await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
            expected = 'privacy' if block=='consent' else 'connection'
            await get('ai-settings-detail-'+expected).wait_for()
            await onscreen(back)
            await expect(back).to_have_accessible_name(t('Quay lại hội thoại','Return to chat'))
            await expect(p.get_by_label(t('Cài đặt','Settings'),exact=True)).to_have_count(0)
            await shot('settings')
            await get('ai-settings-detail-back').press('Enter')
        connection = get('ai-settings-door-connection')
        await connection.evaluate("e=>e.scrollIntoView({block:'center'})")
        await p.wait_for_timeout(200)
        y = (await connection.bounding_box())['y']
        if options.baseline:
            await connection.click()
        else:
            await connection.press('Enter')
        title = get('ai-settings-detail-connection')
        await title.wait_for()
        await p.wait_for_timeout(250)
        print(label, 'connection heading y:', round((await title.bounding_box())['y']),flush=True)
        await shot('connection')
        if options.baseline:
            return
        await onscreen(title)
        assert await scroll.evaluate('e=>e.scrollTop')<2
        # A focused field should survive a keyboard resize without hiding under
        # the tab bar, but must not pull a listener back after a manual scroll.
        endpoint = p.get_by_label('API base URL', exact=True)
        await endpoint.click()
        await p.set_viewport_size(dict(width=width,height=356 if width==320 else 523))
        await onscreen(endpoint)
        await expect(endpoint).to_be_focused()
        await p.set_viewport_size(dict(width=width,height=height))
        await scroll.evaluate('e=>e.scrollTop=450')
        await p.wait_for_timeout(180)
        await p.set_viewport_size(dict(width=width,height=356 if width==320 else 523))
        await p.wait_for_timeout(180)
        assert abs(await scroll.evaluate('e=>e.scrollTop')-450)<3, 'Recentered a field after scrolling away'
        await p.set_viewport_size(dict(width=width,height=height))
        await scroll.evaluate('e=>e.scrollTop=e.scrollHeight')
        await onscreen(back)
        await get('ai-settings-detail-back').press('Enter')
        await expect(connection).to_be_focused()
        await p.wait_for_timeout(180)
        assert abs((await connection.bounding_box())['y']-y)<4, 'Lost hub position'
        await p.get_by_label(t('Tìm cài đặt AI','Search AI settings'),exact=True).press('Enter')
        query = p.get_by_label(t('Từ khoá cài đặt AI','AI settings search terms'),exact=True)
        await query.fill('api')
        await connection.press('Enter')
        await get('ai-settings-detail-back').press('Enter')
        await expect(connection).to_be_focused()
        await expect(query).to_have_value('api')
        await connection.press('Enter')
        await enlarge()
        await onscreen(back)
        assert await scroll.evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        await shot('connection-large')
        await back.press('Enter')
        await expect(field).to_have_value(DRAFT)
        await tail()
        assert not calls and not errors and await local()==before, (calls,errors)

        if block=='consent':
            # Grant only Chat: neither automatic submission nor extra catalogue access.
            await get('dj-allow-chat-only').press('Enter')
            await expect(send).to_be_enabled()
            await expect(field).to_have_value(DRAFT)
            saved = json.loads((await local())[0])
            assert saved['remoteDataCategories']==['prompt'] and len(saved['consents'])==1
            assert saved['consents'][0]['featureId']=='ai-dj-agent'
            await expect(get('dj-chat-setup')).to_have_count(0)
            await transcript.evaluate('e=>e.scrollTop=181')
            await get('dj-latest').wait_for()
            await get('dj-context-menu').press('Enter')
            await expect(get('dj-settings-recipient')).to_have_text(ENDPOINT)
            await settings.press('Enter')
            await get('ai-settings-hub').wait_for()
            await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
            await expect(query).to_have_count(0)
            await swipe(86)
            await onscreen(back)
            await expect(field).to_have_count(0)
            await swipe(8)
            await expect(field).to_have_value(DRAFT)
            await p.wait_for_timeout(550)
            offset=await transcript.evaluate('e=>e.scrollTop')
            assert abs(offset-181)<4, ('reader lost place',offset)
            await get('dj-latest').press('Enter')
            await tail()
            await get('dj-context-menu').press('Enter')
        # Direct tab navigation is not a lingering request to reopen the chat.
        await settings.press('Enter')
        await back.wait_for()
        await p.wait_for_function("()=>!document.querySelector('[aria-modal=true][role=dialog]')")
        await p.get_by_role('tab', name=t('Trang chủ','Home'),exact=True).click()
        await p.get_by_role('tab', name='HolySic',exact=True).click()
        await expect(back).to_have_count(0)
        await p.get_by_label(t('Cài đặt','Settings'),exact=True).press('Enter')
        await expect(field).to_have_count(0)
        assert not errors and not calls and (await local())[1:]==before[1:], (errors,calls)
        print('PASS',label,'draft, exact route, focus, 2× type, separate return, no provider requests',
              '+ center vs left-edge swipe' if block=='consent' else '',flush=True)
    except Exception:
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(options):
    options.web=options.web.resolve()
    if options.out:
        options.out.mkdir(parents=True, exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=options.chromium,args=['--disable-dev-shm-usage'])
        try:
            for case in [(320,568,'consent'),(390,844,'consent'),(320,568,'endpoint','en'),(390,844,'model')]:
                await exercise(browser,options,*case)
        finally:
            await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('web',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--out',type=Path)
    asyncio.run(main(parser.parse_args()))
