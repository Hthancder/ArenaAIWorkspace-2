"""320px production editor, real cached PCM and 2,000 timed lines; all external traffic blocked."""
import argparse,asyncio,base64,io,mimetypes,wave
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
HOST='https://holysic.test';ID='itunes-982101';TRACK='Range editor WAV'
async def run(root,exe):
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(executable_path=exe,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  ctx=await browser.new_context(viewport={'width':320,'height':730},service_workers='block')
  await ctx.add_init_script("const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.media=this;return play.apply(this,arguments)};")
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname!='holysic.test':return await r.abort()
   if u.path=='/seed':return await r.fulfill(content_type='text/html',body='seed')
   f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   return await r.fulfill(status=404,body='')
  await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(20000)
  try:
   await p.goto(HOST+'/seed')
   buf=io.BytesIO()
   with wave.open(buf,'wb') as w:w.setnchannels(1);w.setsampwidth(1);w.setframerate(8000);w.writeframes(bytes([128])*8000*120)
   lyrics='[ar:Fixture]\r\n[x-meta:  keep 🎵 ]\r\n'+'\r\n'.join(f'[00:10.235]<00:10.777>L{i:04d}  ' for i in range(1,2001))+'\r\n'
   wanted=lyrics.replace('[00:10.235]<00:10.777>L1999','[00:10.335]<00:10.877>L1999').replace('[00:10.235]<00:10.777>L2000','[00:10.335]<00:10.877>L2000')
   t=dict(id=ID,title=TRACK,artist='Fixture',artworkUrl='',source='itunes',durationSec=120)
   await p.evaluate("""async([t,txt,b64])=>{localStorage.setItem('@holysic/lyrics_draft_v1/'+t.id,txt);
    const arr=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));localStorage.setItem('@holysic/downloads_v1',JSON.stringify({[t.id]:{track:t,localUri:'blob:expired',sizeBytes:arr.length,downloadedAt:Date.now()}}));
    await(await caches.open('holysic-offline-audio-v1')).put('/__holysic_offline__/'+t.id,new Response(arr,{headers:{'Content-Type':'audio/wav'}}));}""",[t,lyrics,base64.b64encode(buf.getvalue()).decode()])
   await p.goto(HOST);await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
   await ctx.set_offline(True);await p.get_by_placeholder('Bài hát, nghệ sĩ, album…',exact=True).fill(TRACK)
   await p.get_by_test_id('search-device-download').get_by_text(TRACK,exact=True).click();await p.wait_for_function('window.media?.currentTime>0.1')
   if await p.get_by_label('Thu nhỏ trình phát',exact=True).is_visible():await p.get_by_label('Thu nhỏ trình phát',exact=True).click()
   await p.get_by_label('Tuỳ chọn '+TRACK,exact=True).click();await p.get_by_text('Lời bài hát…',exact=True).click();await p.get_by_text('Soạn lời',exact=True).click()
   await p.get_by_label('Thêm công cụ soạn lời',exact=True).click();await p.get_by_label('Hiện mã thời gian (LRC)',exact=True).click()
   field=p.get_by_label('Lời bài hát dạng LRC',exact=True)
   await p.wait_for_function("el=>el.value.includes('L2000')",arg=await field.element_handle())
   before=await p.evaluate("""()=>{const el=window.media,d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');window.seeks=[];
    Object.defineProperty(el,'currentTime',{configurable:true,get(){return d.get.call(el)},set(v){window.seeks.push(v);return d.set.call(el,v)}});return el.currentTime;}""")
   get=lambda k:p.get_by_test_id('lyric-range-'+k)
   await get('toggle').click();await get('from').fill('1999');await get('to').fill('2000');await get('preview').click()
   await p.get_by_text('2 dòng sẽ thay đổi',exact=True).wait_for()
   assert await field.input_value()==lyrics.replace('\r\n','\n')
   assert await p.evaluate("()=>!JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')['itunes-982101']")
   await get('offset').fill('-.1');assert not await get('apply').count()
   await get('offset').fill('+0,100');await get('preview').click()
   box=await get('apply').bounding_box();assert box['x']>=0 and box['x']+box['width']<=321,box
   await get('apply').click();assert await field.input_value()==wanted.replace('\r\n','\n')
   await p.get_by_label('Hoàn tác',exact=True).last.click();assert await field.input_value()==lyrics.replace('\r\n','\n')
   await p.get_by_label('Làm lại',exact=True).last.click();assert await field.input_value()==wanted.replace('\r\n','\n')
   assert not await p.evaluate('window.seeks.length') and await p.evaluate("!media.paused && media.currentTime>"+str(before))
   assert await p.evaluate("()=>!JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')['itunes-982101']")
   await p.get_by_label('Lưu lời',exact=True).click()
   await p.wait_for_function("""txt=>{const id='itunes-982101',r=JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')[id];return r&&JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+(r.bodyId||id))||'{}').editText===txt}""",arg=wanted)
   print('PASS: 320px, 2,000 timed lines, range preview has no effect, stale preview invalidates, one Apply/Undo/Redo, original audio advances without seek, only explicit Save commits exact CRLF + millisecond word/line timestamps.')
  finally:await browser.close()
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium',default='/tmp/chromium');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium))
