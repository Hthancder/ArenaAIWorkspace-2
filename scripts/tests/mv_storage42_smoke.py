"""Save a real video with independent quality cap; cold read offline media and persisted metadata."""
import os, json, mimetypes, re, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST,wav
HOST=HOST.rstrip('/')
vid='ys42-sample'
root=Path(sys.argv[1]).resolve()
out=Path(sys.argv[3]).resolve()
out.mkdir(exist_ok=True,parents=True)
def video(size):
 # A six-second fragmented pipe can end before an already playing song
 # reaches its first decoded frame on a slow runner. Use a seekable MP4,
 # long enough for the cold start as well as the online player.
 with tempfile.TemporaryDirectory() as folder:
  path=Path(folder)/'fixture.mp4'
  subprocess.run(['ffmpeg','-loglevel','error','-filter_threads','1','-f','lavfi','-i',
    f'testsrc=size={size}:rate=6:duration=65','-pix_fmt','yuv420p','-c:v','libx264',
    '-preset','ultrafast','-threads','1','-crf','23','-g','12','-movflags','+faststart',str(path)],check=True)
  return path.read_bytes()
small=video('854x480')
large=video('1920x1080')
assert 50_000<len(small)<len(large)
print('Save/stream byte lengths:',len(small),len(large),flush=True)
def wait_for_frame(page,height):
 try:
  page.wait_for_function("height => [...document.getElementsByTagName('video')].some(v=>v.videoHeight===height&&!v.paused&&v.currentTime>0&&v.readyState>=2&&(height!==480||v.src.startsWith('blob:')))",arg=height,timeout=52000)
 except Exception:
  print('waiting for',height,'requests',requests[-6:],'sources',remote[-6:],'errors',errors,flush=True)
  print(page.evaluate('''()=>[...document.querySelectorAll("video,audio")].map(v=>[v.tagName,v.currentSrc.slice(0,70),v.currentTime,v.paused,v.videoWidth,v.videoHeight,v.readyState,v.networkState,v.error?.message])'''),flush=True)
  print(page.locator('body').inner_text()[-480:],flush=True)
  page.screenshot(path=out/('failed-video-%s.png'%height))
  raise
