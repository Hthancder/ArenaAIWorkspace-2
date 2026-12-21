"""An old like and a saved rerelease can share a catalogue ID. Exact local audio, no online services."""
import argparse,asyncio,base64,io,mimetypes,math,re,struct,wave
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect

HOST='https://library80.test'; COMMON='itunes-880001'; ANCHOR='itunes-880002'
OLD='archive-live2012'; SAVED='reissue-studio2024'
SEED="""async ([tones,id,anchor,old,saved,theme,fx])=>{
 const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
 const base={id,title:'Mưa bờ hồ',artist:'An Nhiên',source:'itunes',durationSec:42,artworkUrl:''};
 const past={...base,albumId:old,album:'Sân khấu 2012',releaseYear:2012,isrc:'VNA012200001'};
 const now={...base,albumId:saved,album:'Tuyển tập 2024',releaseYear:2024,isrc:'VNA012400001'};
 const steady={id:anchor,title:'Đi dưới hiên',artist:'Ngân Hà',source:'itunes',durationSec:42,artworkUrl:''};
 const cache=await caches.open('holysic-offline-audio-v1'), rows={};
 for(const [n,t] of [steady,now].entries()){
   const bytes=Uint8Array.from(atob(tones[n]),k=>k.charCodeAt(0));
   rows[t.id]={track:t,localUri:'blob:previous',sizeBytes:bytes.length,qualityLabel:'WAV',downloadedAt:Date.now()-n};
   await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
 }
 put('downloads',rows);put('liked_tracks',[past]);
 put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
 put('preferences',{motionFx:fx||'medium',onboarded:true,language:'vi',themeMode:theme,launchAnimation:'off',minimalHintSeen:true,
    resumeQueue:true,openPlayerOnPlay:false,aiDjEnabled:false,musicVideo:false,autoPlaySimilar:false,crossfadeSec:0});
}"""
BOOT="""Object.defineProperty(navigator,'onLine',{get:()=>false});
 window.nativePlay=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){nativePlay.push(this);window.song=this}
   return play.apply(this,arguments);
 };
 window.sample=async()=>new DataView(await (await fetch(song.src)).arrayBuffer()).getInt16(46,true);
 window.now80=()=>{const q=JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'null');return q?.queue[q.index];};"""
def signal(hz):
    buf=io.BytesIO()
    line=b''.join(struct.pack('<h',round(2000*math.sin(2*math.pi*hz*i/8000))) for i in range(8000))
    with wave.open(buf,'wb') as f:f.setframerate(8000);f.setnchannels(1);f.setsampwidth(2);f.writeframes(line*42)
    return base64.b64encode(buf.getvalue()).decode()
def data_at_start(hz):return round(2000*math.sin(2*math.pi*hz/8000))

