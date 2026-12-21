"""Optional local reveal must not put a keyboard target in its accessibility-hidden copy."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS
from dj_context22_smoke import END

async def run(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium)
        try:
            ctx=await browser.new_context(viewport={'width':390,'height':820},reduced_motion='no-preference',service_workers='block')
            data=seed();data[END]['streamingEnabled']=False
            data['@holysic/dj_appearance_v1']={'mascot':True,'reveal':True}
            await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));')
            await ctx.add_init_script(r"""
                window.localRequests=[];const before=window.fetch;
                window.fetch=function(u,opts){
                  if(String(u)!=='https://dj.invalid/v1/chat/completions')return before.apply(this,arguments);
                  localRequests.push(JSON.parse(opts.body));
                  return new Promise(resolve=>{window.replyLocal=reply=>resolve(new Response(JSON.stringify({
                    choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply,searched:false,toolCallCount:0})}}]
                  }),{headers:{'Content-Type':'application/json'}}));});
                };""")
            async def route(r):
                u=urlsplit(r.request.url)
                f=(args.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if u.hostname=='holysic.test' and f.is_relative_to(args.web) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                if u.hostname=='music.example':return await r.fulfill(content_type='text/plain',body='Local proof safely intercepted.')
                return await r.abort()
            await ctx.route('**/*',route)
            p=await ctx.new_page();errors=[];p.on('pageerror',lambda err:errors.append(str(err)));p.set_default_timeout(13000)
            await p.goto('https://holysic.test/')
            await p.get_by_text('Bỏ qua',exact=True).click()
            await p.get_by_label('Nói với AI DJ',exact=True).click()
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Gợi ý cho anh một cách nghe jazz chậm.')
            await p.get_by_label('Gửi',exact=True).click()
            await p.wait_for_function('typeof replyLocal==="function"')
            await p.evaluate('reply=>replyLocal(reply)','[Nghe ví dụ](https://music.example/guide)\n\nBắt đầu thật chậm. '+('Cho tiếng piano đủ khoảng trống, rồi từ từ nghe nền bass và tiếng chổi. '*3))
            pane=p.get_by_test_id('dj-stream-markdown');button=p.get_by_test_id('dj-reveal-now')
            await pane.get_by_text('Bắt đầu thật chậm.',exact=False).first.wait_for()
            await button.focus();await p.keyboard.press('Shift+Tab')
            keyboard=await p.evaluate("""()=>{const n=document.activeElement;return {href:n?.getAttribute('href'),
                caption:n?.textContent?.slice(0,120),hiddenAncestor:!!n?.closest('[aria-hidden=true]')};}""")
            links=await pane.locator('[href]').count()
            print('Animated visual-only subtree:',links,'href elements; Shift+Tab focus',keyboard,flush=True)
            if args.baseline:assert links==1 and keyboard['href']=='https://music.example/guide' and keyboard['hiddenAncestor'],keyboard
            else:assert links==0 and not keyboard['hiddenAncestor'],(links,keyboard)
            if args.out:
                args.out.mkdir(exist_ok=True,parents=True)
                await p.screenshot(path=args.out/'local-reveal-focus.png')
            await button.press('Enter')
            real=p.get_by_test_id('dj-saved-markdown').get_by_role('link',name='Nghe ví dụ')
            await expect(real).to_have_attribute('href','https://music.example/guide')
            async with p.expect_popup() as popup:await real.press('Enter')
            opened=await popup.value
            await opened.wait_for_url('https://music.example/guide')
            assert await opened.evaluate('window.opener===null')
            await opened.close()
            assert not errors and await p.evaluate('localRequests.length===1'),errors
            print('PASS actual local animation while text complete; final link accessible, exactly one POST',flush=True)
        finally:await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--out',type=Path)
    p.add_argument('--baseline',action='store_true')
    a=p.parse_args();a.web=a.web.resolve()
    asyncio.run(run(a))
