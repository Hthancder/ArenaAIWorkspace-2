"""Offline production Expo app: import → play → lyrics → write / explicitly disable lyrics."""
import argparse,asyncio,mimetypes,re
from pathlib import Path
from urllib.parse import urlsplit,unquote,unquote_plus
from playwright.async_api import async_playwright
from lyrics_editor_integrity_smoke import HOST,FILENAME,ART,TITLE,wav
async def run(root,exe,baseline):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=exe,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  c=await b.new_context(viewport={'width':375,'height':830},service_workers='block')
  await c.add_init_script("if(!localStorage.getItem('@holysic/preferences_v1'))localStorage.setItem('@holysic/preferences_v1',JSON.stringify({musicVideo:true,videoAutoPlay:true,mvLyrics:true,playerStyle:'FLAGSHIP'}));const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.music=this;return play.apply(this,arguments)};")
  attempts=[]
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname==urlsplit(HOST).hostname:
    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    return await r.fulfill(status=404,body='')
   attempts.append(unquote_plus(r.request.url)+' '+(r.request.post_data or ''));await r.abort()
  await c.route('**/*',route);p=await c.new_page();p.set_default_timeout(10000);await p.goto(HOST)
  await p.get_by_text('Bỏ qua',exact=True).click()
  await p.get_by_role('tab',name='Thư viện',exact=True).click();await p.get_by_label('Nhạc trên máy',exact=True).click()
  async with p.expect_file_chooser() as chooser:await p.get_by_text('Chọn tệp…',exact=True).click()
  await (await chooser.value).set_files([dict(name=FILENAME,mimeType='audio/wav',buffer=wav())])
  await p.get_by_label('Quay lại',exact=True).click();await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
  await p.get_by_placeholder('Bài hát, nghệ sĩ, album…',exact=True).fill(FILENAME)
  await p.get_by_test_id('search-device-import').get_by_text(TITLE,exact=True).click()
  await p.wait_for_function('window.music && !music.paused && music.currentTime>0')
  before=len(attempts);clock=await p.evaluate('()=>{window.originalMusic=music;return music.currentTime}')
  if not await p.get_by_label('Thu nhỏ trình phát',exact=True).is_visible():await p.get_by_text(TITLE,exact=True).last.click()
  strip=p.get_by_text('Chưa có lời cho bài này' if baseline else 'Trên máy chưa có lời để hiển thị.',exact=True)
  await strip.wait_for();await strip.click()
  if baseline:
   await p.get_by_text('Chưa tìm thấy lời đồng bộ cho bài hát này',exact=True).wait_for();await p.get_by_text('Tìm lại',exact=True).wait_for()
  else:
   await p.get_by_text(re.compile('^Trên máy chưa có lời để hiển thị')).first.wait_for()
   assert not await p.get_by_text('Tìm lại',exact=True).is_visible()
   await p.get_by_text('Soạn hoặc nhập lời',exact=True).click()
   await p.get_by_role('tab',name=re.compile('Soạn lời')).wait_for()
   await p.get_by_role('tab',name=re.compile('Tìm lời')).click()
   await p.get_by_test_id('lyrics-manage').click()
   async def accept_dialog(d):await d.accept()
   p.once('dialog',accept_dialog)
   await p.get_by_test_id('lyrics-turn-off').click()
   await p.get_by_text('Lời bài hát đang tắt theo lựa chọn đã lưu.',exact=True).wait_for()
  if not baseline:await p.wait_for_function('old=>!originalMusic.paused && originalMusic.currentTime>old',arg=clock)
  bad=[x for x in attempts[before:] if re.search('lyric|lrclib|kugou|netease',x,re.I) or TITLE in x or ART in x]
  assert not bad,bad
  print('PASS:', 'baseline misleading miss/retry reproduced' if baseline else 'local-specific state, write entry, deliberate disabled state','; no implicit lyric requests/private labels.')
  await b.close()
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium',default='/tmp/chromium');ap.add_argument('--baseline',action='store_true');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium,a.baseline))
