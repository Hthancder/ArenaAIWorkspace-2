"""Offline production Expo/Chromium timing-work benchmark. No app internals, no network.
Observe full-fixture row-array traversals (+ transferred rows) through Array intrinsics.
python scripts/tests/lyrics_editor_clock_benchmark.py <web-export> --chromium <path> --kind timed
"""
import argparse,asyncio,base64,io,json,mimetypes,re,wave
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
HOST='https://holysic.test';TR='Editor bench audio';ID='itunes-982101';ART='Offline fixture'
async def run(root,binary,kind,n,seconds,check_end):
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(executable_path=binary,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  context=await browser.new_context(viewport={'width':390,'height':844},service_workers='block')
  await context.add_init_script("""(()=>{window.B={maps:0,scans:0,rowsMapped:0,rowsScanned:0,splits:0};window.record=false;
   for(const [method,count,cells] of [['map','maps','rowsMapped'],['forEach','scans','rowsScanned']]){
     const old=Array.prototype[method];Array.prototype[method]=function(...args){
       if(window.record&&this.length>=100&&typeof this[4]?.body==='string'&&this[4].body.startsWith('Measure lyric')){
         window.B[count]++;window.B[cells]+=this.length;}return old.apply(this,args);};}
   const split=String.prototype.split;String.prototype.split=function(...args){if(window.record&&this.length>1000&&args[0]==='\\n'&&this.includes('Measure lyric 0001'))window.B.splits++;return split.apply(this,args);};
   const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.media=this;return play.apply(this,arguments);};
  })();""")
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname=='holysic.test':
    if u.path=='/seed':return await r.fulfill(content_type='text/html',body='<p>Seed</p>')
    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    return await r.fulfill(status=404,body='')
   await r.abort()
  await context.route('**/*',route);p=await context.new_page();p.set_default_timeout(15000)
  try:
   await p.goto(HOST+'/seed')
   track=dict(id=ID,title=TR,artist=ART,artworkUrl='',source='itunes',durationSec=120)
   lyrics='[ar:Fixture]\n[x-opaque:keep]\n'+'\n'.join((f'[{i//120:02}:{(i%120)/2:05.2f}]' if kind=='timed' else '')+f'Measure lyric {i:04} here' for i in range(n))
   out=io.BytesIO()
   with wave.open(out,'wb') as w:w.setnchannels(1);w.setsampwidth(1);w.setframerate(8000);w.writeframes(bytes([128])*8000*120)
   raw=out.getvalue()
   await p.evaluate("""async ([t,lyrics,audio,len])=>{
    localStorage.setItem('@holysic/lyrics_draft_v1/'+encodeURIComponent(t.id),lyrics);
    localStorage.setItem('@holysic/downloads_v1',JSON.stringify({[t.id]:{track:t,localUri:'blob:expired',downloadedAt:Date.now(),sizeBytes:len}}));
    const c=await caches.open('holysic-offline-audio-v1');await c.put('/__holysic_offline__/'+t.id,new Response(Uint8Array.from(atob(audio),c=>c.charCodeAt(0)),{headers:{'Content-Type':'audio/wav'}}));}""",[track,lyrics,base64.b64encode(raw).decode(),len(raw)])
   await p.goto(HOST);await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_role('tab',name='Tìm kiếm',exact=True).click();await context.set_offline(True)
   await p.get_by_test_id('music-search-input').fill(TR)
   row=p.get_by_test_id('search-device-download').get_by_text(TR,exact=True);await row.click()
   await p.wait_for_function('window.media?.currentTime>0.1')
   close=p.get_by_label('Thu nhỏ trình phát',exact=True)
   if await close.is_visible():await close.click()
   await p.get_by_test_id('search-device-download').get_by_label('Tuỳ chọn '+TR,exact=True).click()
   await p.get_by_text('Lời bài hát…',exact=True).click()
   await p.get_by_text('Soạn lời',exact=True).click()
   await p.get_by_role('tab').filter(has_text='Đồng bộ').click()
   await p.get_by_label(re.compile('^Measure lyric 0000')).wait_for()
   await p.wait_for_timeout(500)
   cdp=await context.new_cdp_session(p);await cdp.send('Performance.enable')
   async def metrics():
    return {s['name']:s['value'] for s in (await cdp.send('Performance.getMetrics'))['metrics']}
   async def lit():
    return await p.evaluate("""()=>Array.from(document.querySelectorAll('[aria-label^="Measure lyric"]')).filter(el=>{
     const color=getComputedStyle(el).backgroundColor;return color!=='rgba(0, 0, 0, 0)'&&color!=='transparent';
    }).map(el=>el.getAttribute('aria-label').split(',')[0])""")
   before_lit=await lit()
   t=await p.evaluate('()=>{window.record=true;return window.media.currentTime}');m=await metrics();await p.wait_for_timeout(seconds*1000);m2=await metrics()
   out=await p.evaluate('()=>{window.record=false;return {...window.B,position:window.media.currentTime,playing:!window.media.paused,rows:document.querySelectorAll(\'[aria-label^="Measure lyric"]\').length}}')
   assert out['playing'] and out['position']>t+seconds*0.6 and out['rows']>0,out
   after_lit=await lit()
   if kind=='timed':assert len(before_lit)==len(after_lit)==1 and before_lit!=after_lit,(before_lit,after_lit)
   else:assert not before_lit and not after_lit,(before_lit,after_lit)
   out.update(highlightStart=before_lit,highlightEnd=after_lit,fixture=kind,sourceRows=n,observationSec=seconds,mediaAdvance=round(out['position']-t,3),taskSec=round(m2['TaskDuration']-m['TaskDuration'],4),scriptSec=round(m2['ScriptDuration']-m['ScriptDuration'],4),browser=browser.version)
   # Separate raw-editor workload: append six characters via six real input events, preserving the exact original source.
   await p.get_by_text('Soạn lời',exact=True).click()
   await p.get_by_label('Thêm công cụ soạn lời',exact=True).click()
   await p.get_by_label('Hiện mã thời gian (LRC)',exact=True).click()
   field=p.get_by_label('Lời bài hát dạng LRC',exact=True)
   assert await field.input_value()==lyrics
   await p.evaluate('()=>{window.record=true;window.B={maps:0,scans:0,rowsMapped:0,rowsScanned:0,splits:0}}')
   await field.focus();await field.press('Control+End');await field.press_sequentially('XYZ123',delay=10)
   await p.wait_for_timeout(300)
   assert await field.input_value()==lyrics+'XYZ123'
   out['typing']=await p.evaluate('()=>{window.record=false;return {...window.B}}')
   await p.get_by_label('Hoàn tác',exact=True).last.click();assert await field.input_value()==lyrics
   await p.get_by_role('tab').filter(has_text='Đồng bộ').click();await p.get_by_label(re.compile('^Measure lyric 0000')).wait_for()
   if check_end:
    # One explicit test-harness seek near the end, not an editor action. Observe the actual WebAudio element thereafter.
    await p.evaluate("""()=>{const el=window.media,desc=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
      window.programmaticSeeks=[];el.currentTime=el.duration-1.6;Object.defineProperty(el,'currentTime',{configurable:true,get(){return desc.get.call(el)},
        set(v){window.programmaticSeeks.push(v);return desc.set.call(el,v)}})}""")
    await p.wait_for_timeout(3100)
    end=await p.evaluate("()=>({position:media.currentTime,duration:media.duration,ended:media.ended,paused:media.paused,seeks:programmaticSeeks,editorOpen:!!document.querySelector('[aria-label^=\"Measure lyric\"]')})")
    out['naturalEnd']=end
    if check_end=='fixed':assert end['editorOpen'] and end['paused'] and end['position']>=end['duration']-0.15 and not end['seeks'],end
   print(json.dumps(out))
  except Exception as exc:
   print('BENCHMARK FAILURE',repr(exc),flush=True)
   raise
  finally:await browser.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('root',type=Path);a.add_argument('--chromium');a.add_argument('--kind',choices=['timed','untimed'],default='timed');a.add_argument('--rows',type=int,default=500);a.add_argument('--seconds',type=int,default=6);a.add_argument('--check-end',choices=['observe','fixed']);o=a.parse_args();asyncio.run(run(o.root.resolve(),o.chromium,o.kind,o.rows,o.seconds,o.check_end))
