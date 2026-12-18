"""Download real fixture audio through the playlist, kill the browser, reopen from disk.
No live source: every request is intercepted. Uses Playwright, Chromium, Pillow and ffmpeg.
python scripts/tests/download_offline_smoke.py WEB_EXPORT --chromium /usr/bin/chromium --shots DIR
"""
import asyncio, argparse, io, mimetypes, re, subprocess, tempfile, time
from pathlib import Path
from urllib.parse import unquote,urlsplit
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

BASE='https://holysic.test'
DL='@holysic/downloads_v1'
NAME='Chiều bên hiên'
ARTIST='Tiếng Mưa'
ids=['ca:khúc','ca/khúc','tờ-nhạc','hoa-giấy']
titles=['Mùa gió','Thềm vắng','Mực tím','Hiên sau']
def cover(color):
    im=Image.new('RGB',(228,228),color)
    draw=ImageDraw.Draw(im)
    for i in range(7):
        draw.ellipse((33+i*9,33+i*9,196-i*9,196-i*9),outline='#fff3d1',width=2)
    draw.polygon([(0,184),(228,124),(228,228),(0,228)],fill='#28203d')
    b=io.BytesIO();im.save(b,'PNG');return b.getvalue()

def fixture():
    plain=subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i',
      'sine=frequency=333:duration=9','-id3v2_version','0','-f','mp3','-'])
    def frame(label,data):return label+len(data).to_bytes(4,'big')+b'\0\0'+data
    body=frame(b'TALB',b'\3'+'Gió tháng Sáu'.encode())+frame(b'TPE1',b'\3Other spelling')
    body+=frame(b'TCON',b'\3Acoustic')+frame(b'TYER',b'\x032024')
    body+=frame(b'APIC',b'\0image/png\0\3\0'+cover('#C34826'))
    size=bytes((len(body)>>n)&127 for n in [21,14,7,0])
    return b'ID3\3\0\0'+size+body+plain,plain

