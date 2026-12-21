"""Library > History > Day. Local fixtures only, blocked egress, no live DJ or account.
python scripts/tests/journal_day_smoke.py path/to/web --chromium path/to/chrome
"""
import argparse
from datetime import datetime, timedelta
import mimetypes
import re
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

        expect(tid('journal-stats')).to_contain_text('Chưa có lượt nghe được ghi nhận')
        expect(tid('journal-next')).to_be_disabled()
        expect(tid('journal-replay')).to_have_count(0)
        tid('journal-write').click()
        tid('journal-note').fill('Hẹn một ngày có nắng.')
        tid('journal-editor-back').click()  # no 750ms wait
        tid('journal-draft').wait_for()
        expect(tid('journal-saved')).to_have_count(0)
        assert body(today.isoformat())['draft']['text'] == 'Hẹn một ngày có nắng.'
        tid('journal-resume').click()
        tid('journal-mood-calm').click()
        tid('journal-save').click()
        expect(tid('journal-saved')).to_contain_text('Bình yên')
        capture('empty-saved')
        tid('journal-previous').click()
        expect(tid('journal-stats')).to_contain_text('2 bài · 65 lượt · 1 giờ 5 phút')
        expect(tid('journal-feature')).to_contain_text('Nhẹ Buông')
        capture('day')
        tid('journal-replay').click()
        tid('replay-pick-49').wait_for()
        expect(tid('replay-pick-50')).to_have_count(0)
        tid('replay-close').click()
        tid('journal-write').click()
        tid('journal-note').fill('Mưa đầu mùa ' + PRIVATE)
        tid('journal-mood-wistful').click()
        tid('journal-save').click()
        expect(tid('journal-saved')).to_contain_text(PRIVATE)
        capture('saved')
        tid('journal-write').click()
        tid('journal-note').fill('Gió đổi chiều ' + DRAFT)
        expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        capture('editor')
        assert DRAFT in body()['draft']['text'] and PRIVATE in body()['saved']['text']
        open_day(p)
        tid('journal-draft').wait_for()
        expect(tid('journal-day')).not_to_contain_text(DRAFT)
        tid('journal-date').click()
        expect(tid('journal-cell-'+prior)).to_have_attribute('aria-label', re.compile('65 lượt nghe, có ghi chú'))
        expect(tid('replay-date')).to_have_value('')
        expect(tid('replay-load')).to_have_count(0)
        expect(tid('journal-previous')).to_have_count(0)
        tid('journal-previous-month').click()
        tid('journal-next-month').click()
        expect(tid('journal-cell-'+prior)).to_have_attribute('aria-pressed', 'true')
        expect(tid('journal-date')).to_have_attribute('aria-expanded', 'true')
        capture('month')
        tid('replay-date').focus()
        expect(tid('replay-load')).to_be_visible()
        tid('replay-date').fill('29/2/2025')
        tid('replay-date').press('Enter')
        p.get_by_text('Ngày không hợp lệ. Nhập ngày/tháng/năm.', exact=True).wait_for()
        tid('replay-date').fill('2025-02-29')
        tid('replay-load').click()
        p.get_by_text('Ngày không hợp lệ. Nhập dạng YYYY-MM-DD.', exact=True).wait_for()
        tid('replay-date').fill('29/2/2024')
        tid('replay-date').press('Enter')
        expect(tid('journal-date')).to_contain_text('2024')
        expect(tid('journal-date')).to_have_attribute('aria-expanded', 'false')
        tid('journal-search').click()
        tid('journal-query').fill('gio doi chieu')
        p.get_by_text('Không tìm thấy ngày phù hợp.', exact=True).wait_for()
        for query in ('mua dau mua', 'nhe buong', 'truc dao', 'bang khuang', prior):
            tid('journal-query').fill(query)
            tid('journal-result-'+prior).wait_for()
        tid('journal-result-'+prior).click()
        tid('journal-resume').click()
        expect(tid('journal-note')).to_have_value('Gió đổi chiều ' + DRAFT)
        p.evaluate('window.blockSave=true')
        tid('journal-note').fill('Không mất khi ghi lỗi')
        tid('journal-save').click()
        expect(tid('journal-status')).to_contain_text('Chưa lưu được')
        expect(tid('journal-note')).to_have_value('Không mất khi ghi lỗi')
        assert DRAFT in body()['draft']['text'] and PRIVATE in body()['saved']['text']
        tid('journal-editor-back').click()
        tid('journal-retry').wait_for()
        p.evaluate('window.blockSave=false')
        tid('journal-retry').click()
        expect(tid('journal-status')).to_have_text('Đã lưu nháp')
        tid('journal-editor-back').click()
        tid('journal-discard').click()
        tid('journal-confirm').click()
        tid('journal-write').wait_for()
        assert body()['draft'] is None and PRIVATE in body()['saved']['text']
        print('PASS day with 65 qualified plays, 50 replay rows; day without plays; leap dates, calendar, saved-only search, draft resume, disk full/retry')
        other = page()
        open_day(other)
        other.get_by_test_id('journal-write').click()
        other.get_by_test_id('journal-note').fill('stale copy')
        # Delete in the foreground before the other editor timer can commit.
        tid('journal-delete').click()
        tid('journal-confirm').click()
        tid('journal-saved').wait_for(state='detached')
        expect(other.get_by_test_id('journal-status')).to_have_text('Nhật ký đã thay đổi.')
        other.get_by_test_id('journal-reload').click()
        p.wait_for_timeout(900)
        assert body()['saved'] is None and body()['draft'] is None
        expect(tid('journal-stats')).to_contain_text('65 lượt')
        tid('journal-write').click()
        tid('journal-note').fill('Vẫn còn khi mất lịch sử')
        tid('journal-save').click()
        tid('journal-saved').wait_for()
        other.evaluate('k=>localStorage.setItem(k, "[]")', HISTORY)
        expect(tid('journal-stats')).to_contain_text('Chưa có lượt nghe được ghi nhận')
        expect(tid('journal-saved')).to_contain_text('Vẫn còn khi mất lịch sử')
        other.evaluate('k=>localStorage.setItem(k, "{bad")', HISTORY)
        p.get_by_text('Chưa đọc được lịch sử', exact=True).wait_for()
        expect(tid('journal-stats')).to_have_count(0)
        other.evaluate('k=>localStorage.setItem(k, "[]")', HISTORY)
        tid('journal-stats').wait_for()
        other.close()
        p.set_viewport_size({'width': 320, 'height': 568})
        open_day(p)
        expect(tid('journal-saved')).to_contain_text('Vẫn còn khi mất lịch sử')
        capture('small')
        tid('journal-write').click()
        tid('journal-note').fill('')
        tid('journal-save').click()
        tid('journal-cancel').click()
        assert body()['saved']['text'] == 'Vẫn còn khi mất lịch sử'
        tid('journal-note').fill('Nhạc cùng tôi 🎶')
        tid('journal-save').click()
        expect(tid('journal-saved')).to_contain_text('Nhạc cùng tôi 🎶')
        p.wait_for_timeout(850)
        assert body()['draft'] is None
        assert not p.evaluate('window.plays') and not errors, errors
        assert not any(PRIVATE in req or DRAFT in req for req in outgoing)
        print('PASS no autoplay, stale tab cannot revive deleted entry, history and journal erasures independent; malformed history distinguished')
        # Search settings by its plain-text name even when DJ is disabled. Never search
        # private note bodies from that surface. Exercise both languages and large type.
        fixture = seed()
        fixture[SETTINGS].update(masterEnabled=False, consents=[])
        for language in ('vi', 'en'):
            q = page()
            q.set_viewport_size({'width': 320, 'height': 568})
            q.goto('https://holysic.test/seed')
            q.evaluate("""([rows,language])=>{
              for(const [k,v] of Object.entries(rows))localStorage.setItem(k,JSON.stringify(v));
              const key='@holysic/preferences_v1';
              localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)||'{}'),language}));
            }""", [fixture, language])
            q.goto('https://holysic.test/')
            q.get_by_role('tab', name='HolySic', exact=True).click()
            field = q.get_by_label('Tìm cài đặt' if language=='vi' else 'Search settings', exact=True)
            field.fill('nhat ky' if language=='vi' else 'journal')
            q.get_by_test_id('settings-journal').click()
            qt = q.get_by_test_id
            expect(qt('journal-saved')).to_contain_text('Nhạc cùng tôi 🎶')
            assert 'DJ' not in qt('journal-day').inner_text()
            q.add_style_tag(content='\n'.join(
                f'[style*="font-size: {i}px"]:not([style*="font-family: ionicons"]):not([style*="font-family: Ionicons"]) '
                f'{{font-size:{2*i}px !important;line-height:1.23 !important}}' for i in range(8, 33)))
            q.wait_for_timeout(150)
            if captures:
                q.screenshot(path=str(captures / f'large-{language}.png'))
            expect(qt('journal-search')).to_be_in_viewport()
            assert qt('journal-date').bounding_box()['y'] < 150
            qt('journal-date').click()
            qt('journal-calendar').wait_for()
            if captures:
                q.screenshot(path=str(captures / f'large-calendar-{language}.png'))
            qt('journal-date').click()
            qt('journal-write').click()
            qt('journal-note').fill('Nốt nhạc 🎶')
            q.set_viewport_size({'width': 568, 'height': 320})
            qt('journal-save').click()
            expect(qt('journal-saved')).to_contain_text('Nốt nhạc 🎶')
            qt('journal-write').click()
            qt('journal-note').fill('Nhạc cùng tôi 🎶')
            qt('journal-save').click()
            expect(qt('journal-saved')).to_contain_text('Nhạc cùng tôi 🎶')
            assert not q.evaluate('window.plays')
            q.close()
        assert not errors and not any('dj.invalid' in req for req in outgoing), errors
        print('PASS Settings → Journal; 320px 2×, rotation with edit open, Vietnamese and English, AI Off')
        b.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--captures', type=Path)
    arg = parser.parse_args()
    run(arg.export.resolve(), arg.chromium, arg.captures)