online=True
challenge=os.getenv("PICK_LIFECYCLE")=="1"
requests=[]
remote=[]
cors={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
route_host=urlsplit(HOST).hostname

def routing(r):
 u=urlsplit(r.request.url)
 if u.hostname==route_host:
  if u.path=='/setup':return r.fulfill(body='<html></html>',content_type='text/html')
  f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
  if f.is_relative_to(root) and f.is_file():return r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
 if '/streams/' in u.path or u.hostname=='mv42.invalid':remote.append(u.path)
 if online and '/streams/'+vid in u.path and 'piped' in (u.hostname or ''):
  return r.fulfill(content_type='application/json',headers=cors,body=json.dumps({'videoStreams':[
     {'url':'https://mv42.invalid/1080.mp4','quality':'1080p','mimeType':'video/mp4'},
     {'url':'https://mv42.invalid/480.mp4','quality':'480p','mimeType':'video/mp4'}]}))
 if u.hostname=='mv42.invalid':
  requests.append(u.path)
  if online:
   data=small if '480' in u.path else large
   subset=r.request.headers.get('range','')
   if subset.startswith('bytes='):
    start,_,end=subset[6:].partition('-')
    a=int(start or 0);b=min(len(data)-1,int(end or len(data)-1))
    return r.fulfill(status=206,headers={**cors,'Accept-Ranges':'bytes',
      'Content-Range':f'bytes {a}-{b}/{len(data)}'},content_type='video/mp4',body=data[a:b+1])
   return r.fulfill(headers={**cors,'Accept-Ranges':'bytes'},content_type='video/mp4',body=data)
 r.abort()

def launch(ctx,path):
  browser=ctx.chromium.launch_persistent_context(path,executable_path=sys.argv[2],
     args=['--disable-gpu','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'],viewport={'width':390,'height':844},
     has_touch=True,service_workers='block',timeout=20000)
  browser.route('**/*',routing)
  p=browser.pages[0];p.set_default_timeout(35000 if challenge else 14000)
  p.set_default_navigation_timeout(75000)
  p.on('pageerror',lambda e:errors.append(str(e)))
  return browser,p

def scenario(ctx,tmp):
 global online
 browser,p=launch(ctx,tmp)
 target=p.get_by_test_id
 label=lambda name:p.get_by_label(name,exact=True).last
 p.goto(HOST+'/setup')
 import base64
 p.evaluate("""async ([audio,id])=>{
  const write=(k,value)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(value));
  const track={id:'itunes-mvp',source:'itunes',title:'Tháng tư · MV',artist:'Mưa Nhẹ',durationSec:20,artworkUrl:''};
  write('preferences',{onboarded:true,language:'vi',launchAnimation:'off',resumeQueue:true,
    minimalHintSeen:true,musicVideo:true,videoAudio:false,videoAutoPlay:false,videoQuality:1080});
  write('playback_session',{queue:[track],index:0,positionSec:0,repeat:'OFF',shuffle:false});
  const bytes=Uint8Array.from(atob(audio),c=>c.charCodeAt(0));
  write('downloads',{[track.id]:{track,localUri:'blob:old',sizeBytes:bytes.length,downloadedAt:Date.now()}});
  await (await caches.open('holysic-offline-audio-v1')).put('/__holysic_offline__/'+track.id,new Response(bytes,{headers:{'content-type':'audio/wav'}}));
  write('mv_picks',{[track.id]:{id,at:Date.now()}});
 }""",[base64.b64encode(wav()).decode(),vid])
 p.goto(HOST)
 p.get_by_role('tab',name='HolySic',exact=True).tap()
 field=p.get_by_placeholder('Tìm cài đặt')
 field.fill('Video âm nhạc')
 p.get_by_text('Video âm nhạc',exact=True).first.tap()
 target('mv-save-toggle').scroll_into_view_if_needed()
 target('mv-save-toggle').tap()
 target('mv-save-quality-480').tap()
 p.wait_for_function("""()=>{const p=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));return p.videoQuality===1080&&p.mvSaveQuality===480}""")
 assert target('mv-optimize-mode-idle').count()==0
 p.screenshot(path=out/'480p-save-1080p-stream.png')
 p.get_by_role('tab',name='Trang chủ',exact=True).tap()
 target('mini-player').tap()
 label('Phát').tap()
 label('Phát MV').tap()
 wait_for_frame(p,1080)
 # The existing player option (press the camera button) is the save path.
 camera=label('Hiện ảnh bìa')
 camera.hover()
 p.mouse.down()
 try:
  p.get_by_text('Lưu để xem offline',exact=True).wait_for(timeout=12000)
 except Exception:
  print('Camera hold',p.locator('body').inner_text()[-640:],flush=True)
  p.screenshot(path=out/'camera-held.png')
  raise
 finally:p.mouse.up()
 p.get_by_text('Lưu tối đa 480p để xem khi mất mạng',exact=False).wait_for()
 p.get_by_role('button',name='Lưu',exact=True).last.tap()
 p.wait_for_function('id=>JSON.parse(localStorage.getItem("@holysic/mv_saved_v1")||"{}")[id]?.height===480',arg=vid)
 row=p.evaluate('id=>JSON.parse(localStorage.getItem("@holysic/mv_saved_v1"))[id]',vid)
 assert row['bytes']==len(small),(row,len(small))
 assert '/1080.mp4' in requests and '/480.mp4' in requests,requests
 p.screenshot(path=out/'saved-480p.png')
 if challenge:
  # A different explicit selection must never steal the old video merely
  # because it has the same audio track and artist.
  p.evaluate("""()=>{
    const k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k,JSON.stringify({...v,musicVideo:false}));
    localStorage.setItem('@holysic/mv_picks_v1',JSON.stringify({'itunes-mvp':{id:'hs59newmv01',at:Date.now()}}));
  }""")
  remote.clear()
  p.goto(HOST)
  target('mini-player').tap()
  label('Thu nhỏ trình phát').wait_for()
  assert label('Phát MV').count()==0 and target('mv-discovery').count()==0
  assert not remote,remote
  p.evaluate("""()=>{
    const k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k,JSON.stringify({...v,musicVideo:true}));
  }""")
  print('PASS MV Off stays off with a known pick and a downloaded video.',flush=True)
 browser.close()
 online=False;requests.clear();remote.clear()
 browser,p=launch(ctx,tmp)
 browser.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false})")
 p.goto(HOST);target=p.get_by_test_id
 target('mini-player').tap()
 p.get_by_label('Phát',exact=True).last.tap()
 p.get_by_label('Phát MV',exact=True).last.tap()
 if challenge:
  target('mv-discovery').get_by_text('Đang ngoại tuyến',exact=True).wait_for()
  assert not p.evaluate("()=>[...document.querySelectorAll('video')].some(v=>v.currentSrc&&!v.paused)")
  assert not remote,remote
  p.screenshot(path=out/'offline-other-pick.png')
  p.evaluate("""id=>{
    const key='@holysic/mv_saved_v1';
    if(!JSON.parse(localStorage.getItem(key))[id])throw Error('old video removed');
    localStorage.setItem('@holysic/mv_picks_v1',JSON.stringify({'itunes-mvp':{id,at:Date.now()}}));
  }""",vid)
  print('PASS No wrong video offline: another saved pick on the same song cannot substitute; original copy preserved.',flush=True)
  browser.close()
  browser,p=launch(ctx,tmp)
  browser.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false})")
  p.goto(HOST);target=p.get_by_test_id
  target('mini-player').tap()
  p.get_by_label('Phát',exact=True).last.tap()
  p.get_by_label('Phát MV',exact=True).last.tap()
 wait_for_frame(p,480)
 p.screenshot(path=out/'offline-video-480p.png')
 assert not requests and not remote and not errors,(requests,remote,errors)
 print('PASS independent 1080p stream → exact 480p save → verified bytes and real 480p local playback after offline cold restart.',len(large),len(small),flush=True)
 browser.close()

errors=[]
with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
 scenario(pw,folder)
