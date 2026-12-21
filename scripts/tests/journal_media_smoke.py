"""Library > History > Day. Local fixtures only, blocked egress, no live DJ or account.
python scripts/tests/journal_day_smoke.py path/to/web --chromium path/to/chrome
"""
import argparse
from datetime import datetime, timedelta
import mimetypes
import re
import json
import base64
from pathlib import Path
from urllib.parse import unquote, urlsplit
from zoneinfo import ZoneInfo

from playwright.sync_api import expect, sync_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS

HISTORY = '@holysic/history_v1'
PREFIX = '@holysic/journal_v1:'
PRIVATE = 'HS_PRIVATE_E5'
DRAFT = 'HS_DRAFT_E5'
ZONE = ZoneInfo('Asia/Ho_Chi_Minh')


from io import BytesIO
from PIL import Image, TiffImagePlugin


def image_data(color='teal'):
    b = BytesIO()
    im = Image.new('RGB', (2600, 1300), color)
    exif = Image.Exif()
    exif[274] = 6
    exif[34853] = {1:'N',2:tuple(TiffImagePlugin.IFDRational(i,1) for i in (21,1,43)),
                   3:'E',4:tuple(TiffImagePlugin.IFDRational(i,1) for i in (105,51,15))}
    exif[270] = 'HS_EXIF_21.0285N_105.8542E'
    im.save(b, format='JPEG', exif=exif)
    return b.getvalue()


