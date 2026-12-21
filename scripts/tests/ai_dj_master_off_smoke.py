"""Real 320px RN-Web, all external HTTP blocked; AI is optional, offline Player and Settings notes are not."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY

NOTES = '@holysic/ai/ai_dj_memory_v1'
LIB = '@holysic/playlists_v1'
PREF = '@holysic/preferences_v1'

async def scenario(browser, root, vi):
    tr = lambda a,b:a if vi else b
    ctx=await browser.new_context(viewport={'width':320,'height':740},service_workers='block')
    calls=[]; errors=[]
    async def route(req):
        u=urlsplit(req.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/seed':return await req.fulfill(content_type='text/html',body='fixture')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await req.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='dj.invalid':calls.append((req.request.method,u.path))
        await req.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(8500);p.on('pageerror',lambda e:errors.append(str(e)))
    remote=await ctx.new_page();await remote.goto('https://holysic.test/seed')
    fixture=seed();fixture[SETTINGS].update(masterEnabled=False,consents=[])
    track=dict(id='itunes-101',title='Evening Wind',artist='Ocean',durationSec=180,source='itunes',artworkUrl='')
    fixture['@holysic/playback_session_v1']=dict(queue=[track,dict(track,id='itunes-102',title='Mountain Sun')],index=0,positionSec=8,repeat='OFF',shuffle=False)
    fixture[LIB][0].update(trackIds=[track['id']],tracks=[track]);fixture[PREF]={'language': 'vi' if vi else 'en'}
    await remote.evaluate('rows=>{for(const [k,v] of Object.entries(rows))localStorage.setItem(k,JSON.stringify(v))}',fixture)
    original=await remote.evaluate('ks=>ks.map(k=>localStorage.getItem(k))',[LIB,KEY])
    await p.goto('https://holysic.test/')
    skip=p.get_by_text(tr('Bỏ qua','Skip'),exact=True)
    home=p.get_by_role('tab',name=tr('Trang chủ','Home'),exact=True)
    await skip.or_(home).first.wait_for()
    if await skip.is_visible():await skip.click()
    ask=p.get_by_label(tr('Nói với AI DJ','Talk to AI DJ'),exact=True)
    work=p.get_by_test_id('ai-dj-workbench-open')
    composer=p.get_by_label(tr('Tin nhắn cho DJ','Message to the DJ'),exact=True)
    async def no_dj():
        for name in [tr('Nói với AI DJ','Talk to AI DJ'),tr('Mô tả mix','Describe a mix'),tr('Nói với DJ','Talk to the DJ')]:
            assert not await p.get_by_label(name,exact=True).count() and not await p.get_by_text(name,exact=True).count()
        assert not await composer.count() and not await work.count()
    async def remote_master(value):
        await remote.evaluate("([k,v])=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=v;localStorage.setItem(k,JSON.stringify(s))}",[SETTINGS,value])
    async def tab_settings():
        await p.get_by_role('tab',name='HolySic',exact=True).click()
        await p.get_by_text(tr('AI & Quyền riêng tư','AI & Privacy'),exact=True).last.click()
    async def tab_home():
        await home.click()
    try:
        await no_dj()
        await p.get_by_text('Evening Wind',exact=True).first.click()
        assert not await p.get_by_test_id('open-listening-session').count()
        await p.get_by_label(tr('Hàng chờ','Queue'),exact=True).last.click()
        await p.get_by_text(tr('Xong','Done'),exact=True).last.wait_for()
        assert not await p.get_by_test_id('queue-dj-toggle').count()
        # Queue options are shared by ordinary playlist and AI controls. Only AI is hidden.
        await p.get_by_test_id('queue-options').click()
        await p.get_by_test_id('queue-extra-actions').get_by_label(tr('Lưu playlist','Save playlist'),exact=True).wait_for()
        assert not await p.get_by_test_id('queue-dj-toggle').count()
        assert not await p.get_by_test_id('open-listening-session').count()
        await p.get_by_text(tr('Xong','Done'),exact=True).last.click()
        await p.get_by_label(tr('Thu nhỏ trình phát','Close the player'),exact=True).click()
        await p.get_by_role('tab',name=tr('Thư viện','Library'),exact=True).click()
        await p.get_by_label('My saved set,',exact=False).first.click()
        assert not await p.get_by_label(tr('Hỏi DJ về playlist này','Ask DJ about this playlist'),exact=True).count()
        options=p.get_by_label(tr('Tuỳ chọn','Options'),exact=True).filter(visible=True).last
        await options.click()
        ask_list=p.get_by_label(tr('Hỏi DJ về playlist này','Ask DJ about this playlist'),exact=True)
        assert not await ask_list.count()
        await remote_master(True)
        await ask_list.wait_for()
        await remote_master(False)
        await ask_list.wait_for(state='detached')
        await p.get_by_label(tr('Đóng','Close'),exact=True).last.click()
        row=p.get_by_text('Evening Wind',exact=True).last; await row.scroll_into_view_if_needed();box=await row.bounding_box()
        await p.mouse.move(box['x']+5,box['y']+5);await p.mouse.down();await p.wait_for_timeout(620);await p.mouse.up()
        assert not await p.get_by_text(tr('Hỏi DJ về bài này','Ask DJ about this track'),exact=True).count()
        await p.reload();await home.wait_for();await tab_settings()
        assert not await p.get_by_test_id('ai-settings-door-memory').count()
        notes=p.get_by_test_id('settings-local-notes'); await notes.wait_for()
        assert await notes.get_by_text('Keep instrumental picks',exact=True).is_visible()
        await notes.get_by_text(tr('Thêm ghi chú','Add note'),exact=True).click()
        edit=notes.get_by_test_id('settings-local-note-text');await edit.fill('I like acoustic guitar')
        before=await remote.evaluate("k=>JSON.parse(localStorage.getItem(k)).length",NOTES);assert before==1
        await notes.get_by_text(tr('Lưu ghi chú','Save note'),exact=True).click()
        await notes.get_by_label(tr('Sửa ghi chú: ','Edit note: ')+'I like acoustic guitar',exact=True).click()
        await edit.fill('I like acoustic piano')
        await notes.get_by_text(tr('Lưu ghi chú','Save note'),exact=True).click()
        await notes.get_by_label(tr('Xoá ghi chú: ','Delete note: ')+'I like acoustic piano',exact=True).click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).length===1",arg=NOTES)
        assert original==await remote.evaluate('ks=>ks.map(k=>localStorage.getItem(k))',[LIB,KEY])
        assert not calls
        assert not await p.get_by_test_id('ai-settings-schedule-door').count()
        await p.get_by_text(tr('Cho phép tính năng AI','Enable AI features'),exact=True).locator('..').locator('input').click()
        await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).masterEnabled===true',arg=SETTINGS)
        await tab_home();await ask.click();await composer.fill('Draft not sent')
        await remote_master(False);await composer.wait_for(state='detached');await no_dj()
        await remote_master(True);await ask.wait_for();assert not await composer.count()
        await ask.click();await composer.wait_for(); assert await composer.input_value()!='Draft not sent'
        await p.get_by_text(tr('Cài đặt AI & Quyền riêng tư','AI & Privacy settings'),exact=True).click()
        await p.get_by_test_id('dj-settings-return').wait_for();await remote_master(False)
        await p.get_by_test_id('dj-settings-return').wait_for(state='detached')
        await remote_master(True);await p.wait_for_timeout(200)
        assert not await p.get_by_test_id('dj-settings-return').count()
        await tab_home();await ask.wait_for()
        # Simulate a withheld storage notification. In one JS task the same primary store
        # flips OFF and the already-rendered RN control is activated, without time to rerender.
        await ask.evaluate("""(node,k)=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;
            localStorage.setItem(k,JSON.stringify(s));node.click()}""",SETTINGS)
        await ask.wait_for(state='detached');await no_dj()
        assert original==await remote.evaluate('ks=>ks.map(k=>localStorage.getItem(k))',[LIB,KEY])
        final=await remote.evaluate("k=>JSON.parse(localStorage.getItem(k))",SETTINGS)
        assert not final['masterEnabled'] and not final['consents'] and not calls and not errors,(final,calls,errors)
        print('PASS',tr('VI','EN'),'320px: master OFF Home, track/playlist, removed session entry, Settings notes CRUD; ON/off/on, stale returns and withheld events; no provider/grant/session writes.')
    except Exception:
        print("fixture state:",errors,(await p.locator("body").inner_text())[-4400:]); raise
    finally: await ctx.close()

async def main(root,chrome):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=chrome,args=['--no-sandbox'])
        try:
            for vi in (True,False):await scenario(b,root,vi)
        finally:await b.close()
if __name__=='__main__':
    arg=argparse.ArgumentParser();arg.add_argument('export',type=Path);arg.add_argument('--chromium');v=arg.parse_args()
    asyncio.run(main(v.export.resolve(),v.chromium))
