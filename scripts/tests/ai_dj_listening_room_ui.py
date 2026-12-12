"""Real exported app, synthetic history; no live providers. Optional screenshots are QA artifacts."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

async def main(root,out,old,chromium):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=chromium,args=['--no-sandbox'])
        for width,height in [(390,844),(320,430),(1024,760)]:
            if old and width!=390: continue
            ctx=await b.new_context(viewport={'width':width,'height':height},device_scale_factor=1,service_workers='block')
            raw=seed();raw[KEY]=[]; posts=[]
            await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(raw)+"))localStorage.setItem(k,JSON.stringify(v))")
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='holysic.test':
                    f=(root/(unquote(u.path).lstrip('/')or'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                if u.hostname=='dj.invalid' and u.path.endswith('chat/completions'):
                    h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    posts.append(r.request.post_data_json)
                    return await r.fulfill(headers=h,json={'choices':[{'index':0,'finish_reason':'stop','message':{'role':'assistant','content':json.dumps({'reply':'**Bắt đầu với nhịp chậm.** Một bản piano ít lời sẽ hợp với buổi sáng đọc sách.','toolCallCount':0,'searched':False})}}]})
                await r.abort()
            await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(12000)
            await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_label('Nói với AI DJ',exact=True).click()
            field=p.get_by_label('Tin nhắn cho DJ',exact=True);await field.wait_for();await p.wait_for_timeout(400)
            if out and width==390:await p.screenshot(path=str(out/'empty.png'))
            await field.fill('Gợi ý nhạc để đọc sách sáng nay.');await field.press('Control+Enter')
            await p.get_by_test_id('dj-saved-markdown').get_by_text('Bắt đầu với nhịp chậm.').wait_for()
            await p.wait_for_timeout(140)
            if out and width==390:await p.screenshot(path=str(out/'conversation.png'))
            assert len(posts)==1
            if not old:
                assert await p.get_by_test_id('dj-header').count()==1
                assert not await p.get_by_test_id('dj-listening-room').count()
                if width==1024:
                    box=await field.bounding_box()
                    assert box['width']<=800,box
                await p.get_by_test_id('dj-context-menu').click()
                await p.get_by_test_id('dj-context-sources').click()
                await p.get_by_label('Bỏ Lịch sử nghe',exact=True).click()
                await p.get_by_test_id('dj-context-menu').click()
                await field.fill('Nháp chưa gửi')
                await p.get_by_label('Điều DJ nhớ',exact=True).click()
                await p.get_by_label('Về hội thoại',exact=True).click()
                assert await field.input_value()=='Nháp chưa gửi'
                if width==390:
                    # Simulate enlarged text (not a claim about actual iOS Dynamic Type).
                    await p.evaluate("""() => document.querySelectorAll('[dir=auto], textarea').forEach(x=>{const z=parseFloat(getComputedStyle(x).fontSize);x.style.fontSize=z*1.6+'px';x.style.lineHeight='1.3';})""")
                    await p.get_by_test_id('dj-context-menu').click()
                box=await field.bounding_box();assert box and box['x']>=0 and box['y']>=0 and box['x']+box['width']<=width+1 and box['y']+box['height']<=height+1,(width,height,box)
                assert await p.evaluate('document.documentElement.scrollWidth <= innerWidth')
                assert len(posts)==1
            await ctx.close()
        await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('web',type=Path);a.add_argument('--out',type=Path);a.add_argument('--baseline',action='store_true');a.add_argument('--chromium',default='/tmp/chromium');args=a.parse_args()
    if args.out:args.out.mkdir(parents=True,exist_ok=True)
    asyncio.run(main(args.web.resolve(),args.out,args.baseline,args.chromium))
