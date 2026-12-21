"""Real web folder lifecycle on an Expo export. No providers or external data."""
import argparse
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright

HOST='http://localhost:8765'
PREFS='@holysic/preferences_v1'

def run(browser,root,width):
    def handle(route):
        url=route.request.url
        if url.startswith(HOST+'/'):
            path=(root/(unquote(urlsplit(url).path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(root) and path.is_file():
                return route.fulfill(path=path)
        route.abort()
    p=browser.new_page(viewport={'width':width,'height':568 if width==320 else 844})
    p.set_default_timeout(5500)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',handle)
    p.add_init_script("""if (!localStorage.getItem('@holysic/preferences_v1')) {
        localStorage.setItem('@holysic/preferences_v1',JSON.stringify({onboarded:true,language:'vi',
          themeMode:innerWidth<360?'light':'dark',minimalHintSeen:true,launchAnimation:'off'}));
    }""")
    def label(s):return p.get_by_label(s,exact=True).last
    def btn(s):p.get_by_text(s,exact=True).last.click()
    def tab(s):p.get_by_role('tab',name=s,exact=True).click()
    def layout():return p.evaluate('k=>JSON.parse(localStorage.getItem(k)).homeLayout',PREFS)
    def create(name):
        btn('Thư mục mới')
        p.get_by_placeholder('Ví dụ: Chill, Nhạc Trịnh, Gym…').wait_for()
        p.get_by_role('textbox').last.fill(name)
        btn('Tạo')
        label('Tuỳ chọn '+name).wait_for()
    try:
        p.goto(HOST+'/')
        tab('Thư viện')
        label('Nhạc trên máy').click()
        create('Đêm')
        label('Quay lại').click()
        tab('Trang chủ')
        label('Lối tắt và tuỳ chỉnh trang chủ').click()
        btn('Ghim nguồn nhạc')
        label('Tìm nguồn nhạc').fill('dem')
        btn('Thư mục · Đêm')
        btn('2. Tải xuống')
        btn('Xong')
        pin=label('Thư mục Đêm')
        pin.wait_for()
        saved=layout()
        assert saved['doors'][1].startswith('folder:') and 'Đêm' not in str(saved)
        pin.click()
        label('Quay lại').click()
        label('Tuỳ chọn Đêm').click()
        btn('Đổi tên')
        p.get_by_text('Đổi tên thư mục',exact=True).wait_for()
        p.get_by_role('textbox').last.fill('Bình minh')
        btn('Lưu')
        label('Tuỳ chọn Bình minh').wait_for()
        label('Quay lại').click()
        label('Thư mục Bình minh').click()
        assert layout()['doors']==saved['doors']
        print(width,'pin via search, swap, open, rename, reopen PASS')
        label('Quay lại').click()
        if width==390:
            label('Tuỳ chọn Bình minh').click()
            btn('Chuyển tới thư mục…')
            btn('Thư mục mới ở đây')
            new=p.get_by_placeholder('Tên thư mục mới')
            new.fill('Nhạc nhà')
            new.press('Enter')
            p.get_by_text('HolySic / Nhạc nhà',exact=True).wait_for()
            btn('Chuyển vào đây')
            label('Tuỳ chọn Bình minh').wait_for(state='hidden')
            label('Quay lại').click()
            label('Lối tắt và tuỳ chỉnh trang chủ').click()
            p.get_by_text('2. Thư mục · Nhạc nhà/Bình minh',exact=True).wait_for()
            btn('Xong')
            label('Thư mục Bình minh').click()
            p.get_by_text('Thư mục trống — thêm bài từ ứng dụng Tệp, hoặc chuyển bài từ thư mục khác vào đây.',exact=True).wait_for()
            assert layout()['doors']==saved['doors']
            print(width,'move to new parent, live path, reopen PASS')
            label('Quay lại').click()
            label('Thư mục Nhạc nhà').click()
        label('Tuỳ chọn Bình minh').click()
        btn('Xoá thư mục')
        btn('Xoá')
        if width==390:
            label('Tuỳ chọn Bình minh').wait_for(state='hidden')
            label('Tuỳ chọn thư mục').click()
        create('Bình minh')
        if width==390:
            label('Quay lại').click()
        label('Quay lại').click()
        label('Thư mục Mất kết nối').click()
        btn('Kết nối lại thư mục')
        p.get_by_text('Kết nối lại thư mục',exact=True).wait_for()
        assert not label('Quay lại').is_visible()
        assert layout()['doors']==saved['doors']
        btn('Bỏ ghim')
        p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).homeLayout.doors.length===3',arg=PREFS)
        assert saved['doors'][1] not in layout()['doors']
        assert not errors,errors
        print(width,'recreated directory rejected, reconnect, unpin PASS')
    except Exception:
        print(errors,p.locator('body').inner_text()[-950:])
        raise
    finally:
        p.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium',default='/tmp/chromium')
    args=parser.parse_args()
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        for width in (390,320):
            run(browser,args.export.resolve(),width)
        browser.close()
