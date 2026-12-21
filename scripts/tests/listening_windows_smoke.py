"""Expo web, real PCM in the device cache, no internet. E.g.:
python scripts/tests/listening_windows_smoke.py web --chromium /path/to/chromium
Use --baseline against the previous export to collect the same measurements.
The clocks below are DOM mount / two rAF callbacks, not paint, FPS or INP.
"""
import argparse
import base64
import json
import mimetypes
import re
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.sync_api import expect, sync_playwright
from lyrics_editor_integrity_smoke import HOST, wav

ROWS = 320
MID = ROWS // 2

SEED = r"""async ([raw,n,mode]) => {
  const save=(k,v)=>localStorage.setItem('@holysic/'+k, JSON.stringify(v));
  const cache=await caches.open('holysic-offline-audio-v1');
  const titles=['Phố cũ','Ngõ trúc','Trăng soi bờ hồ','Làn mây','Ngày có gió',
                'Khoảng trời riêng','Những hàng cây','Một buổi chiều','Dư âm','Sau cơn mưa'];
  const artists=['Hạ Lam','Mây','Dương','Mai Chi','Lặng'];
  const queue=Array.from({length:n},(_,i)=>({
    id:'itunes-demo-'+i, title:titles[i%10]+' '+String(i+1).padStart(3,'0'),
    artist:artists[i%5], album:'Hà Nội · '+(i+1), source:'itunes', artworkUrl:'', durationSec:120
  }));
  const index=n/2, current=queue[index];
  current.title='Gió qua thềm';
  queue[n-1].title='Lối về cuối phố';
  save('preferences_v1',{language:'vi',themeMode:'dark',minimalHintSeen:true,launchAnimation:'off',
                         autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true});
  const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0));
  save('downloads_v1',{[current.id]:{track:current,localUri:'blob:old',sizeBytes:bytes.length,downloadedAt:Date.now()}});
  await cache.put('/__holysic_offline__/'+current.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
  save('playback_session_v1',{queue,index,positionSec:0,shuffle:false,repeat:'OFF'});
  if(mode==='liked')save('liked_tracks_v1',queue);
  if(mode==='sync'){
    const lines=queue.map((q,i)=>({id:'l-'+i,startSec:i*.35,endSec:(i+1)*.35,text:q.title+' còn mãi',isBackground:false}));
    const editText=lines.map((l,i)=>'['+String(Math.floor(i*35/6000)).padStart(2,'0')+':'+
      ((i*35%6000)/100).toFixed(2).padStart(5,'0')+']'+l.text).join('\n');
    save('lyrics_index_v1',{[current.id]:{kind:'override',provider:'User',synced:true,lines:n,fp:'fixture',savedAt:42}});
    save('lyrics_v1/'+current.id,{trackId:current.id,provider:'User',synced:true,wordSynced:false,lines,editText});
  }
}"""

# Find a NEW row, not a match in a hidden tab or the still-mounted Player behind a modal.
WATCH = """([target,row])=>{
 const previous=new Set(document.querySelectorAll(target));
 document.addEventListener('click',()=>{
   const t=performance.now();
   const observer=new MutationObserver(()=>{
     const el=[...document.querySelectorAll(target)].find(node=>!previous.has(node));
     if(!el)return;
     observer.disconnect();
     const mount=performance.now()-t;
     requestAnimationFrame(()=>requestAnimationFrame(()=>{
       window.readTiming={mountMs:Math.round(mount),twoRafMs:Math.round(performance.now()-t)};
       let list=el.parentElement;
       while(list&&!['auto','scroll'].includes(getComputedStyle(list).overflowY))list=list.parentElement;
       window.readRows=()=>list?.isConnected?list.querySelectorAll(row).length:0;
     }));
   });
   observer.observe(document.body,{childList:true,subtree:true});
 },{capture:true,once:true});
}"""