async def run(root,binary,shots,width,faults=False,repair=False):
    shots.mkdir(parents=True,exist_ok=True)
    paths=[];errors=[];online=True;embedded,plain=fixture()
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/fixture':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        paths.append((u.hostname,u.path,r.request.resource_type))
        if u.hostname=='media.invalid' and online:
            headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
            if u.path.endswith('.mp3'):
                return await r.fulfill(body=embedded if u.path.startswith('/0') else plain,content_type='audio/mpeg',headers=headers)
            if u.path.endswith('.png'):
                return await r.fulfill(body=b'<bad>' if u.path=='/2.png' else cover('#006B5D'),content_type='image/png',headers=headers)
        return await r.abort()
    async with async_playwright() as pw:
      with tempfile.TemporaryDirectory() as tmp:
        async def launch():
            ctx=await pw.chromium.launch_persistent_context(tmp,executable_path=binary,viewport={'width':width,'height':844},
                args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'],service_workers='block',timeout=20000)
            await ctx.route('**/*',route)
            if online and faults:
                # Fail both attempts at publishing one cover and one new audio row.
                # Another image stays in flight when the browser is terminated.
                await ctx.add_init_script("""(()=>{
                  window.blocks={a:0,b:0,c:0};
                  const set=Storage.prototype.setItem, raw=window.fetch;
                  Storage.prototype.setItem=function(k,v){
                    if(k==='@holysic/downloads_v1'){
                      const rows=JSON.parse(v);
                      const blocked=rows['tờ-nhạc']?'a':rows['ca:khúc']?.artworkCopy?'b':null;
                      if(blocked){++window.blocks[blocked];throw new DOMException('fixture','QuotaExceededError')}
                    }
                    return set.apply(this,arguments);
                  };
                  window.fetch=function(resource,...opts){
                    if(resource==='https://media.invalid/1.png'){
                      ++window.blocks.c;return new Promise(()=>{});
                    }
                    return raw.call(this,resource,...opts);
                  };
                })();""")
            if not online:await ctx.add_init_script("window.fixtureOnline=false;Object.defineProperty(navigator,'onLine',{get:()=>window.fixtureOnline});")
            if online and repair and not paths:
                await ctx.add_init_script('''(()=>{
                  const fetch0=window.fetch;window.coverInterrupted=false;
                  window.fetch=function(r,...opts){
                    if(r==='https://media.invalid/1.png'){window.coverInterrupted=true;return new Promise(()=>{});}
                    return fetch0.call(this,r,...opts);
                  }
                })();''')
            await ctx.add_init_script("""window.played=[];const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){
                const media=this;media.addEventListener('playing',()=>window.played.push(media.currentSrc),{once:true});
                return play.apply(media,arguments)};""")
            p=ctx.pages[0];p.on('pageerror',lambda e:errors.append(str(e)));p.set_default_timeout(15000);p.set_default_navigation_timeout(35000)
            return ctx,p
        ctx,p=await launch()
        try:
            await p.goto(BASE+'/fixture')
            now=int(time.time()*1000)
            rows=[dict(id=ids[i],title=titles[i],source='audius',artist=ARTIST,durationSec=9,
                artworkUrl=f'https://media.invalid/{i}.png' if i!=3 else '',
                streamUrl=f'https://media.invalid/{i}.mp3') for i in range(len(ids))]
            playlist=dict(id='lyrical',name=NAME,tracks=rows,trackIds=ids,createdAt=now,updatedAt=now)
            await p.evaluate("""pl=>{localStorage.setItem('@holysic/playlists_v1',JSON.stringify([pl]));
                localStorage.setItem('@holysic/preferences_v1',JSON.stringify({language:'vi',downloadLyrics:false,downloadMv:false,resumeQueue:true}));}""",playlist)
            await p.goto(BASE);await p.get_by_text('Bỏ qua',exact=True).click()
            await p.get_by_role('tab',name='Thư viện',exact=True).click()
            await p.get_by_label(re.compile('^'+NAME+',')).first.click()
            await p.get_by_role('button',name=re.compile('^Tải 4')).filter(visible=True).last.click()
            await p.get_by_text('Tải để nghe offline',exact=True).wait_for()
            await p.get_by_role('button',name=re.compile('Tải 4 bài')).filter(visible=True).last.click()
            if repair:
                # The 2nd song is durable, its cover request never settled.
                await p.wait_for_function("""([k,ids])=>{const m=JSON.parse(localStorage.getItem(k)||'{}');return window.coverInterrupted&&
                     m[ids[1]]?.audioCopy&&!m[ids[1]]?.artworkCopy&&m[ids[0]]?.artworkCopy}""",arg=[DL,ids])
                first=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',DL)
            elif faults:
                await p.wait_for_function("""([k,ids])=>{const m=JSON.parse(localStorage.getItem(k)||'{}');
                    return blocks.a>=2&&blocks.b>=2&&blocks.c===1&&[0,1,3].every(n=>m[ids[n]]?.audioCopy)
                      &&!m[ids[2]]&&!Object.values(m).some(x=>x.artworkCopy)}""",arg=[DL,ids])
                await p.wait_for_function("""async ()=>{const sizes=await Promise.all(['audio','art'].map(async k=>
                    (await(await caches.open('holysic-offline-'+k+'-v1')).keys()).length));
                    return sizes.join(',')==='3,0'}""")
                print('PASS: metadata quota → failed audio and cover writes reclaimed; another cover interrupted after its audio was committed.')
            else:
                await p.wait_for_function("""([k,ids])=>{const m=JSON.parse(localStorage.getItem(k)||'{}');return ids.every(id=>m[id]?.audioCopy)&&ids.slice(0,2).every(id=>m[id]?.artworkCopy)}""",arg=[DL,ids])
                await p.wait_for_timeout(700)
                disk=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',DL)
                assert disk[ids[0]]['track']['album']=='Gió tháng Sáu' and disk[ids[0]]['track']['artist']==ARTIST,disk
                assert disk[ids[0]]['track']['genre']=='Acoustic'
                assert len({m['audioCopy'] for m in disk.values()})==4
                assert disk[ids[0]]['artworkCopy']!=disk[ids[1]]['artworkCopy']
                assert not disk[ids[2]].get('artworkCopy') and not disk[ids[3]].get('artworkCopy')
                assert not any(path=='/0.png' and typ=='fetch' for _,path,typ in paths),paths
                print('PASS: playlist → download 4; embedded image/album/genre, exact cover URL, malformed and absent covers; collision-safe identities.')
            await ctx.close()
            online=False;paths.clear()
            ctx,p=await launch()
            if repair:
                # Legacy/recovery-disabled case: preserve the original R69 automatic
                # cover repair check, without a restored explicit queue owning it.
                # R70 restart70 --cover runs the inverse with the real journal.
                await p.goto(BASE+'/fixture')
                await p.evaluate("localStorage.removeItem('@holysic/offline_intents_v1')")
            await p.goto(BASE);await p.get_by_role('tab',name='Thư viện',exact=True).click()
            await p.get_by_label(re.compile('^'+NAME+',')).first.click()
            await p.get_by_test_id('collection-scroll').get_by_text(titles[0],exact=True).first.wait_for()
            await p.wait_for_timeout(700)
            if repair:
                element=p.get_by_test_id('collection-scroll').get_by_text(titles[1],exact=True).first
                await element.click()
                await p.wait_for_function("window.played.some(x=>x.startsWith('blob:'))")
                await p.wait_for_timeout(1200)
                before=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',DL)
                assert not before[ids[1]].get('artworkCopy')
                assert not any(host=='media.invalid' for host,_,_ in paths),paths
                await p.screenshot(path=shots/'offline-pending.png')
                online=True
                await p.evaluate("()=>{window.fixtureOnline=true;window.dispatchEvent(new Event('online'))}")
                await p.wait_for_function("""([k,id])=>JSON.parse(localStorage.getItem(k)||'{}')[id]?.artworkCopy""",arg=[DL,ids[1]])
                after=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',DL)
                assert after[ids[1]]['audioCopy']==first[ids[1]]['audioCopy']
                assert not any(host=='media.invalid' and path.endswith('.mp3') for host,path,_ in paths),paths
                await p.wait_for_function("()=>[...document.images].some(i=>i.src.startsWith('blob:')&&i.naturalWidth===228)")
                await p.screenshot(path=shots/'same-download-repaired.png')
                await ctx.close()
                online=False;paths.clear()
                ctx,p=await launch()
                await p.goto(BASE);await p.get_by_role('tab',name='Thư viện',exact=True).click()
                await p.get_by_label(re.compile('^'+NAME+',')).first.click()
                await p.wait_for_function("()=>[...document.images].filter(i=>i.src.startsWith('blob:')&&i.naturalWidth===228).length>=2")
                await p.screenshot(path=shots/'restored-offline.png')
                assert not any(host=='media.invalid' for host,_,_ in paths),paths
                print('PASS: interrupted exact download cover returns when online, no audio fetch; cold offline reopen decodes both verified covers.')
                return
            if faults:
                assert await p.evaluate("""k=>Object.keys(JSON.parse(localStorage.getItem(k))).length""",DL)==3
                await p.wait_for_function("""([k,id])=>!!JSON.parse(localStorage.getItem(k)||'{}')[id]?.artworkCopy""",arg=[DL,ids[0]])
                print('PASS: pending embedded cover recovered from local audio alone.')
            else:
                await p.wait_for_function("""()=>[...document.images].filter(i=>i.src.startsWith('blob:')&&i.naturalWidth===228).length>=2""")
                await p.screenshot(path=shots/('offline-playlist-'+str(width)+'.png'))
            await p.get_by_test_id('collection-scroll').get_by_text(titles[1 if faults else 0],exact=True).first.click()
            await p.wait_for_function("window.played.some(x=>x.startsWith('blob:'))")
            await p.wait_for_timeout(400)
            assert not any(host=='media.invalid' for host,_,_ in paths),paths
            assert not errors,errors
            print('PASS: browser cold relaunch, offline playlist, real local audio, no artwork/audio CDN request. '+('Interrupted cover did not lose the song.' if faults else 'Two persistent covers decoded.'))
        except BaseException:
            print('Failure',errors,paths[-20:])
            print((await p.locator('body').inner_text())[-700:])
            print(await p.evaluate('k=>localStorage.getItem(k)',DL))
            await p.screenshot(path=shots/'failure.png')
            raise
        finally:await ctx.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('root',type=Path);parser.add_argument('--chromium')
    parser.add_argument('--shots',required=True,type=Path);parser.add_argument('--width',type=int,default=390)
    parser.add_argument('--faults',action='store_true')
    parser.add_argument('--repair',action='store_true')
    a=parser.parse_args();asyncio.run(run(a.root.resolve(),a.chromium,a.shots,a.width,a.faults,a.repair))
