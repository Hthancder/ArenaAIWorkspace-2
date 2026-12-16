"""Offline check: stream a comparison into real Chat; inspect both reduced and full motion."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, KEY

OPENING="## Đường về\nEm chọn bản **Live** để mở đầu. Tiếng guitar mộc và giọng hát nghe gần hơn.\n\n"
TABLE="| Bản thu | Điểm khác biệt | Độ dài |\n| :--- | --- | ---: |\n| **Live** | Guitar mộc | 4:32 |\n| Studio | Dàn dây | 3:51 |"
ENDING="\n\n### Thứ tự nghe\n1. Đường về · Live\n2. Nắng cuối ngày\n\n> Còn nếu nghe khi đọc sách, em sẽ đổi thứ tự.\n> Bản phòng thu êm hơn."

async def scenario(browser, root, out, width, scale, light, baseline=False):
    data=seed()
    data[KEY]=[]
    data['@holysic/preferences_v1']=dict(language='vi',themeMode='light' if light else 'dark',motionFx='off' if light else 'full',launchAnimation='off')
    ctx=await browser.new_context(viewport={'width':width,'height':844},device_scale_factor=1.5,
        service_workers='block', reduced_motion='reduce' if light else 'no-preference',
        color_scheme='light' if light else 'dark')
    await ctx.add_init_script('for (const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));')
    await ctx.add_init_script(r"""window.sent=0;const orig=window.fetch;window.fetch=async function(u,o){
      if(!String(u).startsWith('https://dj.invalid/'))return orig.apply(this,arguments);
      window.sent++;
      return new Response(new ReadableStream({start(c){window.delta=(content,end)=>{
        const part={choices:[{delta:{content},finish_reason:end?'stop':null}]};
        c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(part)+'\n\n'));if(end)c.close();}}}),
        {headers:{'Content-Type':'text/event-stream'}})};""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();errors=[]
    p.on('pageerror',lambda error:errors.append(str(error)))
    p.set_default_timeout(8500)
    get=p.get_by_test_id
    tag=f'{width}-{scale}'
    async def shot(name):
        if out: await p.screenshot(path=out/f'{tag}-{name}.png')
    async def send(s,end=False):
        await p.evaluate("([s,end])=>window.delta(s,end)",[s,end])
        await p.wait_for_timeout(145)
    def encode(s):
        return json.dumps(s, ensure_ascii=False)[1:-1]
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Bản Live và Studio khác nhau thế nào?')
        await p.get_by_label('Gửi',exact=True).click()
        await p.wait_for_function('typeof window.delta==="function"')
        await send('{"reply":"'+encode(OPENING))
        await send(encode(TABLE[:TABLE.index('**Live')+5]))
        draft=get('dj-stream-markdown')
        await draft.wait_for()
        await send(encode(TABLE[TABLE.index('**Live')+5:]))
        await draft.get_by_text('3:51',exact=False).first.wait_for()
        await p.wait_for_timeout(250)
        await shot('stream')
        if not baseline: assert await draft.get_by_test_id('dj-md-table').count()==1
        await send(encode(ENDING)+'","searched":false,"toolCallCount":0}',True)
        saved=get('dj-saved-markdown')
        await saved.get_by_text('Nắng cuối ngày',exact=False).first.wait_for()
        if scale>1:
            await p.evaluate("""scale=>{const q=document.querySelector('[data-testid=dj-saved-markdown]');
              const pairs=[...q.querySelectorAll('div,span')].filter(x=>[...x.childNodes].some(c=>c.nodeType===3))
                .map(x=>[x,parseFloat(getComputedStyle(x).fontSize)]);
              for(const [x,s] of pairs){x.style.fontSize=s*scale+'px';x.style.lineHeight=1.45*s*scale+'px'}}""",scale)
        await p.wait_for_timeout(450)
        await shot('saved')
        if not baseline:
            assert await saved.get_by_test_id('dj-md-table').count()==1
            assert '---' not in await saved.text_content()
            assert '|' not in await saved.text_content()
            assert await saved.get_by_role('heading',name='Đường về').count()==1
            assert await saved.get_by_role('heading',name='Thứ tự nghe').count()==1
            assert await saved.get_by_text('4:32',exact=True).first.is_visible()
            assert await saved.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
            assert await saved.evaluate('n=>[...n.querySelectorAll("div")].every(e=>e.scrollWidth<=e.clientWidth+1)')
        assert await p.evaluate("window.sent")==1
        assert not errors,errors
        print('PASS',tag,'light' if light else 'dark')
    finally: await ctx.close()

async def main(args):
    if args.out: args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as api:
        b=await api.chromium.launch(**({'executable_path':args.chromium} if args.chromium else {}))
        for w,scale,light in [(390,1,False),(320,1,True),(320,2,True)]:
            await scenario(b,args.web.resolve(),args.out,w,scale,light,args.baseline)
        await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--out',type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--baseline',action='store_true')
    asyncio.run(main(ap.parse_args()))
