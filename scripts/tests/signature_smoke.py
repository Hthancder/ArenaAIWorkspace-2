"""Synthetic Expo Web in Chromium, no services, no private library. Pass --out for captures."""
import argparse,json
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST

PREFS='@holysic/preferences_v1'
def exercise(browser,root,width,out,linked=False):
    ctx=browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},has_touch=True,
        service_workers='block',accept_downloads=True,reduced_motion='reduce')
    page=ctx.new_page()
    page.set_default_timeout(18000)
    failures=[];outgoing=[]
    page.on('pageerror',lambda error:failures.append(str(error)))
    def route(r):
        url=urlsplit(r.request.url)
        if url.hostname==urlsplit(HOST).hostname:
            path=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(root) and path.is_file():return r.fulfill(path=path)
        outgoing.append(url.hostname);r.abort()
    ctx.route('**/*',route)
    page.add_init_script("""if(!localStorage.getItem('@holysic/preferences_v1')){
      localStorage.setItem('@holysic/preferences_v1',JSON.stringify({launchAnimation:'off',minimalHintSeen:true,
        profileName:'HS_PRIVATE_D3',onboarded:true,language:'vi',themeMode:'dark',haptics:'off',
        fontStyle:'mono',playerStyle:'POSTER',playerLooks:{'song:X':{style:'TYPOGRAPHY'},'list:Q':{style:'IPOD'}}}));
    }
    const orig=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v){
      if(window.reject && k==='@holysic/preferences_v1')throw Error('Simulated full disk');
      return orig.call(this,k,v);
    };
    window.starts=0; HTMLMediaElement.prototype.play=()=>{starts++;return Promise.resolve()};""")
    def shot(name):
        if out:
            page.wait_for_timeout(400)
            page.screenshot(path=str(out/f'{width}-{name}.png'))
    def prefs():return page.evaluate('k=>JSON.parse(localStorage.getItem(k))',PREFS)
    def book():return json.loads(prefs()['signatureStyles'])
    def btn(s):return page.get_by_role('button',name=s,exact=True).last
    def txt(s):return page.get_by_text(s,exact=True).last
    def click(s):
        if s in ('Nhập tệp','Xuất tệp','Xóa mẫu','Đổi tên') and not btn(s).count():btn('Quản lý mẫu').click()
        btn(s).click()
    def styles():
        page.get_by_role('tab',name='HolySic',exact=True).click()
        txt('Giao diện & màu sắc').click()
        btn('Phong cách').wait_for()
    def upload(content):
        with page.expect_file_chooser() as pick:click('Nhập tệp')
        pick.value.set_files({'name':'demo.holysic-style.json','mimeType':'application/json','buffer':content.encode()})
    try:
        page.goto(HOST)
        styles()
        before=prefs()
        shot('entry')
        click('Phong cách');shot('compact');click('Tất cả')
        for s in ['Halo Noir','Theo bìa','Đêm OLED','Rừng đêm','Đại dương','Cassette','Giấy & mực',
                  'Obsidian','Ivory','Midnight Blue','Bordeaux','Titanium']:btn(s).wait_for()
        if width==390:
            for s in ['Halo Noir','Theo bìa','Đêm OLED','Rừng đêm','Đại dương','Cassette','Giấy & mực',
                      'Obsidian','Ivory','Midnight Blue','Bordeaux','Titanium']:
                click(s)
                txt('Đang thử · '+s).wait_for()
                assert not prefs().get('signatureStyles')
            assert btn('Dùng phong cách này').is_enabled()
            click('Bordeaux')
            assert btn('Dùng phong cách này').is_disabled()
            click('Cho phép phông hệ thống nếu thiếu phông')
            assert btn('Dùng phong cách này').is_enabled()
        click('Ivory');page.wait_for_timeout(320);shot('ivory')
        click('Midnight Blue');page.wait_for_timeout(320);shot('midnight')
        click('Lời');page.get_by_test_id('hs-personal-signature-lyrics').wait_for()
        click('Trình phát');page.get_by_test_id('hs-personal-look-preview').wait_for()
        click('Trang chủ')
        assert not prefs().get('signatureVisual')
        assert not page.evaluate('window.starts')
        outgoing.clear()
        text=json.dumps({'format':'holysic-style','version':1,'name':'Mực đêm',
            'visual':{'scheme':'dark','background':'#0B1525','foreground':'#EFF4FF','accent':'#94C6FF','coverPercent':20}})
        upload(text.replace('"accent":','"accent":"#000000","accent":'))
        txt('Tệp có khóa trùng.').wait_for();shot('reject')
        assert not prefs().get('signatureStyles')
        upload(text.replace('#EFF4FF','#0B1525'))
        txt('Chữ khó đọc trên nền này.').wait_for()
        assert not btn('Lưu bản nhập').count() and not prefs().get('signatureStyles')
        txt('Đang thử · Midnight Blue').wait_for()
        upload(text)
        btn('Lưu bản nhập').wait_for()
        assert not btn('Dùng phong cách này').count() and not prefs().get('signatureStyles')
        if width==390:
            page.evaluate('window.reject=true')
            click('Lưu bản nhập');txt('Chưa lưu được. Hãy thử lại hoặc mở lại để xem thay đổi mới.').wait_for()
            assert not prefs().get('signatureStyles') and not prefs().get('signatureVisual')
            page.evaluate('window.reject=false')
        click('Lưu bản nhập');txt('Đã lưu mẫu. Giao diện chưa đổi.').wait_for()
        assert len(book()['items'])==1 and not prefs().get('signatureVisual')
        click('Xuất tệp')
        with page.expect_download() as dl:click('Chia sẻ tệp')
        data=dl.value.path().read_text()
        assert 'HS_PRIVATE_D3' not in data and json.loads(data)==json.loads(text)
        assert not outgoing,outgoing
        upload(text)
        page.get_by_label('Tên mẫu',exact=True).wait_for()
        assert page.get_by_label('Tên mẫu',exact=True).input_value()=='Mực đêm (2)'
        click('Hủy')
        click('Có sẵn')
        if not btn('Midnight Blue').count():click('Tất cả')
        click('Midnight Blue')
        click('Dùng phong cách này')
        page.wait_for_function('k=>!!JSON.parse(localStorage.getItem(k)).signatureVisual',arg=PREFS)
        assert prefs()['haptics']=='off' and json.loads(prefs()['signatureVisual'])['background']=='#0B1525'
        page.wait_for_timeout(400)
        applied=prefs();shot('applied')
        assert not page.evaluate('window.starts')
        assert applied['playerStyle']==before['playerStyle']
        assert applied['playerLooks']==before['playerLooks']
        page.evaluate("k=>{const p=JSON.parse(localStorage.getItem(k));p.fontStyle='rounded';localStorage.setItem(k,JSON.stringify(p))}",PREFS)
        page.reload();styles();click('Hoàn tác phong cách')
        page.wait_for_function('k=>!JSON.parse(localStorage.getItem(k)).signatureVisual',arg=PREFS)
        assert prefs()['fontStyle']=='rounded' and prefs()['haptics']=='off' and prefs()['playerLooks']==before['playerLooks']
        assert len(book()['items'])==1 and 'undo' not in book()
        if linked:
            # D x G: use a personal template, retain only visual values on
            # deletion, and abort the entire deletion on a failed write.
            def spaces():return page.evaluate("JSON.parse(localStorage.getItem('@holysic/spaces_v1'))")
            tid=page.get_by_test_id
            ident=book()['items'][0]['id']
            tid('space-entry').click()
            tid('template-night').click()
            tid('space-field-signatureId').click()
            click('Mực đêm')
            tid('space-use').click()
            tid('new-space').wait_for()
            saved=spaces()
            assert saved['items'][0]['visual']['signatureId']==ident
            assert 'tone' not in saved['items'][0]['visual']
            click('Đóng')
            click('Phong cách');click('Của tôi');click('Mực đêm')
            click('Đổi tên')
            page.get_by_label('Tên mẫu',exact=True).fill('Bên sông')
            click('Lưu mẫu')
            btn('Bên sông').wait_for()
            assert spaces()==saved and book()['items'][0]['id']==ident
            click('Xóa mẫu');click('Hủy')
            assert len(book()['items'])==1
            click('Xóa mẫu')
            page.evaluate('window.reject=true')
            click('Xóa và giữ bản chụp')
            txt('Chưa lưu được. Hãy thử lại hoặc mở lại để xem thay đổi mới.').wait_for()
            assert len(book()['items'])==1 and spaces()==saved
            page.evaluate('window.reject=false')
            click('Xóa và giữ bản chụp')
            txt('Đã xóa mẫu. Giao diện đang dùng vẫn được giữ.').wait_for()
            assert book()['items']==[] and book()['frozen'][ident]['background']=='#0B1525'
            assert not prefs().get('signatureVisual') and prefs()['haptics']=='off'
            assert not page.evaluate('window.starts')
            page.reload()
            styles()
            tid('space-entry').click()
            click('Sửa '+saved['items'][0]['name'])
            assert 'Bản chụp đã giữ' in tid('space-field-signatureId').inner_text()
            assert spaces()==saved and not page.evaluate('window.starts')
            shot('kept-space')
        if width==430:
            click('Phong cách');click('Của tôi');click('Mực đêm')
            original_id=book()['items'][0]['id']
            click('Đổi tên')
            page.get_by_label('Tên mẫu',exact=True).fill('Hồ thu')
            click('Lưu mẫu');btn('Hồ thu').wait_for()
            assert book()['items'][0]['id']==original_id
            click('Tinh chỉnh');click('Bề mặt');click('Rộng');click('Lớn')
            click('Cập nhật mẫu');click('Lưu mẫu')
            txt('Đang thử · Hồ thu').wait_for()
            assert book()['items'][0]['visual']['density']=='roomy'
            assert not prefs().get('signatureVisual')
            click('Lưu thành mẫu');click('Lưu mẫu')
            btn('Hồ thu (2)').wait_for()
            assert len(book()['items'])==2
            click('Xóa mẫu');click('Hủy');assert len(book()['items'])==2
            click('Xóa mẫu');click('Xác nhận xóa')
            txt('Đã xóa mẫu. Giao diện đang dùng vẫn được giữ.').wait_for()
            assert len(book()['items'])==1 and book()['items'][0]['id']==original_id
            page.evaluate("k=>{const p=JSON.parse(localStorage.getItem(k));p.setupProgress='look,look,tour';p.onboarded=false;localStorage.setItem(k,JSON.stringify(p))}",PREFS)
            page.reload();btn('Hồ thu').wait_for();click('Hồ thu')
            assert not prefs().get('signatureVisual')
            click('Tiếp tục');btn('Bắt đầu nghe').wait_for()
            assert json.loads(prefs()['signatureVisual'])['radius']=='large'
            assert prefs()['playerLooks']==before['playerLooks']
        if width==320 and not linked:
            click('Phong cách')
            page.add_style_tag(content='[dir=auto]{font-size:1.55em!important;line-height:1.2!important;}')
            click('Của tôi');click('Mực đêm');click('Tinh chỉnh');click('Màu')
            page.get_by_label('Nền',exact=True).last.fill('#EFF4FF')
            txt('Chữ khó đọc trên nền này.').wait_for()
            shot('large-warning')
            assert btn('Dùng phong cách này').is_disabled()
            page.set_viewport_size({'width':844,'height':390})
            click('Thử màu dễ đọc')
            click('Lưu thành mẫu')
            page.get_by_label('Tên mẫu',exact=True).fill('Nắng dịu')
            click('Lưu mẫu')
            txt('Đã lưu mẫu. Giao diện chưa đổi.').wait_for()
            assert len(book()['items'])==2 and not prefs().get('signatureVisual')
            shot('landscape')
        assert not failures,failures
        print('PASS',width,'12 looks, three previews, duplicate rejection, import/export, no profile/activation, durable field-wise undo',flush=True)
    except Exception:
        print('ERROR',width,failures,page.locator('body').inner_text()[-900:],flush=True)
        shot('failed')
        raise
    finally:ctx.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('web',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path);args=ap.parse_args()
    if args.out:args.out.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        for width in [390,320,430]:exercise(browser,args.web.resolve(),width,args.out,width==390)
        exercise(browser,args.web.resolve(),320,args.out,True)
        browser.close()
