"""Real cover/lyrics scenes, synthetic local audio+art. Run serially against R45 and the candidate."""
import argparse, asyncio, base64, io, wave
from pathlib import Path
from playwright.async_api import async_playwright, expect
from queue_continuity45_smoke import player

SAMPLE = """async () => {
  const root=document.querySelector('[role="dialog"]'),media=window.song;
  let writes=0;const observer=new MutationObserver(x=>writes+=x.length);
  observer.observe(root,{subtree:true,attributes:true,attributeFilter:['style'],childList:true});
  const room=root.querySelector('[data-testid="player-light-room"]');
  const blur=[...root.querySelectorAll('div[style],img')].filter(e=>/blur\\((70|80)px\\)/.test(e.getAttribute('style')||'')).length;
  let roomWrites=0;
  const ro=new MutationObserver(x=>roomWrites+=x.length);
  if(room)ro.observe(room,{subtree:true,attributes:true,attributeFilter:['style'],childList:true});
  const times=[];let start, prev, dt=media.currentTime;
  await new Promise(done=>{
    const read=ms=>{
      if(prev!=null)times.push(ms-prev);
      if(start===undefined)start=ms;
      prev=ms;
      if(ms-start<1700)requestAnimationFrame(read);else done();
    };requestAnimationFrame(read);
  });
  observer.disconnect();ro.disconnect();
  times.sort((a,b)=>a-b);
  return {blur,gradients:room?.querySelectorAll('radialGradient').length,roomWrites,writes,ticks:times.length,
    p95:+times[Math.floor(times.length*.95)].toFixed(2),behind:times.filter(t=>t>33.5).length,
    audioDelta:+(media.currentTime-dt).toFixed(3),same:window.song===media};
}"""

async def same_view(p, case):
    await p.evaluate("""mode=>{
      const key='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(key));
      Object.assign(v,{ambientLight:mode==='off'?'off':'high',ambientBreathing:true,
        motionFx:mode==='quiet'?'off':'medium',playerBackground:'AMBIENT'});
      localStorage.setItem(key,JSON.stringify(v));
    }""",case)
    await p.reload(wait_until='domcontentloaded')
    await p.get_by_test_id('mini-player').wait_for()
    op=p.get_by_test_id('mini-player-open')
    await (op if await op.is_visible() else p.get_by_test_id('mini-player')).tap()
    await p.get_by_label('Phát',exact=True).last.tap()
    await p.wait_for_function('window.song&&!song.paused&&song.currentTime>.15')

async def long_score(p):
    b=io.BytesIO()
    with wave.open(b,'wb') as w:
      w.setnchannels(1);w.setsampwidth(2);w.setframerate(8000)
      w.writeframes(b'\0\0'*(8000*180))
    await p.evaluate("""async b64=>{
       const k='@holysic/',session=JSON.parse(localStorage.getItem(k+'playback_session_v1'));
       const id=session.queue[session.index].id;
       const bytes=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
       const cache=await caches.open('holysic-offline-audio-v1');
       await cache.put('/__holysic_offline__/'+id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
       session.queue[session.index].durationSec=180;session.positionSec=0;
       localStorage.setItem(k+'playback_session_v1',JSON.stringify(session));
       const downloads=JSON.parse(localStorage.getItem(k+'downloads_v1'));
       downloads[id].track.durationSec=180;downloads[id].sizeBytes=bytes.length;
       localStorage.setItem(k+'downloads_v1',JSON.stringify(downloads));
       const key=k+'lyrics_v1/'+id,score=JSON.parse(localStorage.getItem(key));
       score.wordSynced=false;score.lines=Array.from({length:165},(_,i)=>({
          id:'part'+i,text:'Câu '+(i+1)+' · Ánh qua ô cửa',startSec:.9+1.05*i,endSec:1.86+1.05*i,endEstimated:false
       }));
       localStorage.setItem(key,JSON.stringify(score));
    }""",base64.b64encode(b.getvalue()).decode())

async def run(a,b,case):
    width=390 if case in ('cover','long') else 320
    ctx,p,errors=await player(b,a.root.resolve(),width)
    t=p.get_by_test_id; label=lambda s:p.get_by_label(s,exact=True).last
    a.out.mkdir(parents=True,exist_ok=True)
    try:
      if case=='long':await long_score(p)
      await same_view(p,case)
      if case in ('words','quiet','off'):
        await label('Lời nhạc').tap()
        await expect(t('lyrics-page')).to_be_visible()
      if case != 'long':
        await p.wait_for_timeout(950)
        await p.screenshot(path=a.out/(case+'.png'))
      if case in ('cover','words'):
        await p.set_viewport_size({'width':844,'height':390})
        await p.wait_for_timeout(380)
        await p.screenshot(path=a.out/(case+'-wide.png'))
        await p.set_viewport_size({'width':width,'height':844 if width==390 else 568})
      cd=await ctx.new_cdp_session(p)
      await cd.send('Emulation.setCPUThrottlingRate',{'rate':4})
      if case=='long':
        await p.evaluate("""() => {
          const now=window.song;
          const start=performance.now(),root=document.querySelector('[role="dialog"]');
          const perf={swaps:0,attr:0,start,media:now,p:now.currentTime,dt:[],after:0};
          const tracked=new MutationObserver(xs=>{for(const x of xs){
            if(x.type==='childList')perf.swaps++;else if(x.target.closest('[data-testid="lyrics-page"]'))perf.attr++;
          }});
          tracked.observe(root,{attributes:true,attributeFilter:['style'],childList:true,subtree:true});
          let prev=start;
          requestAnimationFrame(function tick(t){
            perf.dt.push(t-prev);prev=t;if(performance.now()-start<2400)requestAnimationFrame(tick);
            else{tracked.disconnect();perf.after=now.currentTime;}
          });window.scorePerf=perf;
        }""")
        await label('Lời nhạc').tap()
        await expect(t('lyrics-page')).to_be_visible()
        await expect(p.get_by_role('button',name='Câu 165 · Ánh qua ô cửa',exact=True)).to_have_count(1)
        await p.wait_for_function('scorePerf.after>0')
        openings=await p.evaluate("""()=> {
         let {attr,dt,after,p,media}=scorePerf;dt.sort((x,y)=>x-y);
         return {attr,p95:+dt[Math.floor(dt.length*.95)].toFixed(2),same:media===song,delta:+(after-p).toFixed(2)};
        }""")
        assert openings['same'] and openings['delta']>1.9,openings
        print('long-score-open',openings,flush=True)
      await p.wait_for_timeout(420)
      result=await p.evaluate(SAMPLE)
      assert result['same'] and result['audioDelta']>1.42,result
      if a.after:
        assert result['blur']==0,result
        if case=='off':assert result.get('gradients') is None,result
        else:assert result['gradients']==2,result
        if case in ('words','quiet','long'):assert result['roomWrites']==0,result
        if case=='words':
          await expect(t('lyrics-score-cue')).to_have_count(1)
      assert not errors,errors
      print('PASS',case,result,flush=True)
    finally:await ctx.close()

async def main(a):
    async with async_playwright() as pw:
      b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage',
        '--autoplay-policy=no-user-gesture-required'])
      for c in a.case:await run(a,b,c)
      await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--after',action='store_true')
    p.add_argument('--case',nargs='+',default=['cover','words','quiet','off','long'])
    asyncio.run(main(p.parse_args()))
