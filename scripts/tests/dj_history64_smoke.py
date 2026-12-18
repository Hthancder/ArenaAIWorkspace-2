"""Conversation history: real Chat entry, local-only search and safe review.
Run with --before on R63 to capture matched screens and reproduce failures.
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_archive_actions_smoke import DRAFT, HOST, KEY, TITLES, fixture


async def run(browser, a, width):
    state = fixture(8)
    state['@holysic/preferences_v1'].update(launchAnimation='off', minimalHintSeen=True,
        onboarded=True, themeMode='dark' if width == 320 else 'light')
    # Same timestamps in both captures, independent of when the test runs.
    for i, row in enumerate(state[KEY]):
        stamp = 1796886600000 - 3600000 * i
        row.update(updatedAt=stamp, createdAt=stamp-2)
    state['@holysic/app_meta_v1'] = dict(schema=1,highestSchema=1,build='dev+dev',
        version='1.0.0-beta.1',firstSeenAt=1,lastLaunchAt=1,launches=1,log=[])
    ctx = await browser.new_context(viewport=dict(width=width,height=648 if width==320 else 844),
        service_workers='block',has_touch=True,timezone_id='Asia/Ho_Chi_Minh',reduced_motion='reduce')
    await ctx.add_init_script("for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v))")
    errors, posts = [], []
    async def route(r):
        u = urlsplit(r.request.url)
        if r.request.method=='POST' or u.hostname=='dj.invalid':
            posts.append(u.hostname)
        if u.hostname=='holysic.test':
            f = (a.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    await ctx.route('**/*',route)
    p = await ctx.new_page()
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(18000)
    label = lambda s:p.get_by_label(s,exact=True)
    text = lambda s:p.get_by_text(s,exact=True)
    btn = lambda s:p.get_by_role('button',name=s,exact=True)
    rows = p.get_by_test_id('dj-history-row')
    field = label('Tìm hội thoại')
    history = label('Danh sách cuộc trò chuyện')
    draft = label('Tin nhắn cho DJ')
    async def shot(name):
        await p.wait_for_timeout(160)
        await p.screenshot(path=a.out/f'{width}-{name}.png',animations='disabled')
    try:
        await p.goto(HOST,timeout=70000)
        await label('Nói với AI DJ').tap()
        await draft.fill(DRAFT)
        await history.tap()
        await expect(rows).to_have_count(8)
        initial=await p.evaluate('key=>localStorage.getItem(key)',KEY)
        await shot('history')
        active='Đang mở · Bản nháp' in await rows.first.inner_text()
        assert active != a.before,active
        await field.fill('guitar moc')
        await expect(rows).to_have_count(2)
        await label('Xoá tìm kiếm').press('Enter')
        await expect(rows).to_have_count(8)
        if not a.before:
            await expect(field).to_be_focused()
        await label('Chọn hội thoại').press('Enter')
        await rows.nth(3).get_by_role('checkbox').press('Space')
        await field.fill('guitar moc')
        await expect(rows).to_have_count(2)
        await rows.nth(1).get_by_role('checkbox').tap()
        await expect(btn('Xoá (2)')).to_be_enabled()
        await shot('filtered')
        if not a.before:
            await text('2 kết quả').wait_for()
            await text('1 mục ẩn').wait_for()
            await label('1 mục đã chọn nằm ngoài trang này').wait_for()
        await btn('Xoá (2)').press('Enter')
        confirmation=p.get_by_test_id('dj-history-review')
        await expect(confirmation.get_by_text(TITLES[1],exact=True)).to_have_count(1)
        await confirmation.get_by_text(TITLES[3],exact=True).wait_for()
        await label('Về hội thoại' if a.before else 'Về lịch sử').tap()
        if a.before:
            await expect(draft).to_have_value(DRAFT)
            await history.tap()
        else:
            await expect(btn('Xoá (2)')).to_be_focused()
            await expect(rows.nth(0).get_by_role('checkbox')).not_to_be_checked()
            await expect(rows.nth(1).get_by_role('checkbox')).to_be_checked()
            await expect(field).to_have_value('guitar moc')
            await p.keyboard.press('Escape')
            await expect(label('Chọn hội thoại')).to_be_focused()
        await p.evaluate("""key=>{
          const get=Storage.prototype.getItem;
          window.restoreHistory=()=>{Storage.prototype.getItem=get};
          Storage.prototype.getItem=function(k){
            if(k===key)throw new DOMException('Local read unavailable','NotReadableError');
            return get.call(this,k);
          };
        }""",KEY)
        await field.fill('da lat')
        await text('Không đọc được lịch sử trên máy.').wait_for()
        await p.evaluate('restoreHistory()')
        await shot('error')
        if a.before:
            assert not await label('Thử tìm lại').count()
            print('R63',width,'no current/draft text, review Back exits instead of returning to selection, no retry')
        else:
            retry = label('Thử tìm lại')
            box = await retry.bounding_box()
            assert min(box['width'],box['height'])>=43.5,box
            await retry.press('Enter')
            await expect(rows).to_have_count(1)
            await text(TITLES[3]).wait_for()
            await expect(field).to_have_value('da lat')
            await expect(field).to_be_focused()
            await p.set_viewport_size(dict(width=568,height=320))
            await field.fill('muc khong ton tai')
            await text('Không tìm thấy cuộc trò chuyện.').wait_for()
            await expect(label('Chọn hội thoại')).to_have_count(0)
            await label('Xoá tìm kiếm').tap()
            await expect(field).to_be_focused()
            await expect(rows).to_have_count(8)
            await label('Về hội thoại').tap()
            await expect(draft).to_have_value(DRAFT)
            print('PASS',width,'current draft; local retry keeps query; hidden selection count and Back retain exact twins; landscape clear and no empty selection.')
        assert initial==await p.evaluate('key=>localStorage.getItem(key)',KEY)
        assert not posts and not errors,(posts,errors)
        print('PASS',width,'no provider/POST and byte-identical archive.')
        if not a.before and width==320:
            # A verified delete can empty a filter without emptying the archive.
            await history.tap()
            await field.fill('da lat')
            await expect(rows).to_have_count(1)
            await label('Tuỳ chọn: '+TITLES[3]).press('Enter')
            await label('Xoá cuộc trò chuyện: '+TITLES[3]).press('Enter')
            await btn('Xoá').press('Enter')
            await text('Đã xoá 1 cuộc trò chuyện.').wait_for()
            await text('Không tìm thấy cuộc trò chuyện.').wait_for()
            await expect(field).to_be_focused()
            await expect(field).to_have_value('da lat')
            ids=await p.evaluate('key=>JSON.parse(localStorage.getItem(key)).map(s=>s.id)',KEY)
            assert ids==[s['id'] for s in json.loads(initial) if s['id']!='chat-3'],ids
            assert not posts and not errors,(posts,errors)
            print('PASS filtered last hit removed, query regains focus, all seven other conversations intact.')
    except Exception:
        await shot('failure')
        print('ERROR',errors,(await p.locator('body').inner_text())[-650:],flush=True)
        raise
    finally:
        await ctx.close()


async def main(args):
    args.root=args.root.resolve()
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for width in (320,390):
                await run(b,args,width)
        finally:
            await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    asyncio.run(main(ap.parse_args()))
