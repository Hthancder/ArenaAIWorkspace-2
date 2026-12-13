"""Offline production browser: local opt-in, full library, exact reload and narrow provider context."""
import asyncio,argparse,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
async def run(root,exe):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox','--disable-dev-shm-usage']);c=await b.new_context(service_workers='block')
  d=seed();main=d[KEY][0];turns=[dict(role='assistant' if i%2 else 'user',text='Old marker '+str(i),scopeVersion=1) for i in range(40)]
  main['turns']=turns; d[KEY]=[main]+[dict(d[KEY][1],id='other'+str(i),title='Unrelated '+str(i)) for i in range(29)]
  await c.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(d)+"))localStorage.setItem(k,JSON.stringify(v));")
  await c.add_init_script("const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.failWrite&&k==="+json.dumps(KEY)+")throw new DOMException('full','QuotaExceededError');return original.call(this,k,v)}")
  bodies=[]
  async def route(r):
   u=urlsplit(r.request.url)
   if u.hostname=='dj.invalid':
    headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=headers)
    bodies.append(r.request.post_data_json);return await r.fulfill(headers=headers,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Test saved reply','searched':False,'toolCallCount':0})}}]})
   f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if u.hostname=='holysic.test' and f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   return await r.abort()
  await c.route('**/*',route);p=await c.new_page();p.set_default_timeout(9000)
  async def openchat(first=False):
   await p.goto('https://holysic.test/');skip=p.get_by_text('Bỏ qua',exact=True)
   if first:await skip.click()
   await p.get_by_label('Nói với AI DJ',exact=True).click()
  async def read():return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY)
  await openchat(True);inp=p.get_by_label('Tin nhắn cho DJ');send=p.get_by_label('Gửi',exact=True)
  await inp.fill('must not send');await inp.press('Control+Enter');assert await send.is_disabled() and not bodies
  hist=p.get_by_label('Danh sách cuộc trò chuyện');await hist.click();ext=p.get_by_test_id('dj-extend-history')
  await p.evaluate('window.failWrite=true');await ext.click();await p.wait_for_timeout(450)
  assert not (await read())[0].get('localMessageCap') and not bodies
  await p.evaluate('window.failWrite=false');await ext.click();await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k))[0].localMessageCap===100',arg=KEY)
  await p.get_by_label('Về hội thoại',exact=True).click()
  for i in range(2):
   await inp.fill('New local prompt '+str(i));await send.click()
   await p.wait_for_function('(p)=>JSON.parse(localStorage.getItem(p[0]))[0].turns.length===p[1]',arg=[KEY,42+2*i])
  assert len(bodies)==2 and all(m['content']!='Old marker 0' for m in bodies[-1]['messages'])
  snap=await read();assert len(snap)==30 and [x['text'] for x in snap[0]['turns'][:40]]==[x['text'] for x in turns]
  await openchat();await p.get_by_text('Old marker 0',exact=True).wait_for();assert (await read())==snap
  await p.get_by_label('Cuộc trò chuyện mới',exact=True).click();await inp.fill('Do not evict');await inp.press('Control+Enter')
  assert await send.is_disabled() and (await read())==snap and len(bodies)==2
  await b.close();print('PASS: default cap; failed then explicit per-thread extension; exact 44-message reload; older wire row omitted; full library retained all 30.')
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');v=a.parse_args();asyncio.run(run(v.export.resolve(),v.chromium))
