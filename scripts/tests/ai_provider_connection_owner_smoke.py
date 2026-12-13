"""Mock-only Chromium: discovered models, status and auth errors belong to the tested connection."""
import argparse,asyncio,re
from pathlib import Path
from urllib.parse import urlsplit
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,hub,CONFIG
async def run(root,binary):
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(executable_path=binary,args=['--disable-dev-shm-usage'])
  ctx=await browser.new_context(viewport={'width':390,'height':844},service_workers='block')
  f=Fixture(root.resolve(),ctx);await f.start()
  p=await hub(f,'connection')
  a='https://dj.invalid/v1';b='https://second-model.invalid/v1'
  sent=[];entered=asyncio.Event();release=asyncio.Event();hold=False;deny=False;model_override=None
  async def models(r):
   if r.request.method=='OPTIONS':
    return await r.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'})
   sent.append(r.request.url)
   host=urlsplit(r.request.url).hostname;assert host in ('dj.invalid','second-model.invalid')
   if hold:entered.set();await release.wait()
   h={'Access-Control-Allow-Origin':'*'}
   if deny:return await r.fulfill(status=401,headers=h,json={'error':{'message':'unauthorized'}})
   try:await r.fulfill(headers=h,json={'data':[{'id':model_override or ('A_ONLY' if host=='dj.invalid' else 'B_ONLY')}]})
   except Exception:
    if not r.request.failure:raise
  await ctx.route('**/models',models)
  try:
   url=p.get_by_placeholder('https://api.example.com/v1');check=p.get_by_role('button',name='Kiểm tra & tải model',exact=True)
   badge=p.get_by_text(re.compile(r'^Kết nối được ·'))
   async def fill(field,value):
    # Expo on web can blur fields during the keyboard's layout transition. Confirm accepted text.
    for i in range(4):
     await field.fill(value);await p.wait_for_timeout(80)
     if await field.input_value()==value:return
    raise AssertionError('Input did not retain intended value')
   await check.click();await badge.wait_for()
   await fill(url,b);assert not await badge.count() and sent==[a+'/models']
   await fill(url,a);hold=True;await check.click();await asyncio.wait_for(entered.wait(),6)
   await fill(url,b);await fill(url,a);release.set()
   await p.wait_for_function("()=>Array.from(document.querySelectorAll('[role=button]')).find(x=>x.textContent.includes('Kiểm tra & tải model'))?.getAttribute('aria-disabled')!=='true'")
   assert not await badge.count() and sent==[a+'/models']*2,'ABA repainted stale success'
   # A post-check auth edit also invalidates positive status even if the URL is unchanged.
   hold=False;await check.click();await badge.wait_for()
   key=p.get_by_placeholder('Tuỳ chọn với endpoint không yêu cầu khoá')
   await fill(key,'FAKE_FIXTURE_ONLY');assert not await badge.count()
   await fill(url,b);assert await key.input_value()==''
   manual=p.get_by_placeholder('vd. gpt-4o-mini hoặc qwen3:8b')
   await p.get_by_test_id('ai-provider-compatibility').click()
   await fill(manual,'manual-b');await p.get_by_role('button',name='Lưu cấu hình',exact=True).click()
   await p.wait_for_function("([k,b])=>JSON.parse(localStorage.getItem(k)).baseUrl===b",arg=[CONFIG,b])
   config=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',CONFIG)
   assert config['compatibilityMode'] is True
   assert config['modelId']=='manual-b' and all(m['id']!='A_ONLY' for m in config['models'])
   assert sent==[a+'/models']*3 and 'FAKE_FIXTURE_ONLY' not in str(config)
   await p.close();p=await hub(f,'connection')
   assert await p.get_by_placeholder('https://api.example.com/v1').input_value()==b
   assert await p.get_by_placeholder('vd. gpt-4o-mini hoặc qwen3:8b').input_value()=='manual-b'
   check=p.get_by_role('button',name='Kiểm tra & tải model',exact=True)
   deny=True;await check.click();await p.get_by_text('Endpoint từ chối API key hoặc quyền truy cập.',exact=True).wait_for()
   assert sent==[a+'/models']*3+[b+'/models']
   deny=False;await check.click();await p.get_by_text(re.compile(r'^Kết nối được ·')).wait_for()
   assert sent==[a+'/models']*3+[b+'/models']*2
   # Change an auth field on the SAME recipient while a failure is in flight.
   deny=True;hold=True;entered.clear();release.clear();await check.click();await asyncio.wait_for(entered.wait(),6)
   await fill(p.get_by_placeholder('Tuỳ chọn với endpoint không yêu cầu khoá'),'SYNTHETIC_NEW_CREDENTIAL')
   release.set();await p.wait_for_function("()=>!document.querySelector('[role=progressbar]')")
   assert not await p.get_by_text('Endpoint từ chối API key hoặc quyền truy cập.',exact=True).count()
   assert not await p.get_by_text(re.compile(r'^Kết nối được ·')).count()
   assert sent==[a+'/models']*3+[b+'/models']*3
   # A stuck check must not make the B form wait; B can run before A's reply is released.
   url=p.get_by_placeholder('https://api.example.com/v1');await fill(url,a)
   entered.clear();release.clear();deny=False;hold=True
   await check.click();await asyncio.wait_for(entered.wait(),6);await fill(url,b)
   assert await check.is_enabled() and not await p.get_by_text(re.compile(r'^Kết nối được ·')).count()
   hold=False;await check.click();await p.get_by_text(re.compile(r'^Kết nối được ·')).wait_for()
   release.set();await p.wait_for_timeout(100)
   assert sent[-2:]==[a+'/models',b+'/models'] and len(sent)==8
   # Keep results for the same recipient, but a superseded check cannot select over newer intent.
   mode=lambda text:p.get_by_text(text,exact=True)
   manual=p.get_by_placeholder('vd. gpt-4o-mini hoặc qwen3:8b')
   async def held_check():
    nonlocal hold
    entered.clear();release.clear();hold=True
    await check.click();await asyncio.wait_for(entered.wait(),6)
   async def finish_check():
    nonlocal hold
    release.set();await p.get_by_text(re.compile(r'^Kết nối được ·')).wait_for();hold=False
   await mode('Tải tự động').click();await held_check()
   await mode('Nhập thủ công').click();await fill(manual,'MANUAL_FINAL_AFTER_CHECK');await finish_check()
   assert await manual.input_value()=='MANUAL_FINAL_AFTER_CHECK'
   await mode('Lưu cấu hình').click()
   await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).modelId==='MANUAL_FINAL_AFTER_CHECK'",arg=CONFIG)
   await mode('Tải tự động').click();await held_check()
   await mode('Nhập thủ công').click();await mode('Tải tự động').click();await finish_check()
   assert await manual.input_value()=='MANUAL_FINAL_AFTER_CHECK','an Auto→Manual→Auto round trip revived old choice authority'
   # A radio action is deliberate too, even when a previously visible picker row disappears.
   model_override='NEW_ONLY';await held_check()
   await p.get_by_role('radio',name='B_ONLY · B_ONLY',exact=True).click();await finish_check()
   assert await manual.input_value()=='B_ONLY'
   await check.click();await p.get_by_text(re.compile(r'^Kết nối được ·')).wait_for()
   assert await manual.input_value()=='NEW_ONLY','only the subsequent explicit Auto check may select its fresh proposal'
   assert len(sent)==12 and sent[-4:]==[b+'/models']*4
   print('PASS A-only check; B edit zero traffic; held A→B→A rejected; credential edit clears status; manual B survives reopen with no A-only models; B401 and one explicit successful retry.')
  finally:release.set();await ctx.close();await browser.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');v=a.parse_args();asyncio.run(run(v.export,v.chromium))
