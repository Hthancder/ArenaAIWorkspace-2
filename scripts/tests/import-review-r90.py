"""Before/after an actual multi-file import in HolySic, with no listening history."""
import argparse, asyncio, io, json, math, mimetypes, struct, subprocess, wave
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from liquid_smoke import track as tagged_mp3,TITLE as TAGGED_TITLE

ORIGIN='https://holysic.test'
PREF='@holysic/preferences_v1'
SESSION='@holysic/playback_session_v1'
BATCH=['Mùa ở rìa hồ','Qua bãi cỏ xanh','Đêm chạm biển']
SINGLE='Tệp không cùng đợt'

def wav(n,seconds=17):
 out=io.BytesIO()
 with wave.open(out,'wb') as f:
  f.setparams((1,2,16000,0,'NONE',''))
  f.writeframes(b''.join(struct.pack('<h',round(6500*math.sin(2*math.pi*(167+19*n)*i/16000))) for i in range(16000*seconds)))
 return out.getvalue()

async def exercise(b,a):
 ctx=await b.new_context(viewport={'width':320 if a.width==320 else 390,'height':740 if a.width==320 else 844},
       reduced_motion='reduce',service_workers='block')
 page=await ctx.new_page()
 page.set_default_timeout(9500)
 errors=[];external=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname=='holysic.test':
   f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(a.web) and f.is_file():
    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
  external.append(u.hostname)
  await r.abort()
 await ctx.route('**/*',route)
 hidden=['resume','picks','library','mixes','memories','charts','albums','radio','explore']
 prefs=dict(language='vi',themeMode='light' if a.width==320 else 'dark',onboarded=True,profileName='Hạ',
       launchAnimation='off',motionFx='off',minimalHintSeen=True,trackBanner=False,autoPlaySimilar=False,
       resumeQueue=True,openPlayerOnPlay=False,
       homeLayout=dict(habits=True,doors=['local','liked'],order=['quick']+hidden,hidden=hidden,
                       folded=['radio'],coverStyle='vinyl',motion=False,moods=False,insight=False))
 await page.add_init_script(f"""if(!sessionStorage.seeded){{
     localStorage.setItem({PREF!r},{json.dumps(json.dumps(prefs))});sessionStorage.seeded='yes';
   }}
   window.namedBlobs={{}};
   const mk=URL.createObjectURL.bind(URL);
   URL.createObjectURL=blob=>{{const uri=mk(blob);if(blob instanceof File)namedBlobs[blob.name]=uri;return uri;}};
   const realPlay=HTMLMediaElement.prototype.play;window.plays=[];
   HTMLMediaElement.prototype.play=function(){{
      if(this.src.startsWith('blob:')){{plays.push(this);window.music=this;}}
      return realPlay.apply(this,arguments);
   }};
   const rawFetch=window.fetch.bind(window);window.holds=[];window.holdRead=false;
   window.fetch=async (url,init)=>{{
      if(window.holdRead && typeof url==='string' && url.startsWith('blob:') && init?.headers?.Range==='bytes=0-0')
         await new Promise(r=>holds.push(r));
      return rawFetch(url,init);
   }};
 """)
 def tab(s):return page.get_by_role('tab',name=s,exact=True)
 def label(s):return page.get_by_label(s,exact=True).last
 def text(s):return page.get_by_text(s,exact=True).last
 picks=page.get_by_test_id('hs-personal-c-picks')
 async def state():return await page.evaluate("k=>JSON.parse(localStorage.getItem(k)||'null')",SESSION)
 async def files(names):
  async with page.expect_file_chooser() as c:
   await text('Chọn tệp…').or_(label('Thêm bài từ Tệp')).first.click()
  await (await c.value).set_files([dict(name=n+'.wav',mimeType='audio/wav',buffer=wav(sum(map(ord,n))%51,8 if a.many else 17)) for n in names])
  await text(names[-1]).wait_for()
 async def twins():
  names=['Bản thu 2012','Bản thu 2024','Bản thu trực tiếp']
  raw=tagged_mp3(None)
  header=10+sum(x<<(7*(3-i)) for i,x in enumerate(raw[6:10]))
  tags=raw[:header]
  editions=[]
  for n,freq in zip(names,[301,530,787]):
   sound=subprocess.check_output(['ffmpeg','-loglevel','error','-f','lavfi','-i',
       f'sine=frequency={freq}:sample_rate=22050:duration=9','-id3v2_version','0','-write_id3v1','0','-f','mp3','-'])
   editions.append(dict(name=n+'.mp3',mimeType='audio/mpeg',buffer=tags+sound))
  assert len({e['buffer'] for e in editions})==3
  async with page.expect_file_chooser() as c:
   await text('Chọn tệp…').or_(label('Thêm bài từ Tệp')).first.click()
  await (await c.value).set_files(editions)
  await page.get_by_text(TAGGED_TITLE,exact=True).last.wait_for()
  return names
 async def shot(name):
  if a.out:
   a.out.mkdir(exist_ok=True,parents=True)
   await page.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=6000)
   await page.get_by_text('Đã thêm',exact=False).first.wait_for(state='hidden',timeout=6000)
   await page.screenshot(path=a.out/(name+'.png'))
 async def open_review():
  await picks.get_by_label('Có sẵn trên máy',exact=True).click()
  await text('Tắt theo thói quen').wait_for()
 async def close_review():await page.get_by_role('button',name='Đóng',exact=True).last.click()
 try:
  await page.goto(ORIGIN)
  await tab('Thư viện').click()
  await label('Nhạc trên máy').click()
  await files(['Hai tệp 01','Hai tệp 02'])
  await label('Quay lại').click()
  await ctx.set_offline(True)
  await tab('Trang chủ').click()
  await picks.get_by_text('Hai tệp 01',exact=True).wait_for()
  await picks.get_by_text('Hai tệp 02',exact=True).wait_for()
  await open_review()
  assert not await text('Xem đợt nhập').count()
  await close_review()
  if a.two:
   assert await page.evaluate('plays.length')==0
   await picks.get_by_text('Hai tệp 02',exact=True).click()
   await page.wait_for_function('window.music&&!music.paused&&music.currentTime>.15')
   await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.length===2",arg=SESSION)
   saved=await state()
   picked=saved['queue'][saved['index']]
   assert picked['title']=='Hai tệp 02' and picked['localIdentity']
   assert await page.evaluate("music.src===namedBlobs['Hai tệp 02.wav']")
   print('R90: two offline imports play individually (exact second WAV), without making a three-file batch',flush=True)
   return
  await tab('Thư viện').click()
  await label('Nhạc trên máy').click()
  batch=[f'Băng thử {i:02}' for i in range(1,19)] if a.many else BATCH
  if a.twins: versions=await twins()
  else:await files(batch)
  await files([SINGLE])
  await label('Quay lại').click()
  await tab('Trang chủ').click()
  await picks.get_by_text(TAGGED_TITLE if a.twins else batch[0],exact=True).first.wait_for()
  assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').length")==0
  await open_review()
  if a.before:
    assert not await text('Xem đợt nhập').count()
    await shot('quick-before')
    assert await page.evaluate('plays.length')==0
    print('R89: two offline files visible, but new valid batch hidden with zero history',flush=True)
    return
  await text('Xem đợt nhập').click()
  panel=page.get_by_test_id('quick-import-list')
  await panel.wait_for()
  assert not await panel.get_by_text(SINGLE,exact=True).count()
  assert await page.evaluate('plays.length')==0
  if a.twins:
   all_labels=await panel.locator('[aria-label^="Phát "]').evaluate_all("els=>els.map(e=>e.getAttribute('aria-label'))")
   if a.twins_before:
    assert len(all_labels)==3 and len(set(all_labels))==1,all_labels
    await shot('quick-twins-before')
    print('R90 fallback: three files with identical embedded tags have the same visible and accessible labels',flush=True)
    return
   assert len(all_labels)==3 and len(set(all_labels))==3,all_labels
   for n in versions:await panel.get_by_text(n+'.mp3',exact=False).wait_for()
   await shot('quick-twins')
   chosen=versions[1]+'.mp3'
   await panel.get_by_role('button',name='Phát '+TAGGED_TITLE+' · Ngân Hà · '+chosen,exact=True).click()
   await page.wait_for_function('window.music&&!music.paused&&music.currentTime>.15')
   await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.length===3",arg=SESSION)
   saved=await state()
   assert saved['queue'][saved['index']]['title']==TAGGED_TITLE,saved
   assert await page.evaluate('name=>music.src===namedBlobs[name]',chosen)
   assert len({x['localIdentity'] for x in saved['queue']})==3
   assert not errors,errors
   print('R90: same-title/artist files show distinct filenames (including keyboard labels); clicked exact 2024 audio; three recording identities separate',flush=True)
   return
  if a.many:
   rows=panel.locator('[aria-label^="Phát "]')
   await expect(rows).to_have_count(16)
   await page.evaluate('holdRead=true')
   await text('Xem thêm').click()
   await page.wait_for_function('holds.length>0')
   await text('Xem đợt nhập').click()
   await page.evaluate('holdRead=false;holds.splice(0).forEach(f=>f())')
   await text('Xem đợt nhập').click()
   await expect(panel.locator('[aria-label^="Phát "]')).to_have_count(16)
   await text('Xem thêm').click()
   await expect(panel.locator('[aria-label^="Phát "]')).to_have_count(18)
   shown=await panel.locator('[aria-label^="Phát "]').evaluate_all("els=>els.map(e=>e.getAttribute('aria-label').slice(5).split(' · ')[0])")
   assert set(shown)==set(batch)
   await panel.locator('[aria-label^="Phát "]').last.click()
   await page.wait_for_function('window.music&&!music.paused&&music.currentTime>.15')
   await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.length===18",arg=SESSION)
   saved=await state()
   assert [r['title'] for r in saved['queue']]==shown and saved['index']==17
   assert not errors,errors
   print('R90 18 files: canceled expansion does not reveal late rows; load again expands to 18; select row 18, queue exact',flush=True)
   return
  for n in BATCH: await panel.get_by_text(n,exact=True).wait_for()
  await shot('quick-after')
  if a.missing:
   await close_review()
   await picks.get_by_text(SINGLE,exact=True).first.click()
   await page.wait_for_function('window.music&&!music.paused&&music.currentTime>.12')
   await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.length",arg=SESSION)
   original=await state()
   await page.evaluate('window.incumbent=music;window.beforeMissing=plays.length')
   await open_review();await text('Xem đợt nhập').click()
   await panel.get_by_text(BATCH[0],exact=True).evaluate("""(e,k)=>{
    const uri=namedBlobs[k];if(!uri)throw Error('Missing test URL');
    URL.revokeObjectURL(uri);e.click();
   }""",BATCH[0]+'.wav')
   await text('Đã bỏ tệp không còn trên máy khỏi danh sách. Bài đang nghe không đổi.').wait_for()
   actual=await state()
   assert actual['queue']==original['queue'] and actual['index']==original['index']
   assert await page.evaluate("music===incumbent && !music.paused && plays.length===beforeMissing")
   if not a.missing_before:
    await expect(panel.locator('[aria-label^="Phát "]')).to_have_count(2)
    await text('Xem đợt nhập').click();await text('Xem đợt nhập').click()
    await expect(panel.locator('[aria-label^="Phát "]')).to_have_count(2)
    await panel.get_by_text(BATCH[1],exact=True).click()
    await page.wait_for_function("name=>window.music&&!music.paused&&music.currentTime>.15&&music.src===namedBlobs[name]",arg=BATCH[1]+'.wav')
    await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.length===2",arg=SESSION)
    saved=await state()
    assert {r['title'] for r in saved['queue']}==set(BATCH[1:]) and saved['queue'][saved['index']]['title']==BATCH[1]
    print('R90 missing file: both surviving rows stay reviewable and only queue after choosing exact WAV',flush=True)
   else:
    assert not await panel.count(), 'The prior app hid the remaining two valid files'
    print('R90 fallback missing file: original playback preserved but both available rows also disappeared',flush=True)
   return

  # Cancel while the real blob readability check is held, before any play.
  await page.evaluate('holdRead=true')
  await panel.get_by_text(BATCH[1],exact=True).click()
  await page.wait_for_function('holds.length===1')
  await close_review()
  await page.evaluate('holdRead=false;holds.splice(0).forEach(f=>f())')
  await page.wait_for_timeout(320)
  assert await page.evaluate('plays.length')==0 and not (await state() or {}).get('queue')
  await open_review(); await text('Xem đợt nhập').click()
  shown=await panel.locator('[aria-label^="Phát "]').evaluate_all("els=>els.map(e=>e.getAttribute('aria-label').slice(5).split(' · ')[0])")
  assert len(shown)==3 and set(shown)==set(BATCH),shown
  if a.first:await page.get_by_test_id('quick-import-start').click()
  else:await panel.get_by_text(BATCH[1],exact=True).click()
  await page.wait_for_function("window.music&&!music.paused&&music.currentTime>.15")
  await page.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.length===3",arg=SESSION)
  saved=await state()
  assert [r['title'] for r in saved['queue']]==shown
  assert saved['queue'][saved['index']]['title']==(shown[0] if a.first else BATCH[1])
  assert saved['queue'][saved['index']]['localIdentity']
  assert not errors,errors
  print('R90: scoped preview, two-file threshold preserved, full new batch with no history, cancel no decoder or queue, exact clicked WAV and order',flush=True)
 finally:await ctx.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
  try:await exercise(b,a)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser();q.add_argument('web',type=lambda q:Path(q).resolve());q.add_argument('--chromium',required=True)
 q.add_argument('--out',type=Path);q.add_argument('--before',action='store_true');q.add_argument('--width',type=int,default=390)
 q.add_argument('--first',action='store_true');q.add_argument('--missing',action='store_true');q.add_argument('--missing-before',action='store_true');q.add_argument('--many',action='store_true');q.add_argument('--twins',action='store_true');q.add_argument('--twins-before',action='store_true');q.add_argument('--two',action='store_true')
 asyncio.run(main(q.parse_args()))
