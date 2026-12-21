"""Ordinary Library day replay, no AI setup/traffic: local duplicates, chosen order and explicit append."""
import argparse,asyncio,base64,mimetypes
from ordinary_search_browser_smoke import wav
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
async def run(root,exe,empty):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
  ctx=await b.new_context(viewport={'width':320,'height':710},timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
  p=await ctx.new_page();p.set_default_timeout(10000);out=[];errs=[];p.on('pageerror',lambda e:errs.append(str(e)))
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname=='holysic.test':
    if u.path=='/seed':return await r.fulfill(content_type='text/html',body='seed')
    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   out.append(r.request.url);await r.abort()
  await ctx.route('**/*',route)
  await ctx.add_init_script("const f=HTMLMediaElement.prototype.play;window.audioUrls=[];HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.replayFixtureMedia=this;window.audioUrls.push(String(this.currentSrc||this.src).slice(0,100));return f.apply(this,arguments)}")
  await p.goto('https://holysic.test/seed')
  day=await p.evaluate("""()=>{const d=new Date();d.setDate(d.getDate()-1);d.setHours(12,0,0,0);
   const track=(id,title)=>({id:'itunes-fixture-'+id,title,artist:'Replay Artist',artworkUrl:'',source:'itunes',durationSec:100});
   const a=track('a','Private replay A'),b=track('b','Private replay B'),c={...track('c','History control'),artist:'Control artist'};
   const events=[a,b,a].map((track,i)=>({id:'day-event-'+i,track,playedAt:d.getTime()+60000*i,listenedSec:80}));
   localStorage.setItem('@holysic/history_v1',JSON.stringify(events.reverse()));
   localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue:[c],index:0,positionSec:8,shuffle:false,repeat:'OFF'}));
   return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}""")
  if empty:
   await p.evaluate("""async raw=>{localStorage.removeItem('@holysic/playback_session_v1');const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0)), cache=await caches.open('holysic-offline-audio-v1'), map={};for(const {track} of JSON.parse(localStorage.getItem('@holysic/history_v1'))){map[track.id]={track,localUri:'blob:old',sizeBytes:bytes.length,downloadedAt:Date.now()};await cache.put('/__holysic_offline__/'+track.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));}localStorage.setItem('@holysic/downloads_v1',JSON.stringify(map));}""",base64.b64encode(wav()).decode())
  await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click()
  await p.get_by_role('tab',name='Thư viện',exact=True).click();await p.get_by_text('Lịch sử nghe',exact=True).last.click()
  tid=p.get_by_test_id;await tid('library-day-replay').click()
  await tid('journal-date').click();await tid('replay-date').fill('2025-02-31');await tid('replay-load').click();await p.get_by_text('Ngày không hợp lệ. Nhập dạng YYYY-MM-DD.',exact=True).wait_for()
  await tid('replay-date').fill(day);await tid('replay-load').click();await tid('journal-replay').click()
  await tid('replay-pick-2').wait_for();assert not await tid('replay-review').is_enabled()
  await tid('replay-pick-2').click();await tid('replay-pick-0').click();await tid('replay-pick-1').click()
  await tid('replay-review').click()
  review=await tid('replay-panel').inner_text()
  assert review.index('1. Private replay A')<review.index('2. Private replay B')<review.index('3. Private replay A'),review
  # Another tab deletes a reviewed event. No queue change on open/review/invalidation.
  second=await ctx.new_page();await second.goto('https://holysic.test/seed')
  saved=await second.evaluate("localStorage.getItem('@holysic/history_v1')")
  await second.evaluate("()=>{const k='@holysic/history_v1';localStorage.setItem(k,JSON.stringify(JSON.parse(localStorage.getItem(k)).slice(1)))}")
  await tid('replay-add').wait_for(state='detached');assert not await tid('replay-done').count()
  await second.evaluate("s=>localStorage.setItem('@holysic/history_v1',s)",saved)
  await second.close();await p.wait_for_timeout(100)
  await tid('replay-close').click();await tid('journal-replay').click();await tid('replay-pick-2').click();await tid('replay-pick-0').click();await tid('replay-pick-1').click();await tid('replay-review').click()
  audio=await p.evaluate('window.audioUrls.length');await tid('replay-add').click();await tid('replay-done').wait_for()
  assert await p.evaluate('window.audioUrls.length')==audio,await p.evaluate('window.audioUrls')
  assert not any('Private replay' in unquote(u).replace('+',' ') or 'dj.invalid' in u for u in out) and not errs,(out,errs)
  assert not await tid('replay-add').count()
  if empty:
   # Sessions 06 now owns a paused mini player on the first append. No lyric lookup
   # or audio on confirmation, on return, on a network change or on a cold restart.
   mini=tid('mini-player')
   play=mini.get_by_label('Phát',exact=True)
   await play.wait_for();await tid('replay-close').click();await tid('journal-back').click()
   await play.wait_for();await ctx.set_offline(True);await p.wait_for_timeout(250)
   await ctx.set_offline(False);await p.wait_for_timeout(350)
   assert await p.evaluate('window.audioUrls.length')==audio
   assert not any('Private replay' in unquote(u).replace('+',' ') for u in out),out
   await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'null')?.queue?.length===3")
   await p.reload();await play.wait_for();await p.wait_for_timeout(350)
   assert not any('Private replay' in unquote(u).replace('+',' ') for u in out),out
   assert not await p.evaluate('window.audioUrls.length')
   await ctx.set_offline(True);await play.click()
   await p.wait_for_function("window.audioUrls.some(x=>x.startsWith('blob:'))")
   await p.wait_for_function("window.replayFixtureMedia&&!window.replayFixtureMedia.paused&&window.replayFixtureMedia.currentTime>0")
   print('PASS: from an empty queue, replay stays silent on add/close. One explicit mini player tap plays the queued cached WAV after restart.');await b.close();return
  await tid('replay-close').click();await tid('journal-back').click()
  await p.get_by_text('History control',exact=True).last.click();await p.get_by_label('Hàng chờ',exact=True).last.click()
  for i,title in enumerate(['History control','Private replay A','Private replay B','Private replay A'],1):await p.get_by_label(f'Xoá {title} khỏi hàng chờ, vị trí {i}',exact=True).wait_for()
  assert not any('Private replay' in unquote(u).replace('+',' ') or 'dj.invalid' in u for u in out) and not errs,(out,errs)
  print('PASS ordinary Library: invalid date, no default selection, three local occurrences with duplicate A, chronological review and one queue-only append with no player or AI request.')
  await b.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium',default='/tmp/chromium');a.add_argument('--empty',action='store_true');v=a.parse_args();asyncio.run(run(v.export.resolve(),v.chromium,v.empty))
