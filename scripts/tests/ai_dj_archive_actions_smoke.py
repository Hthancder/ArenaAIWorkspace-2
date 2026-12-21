"""Exported-app regression: listener-controlled chat deletion. No external network.
python scripts/tests/ai_dj_archive_actions_smoke.py <expo-web-dir> [--out DIR]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect, Error as BrowserError

from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS, HELD, LATE

HOST = 'https://holysic.test/'
TITLES = ['Thêm chút jazz vào tối nay', 'Guitar mộc bên hiên', 'Guitar mộc bên hiên',
          'Một chiều ở Đà Lạt', 'Nhạc làm việc, không lời', 'Giọng hát trong mưa',
          'Bản phối cho cuối tuần', 'Chuyến tàu lúc bình minh']
DRAFT = 'Bản nháp gõ dở'
OTHER_DATA = ['@holysic/playlists_v1', '@holysic/ai/ai_dj_memory_v1']


def fixture(count):
    raw = seed()
    ts = raw[KEY][0]['updatedAt']
    raw[KEY] = [dict(id='chat-'+str(i), createdAt=ts-3600000*i-2, updatedAt=ts-3600000*i,
        title=TITLES[i] if i < len(TITLES) else ('Những ngày tháng tư ' + str(i)),
        turns=[dict(role='user', text='Nghe bản số '+str(i)),
               dict(role='assistant', text='Gợi ý '+str(i), scopeVersion=1)]) for i in range(count)]
    raw['@holysic/preferences_v1'] = {'language':'vi','themeMode':'dark'}
    return raw


async def run(browser, root, out, width, count):
    ctx = await browser.new_context(viewport={'width':width, 'height':844 if width==390 else 660},
        service_workers='block', has_touch=True)
    seed_script = "if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(fixture(count))+"))localStorage.setItem(k,JSON.stringify(v))"
    await ctx.add_init_script(seed_script)
    await ctx.add_init_script("""window.addEventListener('storage',e=>{
      if(window.holdStorage){e.stopImmediatePropagation();window.receivedForeign=true}
    },true)""")
    held, release = asyncio.Event(), asyncio.Event()
    captured, errors = [], []
    async def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == 'holysic.test':
            f = (root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':
                return await r.fulfill(status=204,headers=h)
            captured.append(r.request.post_data_json)
            held.set()
            await release.wait()
            try:
                return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{
                  'content':json.dumps({'reply':LATE,'searched':False,'toolCallCount':0})}}]})
            except BrowserError:
                return
        await r.abort()
    await ctx.route('**/*', route)
    p = await ctx.new_page()
    p.set_default_timeout(6000)
    p.on('pageerror', lambda exc: errors.append(str(exc)))
    by = lambda text: p.get_by_label(text, exact=True)
    tid = p.get_by_test_id
    button = lambda text: p.get_by_role('button',name=text,exact=True)
    text = lambda value: p.get_by_text(value,exact=True)
    rows = tid('dj-history-row')
    query = by('Tìm hội thoại')
    back = by('Về hội thoại')
    chats = by('Danh sách cuộc trò chuyện')
    draft = by('Tin nhắn cho DJ')
    async def ids():
        return await p.evaluate("key=>JSON.parse(localStorage.getItem(key)).map(x=>x.id)",KEY)
    async def unrelated():
        return await p.evaluate("keys=>keys.map(k=>localStorage.getItem(k))",OTHER_DATA)
    async def shot(label):
        await p.wait_for_timeout(160)
        if out:
            await p.screenshot(path=out/(str(width)+'-'+label+'.png'))
    async def large():
        await p.evaluate("""()=>document.querySelectorAll('[role=dialog] [dir=auto],[role=dialog] input').forEach(e=>{
          if(e.dataset.enlarged || e.querySelector('svg'))return;
          const s=getComputedStyle(e),f=parseFloat(s.fontSize),l=parseFloat(s.lineHeight)||f*1.35;
          if(!f||/ionicons/i.test(s.fontFamily))return;
          e.style.setProperty('font-size',f*2+'px','important');
          e.style.setProperty('line-height',l*2+'px','important');e.dataset.enlarged='y'
        })""")
        await p.wait_for_timeout(180)
        overflow = await p.evaluate("""()=>[...document.querySelectorAll('[role=dialog] [dir=auto]')].filter(e=>{
          const b=e.getBoundingClientRect();
          return !e.closest('[tabindex="-1"][aria-label^="Vuốt"]')&&(b.left < -1||b.right>innerWidth+1);
        }).map(e=>e.innerText)""")
        assert not overflow,overflow
    async def swipe(row):
        cdp = await ctx.new_cdp_session(p)
        box = await row.bounding_box()
        y = box['y'] + box['height']/2
        for step in range(13):
            await cdp.send('Input.dispatchTouchEvent',{'type':'touchMove' if step else 'touchStart',
                'touchPoints':[{'x':box['x']+box['width']*(.85-.06*step),'y':y}]})
            await p.wait_for_timeout(18)
        await cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
        await cdp.detach()
        await p.wait_for_timeout(360)
    async def open_page():
        await p.goto(HOST)
        skip = text('Bỏ qua')
        await skip.or_(by('Nói với AI DJ')).first.wait_for()
        if await skip.is_visible():
            await skip.click()
        await by('Nói với AI DJ').click()
        await draft.wait_for()
        await p.wait_for_timeout(340)
    try:
        await open_page()
        original, keep = await ids(), await unrelated()
        await draft.fill(DRAFT)
        await chats.click()
        await expect(rows).to_have_count(min(count,24))
        await shot('history')
        if count > 24:
            await by('Cũ nhất').first.press('Enter')
            await expect(rows).to_have_count(count%24)
            await text('Những ngày tháng tư 999').wait_for()
            await query.fill('ban so 331')
            await expect(rows).to_have_count(1)
            await tid('dj-search-snippet').wait_for()
            await text('Những ngày tháng tư 331').wait_for()
            await by('Xoá tìm kiếm').click()
            await expect(rows).to_have_count(24)
            await text(TITLES[0]).wait_for()
            await large()
            await shot('large')
            await by('Chọn hội thoại').press('Enter')
            await rows.nth(1).get_by_role('checkbox').press('Space')
            await expect(rows.nth(1).get_by_role('checkbox')).to_be_checked()
            await by('Cũ nhất').first.click()
            await rows.last.get_by_role('checkbox').tap()
            await large()
            await rows.last.scroll_into_view_if_needed()
            await shot('large-select')
            await button('Xoá (2)').click()
            await large()
            await shot('large-review')
            await expect(tid('dj-history-review').get_by_text(TITLES[1],exact=True)).to_have_count(1)
            await tid('dj-history-review').get_by_text('Những ngày tháng tư 999').wait_for()
            await button('Xoá').click()
            await text('Đã xoá 2 cuộc trò chuyện.').wait_for()
            assert await ids() == [x for x in original if x not in ('chat-1','chat-999')]
            await back.click()
            await expect(draft).to_have_value(DRAFT)
            print('PASS 1,000 chats · 24 mounted · search and clear · cross-page checkboxes · large text · draft')
        else:
            row = rows.nth(1)
            await swipe(row)
            swipe_action = row.locator('[aria-label^="Vuốt"][tabindex="0"]')
            await expect(swipe_action).to_have_count(1)
            assert await ids()==original
            await shot('swipe')
            # A tap on an adjacent row dismisses a reveal, never opens a chat.
            await rows.nth(2).get_by_text(TITLES[2]).tap()
            await expect(swipe_action).to_have_count(0)
            await query.wait_for()
            await swipe(row)
            await swipe_action.tap()
            await tid('dj-history-review').wait_for()
            await expect(button('Giữ lại')).to_be_focused()
            await p.keyboard.press('Escape')
            await expect(rows.nth(1).get_by_label('Tuỳ chọn: '+TITLES[1])).to_be_focused()
            await query.wait_for()
            assert await ids()==original
            await by('Tuỳ chọn: ' + TITLES[0]).press('Enter')
            await by('Xoá cuộc trò chuyện: ' + TITLES[0]).press('Enter')
            await text('Bản nháp chưa gửi trong cuộc hiện tại cũng sẽ mất.').wait_for()
            await button('Giữ lại').click()
            await by('Chọn hội thoại').press('Enter')
            await rows.nth(1).get_by_role('checkbox').press('Enter')
            await rows.nth(3).get_by_role('checkbox').tap()
            await shot('selection')
            await button('Xoá (2)').press('Enter')
            await shot('review')
            await button('Giữ lại').click()
            await button('Xoá (2)').click()
            await button('Xoá').click()
            await text('Đã xoá 2 cuộc trò chuyện.').wait_for()
            saved = [x for x in original if x not in ('chat-1','chat-3')]
            assert await ids()==saved
            await back.click()
            await expect(draft).to_have_value(DRAFT)
            print('PASS full touch swipe only reveals · adjacent row · Escape · keyboard/touch group · twin title · draft')
            await chats.click()
            await by('Tuỳ chọn: '+TITLES[2]).press('Enter')
            await expect(by('Tuỳ chọn: '+TITLES[2])).to_be_focused()
            await p.keyboard.press('Tab')
            await expect(button('Đổi tên')).to_be_focused()
            await p.keyboard.press('Enter')
            await by('Tên mới cho cuộc trò chuyện').fill('Gác xép mùa mưa')
            await by('Lưu tên mới').press('Enter')
            await text('Gác xép mùa mưa').wait_for()
            await by('Tuỳ chọn: Gác xép mùa mưa').press('Enter')
            await by('Xoá cuộc trò chuyện: Gác xép mùa mưa').press('Enter')
            await button('Giữ lại').press('Enter')
            await back.click()
            await expect(draft).to_have_value(DRAFT)
            print('PASS keyboard-only rename and cancel · draft')
            await chats.click()
            await by('Chọn hội thoại').click()
            for i in (1,2):
                await rows.nth(i).get_by_role('checkbox').click()
            await button('Xoá (2)').click()
            other=await ctx.new_page()
            await other.goto(HOST)
            await other.evaluate('''k=>{let a=JSON.parse(localStorage.getItem(k));a[1].title='Đã đổi lần đầu';
              localStorage.setItem(k,JSON.stringify(a))}''',KEY)
            await text('Hội thoại đã thay đổi. Hãy chọn lại.').wait_for()
            assert not await tid('dj-history-review').count() and await ids()==saved
            await by('Chọn hội thoại').click()
            for i in (1,2):
                await rows.nth(i).get_by_role('checkbox').click()
            await button('Xoá (2)').click()
            await p.evaluate('window.holdStorage=true')
            await other.evaluate("""k=>{let a=JSON.parse(localStorage.getItem(k));a[1].title='Đã đổi ở tab khác';
              localStorage.setItem(k,JSON.stringify(a))}""",KEY)
            await p.wait_for_function('window.receivedForeign===true')
            await button('Xoá').click()
            await text('Đã đổi ở tab khác').wait_for()
            await text('Chưa xác nhận thay đổi. Kiểm tra lại lịch sử rồi thử lại.').wait_for()
            assert await ids()==saved
            await other.close()
            await back.click()
            await expect(draft).to_have_value(DRAFT)
            print('PASS visible + held storage events · stale group refuses all · active draft')
            await chats.click()
            await by('Tuỳ chọn: Đã đổi ở tab khác').click()
            await by('Xoá cuộc trò chuyện: Đã đổi ở tab khác').click()
            await p.evaluate('''k=>{const orig=Storage.prototype.setItem;window.repair=()=>{Storage.prototype.setItem=orig};
              Storage.prototype.setItem=function(key,val){if(key===k)throw new DOMException('Quota','QuotaExceededError');
              return orig.call(this,key,val)}}''',KEY)
            await button('Xoá').click()
            await text('Chưa xác nhận thay đổi. Kiểm tra lại lịch sử rồi thử lại.').wait_for()
            assert await ids()==saved
            await p.evaluate('window.repair()')
            await back.click()
            await expect(draft).to_have_value(DRAFT)
            print('PASS failed archive write · no false success or unrelated draft loss')
            await draft.fill(HELD)
            await by('Gửi').click()
            await asyncio.wait_for(held.wait(),10)
            await chats.click()
            await by('Tuỳ chọn: Đã đổi ở tab khác').click()
            await by('Xoá cuộc trò chuyện: Đã đổi ở tab khác').click()
            assert await tid('dj-history-stop-warning').count()==0
            await button('Xoá').click()
            await text('Đã xoá 1 cuộc trò chuyện.').wait_for()
            await by('Tuỳ chọn: '+TITLES[0]).click()
            await by('Xoá cuộc trò chuyện: '+TITLES[0]).click()
            await tid('dj-history-stop-warning').wait_for()
            await expect(tid('dj-stop-run')).to_have_count(1)
            await expect(tid('dj-composer')).to_have_count(0)
            await shot('running-review')
            await button('Xoá').click()
            await expect(rows).to_have_count(len(saved)-2)
            release.set()
            await p.wait_for_timeout(400)
            expected = [x for x in saved if x not in ('chat-0','chat-2')]
            assert await ids()==expected
            await open_page()
            await text('Gợi ý 4').wait_for()
            assert not await text(LATE).count() and await ids()==expected
            assert len(captured)==1
            print('PASS unrelated delete keeps stream · owner warning · late response ignored · cold reload')
            await chats.click()
            await large()
            await shot('large')
        assert not errors, errors
        assert await unrelated() == keep
    except Exception:
        await shot('error')
        print('BROWSER', errors, (await p.locator('body').inner_text())[-1100:])
        raise
    finally:
        release.set()
        await ctx.close()


async def main(args):
    if args.out:
        args.out.mkdir(exist_ok=True, parents=True)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.chromium, args=['--no-sandbox'])
        try:
            for width, count in [(390,8),(320,1000)]:
                await run(browser,args.root.resolve(),args.out,width,count)
        finally:
            await browser.close()


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--chromium',default='/usr/bin/chromium')
    asyncio.run(main(parser.parse_args()))
