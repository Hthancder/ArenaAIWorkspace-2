"""Manual session lifecycle with local PCM and a duplicate row."""
import os
import argparse,asyncio,base64,io,mimetypes,wave
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
async def main(a):
 root=a.export.resolve()
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  ctx=await b.new_context(viewport={'width':a.width,'height':844 if a.width>320 else 568},service_workers='block')
  await ctx.add_init_script("""const play=HTMLMediaElement.prototype.play;window.audioStarts=0;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:')){window.audio=this;window.audioStarts++;this.addEventListener('playing',()=>{window.initialTime??=this.currentTime},{once:true})}return play.apply(this,arguments)}""")
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname=='holysic.test':
    if u.path=='/seed':return await r.fulfill(body='fixture',content_type='text/html')
    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   return await r.abort()
  await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(12000);await p.goto('https://holysic.test/seed')
  data=io.BytesIO()
  with wave.open(data,'wb') as w:w.setnchannels(1);w.setsampwidth(1);w.setframerate(8000);w.writeframes(bytes([128])*8000*90)
  await p.evaluate("""async raw=>{const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0)),cache=await caches.open('holysic-offline-audio-v1'),downloads={};
    const queue=['Mùa cũ','Đường ven sông','Dư âm','Gió cuối ngày','Dư âm','Bên kia cầu'].map((title,i)=>({id:'itunes-queue-'+(i===4?2:i),title,artist:'An Hạ',source:'itunes',artworkUrl:'',durationSec:90}));
    queue.forEach((t,i)=>t._playerRow={key:'occ'+i,playlist:i===4?'Q':'P'});
    for(const t of queue){downloads[t.id]={track:t,localUri:'blob:previous',sizeBytes:bytes.length,downloadedAt:Date.now()};await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}))}
    localStorage.setItem('@holysic/downloads_v1',JSON.stringify(downloads));localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue,index:4,positionSec:37,shuffle:true,repeat:'ONE'}))}""",base64.b64encode(data.getvalue()).decode())
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  await p.add_init_script("const orig=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.blockStorage&&k==='@holysic/manual_sessions_v1')throw new DOMException('full','QuotaExceededError');return orig.call(this,k,v)}")
  await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click()
  tid=p.get_by_test_id
  label=lambda n:p.get_by_label(n,exact=True).last
  text=lambda n:p.get_by_text(n,exact=True).last
  async def shot(tag):
   await p.wait_for_timeout(450)
   if os.getenv('SHOT_DIR'):await p.screenshot(path=str(Path(os.environ['SHOT_DIR'])/(tag+str(a.width)+'.png')))
  async def shelf():return await p.evaluate("JSON.parse(localStorage.getItem('@holysic/manual_sessions_v1'))")
  try:
   await tid('mini-player').click()
   await label('Phát').click()
   await p.wait_for_function('window.audio&&!audio.paused&&audio.currentTime>36')
   await p.evaluate('window.first=audio;audio.playbackRate=0.5')
   await label('Hàng chờ').click()
   await shot('queue')
   await tid('sessions-queue').click()
   await label('Tên phiên').fill('Chuyến xe về nhà')
   await shot('save')
   await p.evaluate('window.blockStorage=true')
   await tid('session-save').click()
   await p.get_by_text('Chưa xác nhận',exact=False).wait_for()
   assert not await shelf()
   await p.evaluate('window.blockStorage=false')
   await tid('session-save').click()
   await tid('session-save').wait_for(state='detached')
   saved=(await shelf())['items'][0]
   assert saved['cursor']=='occ4' and saved['index']==4 and saved['queue'][4]['_playerRow']['playlist']=='Q'
   assert saved['shuffle'] and saved['repeat']=='ONE' and saved['positionSec']>=36
   assert await p.evaluate('first===audio&&!audio.paused&&audioStarts===1')
   if a.recover:
    await p.wait_for_function("id=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).savedSessionId===id",arg=saved['id'])
    await p.reload()
    mini=tid('mini-player')
    await mini.get_by_text('Dư âm',exact=True).wait_for()
    assert not await p.evaluate('audioStarts')
    assert await tid('home-saved-'+saved['id']).count()==0
    await mini.get_by_label('Phát',exact=True).click()
    await p.wait_for_function('window.audio&&!audio.paused&&audio.currentTime>41')
    await mini.get_by_label('Tạm dừng',exact=True).click()
    await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/manual_sessions_v1')).items[0].positionSec>40")
    updated=(await shelf())['items'][0]
    assert updated['id']==saved['id'] and updated['cursor']=='occ4' and updated['queue'][4]['_playerRow']['playlist']=='Q'
    assert abs(updated['positionSec']-await p.evaluate('audio.currentTime'))<1
    print('PASS paused cold start, same linked duplicate and continued clock')
    await p.evaluate("""()=>{const k='@holysic/manual_sessions_v1',s=JSON.parse(localStorage.getItem(k));
      s.items=[];s.revision++;localStorage.setItem(k,JSON.stringify(s))}""")
    await p.reload()
    await mini.get_by_text('Dư âm',exact=True).wait_for()
    await mini.get_by_label('Phát',exact=True).click()
    await p.wait_for_function('window.audio&&!audio.paused')
    await mini.get_by_label('Tạm dừng',exact=True).click()
    await p.wait_for_function("!JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).savedSessionId")
    assert not (await shelf())['items'] and not errors,errors
    print('PASS deleted owner never recreated')
    return
   if a.locate:
    await p.evaluate("""()=>{const k='@holysic/manual_sessions_v1',s=JSON.parse(localStorage.getItem(k)),row=s.items[0].queue[4];
      row.source='local';row.id='lf:Old/Chieu.wav';localStorage.setItem(k,JSON.stringify(s))}""")
    original=await shelf()
    await p.reload()
    await tid('home-saved-'+saved['id']).click()
    await tid('session-locate').click()
    async with p.expect_file_chooser() as chooser:
     await tid('session-import').click()
    await (await chooser.value).set_files({'name':'Ban-moi.wav','mimeType':'audio/wav','buffer':data.getvalue()})
    await text('Ban-moi.wav').click()
    await tid('session-link').wait_for()
    await shot('relink')
    await text('Hủy').click()
    assert await shelf()==original and not await p.evaluate('audioStarts')
    await text('Ban-moi.wav').click()
    await p.evaluate('window.blockStorage=true')
    await tid('session-link').click()
    await p.get_by_text('Chưa xác nhận',exact=False).wait_for()
    assert await shelf()==original
    await p.evaluate('window.blockStorage=false')
    await tid('session-link').click()
    await tid('session-link').wait_for(state='detached')
    fixed=(await shelf())['items'][0]
    assert fixed['queue'][4]['id']=='lf:Ban-moi.wav' and fixed['queue'][4]['_playerRow']==saved['queue'][4]['_playerRow']
    assert fixed['queue'][2]==saved['queue'][2] and fixed['positionSec']==original['items'][0]['positionSec']
    assert 'blob:' not in str(fixed) and not await p.evaluate('audioStarts')
    await tid('session-open').click()
    await tid('session-discard').click()
    await tid('session-back').wait_for(state='detached')
    assert not await p.evaluate('audioStarts') and not errors,errors
    print('PASS missing local file, import, cancel, disk failure, exact relink and paused open')
    return
   if a.direct:
    await p.add_init_script("""(()=>{
      const k='@holysic/playback_session_v1',prefs='@holysic/preferences_v1';
      const v=JSON.parse(localStorage.getItem(k));
      delete v.savedSessionId;v.index=1;v.cursor='occ1';v.positionSec=5;v.shuffle=false;v.repeat='OFF';
      localStorage.setItem(k,JSON.stringify(v));
      const settings=JSON.parse(localStorage.getItem(prefs));settings.resumeQueue=!sessionStorage.noResume;
      localStorage.setItem(prefs,JSON.stringify(settings));
      const origSet=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(window.diskFull&&k==='@holysic/playback_session_v1'&&JSON.parse(v).phase==='committed')
          throw new DOMException('full','QuotaExceededError');
        return origSet.call(this,k,v)
      };
    })()""")
    await p.reload()
    mini=tid('mini-player')
    await mini.get_by_text('Đường ven sông',exact=True).wait_for()
    await mini.get_by_label('Phát',exact=True).click()
    await p.wait_for_function('window.audio&&!audio.paused&&audio.currentTime>5')
    await p.evaluate("""()=>{window.a=audio;window.aStart=a.currentTime;
      const play=HTMLMediaElement.prototype.play;window.rejectStart=true;window.unmutedBeforeStop=false;
      const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'muted');
      Object.defineProperty(HTMLMediaElement.prototype,'muted',{...d,set(v){
        if(!v&&this!==window.a&&!a.paused)window.unmutedBeforeStop=true;d.set.call(this,v)
      }});
      HTMLMediaElement.prototype.play=function(){
        if(window.rejectStart&&this!==a&&this.src.startsWith('blob:'))return Promise.reject(new Error('blocked'));
        return play.apply(this,arguments)
      }
    }""")
    quick=tid('home-saved-play-'+saved['id'])
    await quick.scroll_into_view_if_needed()
    await shot('direct-home')
    await quick.click()
    await tid('session-discard').wait_for()
    await shot('direct-confirm')
    await text('Hủy').click()
    await tid('session-play').wait_for()
    await shot('direct-detail')
    assert await p.evaluate('audioStarts===1&&!a.paused')
    await tid('session-play').click()
    await tid('session-discard').click()
    await p.get_by_text('Nguồn chưa sẵn sàng',exact=False).wait_for()
    assert await p.evaluate('audioStarts===1&&!a.paused&&a.currentTime>aStart')
    print('PASS play denied and confirmation cancelled, primary uninterrupted')
    await p.evaluate('window.rejectStart=false;window.diskFull=true')
    await tid('session-play').click()
    await tid('session-discard').click()
    await p.get_by_text('Chưa xác nhận',exact=False).wait_for()
    assert await p.evaluate("!a.paused&&audio.paused&&!unmutedBeforeStop&&JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===1")
    print('PASS failed commit releases the muted candidate, preserves A')
    await p.evaluate('window.diskFull=false')
    await tid('session-discard').click()
    await tid('session-back').wait_for(state='detached')
    await mini.get_by_text('Dư âm',exact=True).wait_for()
    await p.wait_for_function('a.paused&&!audio.paused&&!audio.muted&&audio.volume>0')
    result=await p.evaluate("""()=>[audio.currentTime,unmutedBeforeStop,JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).cursor,audioStarts]""")
    assert abs(result[0]-saved['positionSec'])<1.5 and result[1:]==[False,'occ4',3],result
    await mini.get_by_label('Tạm dừng',exact=True).click()
    await p.wait_for_function('audio.paused')
    await mini.get_by_label('Phát',exact=True).click()
    await p.wait_for_function('!audio.paused')
    print('PASS resumed same second occurrence with no audible overlap, pause and play',result)
    await p.evaluate('sessionStorage.noResume="yes"')
    await p.reload()
    await quick.wait_for()
    assert await mini.count()==0
    await quick.click()
    await p.wait_for_function('window.audio&&!audio.paused&&!audio.muted&&audio.currentTime>37')
    assert await p.evaluate('audioStarts===1')
    assert not errors,errors
    print('PASS one tap with no old queue, no autoplay before intent')
    await p.evaluate("""()=>{const k='@holysic/manual_sessions_v1',b=JSON.parse(localStorage.getItem(k));
      const s=b.items[0],r=s.queue[s.index];
      Object.assign(r,{id:'radio-01234567-89ab-cdef-0123-456789abcdef',isLive:true,source:'radio',durationSec:0,title:'Đài thử'});
      s.positionSec=0;localStorage.setItem(k,JSON.stringify(b));
      const prefs='@holysic/preferences_v1',settings=JSON.parse(localStorage.getItem(prefs));
      settings.favoriteStations=[{...r,streamUrl:'https://holysic.test/station'}];
      localStorage.setItem(prefs,JSON.stringify(settings));
    }""")
    hits=[]
    async def station(route):
     hits.append(route.request.url)
     if len(hits)==1:return await route.fulfill(status=503,body='offline')
     return await route.fulfill(content_type='audio/wav',body=data.getvalue())
    await p.route('https://holysic.test/station',station)
    await p.reload()
    await quick.wait_for()
    assert not hits
    await quick.click()
    await p.get_by_text('Nguồn chưa sẵn sàng',exact=False).wait_for()
    assert await mini.count()==0 and len(hits)==1
    await tid('session-play').click()
    await mini.get_by_text('Đài thử',exact=True).wait_for()
    await mini.get_by_label('Tạm dừng',exact=True).wait_for()
    assert len(hits)==2 and 'streamUrl' not in (await shelf())['items'][0]['queue'][4]
    assert not errors,errors
    print('PASS favorite radio mock, 503 keeps owner, retry uses exact station without saving URL to shelf')
    return
   if a.transfer:
    await p.add_init_script("""(()=>{
      const key='@holysic/playback_session_v1';
      window.framesWritten={};
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(k===key){
          const data=JSON.parse(v);
          if(window.failPhase && data.phase===window.failPhase)throw new DOMException('full','QuotaExceededError');
          if(data.phase)window.framesWritten[data.phase]=data;
        }
        return set.call(this,k,v);
      };
      const v=JSON.parse(sessionStorage.getItem('reboot')||'null');
      if(v)localStorage.setItem(key,JSON.stringify(v));
    })()""")
    async def boot(frame,title):
     await p.evaluate('v=>sessionStorage.setItem("reboot",JSON.stringify(v))',frame)
     await p.reload()
     await tid('mini-player').get_by_text(title,exact=True).wait_for()
     await p.wait_for_timeout(300)
     assert not await p.evaluate('window.audioStarts')
    async def inspect():
     await tid('home-saved-'+saved['id']).click()
     await tid('session-open').click()
    async def resume():return await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))")
    baseline=await resume()
    baseline.pop('savedSessionId',None)
    baseline.update(index=1,cursor='occ1',positionSec=5,shuffle=False,repeat='OFF')
    await boot(baseline,'Đường ven sông')
    saved=(await shelf())["items"][0]
    await inspect()
    await p.evaluate("""()=>{const Original=window.Audio;
      window.Audio=function(){const el=new Original();Object.defineProperty(el,'oncanplay',{set(){}});return el};
      window.restoreAudio=()=>{window.Audio=Original};
    }""")
    await tid('session-discard').click()
    await text('Đang kiểm tra bài…').wait_for()
    await tid('session-back').click()
    await tid('session-discard').wait_for()
    assert (await resume())['index']==1 and not await p.evaluate('audioStarts')
    await p.evaluate('restoreAudio()')
    print('PASS cancel a stalled media probe')
    for fail in ['prepared','committed']:
     await p.evaluate('v=>window.failPhase=v',fail)
     await tid('session-discard').click()
     await p.get_by_text('Chưa xác nhận',exact=False).wait_for()
     assert (await resume())['index']==1 and not await p.evaluate('audioStarts')
     if fail=='committed':assert (await resume())['phase']=='restored'
    await p.evaluate('window.failPhase=null')
    await tid('session-discard').click()
    await tid('session-back').wait_for(state='detached')
    frames=await p.evaluate('window.framesWritten')
    assert 'savedSessionId' not in frames['prepared'] and frames['committed']['savedSessionId']==saved['id']
    assert frames['prepared']['cursor']=='occ1' and frames['committed']['cursor']=='occ4'
    for phase,title,index,offset in [('prepared','Đường ven sông',1,5),('committed','Dư âm',4,saved['positionSec'])]:
     await boot(frames[phase],title)
     row=await resume()
     assert row['index']==index and abs(row['positionSec']-offset)<.1 and row['shuffle']==(index==4)
     assert row['repeat']==('ONE' if index==4 else 'OFF')
    print('PASS disk failure and cold start from both captured checkpoints')
    original=await shelf()
    await p.evaluate("""()=>{const k='@holysic/manual_sessions_v1',s=JSON.parse(localStorage.getItem(k)),q=s.items[0].queue;
      q[0].source='local';q[0].id='lf:Missing/old.mp3';localStorage.setItem(k,JSON.stringify(s))}""")
    await boot(baseline,'Đường ven sông')
    await inspect()
    await tid('session-discard').click()
    await tid('session-accept').wait_for()
    await shot('missing')
    await text('Hủy').click()
    assert (await resume())['index']==1
    await tid('session-discard').click()
    await tid('session-accept').click()
    await tid('session-back').wait_for(state='detached')
    assert 'savedSessionId' not in await resume()
    assert (await resume())['index']==3 and (await resume())['cursor']=='occ4'
    assert len((await shelf())['items'][0]['queue'])==6 and not await p.evaluate('audioStarts')
    await p.evaluate("s=>localStorage.setItem('@holysic/manual_sessions_v1',JSON.stringify(s))",original)
    print('PASS missing local row, cancellation, then explicit partial restore preserving duplicate')
    # Corrupt the selected blob in the real Cache API. A remains usable, no trial play of B.
    await p.evaluate("""async()=>{const c=await caches.open('holysic-offline-audio-v1');
      await c.put('/__holysic_offline__/itunes-queue-2',new Response(new Uint8Array(12000),{headers:{'Content-Type':'audio/wav'}}))}""")
    await boot(baseline,'Đường ven sông')
    await tid('mini-player').get_by_label('Phát',exact=True).click()
    await p.wait_for_function('window.audio&&!audio.paused&&audio.currentTime>5')
    await p.evaluate('window.outgoing=audio;window.outgoingStart=audio.currentTime')
    await inspect()
    await tid('session-discard').click()
    await p.get_by_text('Không đọc được tệp',exact=False).wait_for()
    assert (await resume())['index']==1 and await p.evaluate('audioStarts===1&&audio===outgoing&&!outgoing.paused&&outgoing.currentTime>outgoingStart')
    await shot('corrupt')
    await tid('session-choose').click()
    await shot('choose')
    await tid('session-row-5').click()
    await tid('session-discard').click()
    await tid('session-back').wait_for(state='detached')
    await tid('mini-player').get_by_text('Bên kia cầu',exact=True).wait_for()
    assert (await resume())['index']==5 and (await resume())['positionSec']==0
    assert (await shelf())['items'][0]['cursor']=='occ4' and await p.evaluate('audioStarts===1&&outgoing.paused')
    print('PASS unreadable WAV, manual row choice, original cursor preserved')
    await p.evaluate("""()=>{const k='@holysic/manual_sessions_v1',s=JSON.parse(localStorage.getItem(k));s.items[0].positionSec=89.5;localStorage.setItem(k,JSON.stringify(s));
      const prefs='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(prefs));v.resumeQueue=false;localStorage.setItem(prefs,JSON.stringify(v))}""")
    await p.reload()
    await tid('home-saved-'+saved['id']).click()
    assert await tid('mini-player').count()==0
    await shot('ending')
    before=await resume()
    await tid('session-next').click()
    await tid('session-back').wait_for(state='detached')
    await tid('mini-player').get_by_text('Bên kia cầu',exact=True).wait_for()
    assert await resume()==before and not await p.evaluate('audioStarts')
    assert not await p.evaluate('Object.keys(window.framesWritten).length')
    assert not errors,errors
    print('PASS memory off, end-of-track next, no checkpoints or autoplay')
    return
   await p.add_init_script("""(()=>{const k='@holysic/playback_session_v1',v=JSON.parse(localStorage.getItem(k));delete v.savedSessionId;v.index=1;v.cursor='occ1';v.positionSec=5;v.shuffle=false;v.repeat='OFF';localStorage.setItem(k,JSON.stringify(v))})()""")
   await p.reload()
   await tid('mini-player').wait_for()
   await tid('mini-player').get_by_text('Đường ven sông',exact=True).wait_for()
   await tid('home-saved-'+saved['id']).wait_for(state='attached')
   if a.home:
    editor=label('Lối tắt và tuỳ chỉnh trang chủ')
    row=tid('home-saved-'+saved['id'])
    visibility=label('Nghe tiếp')
    await editor.click()
    await visibility.click()
    await visibility.evaluate("el=>el.scrollIntoView({block:'center'})")
    await shot('editor-sessions')
    await label('Hủy').click()
    await text('Bỏ thay đổi').click()
    await row.wait_for()
    await editor.click()
    await visibility.click()
    await text('Xong').click()
    await row.wait_for(state='detached')
    await p.reload()
    await tid('mini-player').wait_for()
    assert not await row.count()
    await p.get_by_role('tab',name='Thư viện',exact=True).click()
    await text('Lịch sử nghe').click()
    await tid('sessions-library').click()
    await label('Hiện Nghe tiếp ở Trang chủ').click()
    await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).homeLayout.showSessions===true")
    await tid('session-back').click()
    await p.get_by_role('tab',name='Trang chủ',exact=True).click()
    await row.wait_for()
    assert (await shelf())['items'][0]['id']==saved['id'] and not errors,errors
    print('PASS discard, save, reload, re-enable from library, saved row retained')
    return
   await p.get_by_role('tab',name='Thư viện',exact=True).click()
   await text('Lịch sử nghe').click()
   await tid('sessions-library').click()
   await tid('saved-'+saved['id']).last.click()
   if a.auto:
    await tid('session-back').click()
    assert not (await shelf()).get('autoKeep')
    await tid('session-auto').click()
    await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/manual_sessions_v1')).autoKeep===true")
    await shot('auto-settings')
    # Failing to save must leave the old paused queue intact.
    await p.evaluate('window.blockStorage=true')
    await tid('saved-play-'+saved['id']).last.click()
    await p.get_by_text('Chưa xác nhận',exact=False).wait_for()
    assert len((await shelf())['items'])==1
    await tid('mini-player').get_by_text('Đường ven sông',exact=True).wait_for()
    await p.evaluate('window.blockStorage=false')
    await tid('session-play').click()
    await tid('session-back').wait_for(state='detached')
    await p.wait_for_function("window.audio&&!audio.paused&&!audio.muted&&audio.currentTime>41")
    await tid('mini-player').get_by_label('Tạm dừng',exact=True).click()
    await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/manual_sessions_v1')).items.some(x=>x.cursor==='occ4'&&x.paused&&x.positionSec>40)")
    book=await shelf()
    assert len(book['items'])==2
    assert abs(next(x for x in book['items'] if x['cursor']=='occ4')['positionSec']-await p.evaluate('audio.currentTime'))<1
    old=next(x for x in book['items'] if x.get('automatic'))
    assert old['cursor']=='occ1' and old['positionSec']==5
    assert next(x for x in book['items'] if x['id']==saved['id'])['index']==4
    await tid('sessions-library').click()
    await shot('auto-shelf')
    await tid('saved-'+old['id']).last.click()
    await text('Ghim phiên').click()
    await text('Bỏ ghim').wait_for()
    first=(await shelf())['items'][0]
    assert first['id']==old['id'] and not first.get('automatic') and first['pinned']
    assert not errors,errors
    print('PASS auto switch, precise linked pause, promote to manual')
    return
   await tid('session-rename').click()
   await label('Tên phiên').fill('Đường về nhà')
   await text('Đổi tên').click()
   await text('Ghim phiên').click()
   await text('Bỏ ghim').wait_for()
   assert (await shelf())['items'][0]['name']=='Đường về nhà'
   await shot('detail')
   await tid('session-open').click()
   await text('Hủy').click()
   assert not await p.evaluate('audioStarts')
   await tid('session-open').click()
   await text('Đường ven sông').wait_for()
   await shot('switch')
   if a.width==390:
    await p.evaluate('window.blockStorage=true')
    await text('Cất và chuyển').click()
    await p.get_by_text('Chưa xác nhận',exact=False).wait_for()
    assert len((await shelf())['items'])==1
    assert await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===1&&!audioStarts")
    await p.evaluate('window.blockStorage=false')
    await text('Cất và chuyển').click()
   else:
    await tid('session-discard').click()
   await tid('session-back').wait_for(state='detached')
   await shot('paused')
   assert len((await shelf())['items'])==(2 if a.width==390 else 1)
   if a.width==390:
    outgoing=(await shelf())['items'][1]
    assert outgoing['index']==1 and outgoing['cursor']=='occ1' and outgoing['positionSec']==5
   assert not await p.evaluate('audioStarts')
   await p.wait_for_function("""()=>{let s=JSON.parse(localStorage.getItem('@holysic/playback_session_v1'));return s.index===4 && s.shuffle && s.repeat==='ONE' && s.queue[s.index]._playerRow.key==='occ4'}""")
   await tid('mini-player').click()
   if a.width==390:
    bar=label('Tiến độ bài hát')
    await bar.wait_for()
    await p.wait_for_timeout(550)
    rect=await bar.bounding_box()
    await p.mouse.click(rect['x']+rect['width']*.72,rect['y']+rect['height']/2)
    await p.wait_for_timeout(450)
   elif a.width==375:
    await label('Bài trước').click()
   await label('Phát').click()
   await p.wait_for_function('window.audio&&!audio.paused&&audio.currentTime>0.1')
   await p.wait_for_function('Number.isFinite(window.initialTime)')
   pos=await p.evaluate('audio.currentTime')
   assert (60<pos<69 if a.width==390 else pos<2 if a.width==375 else abs(pos-saved['positionSec'])<1.5),pos
   first=await p.evaluate('window.initialTime')
   assert (60<first<69 if a.width==390 else first<1 if a.width==375 else abs(first-saved['positionSec'])<1),first
   assert await p.evaluate('audioStarts===1')
   assert not errors,errors
   print('PASS',a.width,saved['positionSec'],saved['cursor'],pos)
  except Exception:
   await shot('fail')
   print(errors,(await p.locator('body').inner_text())[-520:])
   raise
  finally:await b.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--home',action='store_true');a.add_argument('--recover',action='store_true');a.add_argument('--locate',action='store_true');a.add_argument('--auto',action='store_true');a.add_argument('--direct',action='store_true');a.add_argument('--transfer',action='store_true');a.add_argument('--chromium',default='/tmp/chromium');a.add_argument('--width',type=int,default=390);asyncio.run(main(a.parse_args()))
