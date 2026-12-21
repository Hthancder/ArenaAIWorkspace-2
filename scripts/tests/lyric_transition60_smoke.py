"""End-to-end timed phrase choreography, actual HolySic app/WAV decoder, no providers.
Run: python scripts/tests/lyric_transition60_smoke.py WEB OUT --chromium PATH
Optional --before records the original R59 motion for comparison.
"""
import argparse
import asyncio
import base64
import io
import math
import wave
from array import array
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit

from playwright.async_api import async_playwright, expect
from lyrics_editor_integrity_smoke import HOST
from full_cover38_smoke import enter_cover

TARGET = 'Gió còn qua hiên'
MODES = ('cascade', 'spring', 'horizon', 'cinema', 'cross', 'none')


def wav():
    # Low-rate generated four-bar arpeggio: a real audible local recording,
    # without a licence-dependent CDN or muted/silent transport faking progress.
    rate = 8000
    octave = [48, 55, 60, 64, 45, 52, 57, 60, 41, 48, 53, 57, 43, 50, 55, 59]
    pulse = rate // 2
    part = array('h')
    for note in octave:
        f=2*math.pi*(440*2**((note-69)/12))/rate
        for i in range(pulse):
            env=min(1,i/64,(pulse-i)/384)*math.exp(-4*i/pulse)
            part.append(round(6000*env*(math.sin(f*i)+.15*math.sin(2*f*i))))
    body=io.BytesIO()
    with wave.open(body,'wb') as clip:
        clip.setnchannels(1);clip.setsampwidth(2);clip.setframerate(rate)
        clip.writeframes(part.tobytes()*15)
    return body.getvalue()

SEED = """async ([audio,choice,look])=>{
  const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const id='itunes-vocal60', track={id,source:'offline',title:'Mưa theo mùa',artist:'An Hà',album:'Ngoài hiên',
    durationSec:120,artworkUrl:''};
  const art=document.createElement('canvas');
  art.width=art.height=400;
  const c=art.getContext('2d'),g=c.createLinearGradient(20,0,260,400);
  g.addColorStop(0,'#1d2236');g.addColorStop(.65,'#473655');g.addColorStop(1,'#bb686f');
  c.fillStyle=g;c.fillRect(0,0,400,400);
  c.fillStyle='#fbc393';c.beginPath();c.arc(240,205,80,0,Math.PI*2);c.fill();
  for(const [i,color] of ['#533b58','#423452','#2d283f'].entries()){
    c.fillStyle=color;c.beginPath();c.moveTo(0,400);
    for(let x=0;x<=400;x++)c.lineTo(x,235+i*50+17*Math.sin(x/55+i*3)+16*Math.sin(x/103));
    c.lineTo(400,400);c.fill();
  }
  track.artworkUrl=art.toDataURL();
  const current={onboarded:true,language:'vi',launchAnimation:'off',resumeQueue:true,playerStyle:'FLAGSHIP',
    minimalHintSeen:true,lyricsEffect:'minimal',lyricTransition:choice,fullCoverEffect:'off',
    musicVideo:false,aiDjEnabled:false,copyLyrics:false,motionCover:false,ambientBreathing:false,
    motionLyrics:false,playerLooks:look?{['song:'+id]:{motion:false}}:{}};
  put('preferences',current);
  put('playback_session',{queue:[track],index:0,positionSec:1,repeat:'OFF',shuffle:false});
  const content=Uint8Array.from(atob(audio),c=>c.charCodeAt(0));
  put('downloads',{[id]:{track,localUri:'blob:fixture',sizeBytes:content.length,downloadedAt:Date.now()}});
  await (await caches.open('holysic-offline-audio-v1')).put('/__holysic_offline__/'+id,
    new Response(content,{headers:{'content-type':'audio/wav'}}));
  const score=[[1.0,'Mưa trên lá rơi'],[6.4,'Gió còn qua hiên'],[20,'Nắng ở cuối đường'],
    [23,'Ta vừa gặp lại'],[30,'Chiều qua đây'],[30.10,'Từng nhịp'],[30.20,'Gần hơn'],
    [37,'Ở lại cùng nhau'],[53,'Ngoài hiên mình nghe'],[73,'Dòng sông yên']];
  const lines=score.map(([startSec,text],i)=>({id:'lyr'+i,text,startSec}));
  put('lyrics_index',{[id]:{kind:'override',provider:'User',synced:true,lines:lines.length,fp:'fixture',savedAt:Date.now()}});
  localStorage.setItem('@holysic/lyrics_v1/'+id,JSON.stringify({trackId:id,provider:'User',synced:true,
    wordSynced:false,lines,editText:score.map(([at,t])=>at+' '+t).join('\\n')}));
}"""
OBSERVE = """window.plays=0; const real=HTMLMediaElement.prototype.play;
HTMLMediaElement.prototype.play=function(){
  if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
    this.addEventListener('playing',()=>{window.music=this;window.plays++;},{once:true});
  }
  return real.apply(this,arguments);
};"""
CAPTURE = """async ([label,compact,baseline,mode,limit])=>{
  const frames=[];const prev=[];let frameCount=0, same=window.music;
  const until=performance.now()+limit;
  const values=el=>{
    const cs=getComputedStyle(el);const m=new DOMMatrix(cs.transform==='none'?undefined:cs.transform);
    return [m.e??0,m.f??0,m.a??1,m.d??1,m.m23||m.m32||0,Number(cs.opacity)].map(n=>Math.round(n*1000)/1000);
  };
  while(performance.now()<until){
    const r=compact
      ? [...document.querySelectorAll('[data-testid="full-subtitles"] [role=button]')].find(x=>x.getAttribute('aria-label')?.includes(label))
      : document.querySelector('[data-testid="lyrics-page"] [aria-current=time][aria-label="'+label+'"]');
    if(r){
      const el=r.querySelector('[data-testid="lyric-transition-'+mode+'"]')
        || (baseline?r.querySelector(':scope > div[style*="transform"], :scope > div[style*="opacity"]'):null);
      const data=el?values(el):[0,0,1,1,0,1];
      frames.push([...data,music.currentTime]);
      const exit=r.querySelector('[data-testid="lyric-transition-previous"]');
      if(exit)prev.push([exit.textContent,...values(exit)]);
    }
    frameCount++;await new Promise(r=>requestAnimationFrame(r));
  }
  return {frames,prev,same:music===same && !music.paused,frameCount};
}"""


