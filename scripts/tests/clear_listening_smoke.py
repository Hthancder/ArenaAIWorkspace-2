"""Settings → Backup & Blocked → Clear listening history. Synthetic data, Chromium only."""
import argparse
import json
import mimetypes
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import urlsplit, unquote
from zoneinfo import ZoneInfo

from playwright.sync_api import sync_playwright, expect

H = '@holysic/history_v1'
J = '@holysic/journal_v1:'
Z = ZoneInfo('Asia/Ho_Chi_Minh')
today = datetime.now(Z)
day = today.date().isoformat()
last = (today - timedelta(days=6)).date().isoformat()
prior = (today - timedelta(days=7)).date().isoformat()
stamp = int(today.timestamp()*1000)
private = 'E4_JOURNAL_PRIVATE'

def event(i):
    return dict(id='song-' + str(i), track=dict(id=str(i), title='Sớm', artist='Bảo Nghi', source='local',
                durationSec=180, artworkUrl=''), playedAt=int((today - timedelta(days=i)).timestamp()*1000), listenedSec=70)

def page(d, draft=False, photos=()):
    v = dict(version=1, updatedAt=stamp, text=private, mood=None, photos=list(photos))
    return dict(schema=1, day=d, version=2 if draft else 1, saved=v,
                draft=dict(v, base=1, version=2, text=private+' draft') if draft else None)

