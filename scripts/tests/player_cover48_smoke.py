"""Genuine main Player cover hand-off with local WAV and held image fixtures.

python scripts/tests/player_cover48_smoke.py WEB_EXPORT OUT --chromium PATH
No network, provider calls or native-device claims.
"""
import argparse,asyncio,base64,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SEED,pcm,HOST

async def run(b,app,out,base=False,reduce=False,natural=False,stale=False,style='FLAGSHIP'):
  ctx=await b.new_context(viewport={'width':390,'height':844},has_touch=True,service_workers='block',
    reduced_motion='reduce' if reduce else 'no-preference')
  p=await ctx.new_page()
  p.set_default_timeout(14000)
  awaited=asyncio.Event(); permit=asyncio.Event()
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  await p.add_init_script("""const f=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.music=this;return f.apply(this,arguments)};""")
  async def route(r):
    u=urlsplit(r.request.url)
    if u.hostname=='listen.invalid':
      if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
      f=(app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
      if f.is_relative_to(app) and f.is_file():
        return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    if u.hostname=='covers.invalid':
      i=int(Path(u.path).stem)
      if i==1:
        awaited.set()
        try: await asyncio.wait_for(permit.wait(),45)
        except TimeoutError: return await r.abort()
      if i==2:return await r.fulfill(status=404,headers={'Access-Control-Allow-Origin':'*'})
      return await r.fulfill(body=arts[i],content_type='image/png',headers={'Access-Control-Allow-Origin':'*'})
    return await r.abort()
  await ctx.route('**/*',route)
  await p.goto(HOST+'/seed')
  arts=[base64.b64decode(v) for v in await p.evaluate(SEED,[5,pcm()])]
  await p.evaluate("""async style=>{
    const key='@holysic/playback_session_v1', data=JSON.parse(localStorage.getItem(key)),
      d=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
    data.queue.splice(2,1,{...d['itunes-r20-2'].track,_playerRow:{key:'last',playlist:'p1'}});
    const cache=await caches.open('holysic-offline-audio-v1'), full=await cache.match('/__holysic_offline__/itunes-r20-1');
    await cache.put('/__holysic_offline__/itunes-r20-2',full);
    localStorage.setItem(key,JSON.stringify(data));
    const k='@holysic/preferences_v1', prefs=JSON.parse(localStorage.getItem(k));
    localStorage.setItem(k,JSON.stringify({...prefs,playerStyle:style,musicVideo:false,fullCoverEffect:'both',autoPlaySimilar:false,minimalHintSeen:true}));
  }""",style)
  await p.goto(HOST+'/',wait_until='domcontentloaded')
  await p.get_by_text('Bỏ qua',exact=True).click()
  await p.get_by_test_id('mini-player').click()
  tag=p.get_by_test_id
  scope=tag('full-transport')
  art=tag('full-cover-art')
  await p.get_by_label('Thu nhỏ trình phát',exact=True).wait_for()
  async def shot(name):
    await p.screenshot(path=out/(('base' if base else 'new')+('-reduce' if reduce else '-stale' if stale else '-natural' if natural else '')+'-'+name+'.png'))
  lab=lambda label:p.get_by_label(label,exact=True).last
  dlg=p.get_by_role('dialog').last
  key='liquid-sleeve' if style=='LIQUID' else 'player-sleeve'
  if style=='LIQUID':await expect(tag('liquid-lens')).to_be_visible()
  pending=tag(key+'-matte')
  displayed=tag(key+'-image')
  await lab('Phát').tap()
  await p.wait_for_function('window.music&&!music.paused&&music.currentTime>.2')
  await p.evaluate('window.oldMusic=music')
  await p.wait_for_timeout(960)
  await shot('A')
  if natural:await p.evaluate('music.currentTime=music.duration-.19')
  else:await lab('Bài tiếp').tap()
  await p.wait_for_function('music!==oldMusic&&!music.paused')
  await expect(p.get_by_text('Những ngày xưa',exact=True).last).to_be_visible()
  await asyncio.wait_for(awaited.wait(),5)
  await p.wait_for_timeout(350)
  await shot('waiting')
  if base:
    record=await dlg.evaluate("""el=>[...el.querySelectorAll('img')].filter(x=>x.getAttribute('src')?.includes('covers.invalid/1.png')).map(x=>[x.complete,x.naturalWidth])""")
    print('R46 held B digest',record,'actual media advancing',round(await p.evaluate('music.currentTime'),2),flush=True)
    permit.set()
    await ctx.close()
    return
  await expect(pending).to_be_visible()
  await expect(displayed).to_have_css('opacity','0')
  if not reduce and not stale and not natural:
    await p.set_viewport_size({'width':844,'height':390})
    await expect(pending).to_be_visible()
    await shot('waiting-wide')
  if stale:
    await lab('Bài tiếp').tap()
    await expect(p.get_by_text('Con đường ven biển',exact=True).last).to_be_visible()
    permit.set()
    await expect(tag(key+'-unavailable')).to_be_visible()
    await expect(pending).to_have_count(0)
    await expect(displayed).to_have_count(0)
    await shot('C-no-art')
    assert not errors,errors
    await ctx.close()
    print('PASS rapid skip and late decode/404',flush=True)
    return
  await p.evaluate("""key=>{
    window.trans=[];window.startAt=music.currentTime;window.stable=music;
    const start=performance.now();function sample(){
      const el=document.querySelector('[data-testid="'+key+'-image"]');
      if(el)trans.push(+getComputedStyle(el).opacity);
      if(performance.now()-start<900)requestAnimationFrame(sample);
    }requestAnimationFrame(sample)
  }""",key)
  permit.set()
  await expect(pending).to_have_count(0)
  await expect(displayed).to_have_css('opacity','1')
  await p.wait_for_timeout(540)
  intermediate=await p.evaluate('new Set(trans.filter(x=>x>0.01&&x<.99)).size')
  assert intermediate==0 if reduce else intermediate>=2,intermediate
  assert await p.evaluate('music===stable&&!music.paused&&music.currentTime>startAt+.42')
  assert not errors,errors
  print('PASS', 'reduce' if reduce else 'natural' if natural else 'manual',style,'intermediate',intermediate,'same audio',flush=True)
  await shot('B')
  await ctx.close()

async def main(a):
  a.out.mkdir(parents=True,exist_ok=True)
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu','--autoplay-policy=no-user-gesture-required'])
    for c in a.case:
      await run(b,a.root.resolve(),a.out,base=c=='before',reduce=c=='reduce',natural=c=='natural',stale=c=='stale',style=a.style)
    await b.close()

if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('root',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
 p.add_argument('--style',choices=['FLAGSHIP','LIQUID'],default='FLAGSHIP')
 p.add_argument('--case',nargs='+',default=['manual','natural','reduce','stale'])
 asyncio.run(main(p.parse_args()))
