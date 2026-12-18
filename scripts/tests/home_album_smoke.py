"""Run on a local Expo web export with Python Playwright. All source requests are mocked."""
import argparse
import re
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright

HOST = 'http://localhost:8765'
SESSION = '@holysic/playback_session_v1'
PREFS = '@holysic/preferences_v1'
album = dict(wrapperType='collection', collectionId=512, collectionName='Bên kia mùa hạ',
             artistName='Test', artworkUrl100='https://is1-ssl.mzstatic.com/test/100x100bb.jpg', trackCount=8)
songs = [dict(album, wrapperType='track', trackId=100+i, trackName=f'Bài mẫu {i+1}',
              trackTimeMillis=180000) for i in range(8)]


def run(browser, root, width):
    def handle(route):
        url = route.request.url
        if url==HOST + '/blank':return route.fulfill(content_type='text/html',body='fixture')
        if url.startswith(HOST + '/'):
            file = (root / (unquote(urlsplit(url).path).lstrip('/') or 'index.html')).resolve()
            if file.is_relative_to(root) and file.is_file():
                return route.fulfill(path=file)
        if 'mzstatic.com' in url:
            return route.fulfill(path=root/'favicon.ico', headers={'access-control-allow-origin': '*'})
        if 'itunes.apple.com' in url:
            rows = [album]+songs if 'lookup' in url else songs
            if 'entity=album' in url:
                rows = [album, dict(album, collectionId=777, collectionName='Phía bên kia')]
            return route.fulfill(json={'resultCount': len(rows), 'results': rows},
                                 headers={'access-control-allow-origin': '*'})
        route.abort()

    p = browser.new_page(viewport={'width': width, 'height': 568 if width == 320 else 844})
    p.set_default_timeout(8500)
    errors = []
    p.on('pageerror', lambda e: errors.append(str(e)))
    p.route('**/*', handle)
    p.add_init_script("""if (!localStorage.getItem('@holysic/preferences_v1')) {
      const queue=[9,101,101,105].map(i=>({id:'itunes-'+i,title:'Track '+i,artist:'Test',
        durationSec:180,source:'itunes',artworkUrl:'',albumId:'9'}));
      localStorage.setItem('@holysic/preferences_v1', JSON.stringify({onboarded:true,language:'vi',
        themeMode:innerWidth<360?'light':'dark',resumeQueue:true,minimalHintSeen:true,launchAnimation:'off'}));
      localStorage.setItem('@holysic/playback_session_v1', JSON.stringify({queue,index:0,positionSec:25,
        repeat:'OFF',shuffle:false}));
    }""")
    p.goto(HOST+'/')
    def read(key):
        return p.evaluate('k=>JSON.parse(localStorage.getItem(k))', key)

    def btn(label):
        p.get_by_text(label, exact=True).last.click()

    def check(ids):
        p.wait_for_function('''([key,expected])=>{
          const s=JSON.parse(localStorage.getItem(key));
          return s.index===0 && JSON.stringify(s.queue.map(t=>t.id))===JSON.stringify(expected);
        }''', arg=[SESSION, ['itunes-'+str(n) for n in ids]])

    old = [9,101,101,105]
    for dest in ('end', 'next'):
        p.get_by_role('button', name=re.compile('Thêm vào hàng chờ,')).first.click()
        p.get_by_text('Chọn bài để thêm', exact=True).wait_for()
        check(old)
        if dest == 'end':
            p.get_by_text('Thêm vào cuối · 8 bài', exact=True).dblclick()
            check(old + list(range(100,108)))
        else:
            btn('Chọn bài để thêm')
            p.get_by_role('checkbox').nth(5).click()
            p.get_by_role('checkbox').nth(1).click()
            btn('Phát tiếp theo · 2 bài')
            check([9,101,105,101,101,105])
        btn('Hoàn tác')
        check(old)
        p.get_by_role('button', name='Đóng', exact=True).last.click()
        print(width, dest, 'undo PASS')

    def edit():
        p.get_by_label('Lối tắt và tuỳ chỉnh trang chủ', exact=True).first.click()

    edit()
    btn('Đĩa than')
    if width >= 360:
        btn('Cao')
    btn('Ghim nguồn nhạc')
    btn('Album · Bên kia mùa hạ')
    btn('2. Tải xuống')
    btn('Màu theo nhạc')
    btn('Theo giao diện')
    btn('Xong')
    p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).musicColorMode==='theme'", arg=PREFS)
    assert read(PREFS)['homeLayout']['doors'][1] == 'album:512'
    if width >= 360:
        assert read(PREFS)['homeLayout']['coverSize'] == 'high'
    p.reload()
    p.get_by_role('button', name=re.compile('Thêm vào hàng chờ, Phía bên kia')).first.wait_for()
    edit()
    btn('Gọn')
    p.get_by_role('button', name='Hủy', exact=True).first.click()
    btn('Bỏ thay đổi')
    assert read(PREFS)['homeLayout']['coverStyle'] == 'vinyl'
    assert not errors, errors
    print(width, 'replace pin, save, reload, cancel PASS')
    # A separate cold entry with both sources eligible. Keep the pin,
    # choose album 777, then default returns the unfinished track.
    p.goto(HOST+'/blank')
    p.evaluate('''()=>{
      const text=localStorage.getItem('@holysic/preferences_v1'),prefs=JSON.parse(text);
      prefs.resumeQueue=false;
      localStorage.setItem('@holysic/preferences_v1',JSON.stringify(prefs));
      localStorage.removeItem('@holysic/playback_session_v1');
      localStorage.setItem('@holysic/history_v1',JSON.stringify([{id:'t1',playedAt:Date.now()-2000,listenedSec:32,
        track:{id:'itunes-92',title:'Gần đây',artist:'Minh',source:'itunes',durationSec:180,artworkUrl:''}}]));
      localStorage.setItem('@holysic/spaces_v1',JSON.stringify({version:1,revision:1,items:[{
        id:'reading',name:'Đọc sách',symbol:'book',visual:{homeCover:'editorial',preferAlbum:true}}],
        shortcut:true,manual:{id:'reading'},rules:[]}));
    }''')
    p.goto(HOST+'/')
    hero=p.get_by_test_id('hs-personal-home-'+('compact' if width<360 else 'editorial'))
    hero.get_by_role('button',name=re.compile('Album nổi bật, Phía bên kia')).wait_for()
    prior=read(PREFS)['homeLayout']
    edit()
    p.get_by_text('Bạn đang sửa bản chung. Bìa hiện theo Đọc sách.',exact=True).wait_for()
    p.get_by_role('button',name='Hủy',exact=True).first.click()
    p.get_by_test_id('home-space').click()
    p.get_by_test_id('pick-common').click()
    default=p.get_by_test_id('hs-personal-home-'+('compact' if width<360 else 'vinyl'))
    default.get_by_role('button',name=re.compile('Nghe lại, Gần đây')).wait_for()
    assert read(PREFS)['homeLayout']==prior and not read(SESSION)
    assert not errors,errors
    print(width,'Space cover and priority, pinned album excluded, defaults restored PASS')
    p.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium', default='/tmp/chromium')
    args = parser.parse_args()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.chromium, args=['--disable-dev-shm-usage'])
        for width in (390, 320):
            run(browser, args.export.resolve(), width)
        browser.close()
