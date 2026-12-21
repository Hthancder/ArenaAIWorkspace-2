"""App entry points for R89: cue settings, live radio, and exact playback.
Run on the R88/R89 Expo web export, never a live provider.
"""
import argparse, io, math, mimetypes, struct, wave
from pathlib import Path
from urllib.parse import parse_qs,unquote,urlsplit
from playwright.sync_api import sync_playwright,expect

def wav(seconds, hz):
    out=io.BytesIO()
    with wave.open(out,'wb') as f:
        f.setparams((1,2,22050,0,'NONE',''))
        f.writeframes(b''.join(struct.pack('<h',round(14000*math.sin(2*math.pi*hz*i/22050))) for i in range(round(seconds*22050))))
    return out.getvalue()

radio=[wav(23,155),wav(20,191),wav(22,211)]
song=[wav(4,293),wav(16,367),wav(12,421)]
clip=wav(2.6,557)
preamble="""(opts) => {
 const seed=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
 const stations=['Đêm Hà Nội','Tháng Tư FM','Radio Ươm'].map((title,i)=>({
  id:'radio-local-'+i, title, artist:'HolySic FM', genre:'Indie', artworkUrl:'', source:'radio',
  isLive:true, durationSec:0, streamUrl:'https://media.fixture/radio'+i+'.wav'
 }));
 const songs=['Một giọng hát','Cùng tên • Live','Đường xanh'].map((title,i)=>({
  id:'itunes-'+(100+i), title, artist:'Vũ', source:'itunes',
  exactAppleRecording:true, durationSec:i?16:15, artworkUrl:''
 }));
 seed('preferences',{onboarded:true,language:'vi',resumeQueue:true,launchAnimation:'off',minimalHintSeen:true,
  themeMode:opts.light?'light':'dark',playerStyle:'FLAGSHIP',songCue:opts.kind==='cue'?'pair':'glass',
  songCueLevel:40,songCueVibrate:opts.kind==='cue',favoriteStations:stations,trackBanner:true,
  trackBannerNext:true,trackBannerLocked:true,trackBannerKeep:true,allowPreviewFallback:true,
  autoPlaySimilar:false,crossfadeSec:0,ambientMode:'off',motionFx:'off',homeLayout:{order:['quick','library','picks']}
 });
 seed('playback_session',{queue:opts.kind==='repeat'?songs:stations,index:0,positionSec:0,
   repeat:opts.kind==='radio'?'ONE':opts.kind==='repeat'?'ONE':'OFF',shuffle:opts.kind==='repeat'});
 window.commands={};window.notes=[];window.cues=[];window.buzz=[];window.music=[];
 window.hidePage=hidden=>{
   Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>hidden?'hidden':'visible'});
   document.dispatchEvent(new Event('visibilitychange'));
 };
 class NotificationMock {
   static permission='granted';
   constructor(title,opt){notes.push({title,body:opt.body})}
   close(){}
 }
 window.Notification=NotificationMock;
 navigator.mediaSession.setActionHandler=(k,h)=>commands[k]=h;
 Object.defineProperty(navigator,'vibrate',{value:n=>{buzz.push(n);return true}});
 const orig=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this.src.startsWith('data:audio'))cues.push(this);
   else if(this.src.includes('media.fixture')||this.src.includes('audio.mzstatic.com')){if(!music.includes(this))music.push(this);window.media=this;}
   if(window.holdNext && this.src.includes('radio1')){
     const el=this;
     return new Promise((resolve,reject)=>{
       window.release=()=>{window.holdNext=false;orig.call(el).then(resolve,reject)};
     });
   }
   return orig.apply(this,arguments)
 };
}"""
def fixture(b,a,kind):
 p=b.new_page(viewport={'width':320 if kind=='cue' else 390,'height':740 if kind=='cue' else 844},reduced_motion='reduce',service_workers='block')
 p.set_default_timeout(10000)
 stats={'radio':[], 'mode':'failure','music':[]}
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 p.add_init_script(f'({preamble})({{kind:{kind!r}, light:{str(kind=="cue").lower()}}})')
 def route(r):
    u=urlsplit(r.request.url)
    if u.hostname=='holysic.test':
      file=(a.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
      if file.is_relative_to(a.root) and file.is_file():
         return r.fulfill(path=file,content_type=mimetypes.guess_type(file)[0] or 'application/octet-stream')
    if u.hostname=='itunes.apple.com' and u.path=='/lookup':
      ids=parse_qs(u.query).get('id',[''])[0]
      if ids in ['100','101','102']:
        n=int(ids)-100
        return r.fulfill(json={'results':[{'trackId':int(ids),'wrapperType':'track','kind':'song',
           'trackName':['Một giọng hát','Cùng tên • Live','Đường xanh'][n],'artistName':'Vũ',
           'trackTimeMillis':(16 if n else 15)*1000,'previewUrl':f'https://audio.mzstatic.com/music{n}.mp3'}]},
           headers={'Access-Control-Allow-Origin':'*'})
    if u.hostname in ['media.fixture','audio.mzstatic.com']:

      try:
        base=Path(u.path).stem;i=int(base[-1])
        if base.startswith('music'):stats['music'].append(i)
        return r.fulfill(body=(radio if base.startswith('radio') else song)[i], content_type='audio/wav',
          headers={'Access-Control-Allow-Origin':'*'})
      except Exception:
        return r.abort()
    if u.hostname and u.hostname.endswith('.api.radio-browser.info') and '/json/stations/' in u.path:
      if parse_qs(u.query).get('limit')!=['60']:
         return r.fulfill(json=[],headers={'Access-Control-Allow-Origin':'*'})
      stats['radio'].append(u.query)
      x={'headers':{'Access-Control-Allow-Origin':'*'}}
      if stats['mode']=='failure':return r.fulfill(status=503,body='unavailable',**x)
      if stats['mode']=='empty':return r.fulfill(json=[],**x)
      return r.fulfill(json=[{'stationuuid':'fixture-id-3','name':'VOV Thử lại','url_resolved':'https://media.fixture/radio2.wav',
          'tags':'indie','countrycode':'VN','codec':'MP3','bitrate':128,'favicon':''}],**x)
    r.abort()
 p.route('**/*',route)
 p.goto('https://holysic.test')
 p.get_by_test_id('mini-player').wait_for()
 return p,stats,errors

def screenshot(p,a,name):
 if a.out:
  p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=6000)
  a.out.mkdir(exist_ok=True,parents=True)
  p.screenshot(path=str(a.out/(name+'.png')))

