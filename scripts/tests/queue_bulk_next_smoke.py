"""No remote traffic. Genuine cached PCM, duplicate occurrence, cancelled/stale/apply group at 320px."""
import argparse,asyncio,base64,io,mimetypes,wave
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
async def main(a):
 root=a.export.resolve()
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  ctx=await b.new_context(viewport={'width':320,'height':700},service_workers='block')
  await ctx.add_init_script("""const play=HTMLMediaElement.prototype.play;window.audioStarts=0;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:')){window.audio=this;window.audioStarts++}return play.apply(this,arguments)}""")
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname=='holysic.test':
    if u.path=='/seed':return await r.fulfill(body='fixture',content_type='text/html')
    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   return await r.abort()
  await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(10000);await p.goto('https://holysic.test/seed')
  data=io.BytesIO()
  with wave.open(data,'wb') as w:w.setnchannels(1);w.setsampwidth(1);w.setframerate(8000);w.writeframes(bytes([128])*8000*90)
  await p.evaluate("""async raw=>{const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0)),cache=await caches.open('holysic-offline-audio-v1'),downloads={};
    const queue=['Past','Current','Echo first','Spacer','Echo second','Final'].map((title,i)=>({id:'itunes-queue-'+(i===4?2:i),title,artist:'Device',source:'itunes',artworkUrl:'',durationSec:90}));
    for(const t of queue){downloads[t.id]={track:t,localUri:'blob:previous',sizeBytes:bytes.length,downloadedAt:Date.now()};await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}))}
    localStorage.setItem('@holysic/downloads_v1',JSON.stringify(downloads));localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue,index:1,positionSec:12,shuffle:false,repeat:'OFF'}))}""",base64.b64encode(data.getvalue()).decode())
  await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click()
  await ctx.set_offline(True);await p.get_by_text('Current',exact=True).first.click()
  await p.get_by_label('Phát',exact=True).last.click();await p.wait_for_function('window.audio&&!audio.paused&&audio.currentTime>0.25')
  await p.get_by_text('Hàng chờ',exact=True).last.click()
  tid=p.get_by_test_id;begin=tid('queue-select-upcoming');apply=tid('queue-selection-apply')
  async def pos(i,name):await p.get_by_label(f'Xoá {name} khỏi hàng chờ, vị trí {i}',exact=True).wait_for()
  await begin.click();assert not await tid('queue-pick-1').count()
  await tid('queue-pick-5').click();await p.get_by_text('Huỷ',exact=True).click();await pos(6,'Final')
  await begin.click();await tid('queue-pick-4').click()
  await p.get_by_role('switch',name='Trộn bài',exact=True).click();await apply.wait_for(state='detached');await pos(5,'Echo second')
  await p.get_by_role('switch',name='Trộn bài',exact=True).click();await begin.click()
  start=await p.evaluate('()=>({n:audioStarts,t:audio.currentTime})')
  await tid('queue-pick-5').click();await tid('queue-pick-4').click();assert await tid('queue-pick-4').get_attribute('aria-checked')=='true'
  assert await tid('queue-pick-2').get_attribute('aria-checked')=='false'
  await apply.click()
  for i,name in enumerate(['Past','Current','Echo second','Final','Echo first','Spacer'],1):await pos(i,name)
  await p.wait_for_function('s=>!audio.paused&&audioStarts===s.n&&audio.currentTime>s.t',arg=start)
  print('PASS 320px cached WAV: Cancel, stale Shuffle invalidation, stable duplicate occurrence order, current position preserved and no restart.')
  await b.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium',default='/tmp/chromium');asyncio.run(main(a.parse_args()))
