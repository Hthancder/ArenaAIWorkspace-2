"""Inspect the exact Player tools on Chromium; real PCM/WAV and saved video, no external calls."""
import argparse,asyncio,base64,json,re
from pathlib import Path
from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as f

BASE=f.SEED
EXTRA="""
  Object.assign(prefs,{themeMode:THEME,motionFx:'off',musicVideo:WITH_MV,videoAutoPlay:true,videoAmbient:false,videoAudio:false});
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('preferences',prefs);
  if(WITH_MV){
    const id='aabbccdd002', local=location.origin+'/__holysic_mv__/saved-'+id+'.webm';
    const data=Uint8Array.from(atob(WEBM),s=>s.charCodeAt(0));
    const videos=await caches.open('holysic-mv-v1');
    await videos.put(local,new Response(data,{headers:{'Content-Type':'video/webm','Content-Length':String(data.length)}}));
    put('mv_saved',{[id]:{videoId:id,trackId:track.id,title:track.title,artist:track.artist,artworkUrl:'',
        file:local,height:480,bytes:data.length,label:'480p',savedAt:Date.now(),videoTitle:'Bản sân khấu đêm mưa'}});
    put('mv_picks',{[track.id]:{id,at:Date.now(),title:'Bản sân khấu đêm mưa',preferSaved:true}});
  }
"""
class Size:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):
  return await self.b.new_context(**{**kw,'viewport':{'width':self.w,'height':self.h},'reduced_motion':'reduce'})