def run(root, exe, captures=None):
    today = datetime.now(ZONE).date()
    prior = (today - timedelta(days=1)).isoformat()
    start = int(datetime.fromisoformat(prior + 'T07:00:00').replace(tzinfo=ZONE).timestamp() * 1000)
    songs = [dict(id=f'play-{i}', playedAt=start + i * 180000, listenedSec=60,
                  track=dict(id='X' if i < 40 else 'Y', title='Nhẹ Buông', source='local',
                             artist='Trúc Đào', durationSec=180, artworkUrl='')) for i in range(65)]
    songs += [songs[0], dict(songs[1], id='extra-live', track=dict(songs[1]['track'], isLive=True))]

    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=exe, args=['--disable-dev-shm-usage'])
        ctx = b.new_context(viewport={'width': 390, 'height': 844}, timezone_id=str(ZONE), service_workers='block')
        errors, outgoing = [], []

        def guarded(route):
            u = urlsplit(route.request.url)
            if u.hostname == 'holysic.test':
                if u.path == '/seed':
                    return route.fulfill(content_type='text/html', body='seed')
                f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return route.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            outgoing.append(unquote(route.request.url + (route.request.post_data or '')))
            route.abort()

        ctx.route('**/*', guarded)
        ctx.add_init_script("""
            window.plays=0;window.blockSave=false;
            window.noImage=false;
            const put=IDBObjectStore.prototype.put;
            IDBObjectStore.prototype.put=function(v,k){
              if(window.noImage&&String(k).startsWith('@holysic/journal_image_v1:'))this.transaction.abort();
              return put.apply(this,arguments);
            };
            const save=Storage.prototype.setItem;
            Storage.prototype.setItem=function(k,v){
              if(window.blockSave && k.startsWith('@holysic/journal_v1:'))throw Error('simulated full disk');
              return save.apply(this,arguments);
            };
            const start=HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play=function(){window.plays++;return start.apply(this,arguments)};
        """)

        def page():
            p = ctx.new_page()
            p.set_default_timeout(9000)
            p.on('pageerror', lambda e: errors.append(str(e)))
            return p

        def open_day(p, initial=False):
            p.goto('https://holysic.test')
            if initial:
                p.get_by_text('Bỏ qua', exact=True).click()
            p.get_by_role('tab', name='Thư viện', exact=True).click()
            p.get_by_text('Lịch sử nghe', exact=True).last.click()
            p.get_by_test_id('library-day-replay').click()
            p.get_by_test_id('journal-stats').wait_for()

        p = page()
        p.goto('https://holysic.test/seed')
        p.evaluate('([key,rows])=>localStorage.setItem(key,JSON.stringify(rows))', [HISTORY, songs[::-1]])
        open_day(p, True)
        tid = p.get_by_test_id

        def body(d=prior):
            return p.evaluate('key=>JSON.parse(localStorage.getItem(key))', PREFIX+d)

        def capture(name):
            if captures:
                p.wait_for_timeout(180)
                p.screenshot(path=str(captures / f'{name}.png'))

        assert body(today.isoformat()) is None
        day=prior
        tid('journal-previous').click()
        expect(tid('journal-stats')).to_contain_text('65 lượt')
        delivered=[]
        p.on('download',lambda item: delivered.append(item.suggested_filename))

        def file_select(id,content,name='from-my-camera.jpg',mime='image/jpeg'):
            with p.expect_file_chooser() as chooser:
                tid(id).click()
            chooser.value.set_files(dict(name=name,mimeType=mime,buffer=content))

        def files():
            return p.evaluate("""()=>new Promise((resolve,reject)=>{
              const db=indexedDB.open('HolySicPrivateJournal',1);
              db.onsuccess=()=>{
                const store=db.result.transaction('pages').objectStore('pages');
                const keys=store.getAllKeys(),values=store.getAll();
                values.onsuccess=()=>{resolve(Object.fromEntries(keys.result.map((k,i)=>[k,values.result[i]])));db.result.close()};
                values.onerror=reject;
              };
            })""")

        def photo_bytes(key):
            data=files()
            base='@holysic/journal_image_v1:'+key
            info=json.loads(data[base])
            return base64.b64decode(''.join(data[base+':'+str(i)] for i in range(info['count']))),base64.b64decode(info['thumb'])

        original=image_data()
        tid('journal-write').click()
        tid('journal-note').fill(PRIVATE+' <b>📷</b> & một ngày\nBuổi tối')
        tid('journal-mood-wistful').click()
        file_select('journal-add-photo',b'broken.jpg')
        tid('journal-photo-error').wait_for()
        expect(tid('journal-note')).to_have_value(re.compile(PRIVATE))
        file_select('journal-add-photo',original)
        tid('journal-photo-0').wait_for()
        expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        assert not body(day)['saved']
        key=body(day)['draft']['photos'][0]
        jpeg,thumb=photo_bytes(key)
        assert b'HS_EXIF' in original
        assert Image.open(BytesIO(original)).getexif().get_ifd(34853)[1]=='N'
        for blob,expected in ((jpeg,(1024,2048)),(thumb,(128,256))):
            assert b'HS_EXIF' not in blob and b'Exif' not in blob and len(blob)<=3*1024*1024
            with Image.open(BytesIO(blob)) as im:
                assert im.size==expected and not im.getexif(),(im.size,im.getexif())
        tid('journal-save').click()
        tid('journal-saved').wait_for()
        assert body(day)['saved']['photos']==[key]
        open_day(p)
        tid('journal-photo-0').click()
        capture('photo')
        tid('journal-write').click()
        tid('journal-note').fill(DRAFT)
        expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        previous=body(day)
        p.evaluate('window.noImage=true')
        file_select('journal-add-photo',image_data('olive'))
        expect(tid('journal-status')).to_contain_text('Chưa lưu được')
        assert body(day)==previous and photo_bytes(key)==(jpeg,thumb)
        p.evaluate('window.noImage=false;window.blockSave=true')
        tid('journal-retry').click()
        expect(tid('journal-status')).to_contain_text('Chưa lưu được')
        assert body(day)==previous and len(files())==2
        p.evaluate('window.blockSave=false')
        tid('journal-retry').click()
        expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        assert len(body(day)['draft']['photos'])==2
        tid('journal-remove-photo-0').click()
        expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        assert photo_bytes(key)==(jpeg,thumb)  # still referenced by the saved page
        tid('journal-editor-back').click()
        tid('journal-draft').wait_for()
        expect(tid('journal-day')).not_to_contain_text(DRAFT)
        print('PASS photo invalid, oriented, stripped, resized + thumbnail, draft-only, restart, file and metadata writes fail safely')
        def download():
            with p.expect_download(timeout=8000) as info:
                tid('journal-file-send').click()
            raw=info.value.path().read_bytes()
            expect(tid('journal-tools-status')).to_contain_text('Đã yêu cầu tải tệp.')
            return raw

        def restore(document):
            tid('journal-restore').click()
            file_select('journal-import-file',document,'HolySic.journal.json','application/json')
            tid('journal-import-review').wait_for()

        tid('journal-tools').click()
        tid('journal-export').click()
        for field in ('note','mood','pictures'):
            expect(tid('journal-export-'+field)).to_have_attribute('aria-checked','false')
        tid('journal-export-preview').click()
        expect(tid('journal-card-preview')).to_contain_text('65 lượt')
        expect(tid('journal-card-preview')).not_to_contain_text(PRIVATE)
        assert not delivered
        html=download().decode()
        assert '65 lượt' in html and PRIVATE not in html and DRAFT not in html and 'src="data:' not in html
        tid('journal-export').click()
        for field in ('note','mood','pictures'):
            tid('journal-export-'+field).click()
        tid('journal-export-preview').click()
        expect(tid('journal-card-preview')).to_contain_text(PRIVATE)
        expect(tid('journal-card-preview')).not_to_contain_text(DRAFT)
        expect(tid('journal-card-preview').get_by_role('img',name='Ảnh nhật ký 1')).to_have_count(1)
        capture('export')
        html=download().decode()
        assert 'alt="Ảnh nhật ký 1"' in html
        assert PRIVATE in html and '&lt;b&gt;' in html and '<b>' not in html and DRAFT not in html
        assert base64.b64encode(jpeg).decode() in html and 'HS_EXIF' not in html
        tid('journal-backup').click()
        expect(tid('journal-backup-pictures')).to_have_attribute('aria-checked','false')
        tid('journal-backup-preview').click()
        expect(tid('journal-file-preview')).to_contain_text('1 ngày · 0 ảnh')
        note_only=download()
        assert json.loads(note_only)['pages'][0]['photos']==[] and DRAFT.encode() not in note_only
        tid('journal-backup').click()
        tid('journal-all-days').click()
        tid('journal-backup-pictures').click()
        tid('journal-backup-preview').click()
        expect(tid('journal-file-preview')).to_contain_text('1 ngày · 1 ảnh')
        capture('backup')
        package=download()
        archive=json.loads(package)
        row=archive['pages'][0]
        assert len(archive['pages'])==1 and row['day']==day and row['photos']==[base64.b64encode(jpeg).decode()]
        assert set(row)=={'day','text','mood','photos'}
        for secret in (DRAFT,key,'HS_EXIF','from-my-camera','Nhẹ Buông','Trúc Đào'):
            assert secret.encode() not in package
        before_restore=body(day)
        restore(package)
        expect(tid('journal-import-review')).to_contain_text('Giống hệt')
        expect(tid('journal-import-apply')).to_have_count(0)
        tid('journal-tools-back').click()
        assert body(day)==before_restore
        print('PASS reviewed HTML exported with and without explicit private fields; separate backup omits drafts, keys, history, metadata; identical day skipped')
        changed=json.loads(package)
        changed['pages'][0].update(text='Bên kia màn đêm',mood='blue')
        restore(json.dumps(changed).encode())
        expect(tid('journal-import-keep')).to_contain_text('✓')
        expect(tid('journal-import-apply')).to_have_count(0)
        tid('journal-import-merge').click()
        expect(tid('journal-import-review')).to_contain_text('Sau khi gộp')
        capture('merge')
        tid('journal-import-apply').click()
        assert body(day)==before_restore
        tid('journal-import-cancel').click()
        assert body(day)==before_restore
        tid('journal-import-apply').click()
        tid('journal-import-confirm').click()
        expect(tid('journal-tools-status')).to_contain_text('Đã nhập 1 ngày.')
        merged=body(day)
        assert merged['draft']==before_restore['draft'] and merged['saved']['photos']==[key]
        assert merged['saved']['text']==row['text']+'\n\nBên kia màn đêm' and merged['saved']['mood']=='wistful'
        restore(package)
        tid('journal-import-replace').click()
        tid('journal-import-apply').click()
        p.evaluate('window.blockSave=true')
        tid('journal-import-confirm').click()
        expect(tid('journal-tools-status')).to_contain_text('Không nhập được.')
        assert body(day)==merged
        p.evaluate('window.blockSave=false')
        tid('journal-tools-back').click()
        restore(package)
        tid('journal-import-replace').click()
        tid('journal-import-apply').click()
        tid('journal-import-confirm').click()
        expect(tid('journal-tools-status')).to_contain_text('Đã nhập 1 ngày.')
        tid('journal-tools-back').click()
        expect(tid('journal-saved')).not_to_contain_text('Bên kia')
        assert body(day)['draft']==before_restore['draft']
        tid('journal-resume').click()
        expect(tid('journal-status')).to_contain_text('Nhật ký đã thay đổi.')
        tid('journal-reload').click()
        tid('journal-discard').click()
        tid('journal-confirm').click()
        tid('journal-write').wait_for()
        assert photo_bytes(key)==(jpeg,thumb) and len(files())==2
        print('PASS compare, keep, merge preview, cancel, confirm, failed replacement, explicit retry, preserved draft with conflict review')
        tid('journal-delete').click()
        tid('journal-confirm').click()
        tid('journal-saved').wait_for(state='detached')
        assert not files() and not body(day)['saved'] and not body(day)['draft']
        open_day(p)
        tid('journal-write').wait_for()
        assert not body(day)['saved']
        tid('journal-tools').click()
        restore(package)
        expect(tid('journal-import-review')).to_contain_text('từng chỉnh sửa hoặc xóa')
        expect(tid('journal-import-apply')).to_have_count(0)
        tid('journal-import-replace').click()
        tid('journal-import-apply').click()
        assert not body(day)['saved'] and not files()
        tid('journal-import-confirm').click()
        expect(tid('journal-tools-status')).to_contain_text('Đã nhập 1 ngày.')
        tid('journal-tools-back').click()
        expect(tid('journal-saved')).to_contain_text(PRIVATE)
        new_key=body(day)['saved']['photos'][0]
        assert new_key!=key and photo_bytes(new_key)==(jpeg,thumb)
        def hold_photo():
            p.evaluate("""()=>{
              const proto=IDBTransaction.prototype;
              const desc=Object.getOwnPropertyDescriptor(proto,'oncomplete');
              window.held=false;
              Object.defineProperty(proto,'oncomplete',{...desc,set(cb){
                if(this.mode!=='readonly'||this.db.name!=='HolySicPrivateJournal')return desc.set.call(this,cb);
                Object.defineProperty(proto,'oncomplete',desc);
                desc.set.call(this,function(evt){
                  window.held=true;
                  window.releasePending=()=>cb.call(this,evt);
                });
              }});
            }""")

        def stale_panel():
            expect(tid('journal-tools-status')).to_contain_text('Dữ liệu đã đổi')
            expect(tid('journal-tools-panel')).to_have_count(0)
            expect(tid('journal-file-send')).to_have_count(0)
            expect(tid('journal-card-preview')).to_have_count(0)
            expect(tid('journal-import-review')).to_have_count(0)
            assert len(delivered)==4

        tab=page()
        tab.goto('https://holysic.test/seed')
        # Pause a photo read after tapping Download. A foreign update should revoke
        # immediately. A same-tab mutation emits NO storage event: the final
        # synchronous publication fence must still catch it.
        for writer in (tab,p):
            expect(tid('journal-stats')).to_contain_text('65 lượt')
            snapshot=p.evaluate('key=>localStorage.getItem(key)',HISTORY)
            tid('journal-tools').click()
            tid('journal-export').click()
            tid('journal-export-pictures').click()
            tid('journal-export-preview').click()
            expect(tid('journal-card-preview')).to_contain_text('65 lượt')
            hold_photo()
            tid('journal-file-send').click()
            p.wait_for_function('window.held')
            writer.evaluate('key=>localStorage.removeItem(key)',HISTORY)
            if writer==tab:
                stale_panel()
            p.evaluate('window.releasePending()')
            stale_panel()
            p.wait_for_timeout(450)
            assert len(delivered)==4 and body(day)['saved']['photos']==[new_key]
            tab.evaluate('([key,rows])=>localStorage.setItem(key,rows)',[HISTORY,snapshot])
            expect(tid('journal-stats')).to_contain_text('65 lượt')
        print('PASS stalled photo read + history erase: revoked visible preview and no download, with and without storage event')
        # Revoking an in-flight preview must not resurrect it when the image resolves.
        tid('journal-tools').click()
        tid('journal-export').click()
        tid('journal-export-pictures').click()
        hold_photo()
        tid('journal-export-preview').click()
        p.wait_for_function('window.held')
        pref='@holysic/preferences_v1'
        original_prefs=tab.evaluate('k=>localStorage.getItem(k)',pref)
        tab.evaluate("""k=>localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)||'{}'),
          blacklist:{artists:['Trúc Đào'],tracks:[]}}))""",pref)
        stale_panel()
        p.evaluate('window.releasePending()')
        expect(tid('journal-stats')).not_to_contain_text('65 lượt')
        tab.evaluate('([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,value)',[pref,original_prefs])
        expect(tid('journal-stats')).to_contain_text('65 lượt')
        stale_panel()
        tab.close()

        # Previously approved preview is no longer current after a deletion from another tab.
        tid('journal-tools').click()
        tid('journal-export').click()
        tid('journal-export-note').click()
        tid('journal-export-pictures').click()
        tid('journal-export-preview').click()
        expect(tid('journal-card-preview')).to_contain_text(PRIVATE)
        expect(tid('journal-card-preview').get_by_role('img',name='Ảnh nhật ký 1')).to_have_count(1)
        reviewer=page()
        open_day(reviewer)
        rt=reviewer.get_by_test_id
        rt('journal-tools').click()
        rt('journal-restore').click()
        with reviewer.expect_file_chooser() as chooser:
            rt('journal-import-file').click()
        chooser.value.set_files(dict(name='backup.json',mimeType='application/json',buffer=json.dumps(changed).encode()))
        rt('journal-import-merge').click()
        expect(rt('journal-import-review')).to_contain_text(PRIVATE)
        other=page()
        open_day(other)
        other.get_by_test_id('journal-delete').click()
        other.get_by_test_id('journal-confirm').click()
        other.get_by_test_id('journal-saved').wait_for(state='detached')
        stale_panel()
        expect(tid('journal-day')).not_to_contain_text(PRIVATE)
        expect(rt('journal-tools-status')).to_contain_text('Dữ liệu đã đổi')
        expect(rt('journal-import-review')).to_have_count(0)
        expect(rt('journal-import-apply')).to_have_count(0)
        expect(rt('journal-day')).not_to_contain_text(PRIVATE)
        assert len(delivered)==4 and not files() and not body(day)['saved']
        other.close()
        reviewer.close()
        print('PASS blacklist invalidates pending image; foreign delete unmounts private note, photos and merge review before any action')
        tid('journal-tools').click()
        altered=json.loads(package)
        altered['pages'][0]['photos'].append('data:image/svg+xml,do-not-import')
        restore(json.dumps(altered).encode())
        expect(tid('journal-import-review')).to_contain_text('Không đọc được 1 ảnh')
        assert not files()
        tid('journal-import-replace').click()
        tid('journal-import-apply').click()
        tid('journal-import-confirm').click()
        expect(tid('journal-tools-status')).to_contain_text('Đã nhập 1 ngày.')
        tid('journal-tools-back').click()
        expect(tid('journal-saved')).to_contain_text(PRIVATE)
        assert len(body(day)['saved']['photos'])==1
        assert not p.evaluate('window.plays') and not errors,errors
        assert not any(PRIVATE in req or DRAFT in req or 'HS_EXIF' in req for req in outgoing)
        print('PASS tombstone survives restart; reviewed import recreates fresh keys; stale export refused; corrupt picture omitted after review, rest intact')
        p.set_viewport_size({'width':320,'height':568})
        tid('journal-write').click()
        tid('journal-note').fill('')
        tid('journal-mood-wistful').click()
        for color in ('tan','pink','teal'):
            file_select('journal-add-photo',image_data(color))
            expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        expect(tid('journal-add-photo')).to_have_count(0)
        tid('journal-save').click()
        tid('journal-saved').wait_for()
        assert len(body(day)['saved']['photos'])==4 and not body(day)['saved']['text']
        assert not body(day)['saved']['mood']
        capture('four')
        assert not errors,errors
        print('PASS photo-only entry, 4-photo limit, 320 px')
        b.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--captures', type=Path)
    arg = parser.parse_args()
    run(arg.export.resolve(), arg.chromium, arg.captures)
