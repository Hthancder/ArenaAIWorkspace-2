"""Real Library → History → Journal comparison on any two static web exports.
    python scripts/tests/journal_visual_smoke.py web-build --captures folder --chromium executable
No photo URLs, network, private user entries, timestamps from today, or autoplay.
"""
import argparse
from datetime import datetime
import mimetypes
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import expect, sync_playwright
from journal_day_smoke import HISTORY, PREFIX, ZONE


def run(root, exe, captures):
    captures.mkdir(exist_ok=True, parents=True)
    day='2024-06-21'
    start=int(datetime.fromisoformat(day+'T18:00:00').replace(tzinfo=ZONE).timestamp()*1000)
    tracks=[('Nhẹ buông','Trúc Đào'),('Sau cơn mưa','Lam Chi'),('Gió sông','Tường Lan'),('Chạm vào mùa hạ','Hoa Mộc')]
    rows=[]
    for n,j in enumerate((0,1,2,3,0,2,0)):
        title,artist=tracks[j]
        rows.append(dict(id=f'listen-{n}', playedAt=start+n*240000, listenedSec=180,
                         track=dict(id='XYZW'[j],title=title,artist=artist,source='local',durationSec=180,artworkUrl='')))
    saved=dict(text='Ngồi bên cửa sổ chờ tạnh mưa. Nghe hết bài rồi vẫn muốn ngồi thêm một lát.',
               mood='calm',photos=[],version=1,updatedAt=start+32*60000)
    item=dict(schema=1,day=day,version=1,saved=saved,draft=None)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        ctx=browser.new_context(viewport={'width':390,'height':844},timezone_id=str(ZONE),service_workers='block')
        def route(request):
            url=urlsplit(request.request.url)
            if url.hostname=='holysic.test':
                if url.path=='/seed':
                    return request.fulfill(content_type='text/html',body='seed')
                file=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if file.is_relative_to(root) and file.is_file():
                    return request.fulfill(path=file,content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')
            return request.abort()
        ctx.route('**/*',route)
        page=ctx.new_page()
        page.set_default_timeout(10000)
        page.goto('https://holysic.test/seed')
        page.evaluate("""([k,r,d,p,i])=>{
          localStorage.setItem(k,JSON.stringify(r));localStorage.setItem(p+d,JSON.stringify(i));
          localStorage.setItem('@holysic/journal_last_day_v1',d);
        }""",[HISTORY,rows[::-1],day,PREFIX,item])
        page.goto('https://holysic.test')
        page.get_by_text('Bỏ qua',exact=True).click()
        page.get_by_role('tab',name='Thư viện',exact=True).click()
        page.get_by_text('Lịch sử nghe',exact=True).last.click()
        tid=page.get_by_test_id
        def shot(name):
            page.evaluate('()=>document.fonts.ready')
            page.wait_for_timeout(250)
            page.screenshot(path=captures/(name+'.png'),animations='disabled')
        tid('library-day-replay').wait_for()
        shot('library-390')
        tid('library-day-replay').click()
        expect(tid('journal-saved')).to_contain_text('cửa sổ')
        expect(tid('journal-stats')).to_contain_text('7 lượt')
        def action_bounds(width):
            for key in ('journal-tools','journal-write','journal-replay','journal-delete'):
                box=tid(key).bounding_box()
                assert box['width']>=43.9 and box['height']>=43.9 and box['x']>=0 and box['x']+box['width']<=width+.1,(key,box)
            expect(page.get_by_role('button',name='Sửa ghi chú',exact=True)).to_have_count(1)
        action_bounds(390)
        shot('day-390')
        def month_shot(name):
            tid('journal-date').click()
            expect(tid('journal-cell-'+day)).to_have_attribute('aria-label', re.compile('có ghi chú'))
            shot(name)
            tid('journal-date').click()
            expect(tid('journal-saved')).to_contain_text('cửa sổ')
        month_shot('month-390')
        page.set_viewport_size({'width':320,'height':568})
        page.add_style_tag(content='\n'.join(
            f'[style*="font-size: {i}px"]:not([style*="font-family: ionicons"]):not([style*="font-family: Ionicons"]) '
            f'{{font-size:{2*i}px !important;line-height:1.23 !important}}' for i in range(8,36)))
        shot('day-320-2x')
        month_shot('month-320-2x')
        action_bounds(320)
        tid('journal-replay').scroll_into_view_if_needed()
        shot('day-320-2x-end')
        # A floated dock must not conceal a keyboard-selected date. No default
        # day change, and focusing an empty lookup must not steal the next click.
        tid('journal-date').click()
        expect(tid('journal-cell-'+day)).to_have_attribute('aria-pressed', 'true')
        tid('journal-date').focus()
        visible="""el=>{const r=el.getBoundingClientRect(); return [r.top+3, r.bottom-3].every(
            y=>el.contains(document.elementFromPoint(r.left+r.width/2,y)))}"""
        def visit(key,back=False):
            page.keyboard.press('Shift+Tab' if back else 'Tab')
            item=tid(key)
            expect(item).to_be_focused()
            assert item.evaluate(visible), ('covered control',key,item.bounding_box())
        order=['journal-next-month']+['journal-cell-2024-06-%02d'%n for n in range(1,31)]
        for key in order:
            visit(key)
            if key.endswith('-27'):
                shot('month-320-keyboard')
        visit('replay-date')
        visit('replay-load')
        shot('month-320-submit')
        visit('replay-date',back=True)
        for key in reversed(order):
            visit(key,back=True)
        visit('journal-date',back=True)
        visit('journal-previous-month',back=True)
        tid('replay-date').focus()
        expect(tid('replay-date')).to_have_value('')
        page.mouse.move(140,298)
        page.mouse.wheel(0,435)
        page.wait_for_timeout(350)
        cell=tid('journal-cell-2024-06-27')
        assert cell.evaluate(visible)
        box=cell.bounding_box()
        page.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
        page.mouse.down()
        page.wait_for_timeout(110)
        assert abs(cell.bounding_box()['y']-box['y'])<1, 'date shifted mid-press'
        page.mouse.up()
        expect(tid('journal-date')).to_contain_text('27/06/2024')
        tid('journal-date').click()
        tid('replay-date').fill('21/6/2024')
        visit('replay-load')
        visit('replay-date',back=True)
        visit('replay-load')
        page.keyboard.press('Enter')
        expect(tid('journal-saved')).to_contain_text('cửa sổ')
        print('PASS month: bidirectional focus through grid, lookup and submit, empty lookup → date in one press, local keyboard return')
        tid('journal-replay').click()
        tid('replay-panel').wait_for()
        print('PASS real Library to journal and replay, 390×844 and 320×568 doubled text; reachable target bounds')
        browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--captures',type=Path,required=True)
    args=parser.parse_args()
    run(args.export.resolve(),args.chromium,args.captures)
