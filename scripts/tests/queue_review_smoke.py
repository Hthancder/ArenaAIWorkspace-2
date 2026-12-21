import asyncio,mimetypes,argparse
a=argparse.ArgumentParser();a.add_argument("export");a.add_argument("--chromium",default="/tmp/chromium");a.add_argument("--baseline",action="store_true");args=a.parse_args()
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
async def run():
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage']);c=await b.new_context(viewport={'width':390,'height':844},service_workers='block')
  root=Path(args.export).resolve()
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname!='holysic.test':return await r.abort()
   if u.path=='/seed':return await r.fulfill(content_type='text/html',body='seed')
   f=root/(unquote(u.path).lstrip('/') or 'index.html')
   if f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   await r.abort()
  await c.route('**/*',route);p=await c.new_page();p.set_default_timeout(6000);await p.goto('https://holysic.test/seed')
  await p.evaluate("""()=>{const t=n=>({id:'itunes-700000'+n,title:'R5 queue fixture '+n,artist:'Device Fixture',source:'itunes',artworkUrl:'',durationSec:180});localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue:[t(1),t(2),t(1),t(3)],index:2,positionSec:11,shuffle:false,repeat:'OFF'}));}""")
  await p.goto('https://holysic.test')
  # Restoring this legacy session can show the update notice over Skip.
  # Let it dismiss before entering the fixture. Keep the original queue deadlines.
  await p.get_by_text('Bỏ qua',exact=True).click(timeout=15000)
  await p.get_by_text('R5 queue fixture 1',exact=True).first.click()
  await p.get_by_text('Hàng chờ',exact=True).last.click()
  count=lambda txt:p.get_by_text(txt,exact=True)
  if args.baseline:
   await count('1/4 · còn 3 bài').wait_for()
   await count('Xoá bài sau').click();await count('1/1 · còn 0 bài').wait_for()
   print('Observed baseline: restored 1/4; first tap left 1/1.')
  else:
   await count('3/4 · còn 1 bài').wait_for()
   review=p.get_by_label('Xem trước xoá 1 bài sau',exact=True)
   more=p.get_by_label('Tuỳ chọn hàng chờ',exact=True)
   async def request_clear():
    await more.click();await review.click()
   confirm=p.get_by_label('Xác nhận xoá 1 bài sau',exact=True)
   await request_clear();await confirm.wait_for();await count('3/4 · còn 1 bài').wait_for()
   await count('Huỷ').click();await confirm.wait_for(state='detached');await count('3/4 · còn 1 bài').wait_for()
   # Reorder two historical rows while the review is open; the count stays identical.
   await request_clear()
   grip=p.get_by_label('Kéo để sắp xếp',exact=True).first; box=await grip.bounding_box(); x=box['x']+box['width']/2;y=box['y']+box['height']/2
   await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x,y+61,steps=12);await p.mouse.up()
   await confirm.wait_for(state='detached');await count('3/4 · còn 1 bài').wait_for()
   await p.get_by_label('Xoá R5 queue fixture 2 khỏi hàng chờ, vị trí 1',exact=True).wait_for()
   await request_clear();await confirm.click();await count('3/3 · còn 0 bài').wait_for();await confirm.wait_for(state='detached')
   await p.get_by_text('0:11',exact=True).first.wait_for()
   # The current occurrence is protected. Its identical historical copy can be removed.
   current=p.get_by_test_id('queue-row-2')
   assert 'R5 queue fixture 1' in (await current.get_attribute('aria-label'))
   receipt=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))")
   assert receipt['index']==2 and [r['id'] for r in receipt['queue']]==['itunes-7000002','itunes-7000001','itunes-7000001'],receipt
   assert await p.get_by_test_id('queue-remove-2').count()==0
   await p.get_by_label('Xoá R5 queue fixture 1 khỏi hàng chờ, vị trí 2',exact=True).wait_for()
   print('PASS: correct duplicate occurrence; Cancel and same-count drag invalidate; exact single upcoming track cleared; current and history retained.')
  await b.close()
asyncio.run(run())
