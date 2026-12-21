"""Exercise the same library rename before and after: picker, accessible sheet, and exact lyrics offline."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from importlib import import_module
from adaptive_local_session_smoke import audio,PREF,ORIGIN

NAME='Tháng tư bên sông'
NEW='Lối về qua cánh đồng'
LYRIC='Dòng lời thuộc đúng tệp'

async def exercise(b,a):
 ctx=await b.new_context(viewport={'width':a.width,'height':740 if a.width==320 else 844},service_workers='block',reduced_motion='reduce')
 p=await ctx.new_page();p.set_default_timeout(10000)
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname=='holysic.test':
   f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(a.web) and f.is_file():
    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  await r.abort()
 await ctx.route('**/*',route)
 await p.add_init_script(f"""if(!sessionStorage.started){{
  localStorage.setItem({PREF!r},{json.dumps(json.dumps(dict(onboarded=True,language='vi',themeMode='dark',
      launchAnimation='off',motionFx='off',minimalHintSeen=True,musicVideo=False,openPlayerOnPlay=True,
      autoPlaySimilar=False)))});sessionStorage.started='yes';
  }}
  const fn=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){{
    if(this.src.startsWith('blob:'))window.music=this;
    return fn.apply(this,arguments);
  }};
 """)
 def by(s):return p.get_by_label(s,exact=True).last
 def text(s):return p.get_by_text(s,exact=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(exist_ok=True,parents=True)
   await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=6000)
   await p.get_by_text('Đã thêm',exact=False).first.wait_for(state='hidden',timeout=6000)
   await p.screenshot(path=a.out/(name+'.png'))
 async def open_name():
  await by('Tuỳ chọn '+NAME).click()
  await text('Đổi tên tệp').click()
  await text('Đổi tên tệp').wait_for()
 try:
  await p.goto(ORIGIN)
  await p.get_by_role('tab',name='Thư viện',exact=True).click()
  await by('Nhạc trên máy').click()
  if a.folder:
   await text('Thư mục mới').click()
   dialog=p.get_by_role('dialog')
   field=dialog.get_by_role('textbox',name='Tên thư mục',exact=True)
   await field.fill('Đĩa tuyển chọn')
   await dialog.get_by_role('button',name='Tạo',exact=True).press('Enter')
   await expect(dialog).to_have_count(0)
   opener=by('Tuỳ chọn Đĩa tuyển chọn')
   await expect(opener).to_be_focused()
   await opener.press('Enter')
   await text('Đổi tên').click()
   entry=dialog.get_by_role('textbox',name='Tên thư mục mới',exact=True)
   await expect(entry).to_be_focused()
   await entry.fill('Không lưu tên này')
   await p.keyboard.press('Escape')
   await expect(dialog).to_have_count(0)
   await expect(opener).to_be_focused()
   await expect(by('Thư mục Đĩa tuyển chọn')).to_be_visible()
   assert not await p.get_by_text('Không lưu tên này',exact=True).count()
   await opener.press('Enter')
   await text('Đổi tên').click()
   await entry.fill('Nhạc cuối tuần')
   await entry.press('Enter')
   await expect(dialog).to_have_count(0)
   await expect(by('Thư mục Nhạc cuối tuần')).to_be_visible()
   renewed=by('Tuỳ chọn Nhạc cuối tuần')
   await expect(renewed).to_be_focused()
   actual=await renewed.bounding_box()
   dock=await p.get_by_test_id('app-bottom-dock').bounding_box()
   assert actual['y']>=0 and actual['y']+actual['height']<=dock['y']+1,(actual,dock)
   await shot('folder-focus-after')
   print('R90 actual folder creation and rename: Escape restores the exact opener, Enter focuses the renamed folder, visible and keyboard-reachable')
   return
  async with p.expect_file_chooser() as chooser:await text('Chọn tệp…').click()
  await (await chooser.value).set_files([
    dict(name=NAME+'.wav',mimeType='audio/wav',buffer=audio()),
    dict(name=NAME+'.lrc',mimeType='text/plain',buffer=(f'[00:00.00]{LYRIC}\n[00:08.00]Câu sau').encode()),
  ])
  await text(NAME).wait_for()
  if a.active:
   await text(NAME).click()
   await p.wait_for_function('window.music && !music.paused && music.currentTime>.18')
   await p.evaluate('window.firstMusic=music;window.firstTime=music.currentTime')
   await by('Thu nhỏ trình phát').click()
   await expect(by('Tuỳ chọn '+NAME)).to_be_visible()
  await open_name()
  if a.before:
   assert not await p.get_by_role('dialog').count()
   assert not await p.get_by_role('textbox',name='Tên tệp mới').count()
   await shot('name-before')
   print('R89 file name is edited in an unlabelled sheet alongside the library search',flush=True)
   return
  dialog=p.get_by_role('dialog').last
  field=dialog.get_by_role('textbox',name='Tên tệp mới',exact=True)
  await expect(field).to_be_focused()
  await expect(field).to_have_value(NAME)
  await shot('name-after')
  await field.fill('Tên không lưu')
  await p.keyboard.press('Escape')
  await expect(dialog).to_have_count(0)
  await expect(text(NAME)).to_be_visible()
  await expect(by('Tuỳ chọn '+NAME)).to_be_focused()
  await open_name()
  await field.fill(NEW)
  await dialog.get_by_role('button',name='Lưu',exact=True).evaluate('e=>{e.click();e.click()}')
  await expect(dialog).to_have_count(0)
  await expect(text(NEW)).to_be_visible()
  await expect(by('Tuỳ chọn '+NEW)).to_be_focused()
  assert not await text('Tên không lưu').count()
  assert not await text(NEW+' 2').count()
  await ctx.set_offline(True)
  if a.active:
   assert await p.evaluate('music===firstMusic && !music.paused && music.currentTime>firstTime')
   await p.get_by_test_id('mini-player').click()
  else:
   await text(NEW).click()
  await p.wait_for_function('window.music && !music.paused && music.currentTime>.18')
  await by('Lời nhạc').click()
  await expect(text(LYRIC)).to_be_visible()
  assert not errors,errors
  print('R90 focus in named sheet, Escape leaves name intact, rapid Save once, same WAV and LRC after rename while offline',flush=True)
  if a.active:
   assert await p.evaluate('music===firstMusic && !music.paused')
   print('R90 actively playing local rename retains the same running decoder and sidecar',flush=True)
 finally:await ctx.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  try:await exercise(b,a)
  finally:await b.close()

if __name__=='__main__':
 q=argparse.ArgumentParser();q.add_argument('web',type=lambda q:Path(q).resolve());q.add_argument('--chromium',required=True)
 q.add_argument('--width',type=int,default=320);q.add_argument('--out',type=Path);q.add_argument('--before',action='store_true');q.add_argument('--folder',action='store_true');q.add_argument('--active',action='store_true')
 asyncio.run(main(q.parse_args()))
