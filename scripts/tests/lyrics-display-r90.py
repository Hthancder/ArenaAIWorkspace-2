"""One saved lyric-display group, same real music, and delayed wake-lock cleanup."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player

PREF='@holysic/preferences_v1'
LINES='[00:00.00]Mưa in một góc trời\n[00:45.00]Chiều bên khung cửa\n[01:15.00]Ta chờ gió lên'

async def exercise(b,a):
 p,errors=await open_player(b,a.web.resolve(),a.out,a.width,'reduce',sidecar=LINES,
     preferences=dict(playerStyle='FLAGSHIP',onboarded=True,musicVideo=False,mvFullLyrics=False,
                      keepAwakeLyrics=True,themeMode='light' if a.width==320 else 'dark',motionFx='off'))
 p.set_default_timeout(8500)
 def by(s):return p.get_by_label(s,exact=True).last
 def t(s):return p.get_by_test_id(s)
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.screenshot(path=a.out/(name+'.png'))
 async def setting(s):return await p.evaluate('(k)=>JSON.parse(localStorage.getItem(k[0]))[k[1]]',[PREF,s])
 async def open_settings(query,id):
  await p.get_by_role('tab',name='HolySic',exact=True).click()
  if await t('settings-back').count(): await t('settings-back').press('Enter')
  await p.get_by_placeholder('Tìm cài đặt').fill(query)
  await t('setting-row-'+id).press('Enter')
 try:
  # An actual reader opens, then closes, before the mock browser grants its lock.
  await p.evaluate("""()=>{
    window.wakeAsked=[];window.wakeReleased=[];
    Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{
      request(kind){return new Promise(res=>{const n=wakeAsked.length;
        wakeAsked.push(()=>res({type:kind,released:false,release(){this.released=true;wakeReleased.push(n)}}));});}
    }});
  }""")
  await by('Lời nhạc').click()
  await p.wait_for_function('wakeAsked.length===1')
  await by('Thu nhỏ trình phát').click()
  await p.evaluate('wakeAsked[0]()')
  if a.before:
   await p.wait_for_timeout(220)
   assert await p.evaluate('wakeReleased.length')==0
  else: await p.wait_for_function('wakeReleased.length===1')

  await open_settings('video âm nhạc','video')
  subtitles=p.get_by_role('switch',name='Phụ đề toàn màn hình',exact=True)
  if a.before:
   await subtitles.scroll_into_view_if_needed()
   await expect(subtitles).to_be_visible()
   assert not await t('settings-lyric-display').count()
   await shot('lyrics-before')
   print('R89 shared full screen switch in MV; delayed mock wake lock left acquired',flush=True)
   return
  assert not await subtitles.count()
  trigger=t('video-lyrics-display-link')
  await trigger.press('Enter')
  await t('settings-lyric-display').wait_for()
  await expect(subtitles).not_to_be_checked()
  await expect(by('Giữ màn hình sáng khi xem lời')).to_be_checked()
  await shot('lyrics-after')
  await subtitles.press('Space')
  await expect(subtitles).to_be_checked()
  await t('settings-back').press('Enter')
  await expect(trigger).to_be_focused()
  await t('settings-back').press('Enter')
  s=p.get_by_placeholder('Tìm cài đặt')
  await expect(s).to_have_value('video âm nhạc')
  await s.fill('giữ màn hình sáng')
  await t('setting-row-lyrics').press('Enter')
  await expect(t('settings-lyric-display')).to_be_visible()
  await expect(subtitles).to_be_checked()
  await p.get_by_test_id('mini-player').click()
  await by('Tuỳ chọn bài hát').click()
  await p.get_by_text('Toàn màn hình',exact=True).last.click()
  await expect(t('full-subtitles')).to_be_visible()
  await expect(by('Phụ đề lời bài hát')).to_have_attribute('aria-checked','true')
  await by('Phụ đề lời bài hát').click()
  await expect(t('full-subtitles')).to_have_count(0)
  assert await setting('mvFullLyrics') is False and await setting('musicVideo') is False
  assert await p.evaluate('music===originalMusic&&!music.paused')
  assert not errors,errors
  print('R90 canonical lyrics reached by search and Video Back; Aa shares exact pref with cover only; late wake lock released; same audio',flush=True)
 finally:await p.context.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  try:await exercise(b,a)
  finally:await b.close()

if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('web',type=Path)
 q.add_argument('--chromium',required=True)
 q.add_argument('--out',type=Path)
 q.add_argument('--before',action='store_true')
 q.add_argument('--width',type=int,default=390)
 asyncio.run(main(q.parse_args()))