def run(root, exe, shots):
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        ctx=browser.new_context(viewport=dict(width=390,height=844), timezone_id=str(Z), service_workers='block')
        errors, requests=[],[]
        def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                if u.path=='/seed':return r.fulfill(content_type='text/html',body='seed')
                path=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if path.is_relative_to(root) and path.is_file():
                    return r.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
            requests.append(unquote(r.request.url+(r.request.post_data or '')))
            r.abort()
        ctx.route('**/*',route)
        ctx.add_init_script("""
            window.failHistory=false;window.holdEvents=false;window.plays=0;
            window.addEventListener('storage',e=>{if(window.holdEvents)e.stopImmediatePropagation()},true);
            const set=Storage.prototype.setItem;
            Storage.prototype.setItem=function(k,v){
              if(k==='@holysic/history_v1'&&window.failHistory)throw Error('simulated disk error');
              return set.apply(this,arguments);
            };
            const play=HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play=function(){window.plays++;return play.apply(this,arguments)};
        """)
        def tab():
            p=ctx.new_page()
            p.set_default_timeout(10000)
            p.on('pageerror',lambda e:errors.append(str(e)))
            return p
        def settings(p,reload=True):
            if reload:p.goto('https://holysic.test')
            p.get_by_role('tab',name='HolySic',exact=True).click()
            p.get_by_text('Sao lưu & danh sách chặn',exact=True).last.click()
            p.get_by_test_id('history-clear').wait_for()
        p=tab()
        t=p.get_by_test_id
        def open_sheet():
            t('history-clear').click()
            t('history-count').wait_for()
        def read(key):
            return p.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
        def capture(name):
            if shots:
                shots.mkdir(exist_ok=True, parents=True)
                p.wait_for_timeout(300)
                p.screenshot(path=str(shots/(name+'.png')))
        p.goto('https://holysic.test/seed')
        photo=last+'~abcdefg~1234567890'
        seed={H:[event(0),event(7)],J+day:page(day),J+last:page(last,True,[photo]),J+prior:page(prior),
              '@holysic/preferences_v1':dict(language='vi',onboarded=True,settingsMode='compact')}
        p.evaluate('data=>{for(const [k,v] of Object.entries(data))localStorage.setItem(k,JSON.stringify(v))}',seed)
        p.evaluate("""key=>new Promise((resolve,reject)=>{
            const db=indexedDB.open('HolySicPrivateJournal',1);
            db.onupgradeneeded=()=>db.result.createObjectStore('pages');
            db.onsuccess=()=>{
                const tr=db.result.transaction('pages','readwrite'),store=tr.objectStore('pages');
                store.put('binary',key+':0');store.put('manifest',key);
                tr.oncomplete=()=>{db.result.close();resolve()};tr.onabort=reject;
            }
        })""",'@holysic/journal_image_v1:'+photo)
        settings(p)
        if shots:p.wait_for_timeout(4350)
        open_sheet()
        expect(t('history-count')).to_contain_text('2 lượt')
        expect(t('history-journal-count')).to_have_text('3 ngày · 1 bản nháp · 1 ảnh riêng')
        expect(t('history-include-journal')).to_have_attribute('aria-checked','false')
        capture('all')
        t('history-range-week').click()
        expect(t('history-count')).to_contain_text('1 lượt')
        expect(t('history-journal-count')).to_contain_text('2 ngày')
        t('history-include-journal').click()
        capture('week')
        t('history-cancel').click()
        assert read(H)==seed[H] and read(J+last)==seed[J+last]
        print('PASS cancel, counts including non-listening days, deduped draft photo, civil week')
        open_sheet()
        expect(t('history-include-journal')).to_have_attribute('aria-checked','false')
        p.evaluate('window.failHistory=true')
        t('history-confirm').click()
        expect(t('history-error')).to_contain_text('Nhật ký vẫn còn')
        assert read(H)==seed[H] and read(J+last)==seed[J+last]
        p.evaluate('([k,v])=>{window.failHistory=false;localStorage.setItem(k,JSON.stringify(v))}',[H+'::bak:interrupted',seed[H]])
        t('history-confirm').click()
        t('history-cancel').wait_for(state='detached')
        assert read(H)==[] and all(read(J+d)==seed[J+d] for d in (day,last,prior))
        assert read(H+'::bak') in (None,[]) and read(H+'::bak:interrupted') is None
        p.evaluate('([k,v])=>{localStorage.setItem(k+"::bak",JSON.stringify(v));localStorage.removeItem(k)}',[H,seed[H]])
        settings(p)
        open_sheet()
        expect(t('history-count')).to_contain_text('0 lượt')
        assert read(H) in (None,[])
        expect(t('history-confirm')).to_have_count(0)
        t('history-cancel').click()
        print('PASS failed write leaves primary, history-only, restart with stale legacy backup')
        q=tab()
        q.goto('https://holysic.test')
        q.get_by_role('tab',name='Thư viện',exact=True).click()
        q.get_by_text('Lịch sử nghe',exact=True).last.click()
        q.get_by_test_id('library-day-replay').click()
        q.get_by_test_id('journal-write').click()
        q.evaluate('window.holdEvents=true')
        open_sheet()
        t('history-range-week').click()
        expect(t('history-journal-count')).to_contain_text('2 ngày')
        t('history-include-journal').click()
        q.get_by_test_id('journal-note').fill('A late old draft')
        t('history-confirm').click()
        t('history-cancel').wait_for(state='detached')
        p.wait_for_timeout(1000)
        for d in (last,day):
            after=read(J+d)
            assert after['saved'] is None and after['draft'] is None
        assert read(J+prior)==seed[J+prior]
        assert not p.evaluate("""()=>new Promise(resolve=>{
            const db=indexedDB.open('HolySicPrivateJournal',1);
            db.onsuccess=()=>{
                const keys=db.result.transaction('pages').objectStore('pages').getAllKeys();
                keys.onsuccess=()=>{resolve(keys.result);db.result.close()};
            }
        })""")
        print('PASS journal-only clears selected days, private photo bytes, stale editor refused, older day retained')
        q.close()
        settings(p)
        open_sheet()
        expect(t('history-journal-count')).to_contain_text('1 ngày')
        t('history-include-journal').click()
        p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[J+prior,dict(seed[J+prior],version=4)])
        t('history-confirm').click()
        expect(t('history-error')).to_contain_text('Dữ liệu đã đổi')
        assert read(J+prior)['saved']['text']==private
        expect(t('history-include-journal')).to_have_attribute('aria-checked','false')
        t('history-cancel').click()
        # Even a legacy backup containing removed events needs an explicit action.
        backup=dict(format='holysic-backup',version=1,history=seed[H],likedTracks=[],playlists=[],searchHistory=[])
        with p.expect_file_chooser() as picker:
            p.get_by_text('Nhập sao lưu',exact=True).click()
        picker.value.set_files(dict(name='history.json',mimeType='application/json',buffer=json.dumps(backup).encode()))
        p.get_by_text('Xem trước bản sao lưu',exact=True).wait_for()
        assert read(H) in (None,[])
        p.get_by_text('Gộp',exact=True).click()
        p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===2",arg=H)
        print('PASS explicit file preview before restoring plays')
        settings(p)
        open_sheet()
        p.set_viewport_size(dict(width=320,height=568))
        p.add_style_tag(content='\n'.join(
            f'[style*="font-size: {i}px"]:not([style*="ionicons"]):not([style*="Ionicons"]) '
            f'{{font-size:{i*2}px !important;line-height:1.19 !important}}' for i in range(8,33)))
        t('history-include-journal').press('Space')
        expect(t('history-include-journal')).to_have_attribute('aria-checked','true')
        t('history-confirm').focus()
        expect(t('history-confirm')).to_be_in_viewport()
        capture('large')
        assert t('history-confirm').evaluate("e=>e.getBoundingClientRect().right<=window.innerWidth")
        t('history-confirm').press('Enter')
        t('history-cancel').wait_for(state='detached')
        assert read(H)==[] and read(J+prior)['saved'] is None
        assert not any(private in req for req in requests)
        assert not errors and not p.evaluate('window.plays'),errors
        print('PASS stale preview rejected, keyboard + 320px 2x text, combined delete, no autoplay or notes sent')
        # A mounted Library editor must close if its day was actually erased in Settings.
        p.set_viewport_size(dict(width=390,height=844))
        p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[J+day,page(day)])
        p.goto('https://holysic.test')
        library=p.get_by_role('tab',name='Thư viện',exact=True)
        library.click()
        p.get_by_text('Lịch sử nghe',exact=True).last.click()
        t('library-day-replay').click()
        t('journal-write').click()
        expect(t('journal-note')).to_have_value(private)
        settings(p,reload=False)
        open_sheet()
        t('history-include-journal').click()
        t('history-confirm').click()
        t('history-cancel').wait_for(state='detached')
        library.click()
        t('journal-day').wait_for()
        expect(t('journal-note')).to_have_count(0)
        expect(t('journal-saved')).to_have_count(0)
        assert read(J+day)['saved'] is None and not errors
        print('PASS returning from Settings does not reopen an erased note in a retained Library editor')
        browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--chromium',default='/usr/bin/chromium')
    parser.add_argument('--shots',type=Path)
    a=parser.parse_args()
    run(a.root.resolve(),a.chromium,a.shots)
