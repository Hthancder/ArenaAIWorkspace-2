"""Offline real app: history removed/blocked before or during a recall must not cross the wire."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_day_replay_handoff_smoke import fixture,HISTORY,SETTINGS,KEY
PREFS='@holysic/preferences_v1'
async def scenario(browser,root,case):
    state,day=fixture();posts=[];errors=[]
    ctx=await browser.new_context(timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v));")
    # Hold the first conversation verification after the real captured source read. All
    # storage is genuine and both tabs retain their independent application state.
    await ctx.add_init_script("""window.addEventListener('storage',e=>e.stopImmediatePropagation(),true);
    const old=Storage.prototype.getItem;Storage.prototype.getItem=function(k){
      if(window.arm&&k==='@holysic/history_v1')window.dayReads=(window.dayReads||0)+1;
      return old.call(this,k)};
    const locks=navigator.locks,orig=locks.request.bind(locks);locks.request=async function(name,...args){
      if(window.arm&&window.dayReads>=2&&name==='holysic.ai.conversations.v1'&&!window.held){
        window.held=true;await new Promise(r=>window.releaseDay=r);
      }return orig(name,...args)};
    """)
    p=await ctx.new_page();p.set_default_timeout(12000);p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            b=r.request.post_data_json;posts.append(b)
            if len(posts)==1:
                if case.startswith('mid_'):await p.evaluate('window.arm=true')
                m={'tool_calls':[{'id':'c1','type':'function','function':{'name':'dj-recall-listening-day','arguments':'{}'}}]}
            else:m={'content':json.dumps(dict(reply='Fixture plain answer',searched=False,toolCallCount=0))}
            return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'tool_calls' if len(posts)==1 else 'stop','message':m}]})
        await r.abort()
    await ctx.route('**/*',route);await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click()
    await p.get_by_label('Nói với AI DJ',exact=True).click()
    other=await ctx.new_page();await other.goto('https://holysic.test/no-page')
    async def change(kind):
        if kind=='erase':await other.evaluate("k=>localStorage.removeItem(k)",HISTORY)
        elif kind=='block':await other.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k)||'{}');s.blacklist={tracks:[],artists:['Fixture artist']};localStorage.setItem(k,JSON.stringify(s));}""",PREFS)
        elif kind=='revoke':await other.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.consents=[];localStorage.setItem(k,JSON.stringify(s));}""",SETTINGS)
        elif kind=='corrupt':await other.evaluate("k=>localStorage.setItem(k,'{not json')",HISTORY)
        elif kind=='badrows':await other.evaluate("k=>localStorage.setItem(k,'[{}]')",HISTORY)
        elif kind=='badpolicy':await other.evaluate("k=>localStorage.setItem(k,'{\"blacklist\":0}')",PREFS)
    async def send(q):
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await p.get_by_label('Gửi',exact=True).click()
    if case.startswith('pre_'):await change(case[4:])
    await send('Hôm qua mình đã nghe những bài gì?')
    if case.startswith('mid_'):
        await p.wait_for_function('window.held');assert len(posts)==1
        await change(case[4:]);await p.evaluate('window.releaseDay()')
    if case=='followup':
        await p.get_by_label('Xem ngày nghe trên máy',exact=True).wait_for()
        assert 'Repeated melody' in await p.evaluate('k=>localStorage.getItem(k)',KEY)
        await change('erase');await send('Explain syncopation simply')
        await p.get_by_text('Fixture plain answer',exact=True).wait_for()
        assert len(posts)==3 and all(s not in json.dumps(posts[-1]) for s in ['Repeated melody','Day tune','Beyond provider sample'])
    elif case in ('pre_erase','pre_block'):
        for _ in range(120):
            if len(posts)>=2:break
            await p.wait_for_timeout(100)
        assert len(posts)==2,posts
        result=json.loads(next(m['content'] for m in posts[1]['messages'] if m['role']=='tool'))['result']
        assert result['playCount']==0 and not result['tracks'],result
    else:
        # The first handoff is uncertain, but its local cancellation must still be explained.
        notice=('Không xác minh được lịch sử trên máy.' if case.startswith('pre_') else
                'Đã dừng câu trả lời.' if case=='mid_revoke' else 'Lịch sử đã thay đổi.')
        await p.get_by_text(notice,exact=False).last.wait_for()
        await p.get_by_text('Chưa xác nhận',exact=True).last.wait_for()
        assert len(posts)==1 and not any(m['role']=='tool' for m in posts[0]['messages'])
    assert all(marker not in json.dumps(posts) for marker in ('HS_PRIVATE_E5','HS_DRAFT_E5'))
    assert not errors,errors
    print('PASS: '+case+'; original storage events withheld; '+str(len(posts))+' POST(s).',flush=True);await ctx.close()
async def run(root,exe,cases):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        try:
            for case in cases:await scenario(b,root.resolve(),case)
        finally:await b.close()
if __name__=='__main__':
    cases=['pre_erase','pre_block','pre_corrupt','pre_badrows','pre_badpolicy','mid_erase','mid_block','mid_revoke','followup']
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--case',choices=cases);v=a.parse_args()
    asyncio.run(run(v.export,v.chromium,[v.case] if v.case else cases))
