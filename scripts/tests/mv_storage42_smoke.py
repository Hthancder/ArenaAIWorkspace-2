"""Save a real video with independent quality cap; cold read offline media and persisted metadata."""
import json, mimetypes, re, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST,wav
HOST=HOST.rstrip('/')
vid='ys42-sample'
root=Path(sys.argv[1]).resolve()
out=Path(sys.argv[3]).resolve()
out.mkdir(exist_ok=True,parents=True)
small=subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=854x480:rate=25:duration=6','-c:v','libx264','-threads','2',
 '-crf','20','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
large=subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i','testsrc2=1920x1080:rate=25:duration=6','-c:v','libx264','-threads','2',
 '-crf','20','-movflags','frag_keyframe+empty_moov','-f','mp4','-'])
assert 50_000<len(small)<len(large)
online=True
requests=[]
cors={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
route_host=urlsplit(HOST).hostname

def routing(r):
 u=urlsplit(r.request.url)
 if u.hostname==route_host:
  if u.path=='/setup':return r.fulfill(body='<html></html>',content_type='text/html')
  f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
  if f.is_relative_to(root) and f.is_file():return r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
 if online and '/streams/'+vid in u.path and 'piped' in (u.hostname or ''):
  return r.fulfill(content_type='application/json',headers=cors,body=json.dumps({'videoStreams':[
     {'url':'https://mv42.invalid/1080.mp4','quality':'1080p','mimeType':'video/mp4'},
     {'url':'https://mv42.invalid/480.mp4','quality':'480p','mimeType':'video/mp4'}]}))
 if u.hostname=='mv42.invalid':
  requests.append(u.path)
  if online:return r.fulfill(headers=cors,content_type='video/mp4',body=small if '480' in u.path else large)
 r.abort()

def launch(ctx,path):
  browser=ctx.chromium.launch_persistent_context(path,executable_path=sys.argv[2],
     args=['--disable-gpu','--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'],viewport={'width':390,'height':844},
     has_touch=True,service_workers='block',timeout=20000)
  browser.route('**/*',routing)
  p=browser.pages[0];p.set_default_timeout(14000)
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
 p.wait_for_function('()=>[...document.getElementsByTagName("video")].some(v=>v.videoHeight===1080&&!v.paused)')
 # The existing player option (press the camera button) is the save path.
 label('Hiện ảnh bìa').click(delay=600)
 p.get_by_text('Lưu để xem offline',exact=True).wait_for()
 p.get_by_text('Lưu tối đa 480p để xem khi mất mạng',exact=False).wait_for()
 p.get_by_role('button',name='Lưu',exact=True).last.tap()
 p.wait_for_function('id=>JSON.parse(localStorage.getItem("@holysic/mv_saved_v1")||"{}")[id]?.height===480',arg=vid)
 row=p.evaluate('id=>JSON.parse(localStorage.getItem("@holysic/mv_saved_v1"))[id]',vid)
 assert row['bytes']==len(small),(row,len(small))
 assert '/1080.mp4' in requests and '/480.mp4' in requests,requests
 p.screenshot(path=out/'saved-480p.png')
 browser.close()
 online=False;requests.clear()
 browser,p=launch(ctx,tmp)
 browser.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false})")
 p.goto(HOST);target=p.get_by_test_id
 target('mini-player').tap()
 p.get_by_label('Phát',exact=True).last.tap()
 p.get_by_label('Phát MV',exact=True).last.tap()
 p.wait_for_function('()=>[...document.getElementsByTagName("video")].some(v=>v.src.startsWith("blob:")&&v.videoHeight===480&&!v.paused)')
 p.screenshot(path=out/'offline-video-480p.png')
 assert not requests and not errors,(requests,errors)
 print('PASS independent 1080p stream → exact 480p save → verified bytes and real 480p local playback after offline cold restart.',len(large),len(small),flush=True)
 browser.close()

errors=[]
with tempfile.TemporaryDirectory() as folder, sync_playwright() as pw:
 scenario(pw,folder)
