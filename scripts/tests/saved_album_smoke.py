"""Chromium + local WAV bytes. No provider or device account required."""
import argparse
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import wav

HOST='http://localhost:8765'
SESSION='@holysic/playback_session_v1'

def run(browser,root,mode):
    page=browser.new_page(viewport={'width':320 if mode=='old' else 390,'height':568 if mode=='old' else 844})
    page.set_default_timeout(8000)
    external=[]
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def route(r):
        u=urlsplit(r.request.url)
        f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if r.request.url==HOST+'/seed':
            return r.fulfill(content_type='text/html',body='<title>seed</title>')
        if r.request.url==HOST+'/tone.wav':
            return r.fulfill(content_type='audio/wav',body=wav())
        if r.request.url.startswith(HOST+'/') and f.is_relative_to(root) and f.is_file():
            return r.fulfill(path=f)
        external.append(r.request.url)
        r.abort()
    page.route('**/*',route)
    page.goto(HOST+'/seed')
    page.evaluate("""async mode=>{
      const cache=await caches.open('holysic-offline-audio-v1');
      const downloads={};
      const tone=await (await fetch('/tone.wav')).blob();
      for(const i of [6,2,5,7]){
        const id='itunes-'+i;
        const track={id,source:'itunes',title:'Test '+i,albumId:'71',album:'Mùa hè',artist:'A',artworkUrl:'https://remote.test/cover.jpg',durationSec:120,
          streamUrl:'https://remote.test/stream',albumPosition:mode==='old'?undefined:{disc:1,number:i,total:8}};
        downloads[id]={track,localUri:'blob:expired',downloadedAt:45,sizeBytes:tone.size,qualityLabel:'WAV'};
        if(i!==7)await cache.put('/__holysic_offline__/'+id,new Response(tone));
      }
      const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
      put('preferences',{onboarded:true,language:'vi',resumeQueue:true,launchAnimation:'off',minimalHintSeen:true,
        ...(mode==='pin'?{homeLayout:{doors:['album:71'],sourceLabels:{'album:71':{name:'Mùa hè',art:'https://is1-ssl.mzstatic.com/remote.jpg'}}}}:{}),
        themeMode:mode==='old'?'light':'dark'});
      put('downloads',downloads);
      if(mode!=='start')put('playback_session',{queue:[9,2].map(i=>({source:'itunes',id:'itunes-'+i,title:'Now '+i,artist:'A',artworkUrl:'',durationSec:120})),index:0,positionSec:25,shuffle:false,repeat:'OFF'});
    }""",mode)
    page.add_init_script("""window.urls=[];const create=URL.createObjectURL.bind(URL);
      URL.createObjectURL=b=>{const u=create(b);if(b.size>100000)urls.push(u);return u};
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){window.played=this;return play.apply(this,arguments)};
      Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});
    """)
    def click(t):
        page.get_by_text(t,exact=True).last.click()
    def check(ids):
        page.wait_for_function('''([key,ids])=>{
          const s=JSON.parse(localStorage.getItem(key));
          return s?.index===0 && JSON.stringify(s.queue.map(t=>t.id))===JSON.stringify(ids)
        }''',arg=[SESSION,['itunes-'+str(i) for i in ids]])
    try:
        page.goto(HOST)
        page.wait_for_timeout(1000)
        page.evaluate("dispatchEvent(new Event('offline'))")
        page.get_by_text('Mùa hè',exact=True).first.wait_for()
        page.wait_for_timeout(200)
        assert not external, external
        if mode=='start':
            click('Mùa hè')
            click('Phát · 3 bài')
            page.wait_for_function("window.played && played.src.startsWith('blob:') && played.currentTime>0")
            check([2,5,6])
        else:
            if mode=='pin':
                page.get_by_role('button',name='Mùa hè',exact=True).click()
            else:
                page.get_by_role('button',name='Thêm vào hàng chờ, Mùa hè').click()
            check([9,2])
            if mode=='old':
                page.get_by_text('Thiếu thứ tự gốc.',exact=False).wait_for()
                checks=page.get_by_role('checkbox')
                checks.filter(has_text='Test 6').click()
                checks.filter(has_text='Test 2').click()
                click('Thêm vào cuối · 2 bài')
                check([9,2,6,2])
            else:
                page.get_by_text('Chỉ có 3/8 bài khả dụng.',exact=True).wait_for()
                if mode=='reconnect':
                    click('Chọn bài để thêm')
                    page.get_by_role('checkbox').first.click()
                    page.evaluate('''() => {
                        Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});
                        dispatchEvent(new Event('online'));
                    }''')
                    page.get_by_text('Cập nhật',exact=True).wait_for()
                    assert not page.get_by_role('checkbox').count()
                    assert not page.get_by_text('Phát tiếp theo · 1 bài',exact=True).count()
                    check([9,2])
                    assert not errors,errors
                    assert page.evaluate('!window.played')
                    print(mode,'PASS')
                    return
                if mode=='lost':
                    page.evaluate('URL.revokeObjectURL(urls[0])')
                    click('Thêm vào cuối · 3 bài')
                    click('Cập nhật')
                    page.get_by_text('Chỉ có 2/8 bài khả dụng.',exact=True).wait_for()
                    check([9,2])
                else:
                    click('Phát tiếp theo · 3 bài')
                    check([9,2,5,6,2])
            if mode!='lost':
                click('Hoàn tác')
                check([9,2])
            assert page.evaluate('!window.played')
        assert not errors,errors
        assert not external,external
        print(mode,'PASS')
    except Exception:
        print(page.locator('body').inner_text()[-620:],errors,external[:4])
        raise
    finally:
        page.close()

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('export',type=Path)
    args.add_argument('--chromium',default='/tmp/chromium')
    a=args.parse_args()
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in ('reconnect','next','lost','old','start','pin'):
            run(b,a.export.resolve(),case)
        b.close()
