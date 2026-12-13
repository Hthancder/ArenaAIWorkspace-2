"""Three per-chat response styles against real Expo web and an intercepted local provider."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY

async def run(root,executable):
    root=root.resolve(); captured=[]; errors=[]
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=executable,args=['--disable-dev-shm-usage'])
        try:
            ctx=await browser.new_context(viewport=dict(width=320,height=780),service_workers='block')
            await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(seed())+"))localStorage.setItem(k,JSON.stringify(v));")
            await ctx.add_init_script("""const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.refuse&&k.includes('ai_dj_sessions_v1'))throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v)}""")
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
                    h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    b=r.request.post_data_json;captured.append(b)
                    return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Fixture reply '+str(len(captured)),'searched':False,'toolCallCount':0})}}]})
                if u.hostname=='holysic.test':
                    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                await r.abort()
            await ctx.route('**/*',route);pg=await ctx.new_page();pg.set_default_timeout(8000)
            pg.on('pageerror',lambda ex:errors.append(str(ex)))
            await pg.goto('https://holysic.test/');await pg.get_by_text('Bỏ qua',exact=True).click()
            label=lambda name:pg.get_by_label(name,exact=True)
            async def openchat():await label('Nói với AI DJ').click()
            async def openstyle(mode):
                await pg.get_by_test_id('dj-context-menu').click()
                await label('Cách DJ trả lời: '+mode).click()
            async def verify_style(mode):
                await pg.get_by_test_id('dj-context-menu').click()
                await label('Cách DJ trả lời: '+mode).wait_for()
                await pg.get_by_test_id('dj-context-menu').click()
            async def choose(old,new,action='Áp dụng'):
                await openstyle(old);await pg.get_by_role('radio',name=new,exact=True).click();await label(action).click()
            async def send(q,part):
                n=len(captured)+1
                await label('Tin nhắn cho DJ').fill(q);await label('Gửi').click();await pg.get_by_text('Fixture reply '+str(n),exact=True).wait_for()
                b=captured[-1];msgs=b['messages'];assert part in msgs[0]['content'],msgs[0]
                assert [m['content'] for m in msgs if m['role']=='user'][-1]==q
                assert 'Keep instrumental picks' not in json.dumps(b)
            async def disk():return await pg.evaluate("k=>JSON.parse(localStorage.getItem(k))",KEY)
            await openchat();await choose('Cân bằng','Chọn nhanh','Hủy');assert not captured
            await choose('Cân bằng','Hướng dẫn nghe');await verify_style('Hướng dẫn nghe')
            assert next(x for x in await disk() if x['id']=='main')['responseMode']=='guide' and not captured
            assert await pg.evaluate('document.documentElement.scrollWidth<=innerWidth')
            await send('Explain the first comparison','Help the listener learn');await send('How about another?','Help the listener learn')
            await pg.reload();await openchat();await verify_style('Hướng dẫn nghe')
            await label('Cuộc trò chuyện mới').click();await verify_style('Cân bằng')
            prior_count=len(await disk())
            await choose('Cân bằng','Chọn nhanh');await verify_style('Chọn nhanh');assert len(await disk())==prior_count+1
            await openstyle('Chọn nhanh');await label('Đặt lại').click();await verify_style('Cân bằng')
            assert len(await disk())==prior_count and len(captured)==2
            await send('Fresh isolated topic','Keep replies short and conversational')
            assert 'Explain the first comparison' not in json.dumps(captured[-1])
            await choose('Cân bằng','Chọn nhanh');await send('One pick please','Lead with one usable pick')
            await pg.evaluate('window.refuse=true');await choose('Chọn nhanh','Hướng dẫn nghe');await pg.get_by_text('Chưa lưu được. Kiểm tra lại và thử lại.',exact=True).wait_for()
            assert any(x.get('responseMode')=='quick' for x in await disk());await pg.evaluate('window.refuse=false')
            await label('Đặt lại').click();await verify_style('Cân bằng')
            await label('Danh sách cuộc trò chuyện').click();await pg.get_by_text('Main fixture',exact=True).click()
            await verify_style('Hướng dẫn nghe')
            # Applying a mode before the first message should not permanently name the row 'New conversation'.
            await label('Cuộc trò chuyện mới').click();await choose('Cân bằng','Chọn nhanh')
            await send('Named from first prompt','Lead with one usable pick')
            assert any(x['title']=='Named from first prompt' and x.get('responseMode')=='quick' for x in await disk())
            assert len(captured)==5
            await pg.evaluate("k=>{const v=JSON.parse(localStorage.getItem(k));v.consents=[];localStorage.setItem(k,JSON.stringify(v))}",SETTINGS)
            await pg.reload();await openchat();await label('Tin nhắn cho DJ').fill('No permission');assert await label('Gửi').is_disabled()
            assert len(captured)==5 and not errors,errors
            print('PASS: all three fixed wire instructions, two guide turns, 320px, no traffic on management, cancel/apply/reset, storage refusal, reopen/isolation, no private note or revoked transfer.')
        finally:await browser.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');v=a.parse_args();asyncio.run(run(v.export,v.chromium))