def metrics(data):
    frames=data['frames']
    assert len(frames)>4 and data['same'],data
    if len(frames)>12: settled=frames[-5:]
    else: settled=frames[-1:]
    return dict(n=len(frames), positions=len({tuple(f[:6]) for f in frames}), dx=max(f[0] for f in frames)-min(f[0] for f in frames),
                dy=max(f[1] for f in frames)-min(f[1] for f in frames), low=min(f[1] for f in frames),
                sx=min(f[2] for f in frames), sy=min(f[3] for f in frames),
                pitch=max(abs(f[4]) for f in frames), opacity=min(f[5] for f in frames),
                moving=[frames[0][-1],frames[-1][-1]],
                steady=len({tuple(f[:6]) for f in settled}))


async def exercise(browser, a, profile):
    before=a.before
    small=profile in ('full','quiet','scope')
    ctx=await browser.new_context(viewport={'width':320 if small else 390,'height':568 if small else 844},
        has_touch=True,service_workers='block',reduced_motion='reduce' if profile=='quiet' else 'no-preference',locale='vi-VN')
    p=await ctx.new_page()
    p.set_default_timeout(26000);p.set_default_navigation_timeout(60000)
    errors=[]
    p.on('pageerror',lambda exc:errors.append(str(exc)))
    base=a.web.resolve()
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<html></html>',content_type='text/html')
            f=(base/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(base) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route)
    await p.add_init_script(OBSERVE)
    await p.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false})")
    t=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True).last

    async def shoot(name):
        await p.screenshot(path=a.out/(profile+'-'+name+'.png'),timeout=25000)

    async def style(mode):
        if await t('lyrics-tools-toggle').count():
            await t('lyrics-tools-toggle').tap()
        await t('lyrics-style-open').tap()
        await p.get_by_role('tab',name='Chuyển câu',exact=True).tap()
        await t('style-'+mode).tap()
        if not before:await expect(t('style-'+mode)).to_have_attribute('aria-checked','true')
        # The picker must preview the real renderer, not scroll all options visually the same way.
        cn=0 if mode=='none' else 1
        if not before:
            if cn:await expect(t('lyric-style-preview').get_by_test_id('lyric-transition-'+mode).first).to_be_attached()
            else:await expect(t('lyric-style-preview').locator('[data-testid^="lyric-transition-"]')).to_have_count(0)
        if mode=='cross':await shoot('chooser')
        await t('style-save').tap()
        await t('style-save').wait_for(state='detached')
        await p.wait_for_function('m=>JSON.parse(localStorage.getItem("@holysic/preferences_v1")).lyricTransition===m', arg=mode)

    async def seek(seconds, text, full=False):
        await p.evaluate('sec=>music.currentTime=sec',seconds)
        if full:await expect(t('full-subtitles').get_by_role('button',name='Lời đang hát: '+text)).to_be_visible()
        else:await expect(t('lyrics-page').locator('[aria-current=time][aria-label="'+text+'"]')).to_be_visible()
        await p.wait_for_timeout(130)

    async def sample(mode,text=TARGET,full=False):
        data=await p.evaluate(CAPTURE,[text,full,before,mode,3700])
        m=metrics(data)
        if before:
            print('BASE',profile,mode,m,flush=True)
            return data,m
        assert m['steady']==1,m
        if mode=='none':
            assert m['positions']==1,m
        else:
            assert m['positions']>=5 and m['moving'][0]>=6.07,m
            late=m['moving'][0]>6.49
            if mode=='cascade':assert m['dy']>=(6 if late else 14),m
            if mode=='spring':assert m['dy']>=(8 if late else 14) and m['low']<-3,m
            if mode=='horizon':assert m['pitch']>=(.14 if late else .27) and m['sx']<(.97 if late else .94),m
            if mode=='cinema':assert m['sy']<(.86 if late else .71) and m['opacity']<(.92 if late else .73),m
            if mode=='cross':assert m['dx']>=(4 if full else 7) and m['opacity']<.9,m
        print('PASS',profile,mode,m,flush=True)
        return data,m

    try:
        await p.goto(HOST+'/seed')
        await p.evaluate(SEED,[base64.b64encode(wav()).decode(),'cross' if profile!='styles' else 'cascade',profile=='scope'])
        await p.goto(HOST)
        mini=t('mini-player')
        await mini.get_by_label('Phát',exact=True).tap(timeout=50000)
        await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
        await p.evaluate('window.original=music;window.originalPlays=plays')
        await t('mini-player-open').tap()
        await label('Thu nhỏ trình phát').wait_for()
        if profile=='full':
            await enter_cover(p)
            await t('full-subtitles').wait_for()
            await seek(4.95,'Mưa trên lá rơi',True)
            data,m=await sample('cross',full=True)
            if not before:
                outgoing=[f for f in data['prev'] if f[0]=='Mưa trên lá rơi']
                assert outgoing and max(f[6] for f in outgoing)>.4 and outgoing[-1][6]==0,outgoing
            await shoot('live')
            await p.set_viewport_size({'width':568,'height':320})
            await expect(t('full-subtitles').get_by_role('button',name='Lời đang hát: '+TARGET)).to_be_visible()
        else:
            await label('Lời nhạc').tap()
            await t('lyrics-page').wait_for()
            if profile=='styles':
                for mode in a.styles:
                    await style(mode)
                    await seek(4.95,'Mưa trên lá rơi')
                    await sample(mode)
                    if mode in ('cascade','cinema','cross'):
                        # Capture outright from the app while the next cue lands.
                        await seek(5.35,'Mưa trên lá rơi')
                        await t('lyrics-page').locator('[aria-current=time][aria-label="'+TARGET+'"]').wait_for()
                        await shoot(mode+'-handoff')
                if before:
                    assert not errors and await p.evaluate('music===original&&plays===originalPlays&&!music.paused')
                    return
                await style('cascade')
                # Explicit jump to the following line well past its start: no
                # replay. The font/card remains mounted and the audio is unchanged.
                await seek(21.1,'Nắng ở cuối đường')
                data=await p.evaluate(CAPTURE,['Nắng ở cuối đường',False,False,'cascade',690])
                assert metrics(data)['positions']==1
                await seek(39.2,'Ở lại cùng nhau')
                elapsed=await p.evaluate('''async()=>{
                  let writes=0;
                  const ob=new MutationObserver(r=>writes+=r.length);
                  document.querySelectorAll('[data-testid^="lyric-transition-"]')
                    .forEach(el=>ob.observe(el,{attributes:true,attributeFilter:['style']}));
                  const t=music.currentTime;
                  await new Promise(r=>setTimeout(r,750));
                  ob.disconnect();
                  return {writes,advance:music.currentTime-t};
                }''')
                assert elapsed['writes']==0 and elapsed['advance']>.45,elapsed
                print('PASS no transition style writes in settled phrase',elapsed,flush=True)
                await shoot('settled')
            else:
                await seek(4.95,'Mưa trên lá rơi')
                _,m=await sample('none')
                if not before:
                    assert await t('lyrics-page').locator('[data-testid^="lyric-transition-"]').count()==0
                    if profile=='scope':
                        if await t('lyrics-tools-toggle').count():await t('lyrics-tools-toggle').tap()
                        await t('lyrics-style-open').tap()
                        await p.get_by_role('tab',name='Chuyển câu',exact=True).tap()
                        await expect(p.get_by_text('Kiểu nghe hiện tại đã tắt chuyển động.',exact=False)).to_be_visible()
                        await shoot('scoped-explanation')
        assert not errors,errors
        assert await p.evaluate('music===original&&plays===originalPlays&&!music.paused')
    except Exception:
        print('FAIL',profile,errors,(await p.locator('body').inner_text())[-650:],flush=True)
        await shoot('failure')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,
          args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for profile in a.profiles:
            print('Begin',profile,flush=True)
            await exercise(b,a,profile)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--profiles',nargs='+',choices=['styles','full','quiet','scope'],default=['styles','full','quiet','scope'])
    ap.add_argument('--styles',nargs='+',choices=MODES,default=MODES)
    asyncio.run(main(ap.parse_args()))