def cue(b,a):
 p,stats,errors=fixture(b,a,'cue')
 try:
  p.get_by_role('tab',name='HolySic',exact=True).click()
  p.get_by_placeholder('Tìm cài đặt').fill('rung khi đổi bài' if not a.baseline else 'âm báo')
  p.get_by_test_id('setting-row-controls').click()
  card=p.get_by_role('button',name='Âm báo đổi bài',exact=True)
  if a.baseline:
   assert not p.get_by_text('Thử ngay',exact=True).count()
  else:
   p.get_by_text('Thử ngay',exact=True).wait_for()
  screenshot(p,a,'cue-entry')
  if a.baseline:card.click()
  p.get_by_text('Thử ngay',exact=True).wait_for()
  card.evaluate('e=>e.scrollIntoView({block:"start"})')
  screenshot(p,a,'cue')
  def choose(name,data):
    with p.expect_file_chooser() as file:
      p.get_by_role('radio',name='Chọn tệp âm thanh',exact=True).click()
    file.value.set_files(dict(name=name,mimeType='audio/wav',buffer=data))
  choose('khong-hop-le.wav',wav(3.3,380))
  p.get_by_text('Chọn tệp âm thanh phát được, tối đa 3 giây và 512 KB.',exact=True).wait_for()
  choose('Mẫu đoạn báo — 2,6 giây.wav',clip)
  p.get_by_role('radio',name='Mẫu đoạn báo — 2,6 giây.wav',exact=True).wait_for()
  assert p.evaluate("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).songCue==='custom'")
  p.get_by_text('Thử ngay',exact=True).click()
  p.wait_for_function('cues.length===1&&!cues[0].paused')
  assert p.evaluate('[cues[0].volume,buzz]')==[.4,[55]]
  card.click()
  p.wait_for_timeout(110)
  assert p.evaluate('cues[0].paused') is (not a.baseline)
  assert p.evaluate('music.length===0 && notes.length===0')
  if not a.baseline:
   card.click()
   p.get_by_role('radio',name='Tắt âm',exact=True).click()
   p.get_by_text('Thử ngay',exact=True).click()
   assert p.evaluate('cues.length===1 && buzz.length===2'), 'vibrate independently'
  print('CUE', 'old: collapsed search, leaked preview' if a.baseline else 'direct search, clip/level, stops on fold, haptic only')
  assert not errors,errors
 finally:p.close()

