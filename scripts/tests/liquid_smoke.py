"""Real Liquid playback and reduced-motion checks on local fixture covers.
python scripts/tests/liquid_smoke.py EXPO_WEB_EXPORT OUT --chromium /usr/bin/chromium
Uses Playwright and ffmpeg. No network, device sensors or native iPhone.
"""
import argparse, asyncio, base64, json, mimetypes, subprocess
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright

HOST = 'https://holysic.test'
TITLE = 'Giữa hai mùa'
FILE = 'Ngân Hà - '+TITLE+'.mp3'

# Artwork with strong, continuous contours, deliberately crossing the rim.
def track(cover):
    audio = subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i',
        'anullsrc=r=22050:cl=mono:d=126','-id3v2_version','0','-f','mp3','-'])
    def frame(tag, value): return tag+len(value).to_bytes(4,'big')+b'\0\0'+value
    body = frame(b'TALB', b'\3'+'Bên kia hồ'.encode()) + frame(b'TPE1', b'\3'+'Ngân Hà'.encode())
    body += frame(b'TIT2', b'\3'+TITLE.encode())
    if cover: body += frame(b'APIC', b'\0image/png\0\3\0'+cover)
    return b'ID3\3\0\0'+bytes((len(body)>>n)&127 for n in (21,14,7,0))+body+audio

async def album(p,day):
    return base64.b64decode(await p.evaluate("""day=>{
      const canvas=document.createElement('canvas'), c=canvas.getContext('2d');
      canvas.width=canvas.height=640;
      const g=(x,y,u,v,colors)=>{
        const a=c.createLinearGradient(x,y,u,v);
        colors.forEach((color,i)=>a.addColorStop(i/(colors.length-1),color)); return a;
      };
      c.fillStyle=g(320,0,320,350,day?['#98c6d3','#fedfc5','#fff2ba']:['#171343','#3e4478','#e57576','#fec278']);
      c.fillRect(0,0,640,640);c.fillStyle=day?'#ff7540':'#fffbc9';
      c.beginPath();c.arc(385,232,83,0,2*Math.PI);c.fill();
      const layers=[
        ['M-40 312 Q70 245 130 253 T290 219 T480 250 Q524 276 684 160',['#c69c8f','#fdd08e'],['#ad4363','#e47f70']],
        ['M-60 212 Q32 207 92 256 T244 274 T391 290 C564 335 580 209 696 190',['#629eae','#30768f'],['#714061','#c04f57']],
        ['M-60 195 C71 157 119 315 267 321 S411 349 682 236',['#204e73','#78b5bb'],['#342854','#713760']],
        ['M-50 292 C93 217 188 458 400 357 S493 285 700 275',['#173258','#30506c'],['#191a3f','#302444']],
      ];
      for (const [path,d,l] of layers){c.fillStyle=g(0,0,640,375,day?d:l);c.fill(new Path2D(path+' L700 700 H-60Z'))}
      c.fillStyle=g(0,371,0,640,day?['#e5e9be','#4fb9bd','#0a5376']:['#ee9172','#b64769','#20193e']);c.fillRect(0,371,640,269);
      let state=77;const rand=()=>((state=Math.imul(1664525,state)+1013904223|0)>>>0)/4294967296;
      for (let i=0;i<350;i++){
        const x=rand()*640,y=371+rand()*262; c.fillStyle='rgba(255,254,212,'+rand()*.35+')';c.fillRect(x,y,rand()*64,rand()*1.8);
        c.fillStyle='rgba(255,253,198,'+rand()*.66+')';c.fillRect(378+(rand()-.5)*(y-302)*.35,y,rand()*28,rand()*2.4);
      }
      c.fillStyle=day?'#28576a':'#251e40'; c.fill(new Path2D('M-9 342 C64 341 102 384 231 389 L84 398 L270 424 Q173 426 0 488Z'));
      c.fillStyle=day?'#103343':'#101431';c.fill(new Path2D('M640 301 C585 310 555 423 435 431 L585 447 C238 488 98 590 -37 522 L-27 680 H680 Z'));
      c.fillStyle=day?'#ec6929':'#fbeaa2';c.fill(new Path2D('M318 358L284 432H318Z M323 400L339 432H323Z'));
      c.fillStyle='#1a1931';c.fill(new Path2D('M276 437H350L332 446H289Z'));
      c.fillStyle=day?'#032d42':'#1b1833';
      for(let i=0;i<5;i++){
        c.save(); c.translate(206+i*26,179-(i%3)*12);c.rotate(i*.15);c.scale(.45+(i%3)*.2,.54);
        c.fill(new Path2D('M-20 -11Q-3 -9 0 -2Q7 -11 19 -9 Q8 -7 0 3 Q-4 -4 -20 -11Z')); c.restore();
      }
      return canvas.toDataURL().split(',')[1];
    }""", day))

