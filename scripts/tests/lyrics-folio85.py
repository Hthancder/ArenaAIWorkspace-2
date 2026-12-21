"""Real line-timed reading room. Check source attribution and both editor/tool routes."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

f.SEED=f.SEED.replace("  put('preferences',prefs);","""
  prefs.motionFx='off';prefs.showMiniLyricsTicker=true;
  put('preferences',prefs);
  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
    firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
""").replace("""lines:[{id:'line-open',text:'Cơn gió qua thềm',startSec:1,endSec:11,endEstimated:false},
      {id:'line-close',text:'Nắng cuối ngày',startSec:12,endSec:19,endEstimated:false}]""","""lines:['Cơn gió qua thềm','Chạm vào nắng cuối ngày','Nghe tiếng mưa trên cành',
    'Môi cười dịu như gió','Gọi chiều ngang qua đây','Chân trời còn giữ hơi ấm',
    'Nắng có về khi em ghé không','Đường nào cũng dẫn về nhà',
    'Về cùng bao thương nhớ','Một lần ở lại thật lâu','Mưa hát qua hiên nhà','Cảm ơn vì đã tới']
    .map((text,i)=>({id:'line-'+i,text,startSec:1+6*i,endSec:6+6*i,endEstimated:false}))""")

async def scene(b,a,w):
 c,p,e=await f.player(b,a.app.resolve(),w,timeout=15500)
 t=p.get_by_test_id
 await p.evaluate('window.initialLyrics85=song;song.currentTime=15.5')
 try:
  await p.get_by_label('Lời nhạc',exact=True).filter(visible=True).last.tap()
  await p.get_by_text('Nghe tiếng mưa trên cành',exact=True).filter(visible=True).last.wait_for()
  for mode in ('portrait','landscape') if w==390 else ('portrait',):
   if mode=='landscape':await p.set_viewport_size({'width':568,'height':320})
   await p.wait_for_timeout(460)
   source=t('lyrics-source-editor')
   label=await t('lyrics-source-label').inner_text()
   box=await source.bounding_box()
   find=await t('lyrics-find-open').bounding_box()
   tools=await t('lyrics-tools-toggle').bounding_box()
   reader=await t('lyrics-reader-toggle').bounding_box()
   assert box and find and tools and reader and box['x']+box['width']<=find['x']+1
   assert all(v['width']>=44 and v['height']>=44 for v in (find,tools,reader))
   await p.screenshot(path=a.out/f'{w}-{mode}.png',animations='disabled')
   print('LYRIC_SOURCE_TARGET',w,mode,round(box['height']),label,flush=True)
   assert await p.evaluate('song===initialLyrics85 && !song.paused')
   if a.before:continue
   assert box['height']>=44 and label==('Lời' if mode=='landscape' else 'Lời của bạn'),(label,box)
   # Opening and closing the source editor changes neither timing nor the underlying recorder.
   if w==390 and mode=='portrait':
    await p.touchscreen.tap(box['x']+box['width']/2,box['y']+box['height']/2)
   else:await source.press('Enter')
   await expect(p.get_by_role('tab',name='Soạn lời',exact=True)).to_be_visible()
   close=p.get_by_role('button',name='Đóng',exact=True).filter(visible=True).last
   cb=await close.bounding_box();assert cb and min(cb['width'],cb['height'])>=44
   await p.keyboard.press('Escape')
   await expect(p.get_by_role('tab',name='Soạn lời',exact=True)).to_have_count(0)
   await expect(source).to_be_visible()
   await expect(source).to_be_focused()
   await t('lyrics-tools-toggle').press('Enter')
   await expect(t('lyrics-style-open')).to_be_visible()
   await p.keyboard.press('Escape')
   await expect(t('lyrics-tools-toggle')).to_be_focused()
   assert await p.evaluate('song===initialLyrics85 && !song.paused')
   print('LYRIC_SOURCE_AND_TOOLS_KEEP_READING_AND_WAV',w,mode,flush=True)
 finally:await c.close()

async def main(a):
 a.out.mkdir(exist_ok=True,parents=True)
 async with async_playwright() as p:
  b=await p.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
  for w in (390,320):await scene(b,a,w)
  await b.close()

p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium');p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