async def one(b,a,w):
    c=await b.new_context(viewport={'width':w,'height':320 if w>=568 else 844 if w==390 else 638},reduced_motion='reduce' if not a.bars or a.bars=='system' else 'no-preference',
        has_touch=True,locale='vi-VN',service_workers='block',color_scheme='dark' if w==390 else 'light')
    await c.add_init_script(BOOT)
    p=await c.new_page();p.set_default_timeout(12000)
    errors=[];outside=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='library80.test':
            if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
            f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.app) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.scheme in ('http','https'):outside.append(r.request.url)
        return await r.abort()
    await c.route('**/*',route)
    async def shot(label):
        await p.screenshot(path=a.out/f'{w}-{label}.png',animations='disabled')
    def label(name):return p.get_by_label(name,exact=True)
    lib=p.get_by_test_id('library-scroll')
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED,[[signal(220),signal(330)],COMMON,ANCHOR,OLD,SAVED,'dark' if w==390 else 'light','off' if a.bars in ('baseline','off') else 'medium'])
        await p.goto(HOST)
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        if a.banner_probe:
            control=p.get_by_test_id('library-search')
            await expect(control).to_be_visible()
            trace=await control.evaluate("""el=>{const b=el.getBoundingClientRect();
                return [0.18,.5,.78].map(f=>{const x=b.left+b.width*f,y=b.top+b.height/2;
                  const n=document.elementFromPoint(x,y);
                  return {x,y,input:n===el,label:n?.textContent?.trim().slice(0,80)||''};
                });
             }""")
            print('OFFLINE_INPUT_HIT_TEST',w,trace,flush=True)
            if a.before:
                assert any(not s['input'] and 'Ngoại tuyến' in s['label'] for s in trace),trace
            else:
                assert not any('Ngoại tuyến' in s['label'] for s in trace),trace
                await expect(p.get_by_test_id('library-network-status')).to_be_visible()
                await control.tap()
                await expect(control).to_be_focused()
                await control.fill('mua bo ho 2024')
                await expect(lib.get_by_text('Mưa bờ hồ',exact=True).first).to_be_visible()
                assert not outside and not errors,(outside,errors)
            await shot('offline-input')
            return
        await p.get_by_role('button',name='Đã tải',exact=True).tap()
        await p.get_by_test_id('download-list').get_by_text('Đi dưới hiên',exact=True).tap()
        await p.wait_for_function('nativePlay.length===1&&song.currentTime>.2&&!song.paused')
        assert await p.evaluate('sample()')==data_at_start(220)
        await p.get_by_role('button',name='Tất cả',exact=True).tap()
        box=label('Tìm trong thư viện')
        await box.fill('mua bo ho')
        name=lib.get_by_text('Mưa bờ hồ',exact=True).first
        await expect(name).to_be_visible()
        if a.before:
            await lib.get_by_text('Đã thích',exact=True).wait_for()
            await expect(lib.get_by_text('Đã tải',exact=True)).to_have_count(0)
            await shot('broad')
            await name.tap()
            await expect(p.get_by_text('Bản này chưa có trên máy.',exact=True)).to_be_visible()
            assert await p.evaluate('nativePlay.length===1&&!song.paused')
            assert await p.evaluate('sample()')==data_at_start(220)
            print('R79_LIKE_SHADOWS_SAVED_EDITION',w,flush=True)
            return
        await lib.get_by_role('heading',name='Đã tải',exact=True).wait_for()
        await expect(lib.get_by_text('2024',exact=False).first).to_be_visible()
        await shot('broad');await name.tap()
        await p.wait_for_function("id=>now80()?.albumId===id&&nativePlay.length===2&&!song.paused",arg=SAVED)
        assert await p.evaluate('sample()')==data_at_start(330)
        if a.bars:
            signature=await name.evaluate("""async label=>{
              let root=label;
              for(let i=0;root&&i<9;i++,root=root.parentElement)
                if(root.querySelector('[data-testid="now-playing-bars"]')||
                   [...root.querySelectorAll('div[style]')].some(d=>d.style.transform.includes('scaleY')))break;
              if(!root)throw Error('Missing playing visual');
              let all=new Set();
              for(let i=0;i<50;i++){
                const sig=[...root.querySelectorAll('div[style]')].map(d=>d.style.transform)
                  .filter(t=>t.includes('scaleY')).join('|');
                all.add(sig);
                await new Promise(requestAnimationFrame);
              }
              return [...all].filter(Boolean).length;
            }""")
            print('PLAYING_INDICATOR_TRANSFORMS',a.bars,signature,flush=True)
            if a.bars in ('baseline','regular'):assert signature>=5,signature
            else:
                assert signature==0,signature
                bars=p.get_by_test_id('now-playing-bars')
                await expect(bars).to_be_visible()
                before=await bars.evaluate('x=>[...x.children].map(v=>v.getBoundingClientRect().height)')
                await p.get_by_test_id('mini-player').get_by_role('button',name='Tạm dừng',exact=True).tap()
                await p.wait_for_function('song.paused')
                after=await bars.evaluate('x=>[...x.children].map(v=>v.getBoundingClientRect().height)')
                assert before!=after,[before,after]
                assert await p.evaluate('nativePlay.length===2')
                print('STATIC_PLAY_PAUSE_DISTINCT',before,after,flush=True)
            return
        if w==390:
            await lib.get_by_role('button',name=re.compile(r'^Thích: Mưa bờ hồ')).tap()
            await expect(p.get_by_text('Đã thích bản khác của bài này.',exact=False)).to_be_visible()
            assert await p.evaluate("JSON.parse(localStorage.getItem('@holysic/liked_tracks_v1'))[0].albumId")==OLD
            await p.get_by_role('button',name='Đổi bản đã thích',exact=True).tap()
            await p.wait_for_function("id=>JSON.parse(localStorage.getItem('@holysic/liked_tracks_v1'))[0].albumId===id",arg=SAVED)
            await p.get_by_role('button',name='Hoàn tác',exact=True).tap()
            await p.wait_for_function("id=>JSON.parse(localStorage.getItem('@holysic/liked_tracks_v1'))[0].albumId===id",arg=OLD)
        await box.fill('mua bo ho 2012')
        old=lib.get_by_text('Mưa bờ hồ',exact=True).first
        await expect(old).to_be_visible();await expect(lib.get_by_text('2012',exact=False).first).to_be_visible()
        await old.tap()
        await expect(p.get_by_text('Bản này chưa có trên máy.',exact=True)).to_be_visible()
        assert await p.evaluate('nativePlay.length===2&&!song.paused')
        assert await p.evaluate('sample()')==data_at_start(330)
        assert not outside and not errors,(outside,errors)
        await shot('old-exact')
        print('R80_BROAD_EXACT_2024_PLAYS_REQUEST_2012_NEVER_SUBSTITUTES',w,flush=True)
    except Exception:
        print('FAIL',w,outside,errors,(await p.locator('body').inner_text())[-1000:],flush=True)
        await shot('error')
        raise
    finally:await c.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        for w in [int(s) for s in a.widths.split(',')]:await one(b,a,w)
        await b.close()
ap=argparse.ArgumentParser();ap.add_argument('app',type=Path);ap.add_argument('out',type=Path);ap.add_argument('--chromium',required=True)
ap.add_argument('--before',action='store_true');ap.add_argument('--banner-probe',action='store_true');ap.add_argument('--bars',choices=['baseline','off','regular','system']);ap.add_argument('--widths',default='390')
a=ap.parse_args();a.app=a.app.resolve();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
