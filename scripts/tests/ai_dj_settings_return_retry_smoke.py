"""Real typed draft -> consent -> explicit return/send. Retry is bound to exact session/draft/recipient.
Usage: python scripts/tests/ai_dj_settings_return_retry_smoke.py <export> --chromium <binary>
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

async def run(root,exe):
 async with async_playwright() as pw:
  br=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
  ctx=await br.new_context(viewport={'width':320,'height':568},service_workers='block')
  data=seed();data[SETTINGS]['consents']=[]
  await ctx.add_init_script('if(!localStorage.getItem("r5.fixture")){localStorage.setItem("r5.fixture","1");for(const[k,v]of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));}')
  wire=[];good=True;fail_status=503
  async def route(r):
   u=urlsplit(r.request.url);h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST,OPTIONS','Access-Control-Allow-Headers':'*'}
   if u.hostname=='holysic.test':
    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    return await r.fulfill(status=404,body='')
   if u.hostname in ('dj.invalid','changed.invalid') and u.path.endswith('/chat/completions'):
    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
    body=r.request.post_data_json;wire.append((u.hostname,body))
    if not good:return await r.fulfill(status=fail_status,headers=h,json={'error':{'message':'temporary fixture outage'}})
    return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Safe finished answer','searched':False,'toolCallCount':0})}}]})
   await r.abort()
  await ctx.route('**/*',route)
  try:
   p=await ctx.new_page();p.set_default_timeout(13000);await p.goto('https://holysic.test/')
   skip=p.get_by_text('Bỏ qua',exact=True);home=p.get_by_label('Nói với AI DJ',exact=True)
   await skip.or_(home).first.wait_for()
   if await skip.is_visible():await skip.click()
   await home.click();box=p.get_by_label('Tin nhắn cho DJ',exact=True);send=p.get_by_role('button',name='Gửi',exact=True)
   q='Quiet private draft before permission';await box.fill(q);assert not await send.is_enabled() and not wire
   await p.get_by_text('Cài đặt AI & Quyền riêng tư',exact=True).click()
   await p.get_by_test_id('ai-settings-detail-privacy').wait_for();assert not wire
   # Back even without approval must not submit or discard the text.
   await p.get_by_test_id('dj-settings-return').click();assert await box.input_value()==q and not wire
   await p.get_by_text('Cài đặt AI & Quyền riêng tư',exact=True).click()
   await p.get_by_text('Xem và xác nhận',exact=True).click()
   await p.get_by_text('Cho phép và lưu',exact=True).click()
   await p.get_by_test_id('dj-settings-return').click();assert await box.input_value()==q and not wire
   await send.click();await p.get_by_text('Safe finished answer',exact=True).wait_for()
   assert len(wire)==1 and q in json.dumps(wire[0][1])
   # A 503 after transport handoff is *not* proof that the server did not
   # handle the turn. Preserve its uncertain status. Opening a new draft is local only.
   good=False;uncertain='Original unconfirmed handoff';await box.fill(uncertain);await send.click()
   await p.get_by_text('Chưa xác nhận',exact=True).wait_for();before=len(wire)
   await p.get_by_text('Soạn lượt mới với câu này',exact=True).click()
   assert await box.input_value()==uncertain and len(wire)==before
   raw=await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",KEY)
   assert sum(1 for row in raw for turn in row['turns'] if turn.get('text')==uncertain and turn.get('delivery')=='unconfirmed')==1
   # In contrast a first-request explicit rate rejection does qualify for the bound retry.
   fail_status=429;lost='Retry only this explicit question';await box.fill(lost);await send.click()
   retry=p.get_by_test_id('dj-retry-failed')
   try:await retry.wait_for()
   except Exception:
    print('retry screen', (await p.locator('body').inner_text())[-1300:], 'calls',len(wire),flush=True);raise
   assert await box.input_value()==lost
   before=len(wire);good=True;await retry.click()
   await p.wait_for_function("([k,s])=>JSON.parse(localStorage.getItem(k)).some(x=>x.turns.filter(t=>t.text===s).length===1&&x.turns.filter(t=>t.text==='Safe finished answer').length===2)",arg=[KEY,lost])
   assert len(wire)==before+1 and json.dumps(wire[-1][1]).count(lost)==1
   # A provider change without a new gesture may never receive the old retry.
   good=False;old='Do not send this retry to new provider';await box.fill(old);await send.click();await retry.wait_for();before=len(wire)
   await p.evaluate("""()=>{const k='@holysic/ai/custom_provider_v1',c=JSON.parse(localStorage.getItem(k));c.baseUrl='https://changed.invalid/v1';localStorage.setItem(k,JSON.stringify(c));}""")
   await retry.click();await p.get_by_text('Nơi nhận hoặc quyền chia sẻ đã thay đổi. Xem lại bản nháp rồi bấm Gửi.',exact=True).wait_for()
   assert await box.input_value()==old and len(wire)==before
   print('PASS local draft before consent, exact settings destination, return with or without approval makes no remote request; explicit send/retry exactly once, changed endpoint not contacted.')
  finally:await ctx.close();await br.close()
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium))