def radio_check(b,a):
 p,stats,errors=fixture(b,a,'radio')
 try:
  mini=p.get_by_test_id('mini-player')
  mini.get_by_label('Phát',exact=True).click()
  p.wait_for_function("window.media && media.src.includes('radio0') && media.currentTime>.25")
  p.evaluate("window.first=media;hidePage(true);window.holdNext=true;commands.nexttrack()")
  p.wait_for_function('typeof release==="function"')
  p.wait_for_timeout(1150)
  assert p.evaluate('notes.length')==int(a.baseline),p.evaluate('notes')
  assert p.evaluate('cues.length===0')
  p.evaluate('release()')
  p.wait_for_function("media.src.includes('radio1') && media.currentTime>1.2")
  p.wait_for_function("notes.some(n=>n.title==='Tháng Tư FM')")
  text=p.evaluate("notes.find(n=>n.title==='Tháng Tư FM').body")
  assert ('Radio Ươm' in text) is a.baseline,text
  assert p.evaluate('cues.length===1')
  p.evaluate("hidePage(false);commands.pause()");p.wait_for_function('media.paused')
  p.evaluate("commands.play()");p.wait_for_function('!media.paused')
  p.get_by_label('Radio',exact=True).first.click()
  p.get_by_test_id('radio-browser-meter').wait_for()
  p.get_by_text('Việt Nam',exact=False).last.click()
  p.get_by_text('Không tải được danh sách đài' if a.baseline else 'Chưa kết nối được danh mục đài',exact=False).wait_for()
  assert len(stats['radio'])==5,stats
  assert p.evaluate("media.src.includes('radio1')&&!media.paused")
  screenshot(p,a,'radio')
  if not a.baseline:
    stats['mode']='empty'
    p.get_by_role('button',name='Thử lại',exact=True).click()
    p.get_by_text('Không tìm thấy đài phù hợp',exact=True).wait_for()
    assert len(stats['radio'])==6,stats
    assert not p.get_by_role('button',name='Thử lại',exact=True).count()
    stats['mode']='results'
    field=p.get_by_label('Tìm đài',exact=True);field.fill('VOV')
    p.get_by_role('button',name='VOV Thử lại',exact=True).wait_for()
    assert 'name=VOV' in stats['radio'][-1]
    assert p.evaluate("media.src.includes('radio1')&&!media.paused && cues.length===1")
    p.set_viewport_size({'width':568,'height':320})
    p.add_style_tag(content='[role=dialog] button,[role=dialog] [role=button],[role=dialog] input {font-size: 1.2em !important}')
    p.get_by_role('button',name='VOV Thử lại',exact=True).scroll_into_view_if_needed()
    expect(p.get_by_role('button',name='VOV Thử lại',exact=True)).to_be_in_viewport()
    expect(p.get_by_role('button',name='Đóng radio',exact=True)).to_be_in_viewport()
    screenshot(p,a,'radio-wide')
    p.evaluate('''() => {
      const fetchLive=window.fetch;
      window.cancelledDirectory=0;window.pendingDirectory=0;
      window.fetch=(input,init)=>{
        if(typeof input==='string'&&input.includes('/json/stations/search?name=hold')) {
          window.pendingDirectory++;
          return new Promise((_,reject)=>init.signal.addEventListener('abort',()=>{
            window.cancelledDirectory++;reject(new Error('cancelled'));
          },{once:true}));
        }
        return fetchLive(input,init);
      };
    }''')
    field.fill('hold')
    p.wait_for_function('pendingDirectory===1')
    p.get_by_role('button',name='Xóa tìm kiếm đài',exact=True).press('Space')
    expect(field).to_have_value('')
    p.wait_for_function('cancelledDirectory===1',timeout=500)
    p.context.set_offline(True)
    p.get_by_text('Đang ngoại tuyến',exact=True).last.wait_for()
    p.get_by_role('button',name='Đến đài đã lưu',exact=True).click()
    p.get_by_role('button',name='Đêm Hà Nội',exact=True).click()
    expect(p.get_by_text('Cần có mạng để phát đài trực tuyến.',exact=True)).to_be_visible()
    assert p.evaluate("media.src.includes('radio1')&&!media.paused")
    play=p.get_by_role('button',name='Đêm Hà Nội',exact=True)
    play.press('Tab')
    heart=p.get_by_role('button',name='Bỏ lưu đài Đêm Hà Nội',exact=True)
    expect(heart).to_be_focused()
    heart.press('Enter')
    expect(play).to_have_count(0)
    assert p.evaluate("media.src.includes('radio1')&&!media.paused")
  print('RADIO', 'old: misleading Next + grouped errors' if a.baseline else 'repeat-one suppresses next hint; distinct error/empty and filtered retry; exact live audio; media session play/pause/next')
  assert not errors,errors
 finally:p.close()

