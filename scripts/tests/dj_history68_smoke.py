"""Archive appearance and short-view bulk controls in the real exported app.
python -B scripts/tests/dj_history68_smoke.py EXPORT PROOF --chromium CHROMIUM
Use --before on the R67 release for clean same-fixture references; no live API.
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import KEY, seed
from dj_receipt67_smoke import FOCUSABLE, SCALE

HOST='https://holysic.test/'
TITLE='Nhạc bên cửa sổ'
OTHER='Unrelated fixture'
DRAFT='Tối nay muốn nghe chậm lại.'
TIMESTAMP=1797465980000
CHATS=(('Một ngày mưa nhẹ, mình nghe gì?','Thử để tiếng piano đi trước.'),
       ('Mình vừa nghe bản Studio.','Nếu muốn nghe rõ tiếng dây, thử bản Live ngay sau đó.'))

async def scenario(browser,args,light):
    width,height=(390,844) if light else (320,720)
    sign=f'{width}-'+('light' if light else 'dark')
    prefs='@holysic/preferences_v1'
    state=seed()
    state[prefs]=dict(language='vi',themeMode='light' if light else 'dark',
        launchAnimation='off',minimalHintSeen=True,trackBanner=False)
    for i,row in enumerate(state[KEY]):
        row.update(updatedAt=TIMESTAMP-i*60000,createdAt=TIMESTAMP-i*60000-100)
    state[KEY][0].update(title=TITLE,revision='history-68-fixture',turns=[
        dict(role=r,text=t,scopeVersion=1) for pair in CHATS for r,t in zip(('user','assistant'),pair)])
    state[KEY][1].update(title=OTHER)
    context=await browser.new_context(viewport=dict(width=width,height=height),
        service_workers='block',reduced_motion='reduce',timezone_id='Asia/Ho_Chi_Minh')
    await context.add_init_script("if(!sessionStorage.seedShelf){sessionStorage.seedShelf='1';for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v));}")
    page=await context.new_page()
    await page.clock.install(time=TIMESTAMP+120000)
    page.set_default_timeout(18000)
    errors,posts=[],[]
    page.on('pageerror',lambda error:errors.append(str(error)))
    async def route(r):
        u=urlsplit(r.request.url)
        if r.request.method=='POST':posts.append(u.hostname)
        if u.hostname=='holysic.test':
            f=(args.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await context.route('**/*',route)
    tid=page.get_by_test_id
    get=lambda label:page.get_by_label(label,exact=True)
    btn=lambda title:page.get_by_role('button',name=title,exact=True)
    async def shot(tag):
        await page.screenshot(path=args.out/f'{sign}-{tag}.png',animations='disabled')
    async def scale(panel):
        # Reapply the text multiplier to the new responsive base sizes.
        # Keeping old inline px values after rotation would test the wrong font.
        await panel.evaluate("""root=>{
          for(const e of root.querySelectorAll('[data-stress]')){
            e.style.removeProperty('font-size');e.style.removeProperty('line-height');
            delete e.dataset.stress;
          }
        }""")
        await panel.evaluate(SCALE)
    async def targets():
        for label in ('Huỷ','Xoá (2)'):
            e=btn(label)
            await expect(e).to_be_visible()
            assert await e.evaluate(FOCUSABLE),(label,await e.bounding_box())
    try:
        await page.goto(HOST)
        open_home=get('Nói với AI DJ')
        intro=page.get_by_text('Bỏ qua',exact=True)
        await intro.or_(open_home).first.wait_for()
        if await intro.is_visible():await intro.click()
        await open_home.click()
        await get('Tin nhắn cho DJ').fill(DRAFT)
        await get('Danh sách cuộc trò chuyện').click()
        rows=tid('dj-history-row')
        await expect(rows).to_have_count(2)
        await expect(rows.first).to_contain_text('Đang mở · Bản nháp')
        await shot('history')
        initial=await page.evaluate('k=>localStorage.getItem(k)',KEY)
        field=get('Tìm hội thoại')
        if not args.before:
            current=tid('dj-history-current')
            await expect(current).to_have_count(1)
            await expect(current).to_contain_text(TITLE)
            assert await current.evaluate("""e=>parseFloat(getComputedStyle(e).borderLeftWidth)>=2 &&
              getComputedStyle(e).borderLeftColor!=='rgba(0, 0, 0, 0)'""")
            search=tid('dj-history-search')
            border=await search.evaluate('e=>getComputedStyle(e).borderColor')
            await field.focus()
            assert border!=await search.evaluate('e=>getComputedStyle(e).borderColor')
            await field.blur()

        await get('Chọn hội thoại').press('Enter')
        await rows.first.get_by_role('checkbox').press('Space')
        await field.fill('Unrelated')
        await expect(rows).to_have_count(1)
        await rows.first.get_by_role('checkbox').press('Space')
        await expect(btn('Xoá (2)')).to_be_enabled()
        await expect(get('1 mục đã chọn nằm ngoài trang này')).to_be_visible()
        await targets()
        await shot('filtered-selection')
        if not args.before:
            footer=tid('dj-history-footer')
            await scale(footer)
            await scale(tid('dj-history-panel'))
            await targets()
            await shot('bulk-2x')
            await page.set_viewport_size(dict(width=568,height=320))
            await page.wait_for_timeout(180)
            await scale(footer)
            await scale(tid('dj-history-panel'))
            await targets()
            matching=rows.first.get_by_role('checkbox')
            bounds=await matching.bounding_box()
            shelf=await footer.bounding_box()
            assert bounds['y']+bounds['height']/2 < shelf['y'],(bounds,shelf)
            assert await matching.evaluate(FOCUSABLE)
            await shot('bulk-landscape-2x')
            await btn('Xoá (2)').press('Enter')
            review=tid('dj-history-review')
            await expect(review.get_by_text(TITLE,exact=True)).to_be_visible()
            await expect(review.get_by_text(OTHER,exact=True)).to_be_visible()
            await expect(btn('Giữ lại')).to_be_focused()
            await scale(footer)
            await scale(tid('dj-history-panel'))
            assert await btn('Giữ lại').evaluate(FOCUSABLE)
            warning=await review.get_by_text('Bản nháp chưa gửi trong cuộc hiện tại cũng sẽ mất.',exact=True).bounding_box()
            bottom=(await footer.bounding_box())['y']
            assert warning['y']+warning['height'] <= bottom+2,(warning,bottom)
            await shot('review-landscape-2x')
            await page.keyboard.press('Escape')
            await expect(btn('Xoá (2)')).to_be_focused()
            await expect(field).to_have_value('Unrelated')
            assert await rows.first.get_by_role('checkbox').get_attribute('aria-checked')=='true'
            await page.keyboard.press('Escape')
            await expect(get('Chọn hội thoại')).to_be_focused()
        assert initial==await page.evaluate('k=>localStorage.getItem(k)',KEY)
        assert not posts and not errors,(posts,errors)
        print('PASS',sign,'active stamp, focused search, hidden selection and unchanged archive; screenshots of actual app.',flush=True)
    finally:await context.close()

async def main(args):
    args.root=args.root.resolve()
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for light in (False,True):await scenario(b,args,light)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    asyncio.run(main(ap.parse_args()))
