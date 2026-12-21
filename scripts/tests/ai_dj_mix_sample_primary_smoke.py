"""A previously playing primary track wins over the sample. Both are real decoded fixture media.
Run this against an Expo web export; no online catalogue, CDN or provider is used.
"""
import argparse, asyncio, base64, subprocess
from ai_dj_mix_sample_ui_smoke import Samples,begin,waitstage,open_bench,job
from pathlib import Path
from playwright.async_api import async_playwright
async def run(root, exe):
 mp3=subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=40','-ac','1','-ar','22050','-b:a','32k','-f','mp3','pipe:1'])
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox','--disable-dev-shm-usage'])
  ctx=await b.new_context(viewport={'width':320,'height':760},service_workers='block');f=Samples(root,ctx,mp3);await f.start()
  await ctx.add_init_script("""window.remoteHooks={};const mm=MediaSession.prototype.setActionHandler;MediaSession.prototype.setActionHandler=function(k,h){window.remoteHooks[k]=h;return mm.apply(this,arguments);};const m=HTMLMediaElement.prototype.play;window.attempts=[];HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.primary=this;else if(this.src.includes('itunes.apple.com/clip-'))window.sample=this;window.attempts.push([this.src,window.sample?.paused]);return m.apply(this,arguments);};""")
  p=await f.home(); await p.evaluate("""async raw=>{const t={id:'itunes-manual-981',title:'Fixture main',artist:'Fixture artist',source:'itunes',durationSec:40,artworkUrl:''};localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue:[t],index:0,positionSec:0,shuffle:false,repeat:'OFF'}));const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0)),c=await caches.open('holysic-offline-audio-v1');await c.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/mpeg'}}));localStorage.setItem('@holysic/downloads_v1',JSON.stringify({[t.id]:{track:t,localUri:'blob:old',sizeBytes:bytes.length,downloadedAt:Date.now()}}));}""",base64.b64encode(mp3).decode())
  await p.reload();await p.get_by_label('Phát',exact=True).last.click();await p.wait_for_function("window.primary && window.primary.currentTime>0.2");await open_bench(p);await begin(p);await waitstage(p,'ready')
  tid=p.get_by_test_id;first=(await job(p))['chosenIds'][0];btn=tid('mix-sample-'+str(first));assert not await btn.is_enabled();assert f.lookup==[];await p.evaluate('window.remoteHooks.pause()');await p.wait_for_function('window.primary.paused')
  await btn.click();await p.wait_for_function('window.sample && window.sample.currentTime>0.1');pos=await p.evaluate('window.primary.currentTime')
  await p.wait_for_timeout(150);assert await p.evaluate('window.primary.paused && window.primary.currentTime')==pos
  await p.evaluate('window.remoteHooks.play()');await p.wait_for_function('window.sample.paused && !window.primary.paused');await p.wait_for_function('p=>window.primary.currentTime>p+0.1',arg=pos)
  hist=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').map(x=>x.track.id)");print('PASS: actual cached main track disables audition, real media session pause permits MP3 sample, main stays at exact position, remote play cancels it before main resumes. Main history:',hist, 'errors',f.errors);assert 'itunes-manual-981' in hist and not any(x.startswith('itunes-91010') for x in hist);assert not f.errors;assert await p.evaluate("window.attempts.filter(([u])=>u.startsWith('blob:')).at(-1)[1]===true"), 'main Play called before sample pause';await b.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export', type=Path)
    parser.add_argument('--chromium')
    args=parser.parse_args()
    asyncio.run(run(args.export.resolve(),args.chromium))