def repeat(b,a):
 p,stats,errors=fixture(b,a,'repeat')
 try:
  mini=p.get_by_test_id('mini-player')
  mini.get_by_label('Phát',exact=True).click()
  p.wait_for_function("window.media && media.src.includes('music0') && media.currentTime>.3")
  p.evaluate("window.first=media;window.ended=0;first.addEventListener('ended',()=>ended++)")
  p.wait_for_function("ended===1 && !media.paused && media===first && media.currentTime>.15 && media.currentTime<1.55")
  assert p.evaluate('cues.length===0 && music.length===1')
  # Simulate the browser's decoder error only after the stream really played.
  p.evaluate("Object.defineProperty(first,'crossOrigin',{value:null});first.dispatchEvent(new Event('error'))")
  p.get_by_text('Không phát được bài đang lặp. Nhấn Phát để thử lại.',exact=False).wait_for()
  p.wait_for_function('first.paused')
  assert p.evaluate("cues.length===0 && music.length===1")
  Mini=mini.get_by_label('Phát',exact=True);Mini.wait_for();Mini.click()
  p.wait_for_function("media!==first && media.src.includes('music0') && media.currentTime>.35")
  p.evaluate('commands.nexttrack()')
  p.wait_for_function("!media.src.includes('music0')&&media.currentTime>1.1")
  assert p.evaluate("cues.length===1")
  assert not errors,errors
  print('REPEAT real end repeats same decoder; decoder error holds; Play retries exact; explicit Next moves once')
 finally:p.close()

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('root',type=lambda p:Path(p).resolve());parser.add_argument('--chromium',required=True)
 parser.add_argument('--out',type=Path);parser.add_argument('--baseline',action='store_true');parser.add_argument('--case',default='all')
 a=parser.parse_args()
 with sync_playwright() as pw:
  b=pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
  for k,case in {'cue':cue,'radio':radio_check,'repeat':repeat}.items():
   if a.case in ['all',k]:case(b,a)
  b.close()
