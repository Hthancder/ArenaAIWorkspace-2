"""One downloaded collection and one exact creator upload, through app UI only."""
import argparse,asyncio,base64,mimetypes,re
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import HOST,SEED,pcm

PREF='@holysic/preferences_v1'; SESSION='@holysic/playback_session_v1'
TRACK='audius-R91mix'; PATH='/v1/tracks/R91mix/stream'

async def run(b,a):
 c=await b.new_context(viewport={'width':a.width,'height':760 if a.width==320 else 844},
       has_touch=True,service_workers='block',reduced_motion='reduce')
 p=await c.new_page();p.set_default_timeout(11000);calls=[];errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)))
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname==urlsplit(HOST).hostname:
   if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
   if u.path==PATH:
    calls.append(u.path)
    return await r.fulfill(body=base64.b64decode(pcm()),content_type='audio/wav')
   f=(a.web.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(a.web.resolve()) and f.is_file():
    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  return await r.abort()
 await c.route('**/*',route)
 await c.add_init_script("""window.plays=[];
 const go=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){window.music=this;plays.push(this);}
   return go.apply(this,arguments);
 };""")
 t=p.get_by_test_id
 def by(s):return p.get_by_label(s,exact=True).last
 def button(s):return p.get_by_role('button',name=s,exact=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True);await p.wait_for_timeout(300)
   await p.screenshot(path=a.out/(name+'.png'))
 async def dl():
  await p.get_by_role('tab',name='Thư viện',exact=True).tap();await button('Đã tải').tap()
  await t('download-list').wait_for()
 async def oldQueue():
  return await p.evaluate("k=>JSON.parse(localStorage[k]).queue.map(row=>row.id)",SESSION)
 try:
  await p.goto(HOST+'/seed');await p.evaluate(SEED,[8,pcm()])
  await p.evaluate("""([pref,session,id,url])=>{
    const p=JSON.parse(localStorage[pref]);
    Object.assign(p,{onboarded:true,themeMode:'dark',motionFx:'off',videoAutoPlay:false,musicVideo:false,
       downloadAsk:false,downloadLyrics:true,downloadMv:true,trackBanner:false});
    localStorage[pref]=JSON.stringify(p);
    const s=JSON.parse(localStorage[session]), lkey='@holysic/playlists_v1';
    const exact={title:'Lúa chiều',artist:'Vân',source:'audius',album:'Bản 2024',releaseYear:2024,id,
      durationSec:45,artworkUrl:'',streamUrl:url};
    const same={...exact,id:'itunes-same-name-r91',source:'itunes',streamUrl:undefined,album:'Bản 2012',releaseYear:2012};
    s.queue.push(exact,same);localStorage[session]=JSON.stringify(s);
    const lists=JSON.parse(localStorage[lkey]);lists.push({id:'p91',name:'Hai bản Lúa chiều',
       tracks:[exact,same],trackIds:[id,same.id],createdAt:2,updatedAt:2});localStorage[lkey]=JSON.stringify(lists);
  }""",[PREF,SESSION,TRACK,HOST+PATH+'?app_name=HolySic'])
  await p.goto(HOST)
  if a.case=='layout':
   await dl()
   view=t('download-view-launcher')
   async def choose(name):
    await view.tap()
    option=t('download-view-options').get_by_text(name,exact=True).last
    await option.tap()
    await expect(t('download-view-options')).to_have_count(0)
   await choose('Album');await choose('Tên A–Z')
   await expect(view).to_contain_text('Album')
   await expect(view).to_contain_text('Tên A–Z')
   await choose('Thư mục')
   await expect(view).to_contain_text('Mới tải')
   await choose('Nghệ sĩ')
   await choose('Dung lượng')
   await choose('Album')
   await expect(view).to_contain_text('Tên A–Z')
   await p.reload()
   await dl()
   await expect(view).to_contain_text('Thư mục' if a.before else 'Album')
   await expect(view).to_contain_text('Mới tải' if a.before else 'Tên A–Z')
   await shot('downloads-layout-reopen-before' if a.before else 'downloads-layout-reopen-after')
   if not a.before:
    await choose('Thư mục')
    await expect(view).to_contain_text('Dung lượng')
    assert not await t('download-selection').count()
   print('R91 Downloads cold reopen keeps chosen view:',not a.before,flush=True)
   return

  await t('mini-player-open').tap()
  await by('Phát').tap()
  await p.wait_for_function('window.music&&!music.paused&&music.currentTime>.25')
  await p.evaluate('window.primary=music;window.starts=plays.length')
  initial=await oldQueue()
  await by('Hàng chờ').tap();await t('queue-options').tap();await t('queue-jukebox').tap()
  await t('jb-choose-first').tap()
  if a.case=='playlist':
   await t('jb-source-playlists').tap()
   await p.get_by_role('button',name=re.compile('Hai bản Lúa chiều')).tap()
  pair=t('jb-pair-sources')
  exact=pair.get_by_role('button',name=re.compile(r'^Lúa chiều.*Bản 2024'))
  same=pair.get_by_role('button',name=re.compile(r'^Lúa chiều.*Bản 2012'))
  await expect(exact).to_be_visible();await expect(same).to_be_disabled()
  await shot('jukebox-'+a.case+('-before' if a.before else '-after'))
  if a.before:
   await expect(exact).to_be_disabled()
   assert not calls
   print('R90: exact Audius recording unavailable in Jukebox '+a.case+' despite verified source URL',flush=True)
   return
  await expect(exact).to_be_enabled();await exact.press('Enter')
  await expect(t('offline-download-pair-scope')).to_be_visible()
  assert not calls
  await t('offline-download-cancel').tap()
  await expect(exact).to_be_focused()
  await expect(t('offline-download-pair-scope')).to_have_count(0)
  assert not calls
  await exact.press('Enter')
  await t('offline-download-confirm').tap()
  await p.wait_for_function("id=>!!JSON.parse(localStorage.getItem('@holysic/downloads_v1')||'{}')[id]",arg=TRACK,timeout=24000)
  assert calls==[PATH],calls
  assert await oldQueue()==initial
  assert await p.evaluate('music===primary&&!music.paused&&plays.length===starts')
  saved=await p.evaluate("""([id,k])=>[JSON.parse(localStorage.getItem('@holysic/downloads_v1'))[id].track,
    JSON.parse(localStorage[k])]""",[TRACK,PREF])
  assert saved[0]['id']==TRACK and saved[0]['album']=='Bản 2024'
  assert saved[1]['downloadAsk'] is False and saved[1]['downloadLyrics'] is True and saved[1]['downloadMv'] is True
  await expect(exact).to_be_enabled()
  await exact.tap()
  await t('jb-pane').wait_for()
  await expect(t('jb-pane')).to_contain_text('Bản 2024')
  assert await oldQueue()==initial
  assert not errors,errors
  print('R91 Jukebox '+a.case+': exact download only after approval; no audio or queue replacement; can select 2024 after transfer',flush=True)
 finally:await c.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  try:await run(b,a)
  finally:await b.close()

if __name__=='__main__':
 q=argparse.ArgumentParser();q.add_argument('web',type=Path)
 q.add_argument('--chromium',required=True);q.add_argument('--width',type=int,default=390)
 q.add_argument('--out',type=Path);q.add_argument('--case',choices=['layout','queue','playlist'],default='layout')
 q.add_argument('--before',action='store_true');asyncio.run(main(q.parse_args()))
