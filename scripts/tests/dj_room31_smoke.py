"""Intercepted Expo browser, not an iOS simulator. No external API or real history."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,KEY

ONE='Nhạc bên cửa sổ'
TWO='Đọc sách buổi tối'
A='Mình nên nghe bản nào trước?'
B='Cho mình một gợi ý nhạc không lời.'
def fixture():
    data=seed()
    a,b=data[KEY]
    a['title']=ONE
    b['title']=TWO
    b['turns']=[dict(role='user',scopeVersion=1,text='Nhạc nào hợp khi đọc sách?'),
                dict(role='assistant',scopeVersion=1,text='Thử một bản guitar mộc, tiết tấu nhẹ và đều nhé.')]
    turns=[
       ('Một ngày mưa nhẹ, nghe gì nhỉ?', 'Anh thích tiếng piano hay guitar cho chiều nay?'),
       ('Piano nhé, xen một chút guitar.', 'Mình bắt đầu bằng **piano solo**. Đến giữa buổi, thêm guitar dây nylon cho ấm hơn.'),
       ('Gợi ý giúp anh ba bài.', '1. Gymnopédie No. 1\n2. Clair de lune\n3. Lágrima'),
       ('Bản nào có guitar?', '**Lágrima** của Francisco Tárrega. Tiếng dây ngân rất ngắn, nghe gần như một lời thì thầm.'),
       ('Bài đó nên đặt ở đâu?', 'Đặt giữa hai bản piano. Một khoảng nghỉ ngắn để khi tiếng đàn phím trở lại, mình nghe ra màu sắc khác.'),
       ('Anh muốn giữ không khí êm hơn.', 'Vậy mình để guitar khép lại buổi nghe, ngay sau nốt piano cuối cùng.'),
       ('Còn một bài nào cho lúc trời tối hẳn?', 'Thử **Nocturne số 2** của Chopin nhé. Anh muốn mình gợi ý một bản thu cụ thể không?'),
       ('Để sau nhé. Nhắc lại thứ tự giúp mình.', 'Hai bản piano trước, rồi guitar:\n\n1. Gymnopédie No. 1\n2. Clair de lune\n3. Lágrima'),
       ('Đừng thêm bài nữa nhé.', 'Ừ, mình giữ ba bản này thôi.'),
    ]
    a['turns']=[dict(role=role,scopeVersion=1,text=text) for pair in turns for role,text in zip(['user','assistant'],pair)]
    return data

async def scenario(b,web,width,height,out,baseline,film=None):
    ctx=await b.new_context(viewport={'width':width,'height':height},service_workers='block',
       device_scale_factor=1.5 if film else 1, reduced_motion='no-preference' if film else 'reduce')
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(KEY)+"))for(const [k,v] of Object.entries("+json.dumps(fixture())+"))localStorage.setItem(k,JSON.stringify(v));")
    await ctx.add_init_script(r"""const old=window.fetch;window.sent=[];window.fetch=async function(u,o){
      if(!String(u).startsWith('https://dj.invalid/'))return old.apply(this,arguments);
      window.sent.push(o.body);return new Response(new ReadableStream({start(c){
        window.pushDelta=(content,done=false)=>{const j={choices:[{delta:{content},finish_reason:done?'stop':null}]};
        c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(j)+'\n\n'));if(done)c.close();};
      }}),{headers:{'Content-Type':'text/event-stream'}})};""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/other':return await r.fulfill(content_type='text/html',body='other')
            f=(web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(web) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page()
    p.set_default_timeout(25000)
    errors=[]
    p.on('pageerror',lambda error:errors.append(str(error)))
    get=p.get_by_test_id
    label=lambda text:p.get_by_label(text,exact=True)
    field=label('Tin nhắn cho DJ')
    tid=get('dj-transcript')
    async def enter():
        await label('Nói với AI DJ').click()
        await field.wait_for()
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=out/f'{width}-{name}.png')
    async def hold(t=740):
        await p.wait_for_timeout(t if film else 100)
    async def to(title):
        await label('Danh sách cuộc trò chuyện').click()
        await get('dj-history-panel').wait_for()
        await hold()
        await get('dj-history-panel').get_by_text(title,exact=True).click()
        await field.wait_for()
    async def up():
        await tid.evaluate("(n,film)=>n.scroll({top:Math.max(45,n.scrollHeight-n.clientHeight-430),behavior:film?'smooth':'instant'})",bool(film))
        await get('dj-latest').wait_for()
        await p.wait_for_timeout(580 if film else 210)
        return await tid.evaluate("n=>n.scrollTop")
    async def bottom():
        await p.wait_for_function("""()=>{const n=document.querySelector('[data-testid=dj-transcript]');return n&&n.scrollHeight-n.clientHeight-n.scrollTop<46}""")
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await enter()
        await p.get_by_text('Ừ, mình giữ ba bản này thôi.',exact=True).wait_for()
        await p.wait_for_timeout(510)
        await bottom()
        if film:await film.start(p,ctx)
        await hold()
        y=await up()
        await shot('read')
        await hold()
        await label('Đóng').click()
        await label('Nói với AI DJ').wait_for()
        await p.wait_for_timeout(620)
        await enter()
        await p.wait_for_timeout(590)
        restored=await tid.evaluate('n=>n.scrollTop')
        await shot('restored')
        if not baseline:assert abs(restored-y)<4,(restored,y)
        await hold(550)
        if await get('dj-latest').is_visible():await get('dj-latest').click()
        await field.focus()
        if film:
            for i in range(3,len(A),3):
                await field.fill(A[:i]);await p.wait_for_timeout(63)
        await field.fill(A)
        await hold()
        await to(TWO)
        await expect(field).to_have_value('')
        await hold(720)
        await field.fill(B)
        await hold(510)
        await label('Danh sách cuộc trò chuyện').click()
        await get('dj-history-panel').wait_for()
        await hold(1050)
        await shot('history')
        if not baseline:
            rows=get('dj-history-panel').get_by_test_id('dj-history-row')
            await expect(rows.filter(has_text=ONE).get_by_text('Bản nháp',exact=True)).to_be_visible()
            await expect(rows.filter(has_text=TWO).get_by_text('Đang mở · Bản nháp',exact=True)).to_be_visible()
        await get('dj-history-panel').get_by_text(ONE,exact=True).click()
        await field.wait_for()
        await hold()
        print(f'{width}: scroll {y} → {restored}; restored text={await field.input_value()==A}',flush=True)
        if baseline:return
        await expect(field).to_have_value(A)
        assert await p.evaluate('sent.length')==0
        assert await p.evaluate('([a,b])=>Object.values(localStorage).every(v=>!v.includes(a)&&!v.includes(b))',[A,B])
        await label('Gửi').click()
        await p.wait_for_function("window.sent.length===1 && !!window.pushDelta")
        assert B not in await p.evaluate('sent[0]')
        await hold(430)
        await p.evaluate("""()=>pushDelta('{"reply":"Mở đầu bằng **Gymnopédie No. 1** nhé. ')""")
        await get('dj-stream-markdown').wait_for()
        await hold(750)
        reading=await up()
        r=await get('dj-latest').bounding_box()
        t=await tid.bounding_box()
        stop=await get('dj-stop-run').bounding_box()
        assert r and t and stop and r['y']>=t['y']+t['height']-1 and r['x']+r['width']<stop['x']
        await shot('live')
        for text in ['Nhịp ba chậm, đều, ', 'rất hợp để nghe cùng tiếng mưa ngoài cửa. ', 'Cứ để vài giây im lặng trước khi chuyển sang *Clair de lune*.']:
            await p.evaluate('t=>pushDelta(t)',text)
            await hold(280)
        assert abs(await tid.evaluate('n=>n.scrollTop')-reading)<4
        await get('dj-latest').click()
        await bottom()
        await hold(600)
        await p.evaluate("""()=>pushDelta('","searched":false,"toolCallCount":0}',true)""")
        await get('dj-saved-markdown').get_by_text('Clair de lune',exact=True).last.wait_for()
        await expect(get('dj-stop-run')).to_have_count(0)
        await hold(1380)
        await shot('final')
        if film:await film.end()
        await to(TWO)
        await expect(field).to_have_value(B)
        await to(ONE)
        await expect(field).to_have_value('')
        await field.fill('Hôm nọ mình nghe bài gì sau bài của Ngọt, hình như có giọng nữ?')
        await get('dj-local-finder').wait_for()
        assert await label('Gửi').is_enabled()
        await field.fill('Tôi không muốn câu này quay lại.')
        await to(TWO)
        # An external replacement with the same id and revision must invalidate
        # the parked text. It cannot be replayed under another version's consent.
        other=await ctx.new_page()
        await other.goto('https://holysic.test/other')
        await other.evaluate("""key=>{let all=JSON.parse(localStorage.getItem(key));
            const a=all.find(s=>s.id==='main');a.title='Phiên nghe mới';a.turns[0].text='Khác rồi';localStorage.setItem(key,JSON.stringify(all))}""",KEY)
        await to('Phiên nghe mới')
        await expect(field).to_have_value('')
        await field.fill(B)
        await label('Tuỳ chọn tin nhắn').last.click()
        await label('Sửa và gửi lại').click()
        await label('Giữ bản nháp').wait_for()
        await hold(175)
        await shot('review')
        await label('Giữ bản nháp').click()
        await expect(field).to_have_value(B)
        await expect(get('dj-message-actions')).to_have_count(0)
        await label('Tuỳ chọn tin nhắn').last.click()
        await label('Sửa và gửi lại').click()
        await label('Bỏ nháp và sửa').click()
        await expect(field).to_have_value(A)
        await expect(label('Gửi bản sửa')).to_have_count(1)
        assert await p.evaluate('sent.length')==1 and not errors,errors
        print(f'PASS {width}×{height} live read, close/reopen, separate draft per conversation, no localStorage write or cross-send, no overlay on Stop/message, one send, changed same-id draft withdrawn.')
    except Exception:
        try:await shot('error')
        except Exception:pass
        raise
    finally:
        await ctx.close()

async def run(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
        try:
            for w,h in [(390,844),(320,568),(740,320)]:
                await scenario(b,args.web.resolve(),w,h,args.out,args.baseline)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--out',type=Path)
    ap.add_argument('--baseline',action='store_true')
    asyncio.run(run(ap.parse_args()))
