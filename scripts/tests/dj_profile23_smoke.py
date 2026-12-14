"""Profile consent with real settings + chat and both intercepted model transports.
Only synthetic data, served and inspected locally, no API key or live web requests.
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_queue_lookup_smoke import PREF
END='@holysic/ai/custom_provider_v1'
MEM='@holysic/ai/ai_dj_memory_v1'
async def exercise(browser,root,mode,args):
    responses=mode.endswith('responses')
    w=320 if responses else 390
    ctx=await browser.new_context(viewport={'width':w,'height':730 if responses else 844},
                                  timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    d=seed(); d.pop(KEY); d[MEM]=[dict(id='nauto-old',text='OLD_PRIVATE',autoLocalOnly=True,topic='personal_preference',usedCount=0,createdAt=1)]
    d[END]['apiFormat']='responses' if responses else 'chat_completions'
    d[PREF]=dict(profileName='Mây 夏',playerStyle='LIQUID',profileSignature='PRIVATE_SIGNATURE',
      profileAvatar='PRIVATE_AVATAR',accountName='PRIVATE_ACCOUNT',enabledModules={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False},
      language='vi',launchAnimation='off',minimalHintSeen=True)
    if "memory" in mode:d[SETTINGS]["memory"]=dict(useLocally=True,shareWithProvider=False,inferredPreferences='review',explicitRequests='automatic')
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for (const [k,v] of Object.entries("+json.dumps(d)+"))localStorage.setItem(k,JSON.stringify(v))")
    await ctx.add_init_script(r"""
    window.requests=[];
    const old=fetch;
    window.fetch=function(url,opts){
      if(!String(url).startsWith('https://dj.invalid/'))return old.apply(this,arguments);
      const responses=String(url).endsWith('/responses');
      const i=requests.length,r={responses,body:JSON.parse(opts.body),aborted:false};requests.push(r);
      return new Promise((resolve,reject)=>{
        opts.signal.addEventListener('abort',()=>{r.aborted=true;reject(new DOMException('Aborted','AbortError'))},{once:true});
        const finish=data=>resolve(new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}}));
        r.call=(name,args)=>{
          const fn={name,arguments:JSON.stringify(args)},id='call_'+i;
          finish(responses?{status:'completed',output:[{type:'function_call',call_id:id,...fn}]}:
            {choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id,type:'function',function:fn}]}}]});
        };
        r.reply=text=>{const s=JSON.stringify({reply:text,searched:false,toolCallCount:0});
          finish(responses?{status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:s}]}]}:
            {choices:[{finish_reason:'stop',message:{content:s}}]})};
      })
    };
    """)
    errs=[]; remote=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if 'Mây' in r.request.url or 'PRIVATE' in r.request.url or u.hostname in ('dj.invalid','api.tavily.com'):
            remote.append(u.path)
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page(); p.set_default_timeout(7200);p.set_default_navigation_timeout(35000)
    p.on('pageerror',lambda e:errs.append(str(e)))
    by=p.get_by_test_id
    def label(s):return p.get_by_label(s,exact=True)
    def text(s):return p.get_by_text(s,exact=True)
    async def snap(tag):
        if args.out:
            args.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=args.out/f'{tag}-{w}.png',animations='disabled')
    async def storage(key):
        return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
    async def set_fields(key,**entries):
        await p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),...v}))',[key,entries])
    async def home():
        button=label('Nói với AI DJ');skip=text('Bỏ qua')
        await skip.or_(button).first.wait_for()
        if await skip.is_visible():await skip.click()
        await button.click()
        await label('Tin nhắn cho DJ').wait_for()
    async def reload():
        await p.reload();await home()
    async def send(s):
        n=await p.evaluate('requests.length')
        await label('Tin nhắn cho DJ').fill(s)
        await label('Gửi').click()
        await p.wait_for_function('n=>requests.length===n+1',arg=n)
        req=await p.evaluate('requests.at(-1).body')
        body=json.dumps(req,ensure_ascii=False)
        assert (await p.evaluate('requests.at(-1).responses'))==responses
        assert 'PRIVATE_' not in body and 'profileStamp' not in body and 'nauto-' not in body
        return body
    async def reply(s):
        await p.evaluate('s=>requests.at(-1).reply(s)',s)
        await by('dj-stop-run').wait_for(state='detached')
        await text(s).first.wait_for()
    async def consent(options,enabled=True):
        await by('dj-context-menu').click()
        await label('Cài đặt AI & Quyền riêng tư').click()
        await by('ai-settings-door-privacy').click()
        await text('Xem quyền chia sẻ').click()
        for name in options:
            row=p.get_by_role('checkbox',name=name,exact=True)
            await row.scroll_into_view_if_needed()
            if (await row.get_attribute('aria-checked')=='true')!=enabled:await row.click()
            assert (await row.get_attribute('aria-checked')=='true')==enabled
        if enabled:await snap('choices')
        await text('Cho phép và lưu').click()
        await text('Cho phép và lưu').wait_for(state='detached')
        settings=await storage(SETTINGS)
        assert all('listener_profile' not in c['categories'] for c in settings['consents'] if c['featureId']!='ai-dj-agent')
        assert ('listener_profile' in settings['remoteDataCategories'])==enabled,settings['remoteDataCategories']
        await by('dj-settings-return').click()
    try:
        await p.goto('https://holysic.test/');await home()
        name='Tên gọi và kiểu trình phát'
        body=await send('Chào DJ!')
        assert 'Mây 夏' not in body and 'holySicListener' not in body
        await reply('Chào bạn!')
        music='Thói quen nghe và chi tiết bản thu'
        remember='Nhớ qua các cuộc trò chuyện'
        options=[name,music]+([remember] if 'memory' in mode else [])
        await consent(options)
        if 'memory' in mode:
            # Real role editor, a fresh session and an explicit user request must work together.
            style='Nói ấm áp, súc tích như một người bạn quen nghe jazz.'
            await by('dj-context-menu').click()
            await by('dj-open-roles').click()
            await label('Tạo vai trò').click()
            await label('Tên vai trò').fill('Bạn nghe cùng')
            await label('Mô tả vai trò').fill(style)
            await label('Lưu làm mặc định').click()
            await p.get_by_role('radio',name='Bạn nghe cùng',exact=True).wait_for()
            await label('Về hội thoại').click()
            await label('Cuộc trò chuyện mới').click()
            prior='anh thích màu xanh da trời'
            new='anh thích màu hổ phách hơn'
            async def requested(fact,directive,old=None):
                body=await send(directive+' “'+fact+'”')
                assert 'dj-suggest-memory' in body and 'OLD_PRIVATE' not in body
                assert 'Mây 夏' in body and style in body and 'listenerRole' in body
                if old:assert old in body
                decision=dict(action='save_requested',requestEvidence=directive,quote=fact,continueTask=False,category='personal_preference')
                if old:decision.update(replaces=old)
                await p.evaluate("d=>requests.at(-1).call('dj-suggest-memory',d)",decision)
                await by('dj-stop-run').wait_for(state='detached')
                await by('dj-auto-memory-receipt').last.wait_for()
                rows=await storage(MEM)
                assert len(rows)==2 and rows[0]['text']==fact and rows[0]['requestedFor'] and rows[0]['autoLocalOnly'],rows
                return rows[0]
            saved=await requested(prior,'AI DJ nhớ là')
            await snap('remembered')
            await reload()
            await label('Cuộc trò chuyện mới').click()
            body=await send('Bìa playlist nên dùng tông màu gì?')
            assert prior in body and 'requestedPreferences' in body and 'OLD_PRIVATE' not in body
            assert 'Mây 夏' in body and style in body and 'listenerRole' in body
            assert 'dj-listening-patterns' in body and 'dj-propose-role' in body
            assert 'AI DJ nhớ là' not in body and 'requestedFor' not in body and 'savedTasteNotes' not in body
            await reply('Mây 夏, mình chọn xanh da trời, hợp với điều bạn đã dặn.')
            updated=await requested(new,'Sửa lại giúp anh',prior)
            assert updated['id']==saved['id'] and updated['revision']!=saved['revision']
            await snap('corrected')
            await label('Hoàn tác lưu ghi chú').last.click()
            await p.wait_for_function("([k,t])=>JSON.parse(localStorage.getItem(k))[0].text===t",arg=[MEM,prior])
            await label('Cuộc trò chuyện mới').click()
            await requested(new,'Sửa ghi nhớ thành',prior)
            await reload();await label('Cuộc trò chuyện mới').click()
            body=await send('Chọn một màu nền nhé.')
            assert new in body and prior not in body and 'OLD_PRIVATE' not in body
            assert style in body and 'Mây 夏' in body
            await reply('Hổ phách nhé.')
            await consent(options,False)
            await label('Cuộc trò chuyện mới').click()
            body=await send('Bạn biết gì về màu mình thích?')
            assert all(x not in body for x in (prior,new,'Mây 夏','OLD_PRIVATE'))
            assert style in body, 'Revoking name & memory should not silently erase the chosen role'
            await reply('Chưa có dữ liệu.')
            assert not remote and not errs,(remote,errs)
            print('PASS',mode,'explicit quoted save → cold new chat → exact correction + undo → cold correction only → revoke')
            return
        body=await send('Bạn có biết nên gọi mình thế nào không?')
        assert 'Mây 夏' in body and 'LIQUID' in body and 'holySicListener' in body,body[:250]
        await reply('Mình sẽ gọi bạn là Mây 夏.')
        await by('dj-context-menu').click()
        assert 'tên gọi' in await by('dj-chat-disclosure').inner_text()
        await snap('profile')
        await text('Nguồn cho tin này').click()
        await label('Bỏ Tên gọi và kiểu trình phát').click()
        await by('dj-context-menu').click()
        body=await send('Lượt này dùng cách gọi chung nhé.')
        assert 'Mây 夏' not in body and 'holySicListener' not in body
        await reply('Được nhé.')
        body=await send('Bạn còn nhớ không?')
        assert 'Mình sẽ gọi bạn là Mây 夏.' in body
        await reply('Còn chứ.')
        await set_fields(PREF,profileName='Nắng 梨')
        await reload()
        body=await send('Chào buổi sáng.')
        assert 'Nắng 梨' in body and 'Mây 夏' not in body and 'Còn chứ.' not in body
        await reply('Chào Nắng 梨.')
        body=await send('Sẵn sàng chưa?')
        await set_fields(PREF,profileName='Khác 月')
        await p.evaluate("requests.at(-1).reply('PRIVATE_LATE_REPLY')")
        await by('dj-stop-run').wait_for(state='detached')
        assert 'PRIVATE_LATE_REPLY' not in str(await storage(KEY))
        await reload();await consent(options,False)
        body=await send('Tối nay nghe gì?')
        assert all(s not in body for s in ['Nắng 梨','Mây 夏','Khác 月','holySicListener'])
        await reply('Một bản jazz nhẹ nhé.')
        assert not remote and not errs,(remote,errs)
        print('PASS',mode,'profile consent open/off, identity + player, per-turn omission, live rename, stale response, revoke')
    except Exception:
        print('FAIL',mode,errs,await p.evaluate('requests.length'),(await p.locator('body').inner_text())[-1550:]);await snap('failure');raise
    finally:await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,headless=True)
        for x in args.modes.split(','):await exercise(b,args.root.resolve(),x,args)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--modes',default='chat,responses,memory-chat,memory-responses')
    ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
