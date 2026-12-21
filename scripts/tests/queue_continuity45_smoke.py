"""Real mini-player → lyrics → queue across natural advance and layout. All media is synthetic local data."""
import argparse,asyncio,base64,mimetypes,math,io,wave
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import HOST,COVER,SEED
TITLES=['Đường về nhà','Qua mùa yên','Tán cây xưa','Nắng cuối ngày','Gió mỏng',
  'Mưa qua phố','Nước chảy êm','Hẹn tháng tư','Mưa qua phố','Ào ngoài hiên',
  'Mai lại về','Những ngày chậm','Chiều bên hồ','Sáng tháng năm','Dốc quen','Hiên cũ',
  'Khoảng trời riêng','Buổi chiều mùa hạ','Ngàn ngọn đèn','Tựa lưng vào gió','Lau qua cửa']
def audio():
    rate=8000
    buffer=io.BytesIO()
    with wave.open(buffer,'wb') as w:
        w.setnchannels(1);w.setsampwidth(2);w.setframerate(rate)
        w.writeframes(b''.join(int(170*math.sin(2*math.pi*233*i/rate)).to_bytes(2,'little',signed=True) for i in range(rate*37)))
    return base64.b64encode(buffer.getvalue()).decode()
async def player(browser,root,width,*,duplicate=False):
  ctx=await browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},
     has_touch=True,service_workers='block',locale='vi-VN')
  await ctx.add_init_script("""window.starts=0;const play=HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
    window.song=this;starts++;}return play.apply(this,arguments)};""")
  p=await ctx.new_page();p.set_default_timeout(14000)
  err=[];p.on('pageerror',lambda e:err.append(str(e)))
  async def route(r):
    u=urlsplit(r.request.url)
    if u.hostname==urlsplit(HOST).hostname:
      if u.path=='/seed':return await r.fulfill(content_type='text/html',body='<title>seed</title>')
      f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
      if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    if u.hostname==COVER:
      return await r.fulfill(body=art[int(Path(u.path).stem)%5],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
    await r.abort()
  await ctx.route('**/*',route)
  await p.goto(HOST+'/seed')
  wav=audio()
  art=[base64.b64decode(s) for s in await p.evaluate(SEED,[len(TITLES),wav])]
  await p.evaluate("""async ([names,b64])=>{
    const put=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
    const files=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
    const b=Uint8Array.from(atob(b64),x=>x.charCodeAt(0));
    const cache=await caches.open('holysic-offline-audio-v1');
    const queue=Object.values(files).map((d,i)=>{
      Object.assign(d.track,{title:names[i],durationSec:37,artist:i===5||i===8?'Ngân Hà':['Trúc','Lam','Mộc','Ngân Hà','Mi'][i%5],
        album:i===5?'Studio':i===8?'Mộc':'Bên kia hồ'});
      d.sizeBytes=b.length;return d.track;
    });
    for(const row of queue) await cache.put('/__holysic_offline__/'+row.id,new Response(b,{headers:{'Content-Type':'audio/wav'}}));
    put('preferences',{onboarded:true,themeMode:'dark',language:'vi',minimalHintSeen:true,launchAnimation:'off',
      autoPlaySimilar:false,playerStyle:'FLAGSHIP',resumeQueue:true,jukeboxMode:'off',crossfadeSec:0,aiDjEnabled:false});
    put('downloads',files);
    put('playback_session',{queue,index:3,positionSec:0,shuffle:false,repeat:'OFF'});
    const id=queue[3].id;
    put('lyrics_index',{[id]:{kind:'override',provider:'User',synced:true,lines:2,fp:'nắngcuốingày|ngânhà|9',savedAt:1}});
    localStorage.setItem('@holysic/lyrics_v1/'+id,JSON.stringify({trackId:id,provider:'User',synced:true,wordSynced:false,
      lines:[{id:'line-open',text:'Cơn gió qua thềm',startSec:1,endSec:11,endEstimated:false},
             {id:'line-close',text:'Nắng cuối ngày',startSec:12,endSec:19,endEstimated:false}]}));
  }""",[TITLES,wav])
  if duplicate:
    await p.evaluate("""()=>{
      const key='@holysic/playback_session_v1', saved=JSON.parse(localStorage.getItem(key));
      saved.queue[16]=saved.queue[3];localStorage.setItem(key,JSON.stringify(saved));
    }""")
  await p.goto(HOST)
  open_=p.get_by_test_id('mini-player-open')
  await (open_ if await open_.is_visible() else p.get_by_test_id('mini-player')).tap()
  await p.get_by_label('Phát',exact=True).last.tap()
  await p.wait_for_function('window.song && !song.paused && song.currentTime>.2')
  return ctx,p,err

async def before(b,a):
  ctx,p,err=await player(b,a.root.resolve(),320)
  tag=p.get_by_test_id; label=lambda s:p.get_by_label(s,exact=True).last
  try:
    await label('Lời nhạc').tap()
    await tag('lyrics-page').wait_for()
    await label('Hàng chờ').tap()
    list_=tag('queue-tracks')
    await list_.wait_for()
    await p.screenshot(path=a.out/'r44-queue-open.png')
    await p.get_by_text('Xong',exact=True).last.tap()
    await list_.wait_for(state='detached')
    assert not await tag('lyrics-page').count()
    print('REPRO Xong from queue loses the preceding lyrics pane',flush=True)
    await label('Hàng chờ').tap()
    await list_.wait_for()
    await list_.evaluate('el=>el.scrollTop=el.scrollHeight')
    await tag('queue-return-now').wait_for()
    pos=await list_.evaluate('el=>el.scrollTop')
    assert pos>400,pos
    await p.screenshot(path=a.out/'r44-queue-browse.png')
    await p.evaluate('window.original=song;song.currentTime=song.duration-.08')
    await p.wait_for_function('song!==original && !song.paused')
    await p.wait_for_timeout(460)
    nowpos=await list_.evaluate('el=>el.scrollTop')
    assert nowpos<pos-100,(pos,nowpos)
    assert not err,err
    print('REPRO natural advance while browsing jumps viewport',pos,'→',nowpos,flush=True)
  finally:await ctx.close()

async def after(b,a,case):
  width=390 if case=='wide' else 320
  ctx,p,err=await player(b,a.root.resolve(),width)
  tag=p.get_by_test_id
  label=lambda s:p.get_by_label(s,exact=True).last
  queue=tag('queue-tracks')
  opts=tag('queue-options')
  now=tag('queue-return-now')
  chosen=tag('queue-select-upcoming')
  def photo(name):
      return p.screenshot(path=a.out/f'{case}-{width}-{name}.png',timeout=13000)
  async def no_jump():
      assert await p.evaluate('song===sameMedia&&!song.paused && starts===sameStarts')
  try:
    await p.evaluate('window.sameMedia=song;window.sameStarts=starts;window.beforeOpen=song.currentTime')
    await label('Lời nhạc').tap()
    await tag('lyrics-page').wait_for()
    await label('Hàng chờ').tap()
    await chosen.wait_for()
    await p.get_by_text('Xong',exact=True).last.tap()
    await expect(tag('lyrics-page')).to_be_visible()
    await expect(queue).to_have_count(0)
    await no_jump()
    await photo('return-lyrics')
    await label('Hàng chờ').tap()
    await queue.wait_for()
    await expect(label('Tìm trong hàng chờ')).to_be_visible()
    await expect(chosen).to_be_visible()
    await expect(label('Lưu playlist')).to_have_count(0)
    await expect(label('Xem trước xoá 17 bài sau')).to_have_count(0)
    await photo('open')
    await opts.tap()
    await expect(label('Lưu playlist')).to_be_visible()
    await expect(label('Xem trước xoá 17 bài sau')).to_be_visible()
    await photo('secondary-tools')
    await label('Xem trước xoá 17 bài sau').tap()
    await expect(label('Xác nhận xoá 17 bài sau')).to_be_visible()
    await p.get_by_text('Huỷ',exact=True).last.tap()
    await expect(label('Xác nhận xoá 17 bài sau')).to_have_count(0)
    await expect(p.get_by_text('4/21 · còn 17 bài',exact=True)).to_be_visible()
    await no_jump()
    await queue.evaluate('el=>el.scrollTop=el.scrollHeight')
    await expect(now).to_contain_text('Nắng cuối ngày')
    initial=await queue.evaluate('el=>el.scrollTop')
    assert initial>400,initial
    if case=='text':
      await now.evaluate("""el=>{
        for(const n of el.querySelectorAll('[dir=auto]')){
          if(!n.textContent.trim()||getComputedStyle(n).fontFamily.includes('Ionicons'))continue;
          n.style.fontSize=2*parseFloat(getComputedStyle(n).fontSize)+'px';
        }
      }""")
      box=await now.bounding_box();rail=await queue.bounding_box()
      assert box and rail and box['x']>=0 and box['x']+box['width']<=width+1 and rail['height']>70,(box,rail)
      await photo('text')
    await p.evaluate('song.currentTime=song.duration-.08')
    await p.wait_for_function('song!==sameMedia && !song.paused')
    await expect(now).to_contain_text('Gió mỏng')
    await expect(now).to_contain_text('5/21')
    position=await queue.evaluate('el=>el.scrollTop')
    assert abs(position-initial)<90,(initial,position)
    assert await p.evaluate('song.currentTime>.05&&!song.paused')
    await photo('browsing')
    if case!='wide':
      await p.set_viewport_size({'width':844,'height':390})
      await expect(now).to_contain_text('Gió mỏng')
      assert await queue.evaluate('el=>el.scrollTop')>430
      await photo('landscape')
    await now.press('Enter')
    await expect(now).to_have_count(0)
    await expect(p.get_by_role('button',name='Xong',exact=True).last).to_be_focused()
    await expect(tag('queue-row-4')).to_be_in_viewport(ratio=.8)
    await photo('back-to-playing')
    await label('Tìm trong hàng chờ').tap()
    field=label('Tìm bài trong hàng chờ')
    await field.fill('mua qua pho')
    await label('Kết quả tiếp theo').tap()
    await expect(tag('queue-match-details')).to_contain_text('Mộc')
    assert await p.evaluate('!song.paused')
    if case=='wide':
      await label('Đóng tìm trong hàng chờ').tap()
      await opts.tap()
      await label('Lưu playlist').tap()
      await p.wait_for_function("""()=>[...JSON.parse(localStorage.getItem('@holysic/playlists_v1')||'[]')].some(x=>x.tracks?.length===21)""")
      assert await p.evaluate('!song.paused')
    assert not err,err
    print('PASS',case,width,'lyrics pane restored, actual natural advance, browse',initial,'→',position,
        'then returned to exact current slot, search and secondary actions work',flush=True)
  except:
    await photo('failure')
    print('FAIL',case,width,err,flush=True)
    raise
  finally:await ctx.close()

async def main(a):
  a.out.mkdir(parents=True,exist_ok=True)
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    for case in a.cases:
      if case=="before":await before(b,a)
      else:await after(b,a,case)
    await b.close()

if __name__=='__main__':
  p=argparse.ArgumentParser()
  p.add_argument('root',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True);p.add_argument('--cases',nargs='+',default=['compact','wide','text'])
  asyncio.run(main(p.parse_args()))
