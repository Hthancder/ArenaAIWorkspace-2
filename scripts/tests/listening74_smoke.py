# Run with an Expo web export and Chromium. All station audio is generated in memory.
import math,struct,wave,io,sys,os,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.sync_api import sync_playwright
root=Path(sys.argv[1]).resolve()
buf=io.BytesIO()
with wave.open(buf,'wb') as f:
 f.setparams((1,2,22050,0,'NONE',''))
 f.writeframes(b''.join(struct.pack('<h',int(13000*math.sin(.1*i)+4000*math.cos(.001*i*(i%16)))) for i in range(22050))*22)
def route(r):
 u=urlsplit(r.request.url)
 if u.hostname=='localhost':
  f=root/(unquote(u.path.lstrip('/')) or 'index.html')
  if f.resolve().is_relative_to(root) and f.is_file():return r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
 if u.hostname=='station.invalid':
  print('station',u.path,r.request.headers.get('origin'))
  if 'two' in u.path and r.request.headers.get('origin'):return r.abort()
  return r.fulfill(body=buf.getvalue(),content_type='audio/wav',headers={} if 'two' in u.path else {'Access-Control-Allow-Origin':'*'})
 r.abort()
def test(b,act):
 p=b.new_page(viewport={'width':390,'height':844})
 p.route('**/*',route);p.set_default_timeout(12500)
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script("""(()=>{
 const seed=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
 const songs=['Xa xôi','Hồ mây','Dọc bờ sông','Cơn mưa','Lặng','Tháng Tư'].map((title,i)=>({id:'itunes-'+i,title,artist:i%2?'An':'Vũ',source:'itunes',artworkUrl:'',durationSec:240}));
 seed('preferences',{onboarded:true,language:'vi',resumeQueue:true,launchAnimation:'off',minimalHintSeen:true,themeMode:'dark',playerStyle:'FLAGSHIP',songCue:'glass',songCueVibrate:true,homeLayout:{order:['quick','library','picks']}});
 seed('liked_tracks',songs);
 seed('history',[{track:songs[3],listenedSec:99,id:'e-1',playedAt:Date.now()-80000}]);
 const queue=['one','two','three'].map((s,i)=>({id:'radio-'+s,title:['Đêm Hà Nội','Tháng Tư FM','Radio 3'][i],artist:'HolySic FM',genre:'Indie Pop',artworkUrl:'',source:'radio',isLive:true,durationSec:0,streamUrl:'https://station.invalid/'+s+'.wav'}));
 seed('preferences',{...JSON.parse(localStorage.getItem('@holysic/preferences_v1')),favoriteStations:queue});
 seed('playback_session',{queue,index:0,positionSec:0,repeat:'OFF',shuffle:false});
 window.cmd={};window.played=[];window.buzz=[];
 Object.defineProperty(navigator,'vibrate',{value:x=>{buzz.push(x);return true}});
 navigator.mediaSession.setActionHandler=(k,h)=>window.cmd[k]=h;
 const orig=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('data:audio'))played.push(this.volume);else if(this.src.includes('station.invalid'))window.station=this;return orig.apply(this,arguments)};
 })()""")
 def shot(n):
  if os.getenv('SHOT_DIR'):p.screenshot(path=str(Path(os.environ['SHOT_DIR'])/(n+'.png')))
 try:
  p.goto('http://localhost:8765');p.get_by_test_id('mini-player').wait_for();p.wait_for_timeout(4200)
  if act=='home':
   p.get_by_text('Theo gu nghe gần đây',exact=True).wait_for()
   assert p.get_by_label('Tuỳ chọn Cơn mưa',exact=True).count()
   shot('home74')
   p.get_by_text('Đổi gợi ý',exact=True).first.click();p.wait_for_timeout(350)
   p.get_by_role('tab',name='HolySic',exact=True).first.click()
   p.get_by_text('Điều khiển & tiện ích',exact=True).first.click()
   p.get_by_label('Âm báo đổi bài',exact=True).click()
   p.get_by_text('Hai nốt',exact=True).first.click()
   p.get_by_text('40%',exact=True).first.click()
   p.get_by_text('Thử ngay',exact=True).first.click()
   p.wait_for_timeout(600)
   assert p.evaluate('[played,buzz]')==[[.4],[55]]
   p.get_by_text('Rung khi đổi bài',exact=True).first.scroll_into_view_if_needed()
   p.get_by_label('Âm báo đổi bài',exact=True).evaluate('e=>e.parentElement.scrollIntoView({block:"start"})')
   p.wait_for_timeout(300);shot('cue74')
   def choose(name,data):
    with p.expect_file_chooser() as f:p.get_by_text('Chọn tệp âm thanh',exact=True).first.click()
    f.value.set_files(dict(name=name,mimeType='audio/wav',buffer=data))
   choose('long.wav',buf.getvalue())
   p.get_by_text('Chọn tệp âm thanh phát được',exact=False).first.wait_for()
   short=io.BytesIO()
   with wave.open(short,'wb') as w:
    w.setparams((1,2,22050,0,'NONE',''));w.writeframes(buf.getvalue()[44:11068])
   choose('small.wav',short.getvalue())
   p.get_by_text('small.wav',exact=True).first.wait_for()
   p.get_by_text('Thử ngay',exact=True).first.click()
   p.wait_for_function('played.length===2')
   p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).songCue==='custom'")
   p.get_by_text('Gỡ âm riêng',exact=True).click()
   p.wait_for_function("localStorage.getItem('@holysic/custom-cue-v1')===null")
   print('PASS Quick picks, sound preview, haptic request, invalid/valid import and removal')
  else:
   mini=p.get_by_test_id('mini-player');mini.get_by_label('Phát',exact=True).click()
   p.wait_for_function('window.station && station.currentTime>.4')
   mini.click()
   p.get_by_test_id('radio-spectrum').wait_for()
   p.wait_for_timeout(900);shot('radio74')
   p.get_by_test_id('hs-personal-deck-sleep').click()
   timer=p.get_by_test_id('listening-sheet')
   timer.get_by_text('5 phút',exact=True).wait_for()
   assert not timer.get_by_text('Hết bài này',exact=True).count()
   p.keyboard.press('Escape')
   timer.wait_for(state='detached')
   assert p.evaluate('played.length===0&&buzz.length===0&&cmd.seekto===null')
   p.evaluate('cmd.pause()');p.wait_for_function('station.paused')
   p.evaluate('cmd.play()');p.wait_for_function('!station.paused')
   p.evaluate('cmd.nexttrack()');p.wait_for_function("station.src.includes('two.wav')&&station.currentTime>1.2")
   assert p.evaluate('played.length===1&&buzz.length===1&&station.crossOrigin===null')
   p.get_by_test_id('radio-still').wait_for()
   p.evaluate('cmd.previoustrack()');p.wait_for_function("station.src.includes('one.wav')&&station.currentTime>1.2")
   assert p.evaluate('played.length===2&&buzz.length===2')
   p.get_by_test_id('radio-spectrum').wait_for()
   p.get_by_label('Thu nhỏ trình phát',exact=True).last.click()
   p.get_by_label('Radio',exact=True).first.click()
   p.get_by_test_id('radio-browser-meter').get_by_test_id('radio-spectrum').wait_for()
   p.wait_for_timeout(450);shot('stations74')
   field=p.get_by_label('Tìm đài',exact=True).last
   field.fill('thang tu')
   p.get_by_label('Bỏ lưu đài Tháng Tư FM',exact=True).wait_for()
   assert not p.get_by_label('Bỏ lưu đài Radio 3',exact=True).count()
   p.get_by_label('Tạm dừng đài',exact=True).click()
   p.wait_for_function('station.paused')
   p.get_by_label('Phát đài',exact=True).click()
   p.wait_for_function('!station.paused')
   print('PASS saved stations, accent-free search, radio browser meter and pause/resume')
   print('PASS live spectrum, direct stream fallback, headset events, one cue per station change')
  assert not errors,errors
 except Exception:
  shot(act+'err74');raise
 finally:p.close()
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM','/tmp/chromium'),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
 for a in sys.argv[2:] or ['home','radio']:test(b,a)
 b.close()
