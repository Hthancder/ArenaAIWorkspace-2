"""Offline Expo/Chromium: Search -> Library -> Search in a phone viewport.
python scripts/tests/search_continuity_smoke.py <web export> --chromium <binary> [--shots directory]
The keyboard is simulated by shrinking the viewport. It is not a hardware iPhone test.
"""
import argparse
import base64
import io
import mimetypes
import wave
from pathlib import Path
from urllib.parse import parse_qs, unquote, unquote_plus, urlsplit

from playwright.sync_api import expect, sync_playwright
from ordinary_search_browser_smoke import HOST, wav


def seed(page):
    long = io.BytesIO()
    with wave.open(long, 'wb') as f:
        f.setnchannels(1)
        f.setsampwidth(1)
        f.setframerate(8000)
        f.writeframes(bytes([128]) * 8000 * 60)
    page.evaluate("""async ([small,long])=>{
      const set=(key,value)=>localStorage.setItem('@holysic/'+key,JSON.stringify(value));
      const data=raw=>Uint8Array.from(atob(raw),ch=>ch.charCodeAt(0));
      const cache=await caches.open('holysic-offline-audio-v1'), downloads={};
      const queue=Array.from({length:65},(_,i)=>({id:'itunes-cache-'+i,title:'Sóng trên hồ '+String(i+1).padStart(2,'0'),
        artist:'Hạ Lam',album:'Sông trôi',source:'itunes',artworkUrl:'',durationSec:i===31?60:4}));
      await Promise.all(queue.map(async (track,i)=>{
        const bytes=data(i===31?long:small);
        downloads[track.id]={track,localUri:'blob:old',sizeBytes:bytes.length,downloadedAt:Date.now()};
        await cache.put('/__holysic_offline__/'+track.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
      }));
      set('downloads_v1',downloads);
      set('tags_v1',{v:1,tags:[{id:'tg',name:'Dòng sông',color:'#FF453A',createdAt:1}],playlists:{},
        songs:Object.fromEntries(queue.map((track,i)=>[track.id,{track,ids:['tg'],at:65-i}]))});
      set('preferences_v1',{language:'vi',themeMode:'dark',minimalHintSeen:true,launchAnimation:'off',
        autoPlaySimilar:false,musicVideo:false,playerStyle:'FLAGSHIP',resumeQueue:true,searchSuggestions:true});
      set('playback_session_v1',{queue,index:31,positionSec:0,shuffle:false,repeat:'OFF'});
      set('search_history_v1',['Bình minh phía chân trời','Mưa đầu hạ','Mãi mãi về sau','Đĩa than','Mây trắng','Bài hát cũ']);
    }""", [base64.b64encode(x).decode() for x in (wav(),long.getvalue())])