async def open_player(browser,root,out,width,variant,sidecar=None,preferences=None,offline_fixture=False,init_script=None,**options):
    errors=[]
    p=await browser.new_page(viewport={'width':width,'height':844 if width>320 else 568},
        reduced_motion='reduce' if variant=='reduce' else 'no-preference', service_workers='block',**options)
    p.set_default_timeout(20000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    if offline_fixture:
        await p.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true})")
    prefs=dict(themeMode='dark',launchAnimation='off',musicVideo=False,language='vi',
        minimalHintSeen=True,autoPlaySimilar=False,playerStyle='LIQUID')
    if variant=='still':prefs['motionFx']='off'
    if variant=='oled':prefs['pureBlack']=True
    if variant=='plain':prefs['enableBlur']=False
    if variant=='quiet':prefs['playerLooks']={'global':{'motion':False}}
    if variant=='switch':prefs['playerStyle']='FLAGSHIP'
    if variant=='stationary':prefs['motionCover']=False
    if variant=='calm':prefs['ambientBreathing']=False
    if variant=='level':prefs['ambientLight']='off'
    if variant=='solid':prefs['playerBackground']='SOLID'
    if variant=='bright':prefs['ambientLight']='high'
    if preferences:prefs.update(preferences)
    if variant=='opaque':
        await p.add_init_script("""const base=window.matchMedia.bind(window);
        window.matchMedia=k=>k.includes('prefers-reduced-transparency') ?
          {matches:true,addEventListener(){},removeEventListener(){}} : base(k)""")
    await p.add_init_script("localStorage.setItem('@holysic/preferences_v1',"+json.dumps(json.dumps(prefs))+""");
      const play=HTMLMediaElement.prototype.play;
      window.starts=0;HTMLMediaElement.prototype.play=function(){
        if(this.src.startsWith('blob:')){window.starts++;window.music=this}
        return play.apply(this,arguments)}
    """)
    if init_script: await p.add_init_script(init_script)
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await p.route('**/*', route)
    cover=await album(p,variant=='day') if variant!='missing' else None
    if variant=='bright':cover=base64.b64decode(await p.evaluate("""()=>{
      const canvas=document.createElement('canvas'), c=canvas.getContext('2d');canvas.width=canvas.height=500;
      c.fillStyle='#fff';c.fillRect(0,0,500,500);return canvas.toDataURL().split(',')[1]
    }"""))
    await p.goto(HOST,wait_until='domcontentloaded',timeout=55000)
    if not prefs.get('onboarded'):
        await p.get_by_text('Bỏ qua',exact=True).click()
    try:
        await p.get_by_role('tab',name='Thư viện',exact=True).wait_for(timeout=45000)
    except Exception:
        print('APP BOOT FAILED',errors,(await p.locator('body').inner_text())[-800:],flush=True)
        raise
    await p.get_by_role('tab',name='Thư viện',exact=True).click()
    await p.get_by_label('Nhạc trên máy',exact=True).click()
    async with p.expect_file_chooser() as c:await p.get_by_text('Chọn tệp…',exact=True).click()
    files=[dict(name=FILE,mimeType='audio/mpeg',buffer=track(cover))]
    if sidecar:files.append(dict(name=FILE[:-4]+'.lrc',mimeType='text/plain',buffer=sidecar.encode()))
    await (await c.value).set_files(files)
    await p.get_by_label('Quay lại',exact=True).click()
    await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
    await p.get_by_test_id('music-search-input').fill(FILE)
    await p.get_by_test_id('search-device-import').get_by_text(TITLE,exact=True).click()
    await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
    if not await p.get_by_label('Thu nhỏ trình phát',exact=True).is_visible():await p.get_by_text(TITLE,exact=True).last.click()
    await p.get_by_label('Thu nhỏ trình phát',exact=True).wait_for()
    await p.get_by_text('Đã thêm 1 bài vào thư mục',exact=False).last.wait_for(state='hidden')
    await p.mouse.move(width/2,160)
    await p.wait_for_timeout(650)
    await p.evaluate('window.startCount=starts;window.originalMusic=music')
    return p,errors