BOX="""e=>{
 const r=e.getBoundingClientRect(),node=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 return [r.x,r.y,r.width,r.height,e.contains(node)];
}"""
async def run(b,a):
 video=a.case=='mv'
 code=EXTRA.replace('THEME',repr(a.theme)).replace('WITH_MV','true' if video else 'false').replace(
     'WEBM',json.dumps(base64.b64encode(a.video.read_bytes()).decode() if video else ''))
 f.SEED=BASE.replace("  put('preferences',prefs);",code)
 ctx,p,errors=await f.player(Size(b,a.width,a.height),a.root,a.width,timeout=20000,online=video or a.case=='downloads')
 p.set_default_timeout(7000)
 def t(s):return p.get_by_test_id(s)
 def label(s):return p.get_by_label(s,exact=True).filter(visible=True).last
 def named(s):return p.get_by_role('button',name=s,exact=True).filter(visible=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.wait_for_timeout(160)
   await p.screenshot(path=a.out/(name+'.png'),animations='disabled')
 async def measures(name,*targets):
  data={}
  for k,target in targets:
   if await target.count():data[k]=[round(v) if type(v)==float else v for v in await target.evaluate(BOX)]
  print('GEOM',name,json.dumps(data),flush=True)
  return data
 async def same():
  assert await p.evaluate('original===song && !song.paused && starts===count')
  assert await p.evaluate("JSON.parse(localStorage['@holysic/playback_session_v1']).queue[3].id==='itunes-nav61-3'")
  assert not errors,errors
 await p.evaluate('window.original=song;window.count=starts;window.seeks=0;song.addEventListener("seeking",()=>seeks++)')
 try:
  if a.case=='downloads':
   await label('Thu nhỏ trình phát').press('Enter')
   await p.get_by_role('tab',name='Thư viện',exact=True).tap()
   await named('Đã tải').tap()
   hub=t('offline-hub')
   await hub.tap()
   await expect(t('offline-cover')).to_be_visible()
   inventory=p.locator('[data-testid^="offline-inventory-"]').first
   await expect(inventory).to_contain_text('Nắng cuối ngày')
   await shot('offline')
   d=await measures('download-plan',('audio',inventory),('cover',t('offline-cover')),
          ('lyrics',t('offline-lyrics')),('mv',t('offline-mv')),('start',t('offline-start')))
   if a.before:return
   if not a.large:
    assert d['audio'][-1],d
   cover=t('offline-cover')
   await expect(cover).to_have_attribute('aria-checked','true')
   await cover.press('Space')
   await expect(cover).to_have_attribute('aria-checked','false')
   await t('offline-mv').press('Space')
   await expect(t('offline-mv')).to_have_attribute('aria-checked','true')
   await expect(t('offline-start')).to_be_enabled()
   await p.keyboard.press('Escape')
   await expect(t('offline-cover')).to_have_count(0)
   await hub.tap()
   await expect(cover).to_have_attribute('aria-checked','true')
   await expect(t('offline-mv')).to_have_attribute('aria-checked','false')
   await p.evaluate("window.fixtureOnline=false;window.dispatchEvent(new Event('offline'))")
   await expect(cover).to_have_count(0)
   await expect(inventory).to_be_visible()
   assert not await t('offline-start').count()
   await shot('offline-no-network')
   await same()
   print('R94_PASS downloads',a.width,a.height,a.theme,a.large,flush=True)
   return
  if video:
   await p.wait_for_function("[...document.querySelectorAll('video')].some(v=>v.videoHeight===480&&!v.paused)")
   await label('Tuỳ chọn bài hát').press('Enter')
   if a.fullscreen:
    await named('Toàn màn hình').tap()
    await t('fullscreen-mv-options').tap()
   else:await t('player-mv-settings').tap()
   panel=t('mv-options-panel')
   await panel.wait_for()
   await shot('mv-main')
   timing=t('mv-timing-disclosure')
   q=panel.get_by_role('radio',name='1080p',exact=True)
   await measures('mv-main',('panel',panel),('choose',t('mv-open-picker')),('quality',q),('timing',timing),('saved',t('mv-saved-current')))
   if a.before:
    await timing.scroll_into_view_if_needed()
    await timing.tap()
    await shot('mv-timing')
    return
   if not a.large:
    for key in (t('mv-open-picker'),t('mv-saved-current'),timing):
     g=await key.evaluate(BOX)
     assert g[3]>=44 and g[4],g
   if a.large:
    await panel.evaluate(SCALE)
    await timing.scroll_into_view_if_needed()
   await timing.press('Enter')
   timingBody=t('mv-timing-controls')
   await expect(timingBody).to_be_visible()
   edit=named('Bài này · Sớm 0,05 s')
   await edit.scroll_into_view_if_needed()
   g=await edit.evaluate(BOX)
   assert min(g[2:4])>=43.5 and g[4],g
   await edit.press('Enter')
   prefs="JSON.parse(localStorage['@holysic/preferences_v1'])"
   await p.wait_for_function(prefs+".mvOffsets?.['itunes-nav61-3']===50")
   assert await p.evaluate(f"({prefs}.mvOffsetAll||0)===0")
   await shot('mv-timing')
   await p.keyboard.press('Escape')
   await expect(timingBody).to_have_count(0)
   await expect(timing).to_be_focused()
   await q.scroll_into_view_if_needed()
   g=await q.evaluate(BOX)
   assert min(g[2:4])>=43.5 and g[4],g
   other=panel.get_by_role('radio',name='720p',exact=True)
   await other.press('Space')
   await expect(other).to_have_attribute('aria-checked','true')
   await q.press('Space')
   await expect(q).to_have_attribute('aria-checked','true')
   await t('mv-open-picker').press('Enter')
   await expect(t('mv-saved-choice-aabbccdd002')).to_be_visible()
   await p.keyboard.press('Escape')
   await expect(t('mv-open-picker')).to_be_focused()
   seen=[]
   async def cancel(d):seen.append(d.message);await d.dismiss()
   p.on('dialog',cancel)
   await t('mv-delete-saved-current').press('Enter')
   await p.wait_for_timeout(180)
   assert seen and 'Bản sân khấu đêm mưa' in seen[0],seen
   assert await p.evaluate("Boolean(JSON.parse(localStorage['@holysic/mv_saved_v1'])['aabbccdd002'])")
   assert await p.evaluate("[...document.querySelectorAll('video')].some(v=>v.videoHeight===480&&!v.paused)")
   await same()
   print('R94_PASS mv',a.width,a.height,a.theme,a.large,flush=True)
   return
  await t('passage-open').tap()
  find=t('lyrics-find-input')
  await expect(find).to_be_visible()
  await shot('passage')
  data=await measures('passage',('find',find),('commit',t('passage-commit')),('loop',t('passage-open-loop')),
    ('first_result',t('lyrics-hit-0')))
  if not a.before and a.width>=500 and not a.large:
   assert data['first_result'][-1] and data['first_result'][1]<a.height-44,data
  await find.fill('0:09')
  await expect(t('passage-commit')).to_have_attribute('aria-label','Tua đến 0:09')
  await t('passage-open-loop').press('Enter')
  edit=t('passage-editor')
  await expect(edit).to_be_visible()
  await shot('loop')
  data=await measures('loop',('main',t('passage-loop')),('save',t('passage-save')),('start',t('passage-start')))
  if a.before:
   await label('Đóng tìm đoạn nhạc').press('Enter')
   print('HEADER_RETURN',await find.count(),flush=True)
   await same()
   return
  if a.width>=500 and not a.large:
   assert data['main'][-1] and data['main'][1]<a.height-50,data
  if a.large:
   await edit.evaluate(SCALE)
   await shot('loop-large')
  await expect(t('passage-start')).to_contain_text('0:00')
  await expect(t('passage-end')).to_contain_text('0:09')
  await t('passage-plus').press('Enter')
  await expect(t('passage-start')).to_contain_text('0:01')
  assert await p.evaluate('seeks')==0
  await t('passage-back-to-search').press('Enter')
  await expect(find).to_have_value('0:09')
  loop=t('passage-open-loop')
  await expect(loop).to_be_focused()
  await loop.press('Enter')
  await t('passage-loop').press('Enter')
  await expect(t('passage-loop')).to_have_attribute('aria-label','Bỏ lặp')
  await p.wait_for_function('seeks===1')
  await p.keyboard.press('Escape')
  await expect(loop).to_be_focused()
  await expect(find).to_have_value('0:09')
  await p.keyboard.press('Escape')
  await expect(find).to_have_count(0)
  await same()
  print('R94_PASS passage',a.width,a.height,a.theme,a.large,flush=True)
 finally:await ctx.close()

async def main(a):
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=str(a.chromium.resolve()),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
  try:await run(b,a)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('root',type=Path)
 q.add_argument('--chromium',type=Path,required=True)
 q.add_argument('--video',type=Path)
 q.add_argument('--out',type=Path)
 q.add_argument('--case',choices=['mv','passage','downloads'],required=True)
 q.add_argument('--width',type=int,default=568)
 q.add_argument('--height',type=int,default=320)
 q.add_argument('--theme',choices=['light','dark'],default='dark')
 q.add_argument('--before',action='store_true')
 q.add_argument('--large',action='store_true')
 q.add_argument('--fullscreen',action='store_true')
 a=q.parse_args();a.root=a.root.resolve()
 asyncio.run(main(a))
