"""Exercise existing-schedule edit in real Chat and Settings. Synthetic provider and local rows only."""
import argparse,asyncio,datetime,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
SKEY='@holysic/ai/music_schedules_v1'
Q='Dời lịch nghe của mình sang 08:30 và soạn 30 phút.'
Q2='Dời muộn thêm 15 phút.'
name='dj-propose-schedule-edit'
NOW=1796994000000 # 2026-12-11 13:00 UTC
def make(i,paused=False):
  return dict(timing='daily',time='07:00',date='2026-12-10',zone='Asia/Ho_Chi_Minh',interval=60,goal='five',limit=7,
    id=f'private-schedule-{i}',rev=3,anchor=NOW-86400000,expires=NOW+7*86400000,nextAt=NOW+11*3600000,paused=paused,runs=1,
    receipt=dict(at=NOW-13*3600000,state='empty',trackIds=[]),history=[dict(at=NOW-13*3600000,checkedAt=NOW-13*3600000+1000,state='empty')])
async def case(browser,root,width,mode,evidence):
 ctx=await browser.new_context(viewport={'width':width,'height':680},service_workers='block',timezone_id='Asia/Ho_Chi_Minh')
 p=await ctx.new_page();p.set_default_timeout(24000 if mode=='back' else 9000)
 if mode=='back':p.set_default_navigation_timeout(100000)
 state=seed();state.pop(KEY);
 for c in state[SETTINGS]['consents']:c['grantedAt']=NOW-86400000
 rows=[make(1),make(2,paused=True)]
 state[SKEY]=rows
 await ctx.add_init_script("if(!localStorage.getItem('schedule-fixture')){localStorage.setItem('schedule-fixture','1');for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v));}")
 requests=[];errors=[]
 async def route(r):
  u=urlsplit(r.request.url)
  if u.hostname=='holysic.test':
   f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
   if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
   return await r.fulfill(status=404,body='')
  h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,OPTIONS'}
  if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
  if u.hostname=='dj.invalid' and r.request.method=='POST':
   body=r.request.post_data_json;requests.append(body);msg=next(m['content'] for m in reversed(body['messages']) if m['role']=='user')
   toolnames=[v['function']['name'] for v in body.get('tools',[])]
   if name not in toolnames or any(t in json.dumps(body) for t in ['private-schedule-1','private-schedule-2','Asia/Ho_Chi_Minh']):errors.append((toolnames,msg));return await r.fulfill(status=400,body='invalid fixture')
   exact=Q2 if Q2 in msg else Q
   args=dict(evidence=exact,time='08:30' if exact==Q else '',shiftMinutes=15 if exact==Q2 else 0,intervalMinutes=0,goal='minutes_30' if exact==Q else 'unchanged')
   return await r.fulfill(headers=h,json={'choices':[{'index':0,'finish_reason':'tool_calls','message':{'tool_calls':[dict(id='schedule-change',type='function',function=dict(name=name,arguments=json.dumps(args)))]}}]})
  return await r.abort()
 await ctx.route('**/*',route)
 await p.clock.install(time=datetime.datetime.fromtimestamp(NOW/1000,datetime.timezone.utc))
 await p.goto('https://holysic.test/',wait_until='commit' if mode=='back' else 'load')
 skip=p.get_by_text('Bỏ qua',exact=True)
 await skip.or_(p.get_by_label('Nói với AI DJ',exact=True)).first.wait_for(timeout=75000 if mode=='back' else 9000)
 if await skip.is_visible():await skip.click()
 disk=lambda:p.evaluate("k=>JSON.parse(localStorage.getItem(k))",SKEY)
 if mode in ('manual','row'):
  await p.get_by_role('tab',name='HolySic',exact=True).click()
  await p.get_by_text('AI & Quyền riêng tư',exact=True).last.click()
  await p.get_by_test_id('ai-settings-schedule-door').click()
  panel=p.get_by_test_id('dj-schedules')
  await panel.get_by_role('button',name='Quản lý',exact=True).nth(1).click()
  if mode=='manual':
   await panel.get_by_role('button',name='Sửa',exact=True).click()
   await panel.get_by_label('Giờ HH:MM').fill('08:45')
   await panel.get_by_role('button',name='Lưu lịch',exact=True).click()
  else:
   await panel.get_by_role('button',name='Sửa cùng DJ',exact=True).click()
   await p.get_by_label('Thay đổi bạn muốn').fill(Q);await p.get_by_test_id('dj-schedule-ask').click()
   await expect(p.get_by_test_id('dj-schedule-change-diff')).to_contain_text('07:00 → 08:30');assert await disk()==rows
   await p.get_by_test_id('dj-schedule-edit-apply').click()
  await p.get_by_text('Đã cập nhật chính lịch này.',exact=False).wait_for()
  current=await disk();assert len(current)==2 and current[0]==rows[0]
  target=current[1];assert target['time']==('08:45' if mode=='manual' else '08:30') and target['rev']==4 and target['goal']==('five' if mode=='manual' else 30)
  for k in ['paused','anchor','expires','runs','limit','receipt','history','zone','id']:assert target[k]==rows[1][k],k
  assert (len(requests)==0 if mode=='manual' else len(requests)==1 and [v['function']['name'] for v in requests[0]['tools']]==[name]) and not errors
  await p.reload();assert (await disk())[1]==target;await ctx.close();print('PASS schedule edit',mode,width,len(requests),flush=True);return
 await p.get_by_label('Nói với AI DJ',exact=True).click()
 box=p.get_by_label('Tin nhắn cho DJ',exact=True);await box.fill(Q);await p.wait_for_timeout(180);
 if not await box.input_value():await box.fill(Q)
 try:await p.get_by_label('Gửi',exact=True).click()
 except:print('no send',await p.locator('body').inner_text(),errors,flush=True);raise
 try:await p.get_by_test_id('dj-schedule-edit-door').click()
 except Exception:print('debug',mode,errors,[str(b.get('messages'))[-900:] for b in requests],(await p.locator('body').inner_text())[-2200:],flush=True);raise
 await p.get_by_test_id('dj-schedule-target-1').click()
 diff=p.get_by_test_id('dj-schedule-change-diff');await expect(diff).to_contain_text('07:00 → 08:30');await expect(diff).to_contain_text('5 bài → 30 phút')
 assert await disk()==rows and len(requests)==1
 assert await p.get_by_test_id('dj-schedule-edit-review').evaluate('e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1')
 if mode=='back':
  door=p.get_by_test_id('dj-schedule-edit-door')
  back=p.get_by_role('button',name='Về hội thoại',exact=True)
  await back.click()
  await expect(door).to_be_visible()
  await door.click()
  await p.get_by_test_id('dj-schedule-target-1').click()
  refinement=p.get_by_label('Thay đổi bạn muốn')
  await refinement.fill(Q2)
  await back.press('Enter')
  guard=p.get_by_test_id('dj-schedule-discard-review')
  await expect(guard).to_be_visible()
  keep=guard.get_by_role('button',name='Tiếp tục sửa',exact=True)
  await expect(keep).to_be_focused()
  await keep.press('Enter')
  await expect(refinement).to_have_value(Q2)
  await back.click()
  await guard.get_by_role('button',name='Bỏ thay đổi',exact=True).click()
  await expect(door).to_be_visible()
  assert await disk()==rows and len(requests)==1 and not errors
  await door.click()
  await p.get_by_test_id('dj-schedule-target-1').click()
  await expect(diff).to_contain_text('07:00 → 08:30')
  await p.get_by_test_id('dj-schedule-edit-discard').click()
  await back.click()
  await expect(door).to_have_count(0)
  await ctx.close();print('PASS schedule proposal survives Back and discarded refinement, only explicit rejection retires it',width,flush=True);return
 if mode=='refine':
  await p.get_by_label('Thay đổi bạn muốn').fill(Q2);await p.get_by_test_id('dj-schedule-ask').click()
  await expect(diff).to_contain_text('07:00 → 08:45');await expect(diff).to_contain_text('5 bài → 30 phút')
  await expect(p.get_by_test_id('dj-schedule-last-instruction')).to_contain_text(Q2)
  assert len(requests)==2 and [v['function']['name'] for v in requests[-1]['tools']]==[name]
 if evidence and mode=='refine':evidence.mkdir(parents=True,exist_ok=True);await p.screenshot(path=str(evidence/f'schedule-edit-{width}.png'))
 if mode in ('discard','delete','pause','corrupt'):
  if mode=='discard':await p.get_by_test_id('dj-schedule-edit-discard').click();assert await disk()==rows
  else:
   await p.evaluate("""([k,mode])=>{let r=JSON.parse(localStorage.getItem(k));if(mode==='delete')r.splice(1,1);
     else if(mode==='pause'){r[1].paused=false;r[1].rev++}else r[1].zone='Asia/Tokyo';localStorage.setItem(k,JSON.stringify(r));}""",[SKEY,mode])
   changed=await disk();await p.get_by_test_id('dj-schedule-edit-apply').click();await p.get_by_text('Lịch đã thay đổi hoặc không còn khả dụng.',exact=False).wait_for();assert await disk()==changed
   await p.get_by_text('Chọn lại lịch',exact=True).click()
   if mode=='delete':await expect(p.get_by_test_id('dj-schedule-target-1')).to_have_count(0)
   else:
    current=p.get_by_test_id('dj-schedule-target-1');await current.wait_for()
    if mode=='corrupt':await expect(p.get_by_test_id('dj-schedule-edit-review')).to_contain_text('Asia/Tokyo')
   assert await disk()==changed
 else:
  await p.get_by_test_id('dj-schedule-edit-apply').click()
  await p.get_by_text('Đã cập nhật chính lịch này.',exact=False).wait_for()
  curr=await disk();assert curr[0]==rows[0] and len(curr)==2
  target=curr[1];assert target['time']==('08:45' if mode=='refine' else '08:30') and target['goal']==30 and target['rev']==4
  for k in ['paused','anchor','expires','runs','limit','receipt','history','zone','id']:assert target[k]==rows[1][k],k
  await p.reload();assert (await disk())[1]==target
 assert not errors, errors
 await ctx.close();print('PASS schedule edit',mode,width,len(requests),flush=True)
async def main(a):
 async with async_playwright() as p:
  b=await p.chromium.launch(headless=True,executable_path=a.chromium,args=['--disable-dev-shm-usage'])
  for c in (a.case.split(',') if a.case else ['refine','apply','discard','delete','pause','corrupt','manual','row']):await case(b,a.root.resolve(),a.width,c,a.evidence)
  await b.close()
if __name__=='__main__':
 ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium',default='/tmp/chromium');ap.add_argument('--width',type=int,default=390);ap.add_argument('--evidence',type=Path);ap.add_argument('--case');asyncio.run(main(ap.parse_args()))