async def exercise(browser,root,out,width,variant,baseline,profile=False):
    p,errors=await open_player(browser,root,out,width,variant)
    tag=f'{variant}-{width}'
    test=p.get_by_test_id
    label=lambda name:p.get_by_label(name,exact=True).last
    before=await p.evaluate("""()=>{
      window.pauses=0;music.addEventListener('pause',()=>pauses++);
      return music.currentTime
    }""")
    if variant=='switch':
        assert not await test('liquid-lens').count()
        await label('Giao diện tối giản').click(delay=680)
        await label('Liquid').click()
        await test('liquid-lens').wait_for()
        await p.wait_for_timeout(550)
        await p.screenshot(path=out/(tag+'-studio.png'))
        await p.get_by_text('Áp dụng · ',exact=False).last.click()
        await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
        await label('Đóng').click()
        await label('Tạm dừng').wait_for()
        await p.wait_for_timeout(560)
    await p.screenshot(path=out/(tag+'.png'))
    if profile:
        metrics=await test('liquid-lens').evaluate("""async e=>{
            const scene=document.querySelector('[data-testid="liquid-scene"]');
            const image=e.querySelector('img'), light=e.querySelector('[data-testid="liquid-light"]');
            const imageFrames=new Set(),glintFrames=new Set();
            const original=music, start=music.currentTime;
            for(let i=0;i<11;i++){
              if(image){const b=image.getBoundingClientRect();imageFrames.add(b.width.toFixed(3)+'/'+b.height.toFixed(3));}
              if(light)glintFrames.add(getComputedStyle(light).transform);
              await new Promise(r=>setTimeout(r,80));
            }
            return {lensRasters:e.querySelectorAll('img').length,sceneRasters:scene?.querySelectorAll('img').length??0,
              imageFrames:imageFrames.size,glintFrames:glintFrames.size,sameAudio:original===music&&!music.paused,
              elapsedMusic:Number((music.currentTime-start).toFixed(3))};
        }""")
        print('PROFILE',tag,metrics,flush=True)
        assert metrics['sameAudio'] and metrics['elapsedMusic']>.65,metrics
        if not baseline and variant in ('day','night'):
            assert metrics['lensRasters']==1 and metrics['sceneRasters']==0,metrics
            assert metrics['imageFrames']==1 and metrics['glintFrames']>=2,metrics
    if not baseline:
        lens=test('liquid-lens');light=test('liquid-light')
        panel=test('liquid-panel')
        await lens.wait_for()
        bounds=await lens.bounding_box()
        controls=await panel.bounding_box()
        assert min(bounds['x'],bounds['y'],controls['x'])>=-1, (tag,bounds,controls)
        assert controls['x']+controls['width']<=width+1,controls
        assert bounds['y']+bounds['height']<=controls['y']+1,(bounds,controls)
        assert await label('Tạm dừng').is_visible()
        for name in ['Bài trước','Tạm dừng','Bài tiếp','Tiến độ bài hát']:
            pos=await label(name).bounding_box(timeout=1500)
            assert pos and pos['x']>=-1 and pos['x']+pos['width']<=width+1,(name,pos)
        solid=variant in ('plain','opaque','oled')
        assert bool(await light.count())!=solid,tag
        assert bool(await test('liquid-scene').count())==(not solid and variant not in ('level','solid','missing')),tag
        if variant=='missing':
            await test('liquid-sleeve-unavailable').wait_for()
            assert not await lens.locator('img').count(),tag
        blurred=await panel.evaluate("""e=>[...e.querySelectorAll('*')].some(c=>getComputedStyle(c).backdropFilter.includes('blur('))""")
        assert blurred!=solid,tag
        if not solid:
            motionless=variant in ('still','reduce','stationary','quiet','missing')
            async def angle():
                return await light.evaluate('e=>getComputedStyle(e).transform')
            a=await angle()
            await p.wait_for_timeout(620)
            b=await angle()
            if motionless or variant=='calm':
                assert a==b,(tag,a,b)
            if variant in ('night','day'):
                assert a!=b,(tag,a,b)
            await p.mouse.move(8,185)
            await p.wait_for_timeout(420)
            left=await angle()
            if variant in ('night','day'):await p.screenshot(path=out/(tag+'-left.png'))
            await p.mouse.move(width-8,185)
            await p.wait_for_timeout(420)
            if variant in ('night','day'):await p.screenshot(path=out/(tag+'-right.png'))
            right=await angle()
            assert (left==right)==motionless,(tag,left,right)
        if variant in ('day','bright'):
            height = 844 if width>320 else 568
            await p.set_viewport_size({'width':height,'height':width})
            await p.wait_for_timeout(750)
            await p.screenshot(path=out/(tag+'-landscape.png'))
            landscape=await panel.bounding_box()
            side=await lens.bounding_box()
            assert side['x']+side['width']<=landscape['x']+1,(side,landscape)
            assert landscape['x']+landscape['width']<=height+1,landscape
            deck=await test('hs-personal-deck').bounding_box()
            assert min(side['y'],landscape['y'])>=-1 and deck['y']+deck['height']<=width+1,(side,landscape,deck)
            assert landscape['y']+landscape['height']<=deck['y']+1,(landscape,deck)
            await p.set_viewport_size({'width':width,'height':height})
            await p.wait_for_timeout(600)
        if variant=='night':
            await label('Lời nhạc').click()
            await lens.wait_for(state='hidden')
            await label('Lời nhạc').click()
            await lens.wait_for()
            await p.wait_for_timeout(570)
        assert await p.evaluate('()=>starts===startCount&&music===originalMusic&&!music.paused&&!pauses&&music.currentTime>'+str(before)),tag
        if variant=='night':
            await label('Tạm dừng').click()
            await p.wait_for_function('music.paused')
            await p.wait_for_timeout(380)
            paused=await angle()
            await p.wait_for_timeout(420)
            assert paused==await angle()
            await label('Phát').click()
            await p.wait_for_function('!music.paused')
    assert not errors,(tag,errors)
    print('PASS',tag,flush=True)
    await p.close()
async def main(args):
    root=args.root.resolve();out=args.out;out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        for variant in args.cases:
            for width in args.width:await exercise(browser,root,out,width,variant,args.baseline,args.profile_material)
        await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path);parser.add_argument('out',type=Path);parser.add_argument('--chromium',default='/usr/bin/chromium')
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--profile-material',action='store_true')
    parser.add_argument('--width',type=int,nargs='+',default=[390,320])
    parser.add_argument('--cases',nargs='+',default=['night','day','bright','switch','missing','reduce','opaque','plain','still','oled','calm','level','solid','stationary','quiet'])
    asyncio.run(main(parser.parse_args()))
