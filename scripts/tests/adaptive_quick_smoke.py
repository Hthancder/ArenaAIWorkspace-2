"""Real Home editor → opt-in → explain/disable on Expo web. Synthetic catalog and local WAVs only."""
import argparse, base64, re
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST, wav

PREFS='@holysic/preferences_v1'
def exercise(browser, root, width, output, baseline=False, paused=False, probe=None, running_clock=False):
    ctx=browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},
      timezone_id='Asia/Ho_Chi_Minh',service_workers='block',has_touch=True)
    p=ctx.new_page()
    p.set_default_timeout(6000)
    errors=[]; external=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    def handle(route):
        url=urlsplit(route.request.url)
        if url.hostname==urlsplit(HOST).hostname:
            if url.path=='/seed':return route.fulfill(content_type='text/html',body='<title>Local fixture</title>')
            path=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(root) and path.is_file():return route.fulfill(path=path)
        external.append(url.hostname)
        return route.abort()
    ctx.route('**/*',handle)
    now=datetime(2026,12,13,1,tzinfo=timezone.utc)
    if running_clock:p.clock.install(time=now)
    else:p.clock.set_fixed_time(now)
    p.add_init_script("""const start=HTMLMediaElement.prototype.play, mk=URL.createObjectURL;
      window.wavs=[];window.starts=0;HTMLMediaElement.prototype.play=function(){window.starts++;return start.apply(this,arguments)};
      URL.createObjectURL=function(b){const url=mk.call(this,b);if(b.type.startsWith('audio/'))window.wavs.push(url);return url};""")
    p.goto(HOST+'/seed')
    p.evaluate("""async ({bytes,paused})=>{
      const track=id=>({id:'itunes-'+id,source:'itunes',title:'Tune '+id,artist:'Artist '+id,
        album:'Records',durationSec:180,artworkUrl:''});
      const history=[], add=(id,day,heard=40,kind='full')=>history.push({id:'e'+history.length,track:track(id),
        playedAt:new Date(2026,11,day,8).getTime(),listenedSec:heard,playbackKind:kind});
      for(const id of 'DEF')for(let i=0;i<14;i++)add(id,12,95,'unknown');
      for(const d of [9,10,11,12])add('A',d);
      for(const d of [10,11])add('C',d);
      for(let i=0;i<12;i++)add('B',12);
      localStorage.setItem('@holysic/history_v1',JSON.stringify(history));
      localStorage.setItem('@holysic/preferences_v1',JSON.stringify({language:'vi',themeMode:innerWidth===320?'light':'dark',
        onboarded:true,profileName:'Hạ',launchAnimation:'off',minimalHintSeen:true,trackBanner:false,autoPlaySimilar:false,
        resumeQueue:true,homeLayout:{habits:paused,doors:['local','liked'],order:['quick','resume','picks','library',
        'mixes','memories','charts','albums','radio','explore'],hidden:['resume','picks','library','mixes','memories',
        'charts','albums','radio','explore'],folded:['radio'],coverStyle:'vinyl',motion:false,moods:false,insight:false}}));
      if(paused)localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({
         queue:[track('A')],index:0,positionSec:31,repeat:'OFF',shuffle:false}));
      const bin=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)), cache=await caches.open('holysic-offline-audio-v1'), saved={};
      for(const t of ['C','D'].map(track)){
        await cache.put('/__holysic_offline__/'+t.id,new Response(bin,{headers:{'Content-Type':'audio/wav'}}));
        saved[t.id]={track:t,localUri:'blob:old',sizeBytes:bin.length,downloadedAt:Date.now()};
      }
      localStorage.setItem('@holysic/downloads_v1', JSON.stringify(saved));
    }""",dict(bytes=base64.b64encode(wav()).decode(),paused=paused))
    def label(s):return p.get_by_label(s,exact=True).last
    def text(s):return p.get_by_text(s,exact=True).last
    def shot(name):
        if output:p.wait_for_timeout(360);p.screenshot(path=str(output/f'{width}-{name}.png'))
    def layout():return p.evaluate('k=>JSON.parse(localStorage.getItem(k)).homeLayout',PREFS)
    def ready():return p.get_by_test_id('hs-personal-c-picks')
    def songs():return re.findall(r'Tune ([ABCDEF])',ready().inner_text())
    try:
        if probe:
            probe(ctx,p,width,shot,layout,ready())
            assert not errors,errors
            return
        p.goto(HOST+'/')
        label('Lối tắt và tuỳ chỉnh trang chủ').wait_for()
        if not paused:
            text('Tune D').wait_for()
            before=layout()
            assert ready().count()==0
            shot('before')
            if baseline:return
            label('Lối tắt và tuỳ chỉnh trang chủ').click()
            label('Theo thói quen').scroll_into_view_if_needed()
            label('Theo thói quen').click()
            shot('editor')
            text('Xong').click()
            label('Bạn hay nghe buổi sáng').wait_for()
            assert layout().get('habits') is True
            for k in ('doors','hidden','order','folded','coverStyle'):assert layout()[k]==before[k],(k,layout())
        label('Bạn hay nghe buổi sáng').wait_for()
        print(width,'paused' if paused else 'new',songs(),flush=True)
        assert songs()[:3]==(['C','B','D'] if paused else ['A','C','D']),songs()
        shot('paused' if paused else 'ranked')
        assert not p.evaluate('window.starts')
        if paused:return
        if width==320:
            p.add_style_tag(content='[dir=auto] {font-size: 1.6em !important; line-height:1.22 !important;}')
            assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
            shot('large')
            p.evaluate("document.querySelector('head style:last-of-type')?.remove()")
        label('Bạn hay nghe buổi sáng').click()
        text('Tắt theo thói quen').wait_for()
        assert p.get_by_text('4 ngày khác nhau',exact=False).count()
        shot('reason')
        text('Tắt theo thói quen').click()
        ready().wait_for(state='detached')
        assert not layout().get('habits')
        p.reload()
        text('Tune D').wait_for()
        assert ready().count()==0
        label('Lối tắt và tuỳ chỉnh trang chủ').click()
        label('Theo thói quen').click()
        text('Xong').click()
        label('Bạn hay nghe buổi sáng').wait_for()
        external.clear()
        ctx.set_offline(True)
        label('Có sẵn trên máy').wait_for()
        p.wait_for_timeout(330)
        assert sorted(songs())==['C','D'],songs()
        shot('offline')
        ctx.set_offline(False)
        p.wait_for_timeout(380)
        assert sorted(songs())==['C','D']
        ctx.set_offline(True)
        p.wait_for_timeout(180)
        external.clear()
        # Remove the bytes and tap in the same event turn, before a background recheck can withdraw D.
        ready().get_by_text('Tune D',exact=True).evaluate('e=>{wavs.forEach(url=>URL.revokeObjectURL(url));e.click()}')
        text('Mở Nhạc trên máy ›').wait_for()
        assert not p.evaluate('window.starts')
        assert not external,external
        shot('missing')
        text('Mở Nhạc trên máy ›').click()
        text('Thư mục mới').wait_for()
        if width==390:
            # Deliberately return late valid bytes after disabling the opt-in.
            ctx.set_offline(False)
            p.add_init_script('''const real=window.fetch.bind(window);window.defer=0;window.pending=[];
              window.fetch=async (url,...a)=>{if(typeof url==='string'&&url.startsWith('blob:')){
                window.defer++;await new Promise(r=>pending.push(r));}return real(url,...a)};''')
            p.reload()
            p.wait_for_function('window.defer>0')
            label('Lối tắt và tuỳ chỉnh trang chủ').click()
            label('Theo thói quen').click()
            text('Xong').click()
            ready().wait_for(state='detached')
            p.evaluate('pending.forEach(f=>f())')
            p.wait_for_timeout(220)
            assert ready().count()==0 and not layout().get('habits')
            assert not p.evaluate('window.starts')
            print('PASS late file checks discarded after opting out',flush=True)
        if width==430:
            ctx.set_offline(False)
            p.evaluate("localStorage.setItem('@holysic/history_v1','[]')")
            p.reload()
            label('Theo gợi ý hiện có').wait_for()
            assert not label('Bạn hay nghe buổi sáng').count()
            shot('empty-history')
            p.set_viewport_size({'width':844,'height':390})
            label('Theo gợi ý hiện có').click()
            text('Tắt theo thói quen').wait_for()
            shot('landscape')
            print('PASS empty history and landscape explanation',flush=True)
        assert not errors,errors
        print(width,'PASS editor, reasons, restoration, 2 WAV→offline→reconnect→missing, no substitution',flush=True)
    except Exception:
        print('page errors',errors, 'body:',p.locator('body').inner_text()[:900],flush=True)
        shot('failed')
        raise
    finally:ctx.close()
if __name__ == '__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',default='/usr/bin/chromium')
    ap.add_argument('--out',type=Path)
    ap.add_argument('--baseline',action='store_true')
    a=ap.parse_args()
    if a.out:a.out.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for w in [390,320,430]:exercise(browser,a.web.resolve(),w,a.out,a.baseline)
        if not a.baseline:exercise(browser,a.web.resolve(),390,a.out,paused=True)
        browser.close()
