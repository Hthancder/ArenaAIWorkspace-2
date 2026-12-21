"""The same actual audio file, lyric timing and preferences before and after.
No inference or provider calls."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player

K='@holysic/preferences_v1'
LINES='[00:00.00]Mưa in một góc trời\n[00:45.00]Chiều bên khung cửa\n[01:15.00]Ta chờ gió lên'
async def run(b,a):
 p,errors=await open_player(b,a.app.resolve(),a.out,a.width,'reduce',sidecar=LINES,
  preferences=dict(playerStyle='FLAGSHIP',onboarded=True,musicVideo=False,
    lyricsEffect='lift',pipEffect='glow',pipLyrics=False,themeMode='dark',motionFx='off'))
 p.set_default_timeout(10000)
 def t(s):return p.get_by_test_id(s)
 def by(s):return p.get_by_label(s,exact=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True);await p.wait_for_timeout(350)
   await p.screenshot(path=a.out/(name+'.png'))
 async def pref():
  return await p.evaluate('k=>JSON.parse(localStorage[k])',K)
 async def lyric_controls():
  await by('Lời nhạc').click()
  await t('lyrics-page').wait_for()
  if await t('lyrics-tools-toggle').count():await t('lyrics-tools-toggle').click()
 async def steps(n):
  step=by('Trễ hơn 0.1 giây')
  await step.evaluate('(e,n)=>{for(let i=0;i<n;i++)e.click()}',n)
  await p.wait_for_timeout(350)
  return list((await pref()).get('lyricsOffsets',{}).values())
 try:
  if a.case=='pinned':
   await lyric_controls()
   await t('lyrics-style-open').click()
   classical=t('style-classic-group')
   await classical.click()
   await t('style-manage').click()
   effect=t('lyric-glow')
   await expect(effect).to_be_visible()
   await effect.click()
   await t('style-save').click()
   await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).hiddenLyricEffects.includes('glow')")
   cur=await pref()
   assert cur['pipEffect']==('app' if a.before else 'glow'),cur['pipEffect']
   assert 'glow' in cur['hiddenLyricEffects'] and cur['lyricsEffect']=='lift'
   if not a.before:
    await by('Thu nhỏ trình phát').click()
    await p.get_by_role('tab',name='HolySic',exact=True).click()
    await p.get_by_placeholder('Tìm cài đặt').fill('hiệu ứng lời trong PiP')
    await t('setting-row-lyrics').press('Enter')
    await expect(t('settings-pip-effect-choices')).to_be_visible()
    await expect(p.get_by_role('radio',name='Hiệu ứng PiP: Toả sáng',exact=True)).to_have_attribute('aria-checked','true')
    await shot('pip-keeps-hidden-main-style')
   print('R91 hidden from main lyric choices, exact PiP effect now:',cur['pipEffect'],flush=True)
  elif a.case=='fast':
   await lyric_controls()
   await by('Chỉnh lệch lời').click()
   await t('lyrics-offset-panel').wait_for()
   raw=await steps(8)
   assert raw==([100] if a.before else [800]),raw
   await shot('lyric-offset-eight-before' if a.before else 'lyric-offset-eight-after')
   print('R91 eight 100ms clicks through current song timing yields:',raw,flush=True)
  else:
   await by('Tuỳ chọn bài hát').click()
   await p.get_by_text('Toàn màn hình',exact=True).last.click()
   await t('fullscreen-passage-open').click()
   await t('lyrics-find-input').wait_for()
   if a.before:
    assert not await t('passage-open-lyric-offset').count()
    await shot('fullscreen-passages-before')
    return
   trigger=t('passage-open-lyric-offset')
   await trigger.press('Enter')
   await t('lyrics-offset-panel').wait_for()
   await shot('fullscreen-lyric-timing-after')
   raw=await steps(8);assert raw==[800],raw
   await p.keyboard.press('Escape')
   await t('lyrics-find-input').wait_for()
   await expect(trigger).to_be_focused()
   assert await p.evaluate('music===originalMusic&&!music.paused&&starts===startCount')
   print('R91 full-screen lyric adjustment returns to the same search and the same audio decoder',flush=True)
  assert not errors,errors
 finally:await p.context.close()
async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  try:await run(b,a)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('app',type=Path);q.add_argument('--chromium',required=True);q.add_argument('--before',action='store_true')
 q.add_argument('--out',type=Path);q.add_argument('--width',type=int,default=390)
 q.add_argument('--case',choices=['pinned','fast','full'],default='fast')
 asyncio.run(main(q.parse_args()))
