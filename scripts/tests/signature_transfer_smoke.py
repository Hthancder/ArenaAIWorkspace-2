"""D4: two open Style editors, a cold reopen, and a synthetic battery change. No provider."""
import argparse
import json
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST
from signature_smoke import PREFS

FONT = 'Cho phép phông hệ thống nếu thiếu phông'
SAVER = 'Đang tạm giảm hiệu ứng để tiết kiệm pin.'
SAVE = 'Lưu bản nhập'
APPLY = 'Dùng phong cách này'
READY = 'Đã lưu mẫu. Giao diện chưa đổi.'


def run(browser, web, out, width):
    ctx = browser.new_context(viewport={'width': width, 'height': 568 if width == 320 else 844},
                              has_touch=True, accept_downloads=True, reduced_motion='reduce', service_workers='block')
    errors, outbound = [], []

    def route(request):
        url = urlsplit(request.request.url)
        if url.hostname == urlsplit(HOST).hostname:
            file = (web / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if file.is_relative_to(web) and file.is_file():
                return request.fulfill(path=file)
        outbound.append(url.hostname)
        request.abort()

    ctx.route('**/*', route)
    ctx.set_default_timeout(18000)
    ctx.add_init_script("""
        if(!localStorage.getItem('@holysic/preferences_v1')) {
          localStorage.setItem('@holysic/preferences_v1',JSON.stringify({
            onboarded:true,language:'vi',themeMode:'light',profileName:'Minh',headingFont:'body',
            accentColor:'#3B286E',appBackdrop:'plain',
            launchAnimation:'off',minimalHintSeen:true,haptics:'off',motionFx:'high',
            perfAutoBattery:true,perfBatteryAt:20,perfSaverLevel:'strong',fontStyle:'mono',playerStyle:'POSTER'
          }));
        }
        Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
        const power=Object.assign(new EventTarget(),{charging:false,level:.92});
        Object.defineProperty(navigator,'getBattery',{value:async()=>power,configurable:true});
        window.setPower=(level,charging=false)=>{
          Object.assign(power,{charging,level});
          power.dispatchEvent(new Event('levelchange'));power.dispatchEvent(new Event('chargingchange'));
        };
        window.plays=0;HTMLMediaElement.prototype.play=async()=>{plays++};
    """)
    model = {'format': 'holysic-style', 'version': 1, 'name': 'Hừng đông',
             'visual': {'scheme': 'dark', 'background': '#181214', 'foreground': '#FBFBFB', 'accent': '#F0B088',
                        'coverPercent': 0, 'transition': 'soft', 'body': 'inter', 'vibration': 'full'}}
    raw = json.dumps(model, ensure_ascii=False).encode()

    def button(p, s):
        return p.get_by_role('button', name=s, exact=True).last

    def label(p, s):
        return p.get_by_text(s, exact=True).last

    def click(p, s):
        button(p, s).click()

    def prefs(p):
        return p.evaluate('k=>JSON.parse(localStorage.getItem(k))', PREFS)

    def book(p):
        return json.loads(prefs(p).get('signatureStyles') or '{"items":[]}')

    def name(p):
        return p.get_by_label('Tên mẫu', exact=True).last

    def open_editor(p):
        p.goto(HOST)
        p.get_by_role('tab', name='HolySic', exact=True).click()
        label(p, 'Giao diện & màu sắc').click()
        click(p, 'Phong cách')
        if width == 320:
            p.evaluate("""()=>{
              const rules = [...document.styleSheets].flatMap(s=>[...s.cssRules])
                .filter(r=>r.selectorText?.startsWith('.')&&r.style.fontSize.endsWith('px'))
                .map(r=>r.selectorText+':not([style*="ionicons" i]){font-size:'+parseFloat(r.style.fontSize)*2+'px!important;line-height:1.23!important}');
              for(let n=8;n<=44;n+=.5)rules.push('[style*="font-size: '+n+'px"]:not([style*="ionicons" i]){font-size:'+n*2+'px!important;line-height:1.23!important}');
              const style=document.createElement('style');style.textContent=rules.join(' ');document.head.append(style);
            }""")

    def upload(p, data):
        if not button(p, 'Nhập tệp').count():
            click(p, 'Quản lý mẫu')
        with p.expect_file_chooser() as file:
            click(p, 'Nhập tệp')
        file.value.set_files({'name': 'demo.holysic-style.json', 'mimeType': 'application/json', 'buffer': data})

    def shot(p, tag, focus):
        button(p, focus).evaluate('el=>el.scrollIntoView({block:"center"})')
        p.wait_for_timeout(190)
        box = button(p, focus).bounding_box()
        assert box and box['x'] >= -1 and box['x']+box['width'] <= width+1 and box['height'] >= 44, box
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if out:
            p.screenshot(path=out / f'D4-{width}-{tag}.png')

    a, b = ctx.new_page(), ctx.new_page()
    try:
        for p in (a, b):
            p.on('pageerror', lambda e: errors.append(str(e)))
            open_editor(p)
        outbound.clear()
        # A dark accent on a light custom theme must not be compared with a
        # different preset's dark background when the user opens the editor.
        click(a, 'Quản lý mẫu')
        assert not label(a, 'Chữ khó đọc trên nền này.').count()
        shot(a, 'custom-light', 'Xuất tệp')
        click(a, 'Xuất tệp')
        with a.expect_download() as dl:
            click(a, 'Chia sẻ tệp')
        custom = json.loads(dl.value.path().read_text(encoding='utf-8'))
        assert custom['visual'] == dict(scheme='light', background='#F6F5FA', foreground='#15131C',
                                        accent='#3B286E', coverPercent=0, title='mono', body='mono')
        assert not book(a)['items'] and not prefs(a).get('signatureVisual')
        # Invalid UTF-8 and invalid content never enter preview or write a record.
        for invalid, msg in [
            (raw.replace(b'"accent":', b'"accent":"#EEEEEE","accent":'), 'Tệp có khóa trùng.'),
            (raw.replace(b'#181214', b'#181214FF'), 'Màu cần đủ sáu chữ số, ví dụ #0B1525.'),
            (raw.replace(b'"version": 1', b'"version": 2'), 'Chưa hỗ trợ phiên bản tệp này.'),
            (raw.replace(b'"coverPercent": 0', b'"coverPercent": "0"'), 'Mức màu bìa phải là số nguyên 0–100.'),
            (raw.replace(b'"name"', b'"profileName"'), 'Tệp chứa trường không được phép.'),
            (raw[:-1], 'Tệp không đúng định dạng.'),
            (raw[:40] + bytes([255]) + raw[40:], 'Tệp không đúng định dạng.'),
            (raw.ljust(65537, b' '), 'Tệp vượt quá 64 KiB.'),
        ]:
            upload(a, invalid)
            label(a, msg).wait_for()
            assert not button(a, SAVE).count() and not book(a)['items']
        upload(a, raw.ljust(65536, b' '))
        upload(b, raw.replace(b'#F0B088', b'#DDEEFF'))
        for p in (a, b):
            button(p, FONT).wait_for()
            assert button(p, SAVE).is_disabled()
            click(p, FONT)
        name(b).focus()
        b.evaluate('setPower(.09)')
        label(b, SAVER).wait_for()
        assert button(b, SAVE).is_enabled() and name(b).input_value() == model['name']
        click(a, SAVE)
        label(a, READY).wait_for()
        first = book(a)['items'][0]
        assert first['visual'] == model['visual'] and not prefs(a).get('signatureVisual')
        click(b, SAVE)
        label(b, 'Tên vừa được dùng. Xem lại tên gợi ý rồi lưu.').wait_for()
        assert name(b).input_value() == 'Hừng đông (2)' and book(b)['items'] == [first]
        shot(b, 'conflict', SAVE)
        click(b, SAVE)
        label(b, READY).wait_for()
        assert book(b)['items'][1:] == [first] and prefs(b)['motionFx'] == 'high'
        second = book(b)['items'][0]
        assert second['name'] == 'Hừng đông (2)' and second['visual']['accent'] == '#DDEEFF'
        assert second['id'] != first['id'] and not prefs(b).get('signatureVisual')
        # The same preview was approved, unrelated edits or a power signal do not re-prompt.
        assert button(b, APPLY).is_enabled()
        click(b, APPLY)
        b.wait_for_function("k=>!!JSON.parse(localStorage.getItem(k)).signatureVisual", arg=PREFS)
        assert prefs(b)['motionFx'] == 'medium' and prefs(b)['haptics'] == 'off'
        click(b, 'Phong cách')
        label(b, SAVER).wait_for()
        b.evaluate('setPower(.09,true)')
        label(b, SAVER).wait_for(state='detached')
        assert prefs(b)['motionFx'] == 'medium'
        open_editor(b)
        label(b, 'Đang dùng · Hừng đông (2)').wait_for()
        click(b, 'Quản lý mẫu')
        assert not button(b, FONT).count() and button(b, 'Xuất tệp').is_enabled()
        shot(b, 'export', 'Xuất tệp')
        click(b, 'Xuất tệp')
        with b.expect_download() as dl:
            click(b, 'Chia sẻ tệp')
        exported = json.loads(dl.value.path().read_text(encoding='utf-8'))
        assert exported == {key: second[key] for key in model}
        click(b, 'Đổi tên')
        name(b).fill('Ivory')
        label(b, 'Tên đã có. Sẽ lưu là: Ivory (2)').wait_for()
        shot(b, 'rename', 'Lưu mẫu')
        click(b, 'Lưu mẫu')
        button(b, 'Ivory (2)').wait_for()
        renamed = book(b)
        assert renamed['items'] == [dict(second, name='Ivory (2)'), first]
        # The other tab still only knows about the first template. An unrelated
        # new import can append but may not restore the old shelf or drop Undo.
        upload(a, raw.replace('Hừng đông'.encode(), 'Bản mùa thu'.encode()))
        click(a, FONT)
        click(a, SAVE)
        button(a, 'Bản mùa thu').wait_for()
        assert book(a)['items'][1:] == renamed['items'] and book(a)['undo'] == renamed['undo']
        assert prefs(a)['motionFx'] == 'medium' and prefs(a)['playerStyle'] == 'POSTER'
        # A manual font edit after applying Ivory belongs in the current custom
        # copy. Exporting the preset itself must still produce its own fonts.
        open_editor(a)
        click(a, 'Có sẵn')
        if not button(a, 'Ivory').count():
            click(a, 'Tất cả')
        click(a, 'Ivory')
        click(a, APPLY)
        click(a, 'SF Mono')
        a.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).fontStyle==='mono'", arg=PREFS)
        click(a, 'Phong cách')
        label(a, 'Đang dùng · Tùy chỉnh').wait_for()
        for is_copy in (True, False):
            if not is_copy:
                click(a, 'Ivory')
            if not button(a, 'Xuất tệp').count():
                click(a, 'Quản lý mẫu')
            click(a, 'Xuất tệp')
            with a.expect_download() as dl:
                click(a, 'Chia sẻ tệp')
            visual = json.loads(dl.value.path().read_text(encoding='utf-8'))['visual']
            assert visual['title'] == 'serif' and visual['body'] == ('mono' if is_copy else 'serif')
            assert prefs(a)['fontStyle'] == 'mono'
        assert all(not p.evaluate('window.plays') for p in (a, b)) and not errors and not outbound, (errors, outbound)
        print('PASS D4', width, 'invalid, 64KiB, fallback, battery, concurrent import, conflict, rename, sharing, undo')
    finally:
        ctx.close()


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('web', type=Path)
    cli.add_argument('--chromium', required=True)
    cli.add_argument('--out', type=Path)
    args = cli.parse_args()
    if args.out:
        args.out.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium, args=['--disable-dev-shm-usage'])
        for width in (390, 320):
            run(browser, args.web.resolve(), args.out, width)
        browser.close()
