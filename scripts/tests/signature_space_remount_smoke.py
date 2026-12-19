"""Verify that projection can change a title without closing the open Space sheet."""
from pathlib import Path
from urllib.parse import unquote,urlsplit
import argparse
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser()
parser.add_argument('export',type=Path)
parser.add_argument('--chromium',required=True)
parser.add_argument('--out',type=Path)
args=parser.parse_args()
root=args.export.resolve()
dst=args.out
if dst:dst.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=args.chromium)
    page=b.new_page(viewport={'width':390,'height':844},service_workers='block',reduced_motion='reduce')
    page.set_default_timeout(20000)
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return r.fulfill(path=f)
        r.abort()
    page.route('**/*',route)
    page.add_init_script("""
    if(!localStorage.getItem('@holysic/preferences_v1')){
        localStorage['@holysic/preferences_v1']=JSON.stringify({profileName:'Minh',language:'vi',themeMode:'dark',
            launchAnimation:'off',headingFont:'serif',fontStyle:'system',minimalHintSeen:true,onboarded:true});
        localStorage['@holysic/spaces_v1']=JSON.stringify({version:1,revision:3,shortcut:false,rules:[],
          items:[{id:'mid',name:'Xanh đêm',symbol:'moon',visual:{signatureId:'midnight'}},
                 {id:'sun',name:'Giấy ngà',symbol:'sunny',visual:{signatureId:'ivory'}}],manual:{id:null}});
    }
    """)
    get=page.get_by_test_id
    try:
        page.goto('https://holysic.test/')
        page.get_by_role('tab',name='HolySic',exact=True).first.click()
        page.get_by_text('Giao diện & màu sắc',exact=True).first.click()
        get('space-entry').click()
        get('pick-mid').wait_for()
        page.wait_for_timeout(440)
        page.evaluate("window.dock=document.querySelector('[data-testid=app-bottom-dock]')")
        if dst:page.screenshot(path=dst/'before.png')
        head=page.get_by_text('Tuỳ biến diện mạo HolySic',exact=True).first
        def heading():return head.evaluate('el=>getComputedStyle(el).fontFamily')
        base=heading()
        for id in ['mid','sun','common']:
            get('pick-'+id).click()
            page.wait_for_timeout(850)
            result=page.evaluate("""()=>{
                const stored=JSON.parse(localStorage.getItem('@holysic/spaces_v1'));
                const raw=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
                return {active:stored.manual.id,sameDock:window.dock===document.querySelector('[data-testid=app-bottom-dock]'),
                    raw:raw.signatureVisual,heading:raw.headingFont,body:raw.fontStyle,
                    sheet:!!document.querySelector('[data-testid=pick-mid]'),
                    entry:!!document.querySelector('[data-testid=space-entry]')};
            }""")
            if dst:page.screenshot(path=dst/(id+'.png'))
            print(id,result,heading(),errors,flush=True)
            assert result['active']==(id if id!='common' else None)
            assert result['sameDock'] and result['sheet']
            assert (heading()!=base)==(id=='mid')
            assert result['heading']=='serif' and result['body']=='system'
        assert not errors,errors
    finally:b.close()
