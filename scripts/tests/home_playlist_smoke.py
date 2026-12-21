"""Playlist pin recovery on an Expo export. No providers or external data."""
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
    p.set_default_timeout(30000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    p.route('**/*',handle)
    p.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false});
    const orig=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
        if(window.blockSave && k==='@holysic/preferences_v1')throw Error('disk full');
        return orig.call(this,k,v);
    };
    if(!localStorage.getItem('@holysic/preferences_v1')){
        localStorage.setItem('@holysic/playlists_v1',JSON.stringify([{id:'old',name:'Đêm',description:'Nội dung old',tracks:[],trackIds:[],createdAt:1,updatedAt:1}]));
        localStorage.setItem('@holysic/preferences_v1',JSON.stringify({onboarded:true,language:'vi',
          themeMode:innerWidth<360?'light':'dark',minimalHintSeen:true,launchAnimation:'off',
          homeLayout:{doors:['local','playlist:old','liked']}}));
    }""")
    def btn(s):p.get_by_text(s,exact=True).last.click()
    def label(s):return p.get_by_label(s,exact=True).last
    def rows(*items):
        p.evaluate("x=>localStorage.setItem('@holysic/playlists_v1',JSON.stringify(x))",
                   [dict(id=k,name=n,description='Nội dung '+k,trackIds=[],tracks=[],createdAt=1,updatedAt=1) for k,n in items])
    def check(key):
        expected=['local','playlist:'+key,'liked'] if key else ['local','liked']
        p.wait_for_function("x=>JSON.stringify(JSON.parse(localStorage.getItem('@holysic/preferences_v1')).homeLayout.doors)===JSON.stringify(x)",arg=expected)
    original=('old','Đêm')
    replacement=('new','Đêm')
    def missing():
        label('Playlist, Thiếu playlist').click()
        p.get_by_text('Kiểm tra lại',exact=True).wait_for()
    try:
        p.goto(HOST+'/')
        label('Playlist, Đêm').wait_for()
        rows(('old','Đêm mới'))
        p.evaluate("window.dispatchEvent(new StorageEvent('storage',{key:'@holysic/playlists_v1'}))")
        label('Playlist, Đêm mới').click()
        p.get_by_text('Nội dung old',exact=True).first.wait_for()
        check('old')
        print(width,'rename, offline open PASS')
        rows(replacement)
        p.reload()
        missing()
        check('old')
        rows(original,replacement)
        btn('Kiểm tra lại')
        p.get_by_text('Đã tìm lại playlist cũ. Ghim vẫn ở vị trí ban đầu.',exact=True).wait_for()
        check('old')
        rows(replacement)
        p.reload()
        missing()
        label('Tìm playlist thay thế').fill('dem')
        btn('Đêm')
        rows()
        btn('Thay ghim')
        p.get_by_text('Thư viện vừa thay đổi. Hãy chọn lại.',exact=True).wait_for()
        check('old')
        print(width,'restored ID, removed candidate PASS')
        rows(replacement)
        btn('Kiểm tra lại')
        btn('Đêm')
        p.evaluate('window.blockSave=true')
        btn('Thay ghim')
        p.get_by_text('Chưa lưu được. Ghim cũ vẫn còn.',exact=True).wait_for()
        check('old')
        p.evaluate('window.blockSave=false')
        btn('Thay ghim')
        check('new')
        p.reload()
        label('Playlist, Đêm').click()
        p.get_by_text('Nội dung new',exact=True).first.wait_for()
        rows()
        p.reload()
        missing()
        btn('Bỏ ghim')
        btn('Xác nhận bỏ ghim')
        check(None)
        print(width,'write failure, retry, reload, explicit removal PASS')
        assert not errors,errors
    except Exception:
        print(errors,p.locator('body').inner_text()[-650:])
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
