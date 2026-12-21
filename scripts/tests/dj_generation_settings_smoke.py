"""Real Settings -> Chat, both API formats, browser storage, stale form, mock-only HTTP."""
import argparse,asyncio,json,re
from pathlib import Path
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,hub,CONFIG,read

async def run(root,binary,out):
 async with async_playwright() as pw:
  browser=await pw.chromium.launch(executable_path=binary,args=['--disable-dev-shm-usage'])
  ctx=await browser.new_context(viewport={'width':390,'height':844},service_workers='block')
  f=Fixture(root.resolve(),ctx)
  await f.start()
  calls=[];fail=False;errors=[]
  # Fixture.start() primes localStorage on navigation; the initial opaque
  # about:blank is not an app document and has no storage access.
  ctx.on('page',lambda page:page.on('pageerror',lambda e:errors.append((page.url,str(e))) if page.url.startswith('https://holysic.test/') else None))
  async def relay(route):
   headers={'access-control-allow-origin':'*','access-control-allow-headers':'*'}
   if route.request.method=='OPTIONS':return await route.fulfill(status=204,headers=headers)
   calls.append((route.request.url,route.request.post_data_json))
   if fail:return await route.fulfill(status=400,headers=headers,json={'error':{'param':'top_p','message':'PRIVATE TEXT'}})
   answer=json.dumps(dict(reply='Thông số nhận được '+str(len(calls)),searched=False,toolCallCount=0))
   if route.request.url.endswith('/responses'):
    frame={'type':'response.completed','response':{'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':answer}]}]}}
    return await route.fulfill(headers=headers,content_type='text/event-stream',body='data: '+json.dumps(frame)+'\n\ndata: [DONE]\n\n')
   await route.fulfill(headers=headers,json={'choices':[{'index':0,'message':{'role':'assistant','content':answer},'finish_reason':'stop'}]})
  for suffix in ['chat/completions','responses']:
   await ctx.route('https://dj.invalid/v1/'+suffix,relay)
  save=lambda:p.get_by_role('button',name='Lưu cấu hình',exact=True)
  field=lambda k:p.get_by_test_id('dj-gen-'+k)
  model=lambda:p.get_by_placeholder('vd. gpt-4o-mini hoặc qwen3:8b')
  async def fill(k,v):
   await field(k).fill(v)
   assert await field(k).input_value()==v
  async def choose(k,v):
   await field(k).click();await field(k+'-'+v).click()
  async def saved():
   await save().click()
   await p.get_by_text(re.compile('^Đã lưu endpoint và lựa chọn model')).wait_for()
   await p.wait_for_function("()=>!document.querySelector('[role=progressbar]')")
   return await read(p,CONFIG)
  async def form():
   page=await hub(f,'connection')
   await page.get_by_test_id('dj-gen-open').click()
   await page.get_by_test_id('dj-gen-temperature').wait_for()
   return page
  async def chat(n):
   page=await f.home()
   await page.get_by_label('Nói với AI DJ',exact=True).click()
   await page.get_by_label('Tin nhắn cho DJ',exact=True).fill('Chào Miu lần '+str(n))
   await page.get_by_label('Gửi',exact=True).click()
   if fail:
    await page.get_by_text('Máy chủ từ chối tham số top_p',exact=False).last.wait_for()
    assert 'PRIVATE TEXT' not in await page.locator('body').inner_text()
    await page.get_by_role('button',name='Mở cài đặt',exact=True).last.wait_for()
   else:await page.get_by_text('Thông số nhận được '+str(n),exact=True).last.wait_for()
   assert len(calls)==n
   await page.close()
   return calls[-1]
  async def snap(name,anchor):
   if not out:return
   out.mkdir(parents=True,exist_ok=True)
   await field(anchor).evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
   await p.wait_for_timeout(170)
   await p.screenshot(path=str(out/(name+'.png')))
  try:
   p=await form()
   old=await read(p,CONFIG)
   assert 'generation' not in old
   for key,bad in [('temperature','2.1'),('topP','-.2'),('outputTokens','16.2')]:
    await fill(key,bad); assert await save().is_disabled();await fill(key,'')
   await fill('temperature','0');await fill('topP','0,73');await fill('outputTokens','509')
   await choose('effort','none');await choose('verbosity','low')
   await choose('limit','max_completion_tokens')
   await field('extra').click()
   await fill('presencePenalty','0');await fill('frequencyPenalty','-1.25');await fill('seed','0')
   assert await read(p,CONFIG)==old and not calls
   await snap('chat-390','outputTokens')
   await p.evaluate('k=>window.failKey=k',CONFIG)
   await save().click();await p.get_by_text('Không lưu được cấu hình',exact=False).first.wait_for()
   assert await read(p,CONFIG)==old and await field('topP').input_value()=='0,73'
   await p.evaluate('window.failKey=null')
   conf=await saved()
   assert len(conf['generation']['profiles'])==1 and not calls
   await p.close()
   p=await form()
   assert await field('temperature').input_value()=='0' and await field('topP').input_value()=='0.73'
   await snap('settings-chat-390','outputTokens')
   await field('reset').click();assert not await field('temperature').input_value()
   await field('undo').click();assert await field('temperature').input_value()=='0'
   await p.close()
   url,b=await chat(1)
   assert url.endswith('/chat/completions') and b['temperature']==0 and b['top_p']==.73
   assert b['max_completion_tokens']==509 and 'max_tokens' not in b and b['seed']==0
   assert b['presence_penalty']==0 and b['frequency_penalty']==-1.25
   assert b['verbosity']=='low' and b['reasoning_effort']=='none' and b['tools'] and b['response_format']
   print('PASS Settings → reload → Chat: comma decimals, exact zeros, failed persistence + retry, undo, Chat Completions request.')
   p=await form()
   await p.get_by_role('radio',name='Responses',exact=True).click()
   assert not await field('temperature').input_value() and not await field('extra').count()
   await fill('outputTokens','2048');await fill('topP','0')
   assert '1024' in await field('cap').inner_text()
   await choose('effort','high');await choose('verbosity','medium')
   await p.get_by_text('Tùy chọn Responses',exact=False).first.click()
   await p.get_by_test_id('ai-provider-public-summary').click()
   conf=await saved();assert len(conf['generation']['profiles'])==2
   await p.close()
   url,b=await chat(2)
   assert url.endswith('/responses') and b['top_p']==0 and b['max_output_tokens']==1024
   assert not {'temperature','max_tokens','max_completion_tokens','frequency_penalty','seed','presence_penalty'}&set(b)
   assert b['reasoning']=={'summary':'auto','effort':'high'}
   assert b['text']['verbosity']=='medium' and b['text']['format'] and b['tools'] and b['stream']
   print('PASS independent Responses profile: streamed completion, no Chat-only fields or inherited temperature, summary + effort, format + verbosity, reserve cap.')
   fail=True
   await chat(3);fail=False
   print('PASS HTTP 400: allowlisted parameter named in Chat; no raw response text, no replay.')
   p=await form()
   await snap('settings-responses-390','outputTokens')
   await model().fill('different-model')
   assert not await field('topP').input_value()
   await fill('temperature','1.9')
   await saved();await p.close()
   p=await form();assert await field('temperature').input_value()=='1.9'
   await model().fill('test');assert await field('topP').input_value()=='0'
   await field('reset').click()
   conf=await saved();assert len(conf['generation']['profiles'])==2
   assert not any(x['modelId']=='test' and x['apiFormat']=='responses' for x in conf['generation']['profiles'])
   await p.get_by_role('radio',name='Chat Completions',exact=True).click()
   assert await field('topP').input_value()=='0.73'
   await field('extra').click()
   await p.set_viewport_size({'width':320,'height':720})
   await field('effort').click()
   await snap('chat-320','effort')
   await p.evaluate("""()=>{let root=document.querySelector('[data-testid=dj-generation]');let els=[...root.querySelectorAll('[dir=auto],input')];
       const sizes=els.map(e=>parseFloat(getComputedStyle(e).fontSize));els.forEach((e,i)=>{e.style.fontSize=(sizes[i]*2)+'px';e.style.lineHeight='normal'})}""")
   await p.wait_for_function("""()=>{const field=k=>document.querySelector('[data-testid=dj-gen-'+k+']').getBoundingClientRect();
     return field('topP').top>field('temperature').bottom}""")
   await snap('chat-320-large','temperature')
   bad=await p.evaluate("""()=>{let root=document.querySelector('[data-testid=dj-generation]');return [...root.querySelectorAll('[dir=auto],input,[role=radio],[role=button]')].filter(e=>{
      let r=e.getBoundingClientRect();return r.width&& (r.left<-1||r.right>innerWidth+1|| (e.tagName!=='INPUT'&&e.scrollWidth>e.clientWidth+2)|| (e.matches('[role=radio],[role=button],input')&&r.height<43))
   }).map(e=>[e.tagName,e.textContent,e.clientWidth,e.scrollWidth,e.getBoundingClientRect().height])}""")
   assert not bad,bad
   print('PASS model switch & scoped reset with sibling profiles retained; 320px doubled text and touch-target checks.')
   await p.close()
   stale=await form()
   p=await form()
   await p.get_by_placeholder('https://api.example.com/v1').fill('https://second-model.invalid/v1')
   assert not await field('temperature').input_value() and not await field('topP').input_value()
   conf=await saved();assert 'generation' not in conf and 'dj.invalid' not in str(conf)
   await p.close()
   p=stale
   await fill('temperature','1.7');await save().click()
   await p.get_by_text('Cấu hình đã thay đổi',exact=False).first.wait_for()
   assert await read(p,CONFIG)==conf and len(calls)==3 and not f.errors and not errors, (f.errors,errors)
   print('PASS endpoint replacement drops prior overrides; stale form cannot restore them. Zero Settings generation requests.')
  finally:await ctx.close();await browser.close()

if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('root',type=Path);a.add_argument('--chromium');a.add_argument('--out',type=Path)
 args=a.parse_args();asyncio.run(run(args.root,args.chromium,args.out))
