"""Fast, self-contained Chromium fixture; one audible 120s WAV, no external sources."""
import mimetypes
from urllib.parse import unquote, urlsplit

HOST = 'https://inplayer.invalid'
TITLES = ['Mưa bên cửa', 'Lam chiều', 'Về nhà', 'Nắng cuối ngày', 'Nắng cuối ngày',
  'Mưa qua phố', 'Đường vắng', 'Gió đầu ngõ', 'Mưa qua phố', 'Mây qua',
  'Đêm trăng', 'Ngoài hiên', 'Bên kia', 'Chuyến tàu', 'Cuối mùa',
  'Vệt nắng', 'Lặng mưa', 'Bờ cỏ', 'Chiều dài', 'Sông yên', 'Một ngày']

SEED = """async ([names,overrides])=>{
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const covers=['#382844','#283747','#593f44','#2b4e4c'].map((base,i)=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=180;
    const c=canvas.getContext('2d');
    c.fillStyle=base;
    c.fillRect(0,0,180,180);
    c.fillStyle=['#ffc2a0','#f9d292','#d7cf9f','#f49d99'][i];
    c.beginPath();c.arc(119,76,32,0,Math.PI*2);c.fill();
    c.fillStyle=['#75647a','#875c65','#986d71','#59857a'][i];
    c.beginPath();c.moveTo(0,180);
    for(let x=0;x<=180;x++)c.lineTo(x,126+17*Math.sin(x/34+i)+6*Math.sin(x/19));
    c.lineTo(180,180);c.fill();
    return canvas.toDataURL();
  });
  const queue=names.map((title,i)=>({id:'itunes-nav61-'+i,title,artist:i===3||i===5||i===8?'Ngân Hà':
    ['Trúc','Lam','Mộc','Ngân Hà','Mi'][i%5],album:i===5?'Studio':i===8?'Mộc':'Bên kia hồ',
    source:'itunes',durationSec:120,artworkUrl:covers[i%4]}));
  const track=queue[3], prefs={onboarded:true,themeMode:'dark',language:'vi',minimalHintSeen:true,
    launchAnimation:'off',autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true,
    jukeboxMode:'off',crossfadeSec:0,aiDjEnabled:false};
  if(overrides)prefs.playerLooks={['song:'+track.id]:overrides};
  put('preferences',prefs);
  // Centered local notes with softly tapered edges; generate bytes in-page
  // instead of sending a multi-MB string through Playwright's transport.
  const rate=8000, bars=40, frames=24000, raw=new Uint8Array(44+frames*bars*2);
  const wave=new DataView(raw.buffer);
  function name(at, text){for(let i=0;i<4;i++)raw[at+i]=text.charCodeAt(i)}
  name(0,'RIFF');wave.setUint32(4,raw.length-8,true);
  name(8,'WAVE');name(12,'fmt ');wave.setUint32(16,16,true);
  wave.setUint16(20,1,true);wave.setUint16(22,1,true);
  wave.setUint32(24,rate,true);wave.setUint32(28,rate*2,true);
  wave.setUint16(32,2,true);wave.setUint16(34,16,true);name(36,'data');
  wave.setUint32(40,raw.length-44,true);
  [220,277.18,329.63,415.3,329.63,277.18].forEach((hz,n)=>{
    for(let i=0;i<4000;i++)wave.setInt16(44+2*(n*4000+i),
      Math.round(2600*Math.max(0,Math.min(1,i/96,(3999-i)/272))*Math.sin(i*2*Math.PI*hz/rate)),true)
  });
  for(let bar=1;bar<bars;bar++)raw.copyWithin(44+bar*frames*2,44,44+frames*2);
  const cache=await caches.open('holysic-offline-audio-v1');
  const downloaded={};
  for(const localTrack of queue.slice(3,5)){
    await cache.put('/__holysic_offline__/'+localTrack.id,new Response(raw,{headers:{'Content-Type':'audio/wav'}}));
    downloaded[localTrack.id]={track:localTrack,localUri:'blob:prior',sizeBytes:raw.length,downloadedAt:Date.now()};
  }
  put('downloads',downloaded);
  put('playback_session',{queue,index:3,positionSec:0,shuffle:false,repeat:'OFF'});
  put('lyrics_index',{[track.id]:{kind:'override',provider:'User',synced:true,lines:2,fp:'fixture',savedAt:1}});
  localStorage.setItem('@holysic/lyrics_v1/'+track.id,JSON.stringify({
    trackId:track.id,provider:'User',synced:true,wordSynced:false,
    lines:[{id:'line-open',text:'Cơn gió qua thềm',startSec:1,endSec:11,endEstimated:false},
      {id:'line-close',text:'Nắng cuối ngày',startSec:12,endSec:19,endEstimated:false}]}));
}"""


async def player(browser,root,width,*,timeout=25000,overrides=None,online=False,remote_audio=None):
    ctx=await browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},
        has_touch=True,service_workers='block',locale='vi-VN')
    p=await ctx.new_page()
    p.set_default_timeout(timeout)
    p.set_default_navigation_timeout(60000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    await p.add_init_script("window.fixtureOnline="+str(online).lower()+";"+"""Object.defineProperty(navigator,'onLine',{get:()=>window.fixtureOnline});
      window.starts=0;const go=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement&&(this.src.startsWith('blob:')||this.src===location.origin+'/fixture.wav')){window.song=this;window.starts++}
        return go.apply(this,arguments)};""")

    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/fixture.wav' and remote_audio is not None:
                return await r.fulfill(body=remote_audio,content_type='audio/wav')
            if u.path=='/seed':return await r.fulfill(body='<title>Fixture</title>',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()

    await ctx.route('**/*',route)
    try:
        names=TITLES if not overrides else TITLES[:3]+[
            'Nắng cuối ngày (Bản thu trong buổi diễn ở Nhà hát Nhỏ, bản mở rộng có phần cuối độc tấu và hòa âm riêng)']+TITLES[4:]
        await p.goto(HOST+'/seed',wait_until='domcontentloaded')
        print('Local media install',width,flush=True)
        await p.evaluate(SEED,[names,overrides])
        await p.goto(HOST,wait_until='domcontentloaded')
        print('Local app loaded',width,flush=True)
        # Use the actual keyboard actions for setup; the device-touch
        # navigation cases begin once the modal and decoder are stable.
        await p.get_by_test_id('mini-player-open').press('Enter')
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.wait_for()
        await p.get_by_label('Phát',exact=True).last.press('Enter')
        print('Tapped actual Player play',width,flush=True)
        await p.wait_for_function('window.song instanceof HTMLAudioElement&&!song.paused&&song.currentTime>.2')
        return ctx,p,errors
    except Exception:
        print('Playback fixture did not open:',errors,(await p.locator('body').text_content(timeout=3000) or '')[-400:],flush=True)
        await ctx.close()
        raise