def run(browser, args, width):
    full = dict(width=width, height=568 if width == 320 else 844)
    page = browser.new_page(viewport=full, locale='vi-VN', service_workers='block', has_touch=True)
    page.set_default_timeout(16000)
    errors, pending = [], []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == urlsplit(HOST).hostname:
            if u.path == '/seed':
                return r.fulfill(body='seed',content_type='text/html')
            f = (args.root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.root) and f.is_file():
                return r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname == 'itunes.apple.com' and u.path == '/search':
            q = parse_qs(u.query)
            term = q.get('term',[''])[0].lower()
            if term == 'hold' and q.get('limit') == ['20'] and not pending:
                pending.append(r)
                return
            rows = []
            if term in ('trang','hold') and q.get('entity') == ['song']:
                rows = [dict(trackId=8800+i,wrapperType='track',kind='song',
                             trackName='Trăng trên phố '+str(i+1).zfill(2),artistName='Dương Nguyệt',
                             trackTimeMillis=110000,previewUrl='https://audio-ssl.itunes.apple.com/fixture.m4a')
                        for i in range(min(20,int(q['limit'][0])))]
            return r.fulfill(headers={'Access-Control-Allow-Origin':'*'}, json={'resultCount':len(rows),'results':rows})
        r.abort()

    page.route('**/*',route)
    page.goto(HOST+'/seed')
    seed(page)
    page.add_init_script("""window.attempts=[];window.starts=0;const f=window.fetch,play=HTMLMediaElement.prototype.play;
      window.fetch=function(u,o){attempts.push(String(u?.url||u)+' '+(o?.body||''));return f.apply(this,arguments)};
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement && this.src.startsWith('blob:')){window.song=this;starts++;}
        return play.apply(this,arguments);
      };""")
    page.goto(HOST)
    page.get_by_text('Bỏ qua',exact=True).click()
    tid = page.get_by_test_id
    tab = lambda name: page.get_by_role('tab',name=name,exact=True)
    txt = lambda name: page.get_by_text(name,exact=True).filter(visible=True)
    inp, results, mini = map(tid, ['music-search-input','search-results','mini-player'])

    def capture(name):
        if args.shots:
            page.wait_for_timeout(350)
            page.screenshot(path=args.shots/f'{width}-{name}.png')

    def requests(term):
        return [url for url in page.evaluate('attempts') if term in unquote_plus(url).lower()]

    def through_library():
        tab('Thư viện').click()
        page.wait_for_timeout(650)  # the tab actually suspends
        tab('Tìm kiếm').click()
        page.wait_for_timeout(760)  # longer than both network debounces

    def reveal_all(group):
        more = tid('search-more-'+group)
        for n in [20,40,60]:
            expect(tid('search-device-'+group)).to_have_count(n)
            expect(more).to_contain_text(str(n)+'/65')
            results.evaluate('e=>e.scrollTop=e.scrollHeight')
            more.click()
        expect(tid('search-device-'+group)).to_have_count(65)
        expect(more).to_have_count(0)

    mini.wait_for()
    tab('Tìm kiếm').click()
    tid('search-history-toggle').click()
    expect(txt('Bài hát cũ')).to_have_count(1)
    tid('search-history-toggle').click()
    tid('search-scope-menu').click()
    tid('search-source-itunes').click()
    tid('search-apply').click()
    inp.fill('Trang')
    first = txt('Trăng trên phố 01')
    first.wait_for()
    expect(tid('search-suggestion')).to_have_count(1 if width==320 else 2)
    capture('suggestions')
    assert first.bounding_box()['y']+first.bounding_box()['height'] < mini.bounding_box()['y']
    tid('search-suggestions-toggle').press('Enter')
    expect(tid('search-suggestion')).to_have_count(6)
    tid('search-suggestion-edit').first.press('Enter')
    expect(inp).to_be_focused()
    expect(inp).to_have_value('Trăng trên phố 01 Dương Nguyệt ')
    assert 'Trăng trên phố' not in page.evaluate("localStorage.getItem('@holysic/search_history_v1')")
    inp.fill('Trang')
    first.wait_for()
    expect(tid('search-suggestions-toggle')).to_be_visible()
    page.wait_for_timeout(350)
    results.evaluate('e=>e.scrollTop=640')
    sent = requests('term=trang')
    through_library()
    assert requests('term=trang') == sent, 'tab return retransmitted an unsubmitted term'
    assert results.evaluate('e=>e.scrollTop') == 640, 'tab return lost the result position'
    inp.press('Enter')
    expect(tid('search-suggestion')).to_have_count(0)
    tab('Tìm kiếm').click()
    page.wait_for_function("document.querySelector('[data-testid=search-results]').scrollTop<2")
    inp.fill('hold')
    inp.press('Enter')
    page.wait_for_function("attempts.some(url=>url.includes('term=hold')&&url.includes('limit=20'))")
    page.wait_for_timeout(120)
    calls = requests('term=hold')
    through_library()
    expect(tid('search-paused')).to_be_visible()
    assert calls == requests('term=hold'), 'cancelled request was silently repeated'
    assert pending
    pending[0].abort()
    tid('search-paused').click()
    first.wait_for()
    assert len(requests('term=hold')) > len(calls)
    page.context.set_offline(True)
    tid('search-offline-status').wait_for()
    inp.fill('ha lam')
    reveal_all('download')
    results.evaluate('e=>e.scrollTop=e.scrollHeight')
    last = txt('Sóng trên hồ 65')
    expect(last).to_be_in_viewport()
    bottom = results.evaluate('e=>e.scrollTop')
    through_library()
    assert abs(results.evaluate('e=>e.scrollTop')-bottom)<2
    expect(last).to_be_in_viewport()
    # Returning to a long list and editing a real key at a time must not
    # dismiss the input when Search resets its results scroll position.
    # A single fill() would mask loss of focus after the first character.
    inp.focus()
    page.keyboard.press('Control+a')
    page.keyboard.type('#dong song',delay=100)
    expect(inp).to_have_value('#dong song')
    expect(inp).to_be_focused()
    assert results.evaluate('e=>e.scrollTop') < 2
    reveal_all('tag')
    results.evaluate('e=>e.scrollTop=e.scrollHeight')
    assert results.evaluate('e=>e.scrollTop') > 2000
    mini.get_by_role('button',name='Phát',exact=True).click()
    page.wait_for_function('window.song&&!song.paused&&song.currentTime>.1')
    inp.focus()
    expect(inp).to_be_focused()
    page.wait_for_timeout(200)
    page.set_viewport_size(dict(width=width,height=328))
    expect(inp).to_be_focused()
    expect(mini).to_be_hidden()
    expect(tab('Thư viện')).to_be_visible()
    page.add_style_tag(content="""[dir=auto]:not([style*="font-family: Ionicons"]):not([style*="font-family: ionicons"]),
        textarea{font-size:200% !important;line-height:1.2 !important}""")
    page.keyboard.press('Control+a')
    page.keyboard.type('song 65',delay=105)
    expect(inp).to_have_value('song 65')
    expect(inp).to_be_focused()
    expect(mini).to_be_hidden()
    assert results.evaluate('e=>e.scrollTop') < 2
    capture('keyboard')
    expect(last).to_be_in_viewport()
    for target in (inp, last):
        assert target.evaluate("""e=>{const b=e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))}"""), 'input/result covered'
    # The option sits where the mini-player would normally be. Its tap
    # must finish before the dock returns, even when the input blurs.
    options = tid('search-device-download').get_by_label('Tuỳ chọn Sóng trên hồ 65', exact=True)
    if width == 320:
        options.tap()
    else:
        options.click()
    expect(page.get_by_role('dialog')).to_contain_text('Sóng trên hồ 65')
    page.keyboard.press('Escape')
    expect(page.get_by_role('dialog')).to_have_count(0)
    expect(mini).to_be_visible()
    page.set_viewport_size(dict(width=740,height=328))
    inp.fill('private canary')
    expect(tid('search-status-empty')).to_be_visible()
    expect(mini).to_be_visible()
    assert inp.evaluate("""e=>{const b=e.getBoundingClientRect();
      return e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))}""")
    page.set_viewport_size(full)
    expect(mini).to_be_visible()
    page.context.set_offline(False)
    tid('search-scope-menu').wait_for()
    page.wait_for_timeout(750)
    assert not requests('private canary') and not requests('ha lam') and not requests('dong song')
    assert page.evaluate('window.starts===1&&!song.paused&&song.currentTime>.5')
    assert not errors, errors
    print(f'PASS {width}px: history, six suggestions + edit, scroll/no replay, paused retry, 65 downloads and tags, '
          'small keyboard + 2x text, rotation, no audio restart, no local term disclosed.', flush=True)
    page.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root', type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--shots',type=Path)
    args=ap.parse_args()
    args.root=args.root.resolve()
    if args.shots: args.shots.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in [320,390]:
            run(browser,args,width)
        browser.close()
