"""DJ roles: real Expo Chat with intercepted Chat Completions and Responses.
Usage: python scripts/tests/ai_dj_conversation_profiles_smoke.py WEB --chromium PATH [--out DIR]
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY

ROLES='@holysic/ai/ai_dj_roles_v1'
CONFIG='@holysic/ai/custom_provider_v1'
A='Xưng em, dùng ví dụ tiếng đàn cello và kể những câu chuyện ngắn.'
B='Reply as a film editor. Say Violet only when discussing a transition.'
C='Đưa một gợi ý rồi so sánh ngắn gọn. Dùng hình ảnh mặt trăng.'
D='Trả lời thân thiện, dễ hiểu. Nêu một ví dụ khi giải thích.'
E='Mở đầu bằng một câu hỏi về bộ phim người nghe chọn.'
Q='Gợi ý một vai trò trò chuyện nhẹ nhàng để anh thử.'
EDIT='Chỉnh vai trò hiện tại để hay hỏi anh về phim.'
async def exercise(browser,root,responses,out):
    captured=[];errors=[]
    width=320 if responses else 390
    ctx=await browser.new_context(viewport=dict(width=width,height=780),service_workers='block')
    data=seed();data[KEY][0]['responseMode']='guide'
    data[CONFIG]['apiFormat']='responses' if responses else 'chat_completions'
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
    await ctx.add_init_script("""const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.refuse&&k.includes('ai_dj_roles_v1'))throw new DOMException('quota','QuotaExceededError');return set.call(this,k,v)}""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='dj.invalid' and u.path==('/v1/responses' if responses else '/v1/chat/completions'):
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            b=r.request.post_data_json;captured.append(b)
            msgs=b.get('input',b.get('messages',[]))
            last=msgs[-1]['content']
            if isinstance(last,list):last=last[0]['text']
            if last in [Q,EDIT]:
                args={'action':'create' if last==Q else 'revise','name':'Trăng' if last==Q else 'Đạo diễn','style':C if last==Q else E,'evidence':last}
                fn={'name':'dj-propose-role','arguments':json.dumps(args,ensure_ascii=False)}
                i='call_'+str(len(captured))
                result={'status':'completed','output':[dict(type='function_call',call_id=i,**fn)]} if responses else {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[dict(id=i,type='function',function=fn)]}}]}
            else:
                reply=D if 'Draft a reusable conversational role' in str(b) else 'Fixture reply '+str(len(captured))
                content=json.dumps({'reply':reply,'searched':False,'toolCallCount':0},ensure_ascii=False)
                result={'status':'completed','output':[{'type':'message','role':'assistant','content':[{'type':'output_text','text':content}]}]} if responses else {'choices':[{'finish_reason':'stop','message':{'content':content}}]}
            return await r.fulfill(headers=h,json=result)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route);pg=await ctx.new_page();pg.set_default_timeout(8500)
    pg.on('pageerror',lambda ex:errors.append(str(ex)))
    def label(name):return pg.get_by_label(name,exact=True)
    async def click(name):await label(name).click()
    async def openchat():
        skip=pg.get_by_text('Bỏ qua',exact=True)
        await skip.or_(label('Nói với AI DJ')).first.wait_for()
        if await skip.is_visible():await skip.click()
        await click('Nói với AI DJ')
    async def roles():
        await pg.get_by_test_id('dj-context-menu').click()
        await pg.get_by_test_id('dj-open-roles').click()
        await label('Tạo vai trò').wait_for()
    async def disk(key=ROLES):return await pg.evaluate("k=>JSON.parse(localStorage.getItem(k))",key)
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await pg.screenshot(path=out/(name+'-'+str(width)+'.png'),animations='disabled')
    async def create(name,style,default):
        await click('Tạo vai trò');await label('Tên vai trò').fill(name);await label('Mô tả vai trò').fill(style)
        await click('Lưu làm mặc định' if default else 'Lưu vai trò')
        await pg.get_by_role('radio',name=name,exact=True).wait_for()
    async def send(q,expect=None):
        n=len(captured)+1
        await label('Tin nhắn cho DJ').fill(q);await click('Gửi')
        if q in [Q,EDIT]:await pg.get_by_test_id('dj-role-draft').last.wait_for()
        else:await pg.get_by_text('Fixture reply '+str(n),exact=True).wait_for()
        assert len(captured)==n,(len(captured),n)
        b=captured[-1];msgs=b.get('messages',b.get('input'))
        s=json.dumps(b,ensure_ascii=False)
        assert 'Keep instrumental picks' not in s and q in s
        if expect:
            assert expect in s and 'listenerRole' in s, s[:280]
            assert all(expect not in str(m) for m in msgs if m.get('role')!='user')
            assert 'role-' not in str([m for m in msgs if m.get('role')=='user'])
        else:assert 'listenerRole' not in str([m for m in msgs if m.get('role')=='user'])
        return s
    try:
        await pg.goto('https://holysic.test/');await openchat()
        await roles()
        assert await pg.get_by_text('Đang giữ lựa chọn cũ: Hướng dẫn nghe',exact=True).is_visible()
        await create('Bạn tập đàn',A,True);await create('Đạo diễn',B,False)
        await shot('roles'); assert not captured
        book=await disk();aid=book['defaultId'];bid=next(r['id'] for r in book['roles'] if r['style']==B)
        assert len(book['roles'])==2 and aid!=bid
        await click('Về hội thoại')
        assert 'Help the listener learn' in await send('First comparison')
        await click('Cuộc trò chuyện mới')
        s=await send('Hôm nay nghe gì?',A);assert 'First comparison' not in s and B not in s
        s=await send('Gợi ý khác?',A);assert 'Fixture reply 2' in s
        await roles();await pg.get_by_role('radio',name='Đạo diễn',exact=True).click()
        s=await send('Nói về nhạc phim',B);assert A not in s and 'Fixture reply 2' not in s
        await pg.reload();await openchat();await send('Quay lại đây',B)
        book=await disk();await send(EDIT,B);assert await disk()==book
        await pg.get_by_test_id('dj-role-draft').last.click()
        assert await label('Mô tả vai trò').input_value()==E
        await shot('revision')
        await click('Lưu vai trò');await label('Tạo vai trò').wait_for();await click('Về hội thoại')
        assert (await disk())['defaultId']==aid
        await send('Bây giờ thì sao?',E)
        await click('Cuộc trò chuyện mới');await send(Q,A)
        assert len((await disk())['roles'])==2
        await pg.get_by_test_id('dj-role-draft').last.click()
        assert await label('Mô tả vai trò').input_value()==C
        await click('Nhờ DJ soạn');await label('Yêu cầu cho DJ').fill('Dễ hiểu và thân thiện')
        await click('Soạn bản nháp')
        await pg.get_by_text('DJ đã soạn bản nháp. Chưa lưu.',exact=True).wait_for()
        assert await label('Mô tả vai trò').input_value()==D
        isolated=json.dumps(captured[-1],ensure_ascii=False)
        assert C in isolated and A not in isolated and Q not in isolated and not captured[-1].get('tools')
        await click('Hoàn tác bản nháp')
        assert await label('Mô tả vai trò').input_value()==C
        await pg.evaluate('window.refuse=true');await click('Lưu làm mặc định')
        await pg.get_by_text('Chưa lưu được. Kiểm tra dung lượng hoặc tải lại vai trò.',exact=True).wait_for()
        assert len((await disk())['roles'])==2
        await pg.evaluate('window.refuse=false');await click('Lưu làm mặc định')
        await label('Tạo vai trò').wait_for();await click('Về hội thoại');await send('Đổi màu trăng',C)
        await roles();await pg.get_by_role('radio',name='Không dùng vai trò',exact=True).click()
        await send('Không dùng vai trò lần này')
        await click('Cuộc trò chuyện mới');await send('Hỏi tiếp',C)
        await roles();await click('Chỉnh sửa Trăng');await click('Xoá vai trò');await click('Xác nhận xoá')
        await label('Tạo vai trò').wait_for();assert not (await disk()).get('defaultId') and C not in str(await disk())
        if responses:
            await pg.add_style_tag(content='div[dir="auto"], textarea, input{font-size:200% !important;}')
            await pg.wait_for_timeout(100)
            assert await pg.evaluate("document.documentElement.scrollWidth<=innerWidth")
            await shot('large')
        await click('Về hội thoại');await send('Vai trò đã xoá')
        assert not errors,errors
        print('PASS',width,'Responses' if responses else 'Chat Completions',len(captured),'mock requests: legacy, default, per chat, restart, DJ revise + draft, isolated editor, storage refusal, opt-out, deletion')
    except Exception:
        print('Debug',width,'requests',len(captured),'errors',errors,'DOM',(await pg.locator('body').inner_text())[-950:])
        await shot('debug')
        raise
    finally:await ctx.close()

async def run(root,executable,out):
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=executable,args=['--disable-dev-shm-usage'])
        try:
            for responses in [False,True]:await exercise(browser,root.resolve(),responses,out)
        finally:await browser.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--out',type=Path);v=a.parse_args();asyncio.run(run(v.export,v.chromium,v.out))