def run(browser, args, mode):
    width = args.width
    p = browser.new_page(viewport={'width':width, 'height':568 if width == 320 else 844},
                         service_workers='block', locale='vi-VN')
    p.set_default_timeout(15000)
    errors = []
    p.on('pageerror', lambda err: errors.append(str(err)))

    def route(r):
        u = urlsplit(r.request.url)
        if u.hostname == urlsplit(HOST).hostname:
            if u.path == '/setup':
                return r.fulfill(content_type='text/html',body='<html></html>')
            f = (args.root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(args.root) and f.is_file():
                return r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        r.abort()

    p.route('**/*',route)
    p.goto(HOST+'/setup')
    p.evaluate(SEED, [base64.b64encode(wav()).decode(), ROWS, mode])
    p.add_init_script("""window.starts=0; const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement && this.src.startsWith('blob:')) {window.song=this;starts++;}
        return play.apply(this,arguments);
      };""")
    label = lambda name: p.get_by_label(name, exact=True).last
    tid = p.get_by_test_id

    def capture(name):
        if args.shots:
            p.screenshot(path=args.shots/f'{name}-{width}.png')

    def measure(button, target, row):
        button.scroll_into_view_if_needed()
        p.evaluate(WATCH,[target,row])
        button.click()
        p.wait_for_function('window.readTiming && window.readRows')
        p.wait_for_timeout(1800)
        report = p.evaluate('({...readTiming, mounted: readRows()})')
        print(json.dumps(dict(flow=mode,width=width,sourceRows=ROWS,**report)), flush=True)
        assert 0 < report['mounted'] <= ROWS, report
        if not args.baseline:
            assert report['mounted'] < ROWS//3, report
        capture(mode)

    p.goto(HOST)
    p.get_by_text('Bỏ qua',exact=True).click()
    tid('mini-player').wait_for()
    if args.shots:
        p.wait_for_timeout(4300)
    tid('mini-player').click()
    label('Thu nhỏ trình phát').wait_for()
    label('Phát').click()
    p.wait_for_function('window.song && !song.paused && song.currentTime>.20')
    p.wait_for_timeout(450)
    if mode == 'queue':
        measure(label('Hàng chờ'), f'[aria-label="Xoá Gió qua thềm khỏi hàng chờ, vị trí {MID+1}"]',
                '[aria-label="Kéo để sắp xếp"]')
        label('Tìm trong hàng chờ').click()
        label('Tìm bài trong hàng chờ').fill('loi ve cuoi pho')
        match = tid('queue-focused-match')
        expect(match).to_have_attribute('aria-label',re.compile('^Lối về cuối phố'))
        expect(match).to_be_in_viewport(ratio=.95)
        capture('find')
        if not args.baseline:
            p.set_viewport_size({'width':920,'height':480})
            expect(tid('queue-match-details')).to_contain_text('320. Lối về cuối phố')
            expect(match).to_be_in_viewport(ratio=.95)
            label('Đóng tìm trong hàng chờ').click()
            tid('queue-select-upcoming').click()
            tid(f'queue-pick-{MID+1}').click()
            p.set_viewport_size({'width':width,'height':568 if width == 320 else 844})
            expect(tid(f'queue-pick-{MID+1}')).to_have_attribute('aria-checked','true')
            p.get_by_role('button',name='Huỷ',exact=True).click()
            for side, title in [('e.scrollHeight','Lối về cuối phố'),('0','Phố cũ 001')]:
                tid('queue-tracks').evaluate(f'e=>e.scrollTop={side}')
                expect(tid('queue-tracks').get_by_text(title,exact=True)).to_be_in_viewport(ratio=.95)
    elif mode == 'liked':
        label('Thu nhỏ trình phát').click()
        p.get_by_role('tab',name='Thư viện',exact=True).click()
        p.wait_for_timeout(450)
        measure(p.get_by_role('button',name='Bài hát đã thích',exact=True).first,
                '[aria-label="Tuỳ chọn Phố cũ 001"]','[aria-label^="Tuỳ chọn "]')
        if not args.baseline:
            rows = tid('library-track-list')
            rows.evaluate('e=>e.scrollTop=e.scrollHeight')
            last = rows.get_by_label('Tuỳ chọn Lối về cuối phố',exact=True)
            expect(last).to_be_in_viewport(ratio=.95)
            assert last.bounding_box()['y'] < tid('mini-player').bounding_box()['y']
            rows.evaluate('e=>e.scrollTop=0')
            expect(rows.get_by_text('Phố cũ 001',exact=True)).to_be_in_viewport(ratio=.95)
    else:
        label('Lời nhạc').click()
        label('Đổi hoặc sửa lời bài hát').click()
        p.get_by_text('Soạn lời',exact=True).last.click()
        measure(p.get_by_role('tab').filter(has_text='Đồng bộ'),
                '[aria-label^="Phố cũ 001 còn mãi,"]','[aria-label="Nghe lại từ dòng này"]')
        if not args.baseline:
            active = tid('lyrics-selected-line')
            expect(active).to_be_in_viewport(ratio=.95)
            for value, title in [('e.scrollHeight','Lối về cuối phố'),('0','Phố cũ 001')]:
                rows = tid('lyrics-timing-list')
                rows.evaluate(f'e=>e.scrollTop={value}')
                lyric = rows.get_by_label(re.compile('^'+title+' còn mãi,'))
                expect(lyric).to_be_in_viewport(ratio=.9)
                lyric.click()
                expect(active).to_have_attribute('aria-label',re.compile('^'+title))
                expect(active).to_be_in_viewport(ratio=.95)
    assert p.evaluate('window.song && !song.paused && starts === 1')
    assert not errors, errors
    p.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--width',type=int,default=390)
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--shots',type=Path)
    args = parser.parse_args()
    args.root = args.root.resolve()
    if args.shots:
        args.shots.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        for name in ['queue','liked','sync']:
            run(browser,args,name)
        browser.close()
