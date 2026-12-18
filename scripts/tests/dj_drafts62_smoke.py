"""Actual HolySic Chat + intercepted providers; no external service or real listener data.
Run against frozen R61 with --baseline to reproduce the two old leaks/losses.
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed

APP='@holysic/preferences_v1'
MEM='@holysic/ai/ai_dj_memory_v1'
CFG='@holysic/ai/custom_provider_v1'
A_TITLE,B_TITLE='Nhạc ở cửa sổ','Nhạc khi đọc sách'
A_HISTORY,B_HISTORY='Window room history only','Reading room history only'
NOTE='I prefer bluegrass lanterns'
CHECK='Bluegrass lanterns: kiểm tra ghi chú đã cấp quyền.'
A_TEXT='Bluegrass lanterns: một gợi ý trong phòng A.'
B_TEXT='Bản piano nào hợp buổi tối ở phòng B?'
LOST='Bluegrass lanterns: câu hỏi chưa xác nhận.'
STALE='Chỉ là bản nháp, lịch sử đã đổi.'
REVOKED='Bản nháp ở nơi nhận đã thu hồi quyền.'
OFFLINE='Bản nháp trước khi mất kết nối.'
COLD='Bản nháp trước khi đóng trang.'

expect.set_options(timeout=14000)

def data_for(resp):
    d=seed()
    for i,(title,history) in enumerate(((A_TITLE,A_HISTORY),(B_TITLE,B_HISTORY))):
        d[KEY][i].update(title=title,revision='fixture'+str(i),
            turns=[{'role':'user','text':history,'scopeVersion':1},
                   {'role':'assistant','text':'About '+history,'scopeVersion':1}])
    cfg=d[SETTINGS]
    cats=['prompt','catalogue_query','catalogue_result','memory','playback_context','listener_profile']
    cfg.update(remoteDataCategories=cats,localPersonalization='allowed',
        memory=dict(useLocally=True,shareWithProvider=True,inferredPreferences='review'))
    for g in cfg['consents']:
        if g['featureId']=='ai-dj-agent':g['categories']=cats.copy()
        elif g['featureId']=='ai-dj':g['categories']=['prompt','memory']
    d[MEM][0]['text']=NOTE
    d[CFG].update(apiFormat='responses' if resp else 'chat_completions',streamingEnabled=False)
    d[APP]=dict(language='vi',profileName='PRIVATE_PROFILE',launchAnimation='off',minimalHintSeen=True,
                themeMode='light' if resp else 'dark')
    return d

def payload_messages(body):
    return body.get('messages',body.get('input',[]))
def text_of(m):
    c=m.get('content','')
    return ''.join(x.get('text','') for x in c) if isinstance(c,list) else c
def tool_names(body):
    return {(t.get('function') or t)['name'] for t in body.get('tools',[])}

def isolated(body,text):
    assert [text_of(m) for m in payload_messages(body) if m.get('role') in ('user','assistant')]==[text],body
    wire=json.dumps(body,ensure_ascii=False)
    assert all(x not in wire for x in (NOTE,A_HISTORY,B_HISTORY,'PRIVATE_PROFILE')),wire
    assert tool_names(body)=={'dj-search-catalogue','dj-propose-queue'},tool_names(body)

async def exercise(browser,a,mode):
    resp=mode=='responses'
    width=390 if resp else 320
    ctx=await browser.new_context(viewport=dict(width=width,height=760 if resp else 690),service_workers='block',
                                  reduced_motion='reduce',timezone_id='Asia/Ho_Chi_Minh')
    await ctx.add_init_script('if(!localStorage.getItem("r62fixture")){localStorage.setItem("r62fixture","1");'+
        'for(const[k,v]of Object.entries('+json.dumps(data_for(resp))+'))localStorage.setItem(k,JSON.stringify(v));}')
    await ctx.add_init_script(r'''(() => {
      const old=fetch;
      window.wire62=[];window.fail62=false;window.hold62=false;
      window.addEventListener('storage',e=>{if(window.hold62)e.stopImmediatePropagation();},true);
      window.fetch=async function(url,options){
        if(!String(url).startsWith('https://dj.invalid/'))return old.apply(this,arguments);
        const b=JSON.parse(options.body);wire62.push(b);
        if(fail62)return new Response('{}',{status:503});
        const reply=JSON.stringify({reply:'Đã nhận đúng một câu hỏi.',searched:false,toolCallCount:0});
        const result=String(url).endsWith('/responses')
          ? {status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:reply}]}]}
          : {choices:[{finish_reason:'stop',message:{content:reply}}]};
        return new Response(JSON.stringify(result),{headers:{'Content-Type':'application/json'}});
      };
    })();''')
    remote=[];errors=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/writer':return await r.fulfill(body='test owner',content_type='text/html')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname=='dj.invalid' or r.request.method=='POST':remote.append(u.hostname)
        await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(22000);p.set_default_navigation_timeout(100000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    by=p.get_by_test_id;label=lambda text:p.get_by_label(text,exact=True)
    composer=label('Tin nhắn cho DJ')
    menu=by('dj-context-menu')
    chip=by('dj-context-exception')
    history=by('dj-history-panel')
    async def shot(tag):
        if a.out:
            a.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=a.out/f'{tag}-{width}.png',animations='disabled')
    async def scope_layout():
        data=await chip.evaluate("""e=>{
          const hits=[...e.querySelectorAll('[dir]')].filter(n=>n.textContent.trim()&&n.childElementCount===0);
          const original=hits.map(n=>[n,n.getAttribute('style')]);
          for(const n of hits){
            const c=getComputedStyle(n);
            const size=parseFloat(c.fontSize),line=parseFloat(c.lineHeight);
            n.style.setProperty('font-size',2*size+'px','important');
            if(line)n.style.setProperty('line-height',2*line+'px','important');
          }
          const b=e.getBoundingClientRect();
          const fits=[e,...hits].every(n=>{const r=n.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1;});
          const below=document.querySelector('[data-testid=dj-composer]').getBoundingClientRect();
          for(const [n,style]of original){if(style===null)n.removeAttribute('style');else n.setAttribute('style',style);}
          return {fits,touch:b.height,overlap:b.bottom>below.top+1,sz:hits.length};
        }""")
        assert data['sz'] and data['fits'] and data['touch']>=43.5 and not data['overlap'],data
    async def craft(title,only=False):
        header=by('dj-header')
        caption=header.get_by_text(title,exact=True)
        measure="""e=>{
          const range=document.createRange();
          range.selectNodeContents(e);
          const r=e.getBoundingClientRect(),lines=[...range.getClientRects()];
          const inside=n=>n.left>=-1&&n.right<=innerWidth+1&&n.top>=0&&n.bottom<=innerHeight+1;
          const shell=e.closest('[data-testid=dj-header]');
          const buttons=[...shell.querySelectorAll('button,[role=button]')].map(n=>n.getBoundingClientRect()).filter(n=>n.width>0);
          const chip=document.querySelector('[data-testid=dj-context-exception]');
          const b=chip.getBoundingClientRect(), row=document.querySelector('[data-testid=dj-composer]');
          const c=row.getBoundingClientRect(),border=getComputedStyle(chip.parentElement).borderTopWidth;
          return {visible:lines.length>0&&lines.every(l=>l.left>=r.left-1&&l.right<=r.right+1&&l.top>=r.top-1&&l.bottom<=r.bottom+3),
            width:r.width,lines:lines.length,controls:buttons.length,
            targets:buttons.every((x,i)=>inside(x)&&x.width>=43.5&&x.height>=43.5&&(!i||buttons[i-1].right<=x.left+1)),
            attached:border!=='0px'&&chip.parentElement.contains(row),
            deck:c.bottom-b.top,between:c.top-b.bottom,scopeHeight:b.height,
            fits:inside(b)&&inside(c)&&b.bottom<=c.top+1};
        }"""
        await expect(caption).to_be_visible()
        before=await caption.evaluate(measure)
        print('CHAT CRAFT',mode,width,before,flush=True)
        if a.craft_before:
            assert not before['visible'] and not before['attached'],before
            await shot('craft-before')
            return
        assert before['visible'] and before['targets'] and before['controls']==4,before
        assert before['attached'] and before['fits'] and before['scopeHeight']>=44 and before['between']<=1,before
        await shot('craft-after')
        value=await composer.input_value()
        await chip.press('Enter')
        await expect(by('dj-chat-options')).to_be_visible()
        await expect(by('dj-context-isolate' if only else 'dj-context-sources')).to_be_focused()
        await p.keyboard.press('Escape')
        await expect(chip).to_be_focused()
        await expect(composer).to_have_value(value)
        await p.set_viewport_size(dict(width=568,height=320))
        scale=await caption.evaluate("""e=>{
          const chip=document.querySelector('[data-testid=dj-context-exception]');
          const text=[...chip.querySelectorAll('[dir]')].find(n=>n.textContent.trim()===chip.getAttribute('aria-label'));
          if(!text)throw Error('Active restriction text missing');
          return [e,text].map(n=>{
            const old=n.getAttribute('style'),c=getComputedStyle(n);
            const size=parseFloat(c.fontSize),line=parseFloat(c.lineHeight);
            n.style.setProperty('font-size',2*size+'px','important');
            if(line)n.style.setProperty('line-height',2*line+'px','important');
            return {old,size,large:parseFloat(getComputedStyle(n).fontSize)};
          });
        }""")
        assert all(x['large']==2*x['size'] for x in scale),scale
        await p.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
        large=await caption.evaluate(measure)
        assert large['visible'] and large['targets'] and large['attached'] and large['fits'] and large['scopeHeight']>=44,large
        await shot('craft-landscape-large')
        await p.set_viewport_size(dict(width=width,height=760 if resp else 690))
        await caption.evaluate("""(e,old)=>{
          const chip=document.querySelector('[data-testid=dj-context-exception]');
          const text=[...chip.querySelectorAll('[dir]')].find(n=>n.textContent.trim()===chip.getAttribute('aria-label'));
          [e,text].forEach((n,i)=>old[i]===null?n.removeAttribute('style'):n.setAttribute('style',old[i]));
        }""",[x['old'] for x in scale])
        await expect(composer).to_have_value(value)
        print('PASS craft',mode,width,'full title; 44px controls; attached scope; landscape 2x and keyboard menu return.',large,flush=True)
    async def enter():
        home=label('Nói với AI DJ')
        skip=p.get_by_text('Bỏ qua',exact=True)
        await home.or_(skip).first.wait_for(timeout=75000)
        if await skip.is_visible():await skip.click()
        await home.click()
        await expect(composer).to_be_editable()
    async def show_history():
        await label('Danh sách cuộc trò chuyện').click()
        await expect(history).to_be_visible()
    async def choose(title):
        await history.get_by_text(title,exact=True).click()
        await expect(composer).to_be_visible()
    async def goto(title):
        await show_history();await choose(title)
    async def scope(only=False):
        await menu.click()
        if only:await by('dj-context-isolate').click()
        else:
            await by('dj-context-sources').click()
            await label('Bỏ Ghi chú').click()
            await menu.click()
        await expect(chip).to_contain_text('Chỉ dùng tin này' if only else 'Bỏ 1 nguồn')
    async def received():
        return await p.evaluate('wire62.length')
    async def disk():
        return await p.evaluate('ks=>ks.map(k=>localStorage.getItem(k))',[KEY,SETTINGS,MEM])
    async def send(text=None, fail=False):
        if text is not None:await composer.fill(text)
        n=await received()
        await p.evaluate('v=>window.fail62=v',fail)
        await label('Gửi').click()
        await p.wait_for_function('n=>wire62.length===n+1',arg=n)
        await expect(by('dj-stop-run')).to_have_count(0)
        await expect(composer).to_be_editable()
        return await p.evaluate('wire62.at(-1)')
    async def safe():
        assert not remote and not errors,(remote,errors)
    try:
        await p.goto('https://holysic.test/',wait_until='commit')
        await enter()
        control=await send(CHECK)
        serial=json.dumps(control,ensure_ascii=False)
        assert NOTE in serial and A_HISTORY in serial and B_HISTORY not in serial,serial
        before=await disk();n=await received()
        await composer.fill(A_TEXT);await scope()
        await show_history();await p.keyboard.press('Escape')
        await expect(composer).to_have_value(A_TEXT)
        await expect(chip).to_contain_text('Bỏ 1 nguồn')
        await expect(label('Danh sách cuộc trò chuyện')).to_be_focused()
        assert await disk()==before and await received()==n
        await goto(B_TITLE)
        await expect(composer).to_have_value('')
        await expect(chip).to_have_count(0)
        await composer.fill(B_TEXT);await scope(only=True)
        await show_history()
        await shot('history')
        if not a.baseline:
            # R68 separates state from the date. Verify both exact rows, not
            # punctuation that only existed before the archive redesign.
            rows=history.get_by_test_id('dj-history-row')
            await expect(rows.filter(has_text=A_TITLE).get_by_text('Bản nháp',exact=True)).to_have_count(1)
            await expect(rows.filter(has_text=B_TITLE).get_by_text('Đang mở · Bản nháp',exact=True)).to_have_count(1)
        await choose(A_TITLE)
        assert await received()==n and await disk()==before
        assert await p.evaluate('texts=>Object.values(localStorage).every(v=>texts.every(t=>!v.includes(t)))',[A_TEXT,B_TEXT])
        if a.baseline:
            await expect(composer).to_have_value('')
            await expect(chip).to_have_count(0)
            await shot('baseline-lost')
            await goto(B_TITLE)
            await expect(composer).to_have_value('')
            await expect(chip).to_have_count(0)
            await goto(A_TITLE)
            print('REPRO R61: two restricted typed drafts vanish when switching saved conversations; no POST or disk write.',flush=True)
        else:
            await expect(composer).to_have_value(A_TEXT)
            await expect(chip).to_contain_text('Bỏ 1 nguồn')
            await shot('restored-restricted')
            if (a.craft or a.craft_before) and not resp:await craft(A_TITLE)
            if a.layout:await scope_layout()
            body=await send()
            serialized=json.dumps(body,ensure_ascii=False)
            assert A_TEXT in serialized and A_HISTORY in serialized and B_TEXT not in serialized
            assert NOTE not in serialized and 'dj-recall-personal-notes' not in tool_names(body)
            await goto(B_TITLE)
            await expect(composer).to_have_value(B_TEXT)
            await expect(chip).to_contain_text('Chỉ dùng tin này')
            await shot('restored-isolation')
            if (a.craft or a.craft_before) and resp:await craft(B_TITLE,only=True)
            isolated(await send(),B_TEXT)
            await goto(A_TITLE)
            await expect(composer).to_have_value('')
            await expect(chip).to_have_count(0)
            print('PASS',mode,width,'two distinct text+scope drafts restored only to exact chats, no disk before Send; exact synthetic wire omits notes or all chat/profile/queue as chosen.',flush=True)
        if not a.core_only:
            await scope()
            first=await send(LOST,fail=True)
            assert NOTE not in json.dumps(first,ensure_ascii=False)
            # The scope's in-memory controls were still present immediately
            # after failure. A cold return exposes the old durable-row gap.
            await p.reload(wait_until='commit')
            await enter()
            await goto(A_TITLE)
            assert await received()==0
            repeat=p.get_by_role('button',name='Soạn lượt mới với câu này',exact=True).last
            await expect(repeat).to_be_visible()
            n=await received()
            await repeat.click()
            await expect(composer).to_have_value(LOST)
            assert await received()==n
            await shot('redraft')
            if a.baseline:
                await expect(chip).to_have_count(0)
                last=await send()
                assert NOTE in json.dumps(last,ensure_ascii=False),last
                print('REPRO R61: after omitted-notes 503, redraft lost scope and explicit retry reintroduced granted private note.',flush=True)
            else:
                await expect(chip).to_contain_text('Chỉ dùng tin này')
                isolated(await send(),LOST)
                print('PASS',mode,width,'unconfirmed redraft sends nothing until explicit submit, uses text-only boundary.',flush=True)
        if a.baseline or not a.safety:return await safe()
        writer=await ctx.new_page();await writer.goto('https://holysic.test/writer',wait_until='commit')
        await p.bring_to_front()
        async def primary_patch(key, code):
            await p.evaluate('window.hold62=true')
            await writer.evaluate('(d)=>{const [k,js]=d;const v=JSON.parse(localStorage.getItem(k));(new Function("v",js))(v);localStorage.setItem(k,JSON.stringify(v));}',[key,code])
        n=await received()
        await composer.fill(STALE);await scope();await goto(B_TITLE)
        new_title='Cửa sổ đã đổi'
        await primary_patch(KEY,"const a=v.find(x=>x.id==='main');a.turns[0].text='Changed contents, same revision';a.title='Cửa sổ đã đổi';")
        await show_history()
        await history.get_by_text(A_TITLE,exact=True).click()
        await expect(history.get_by_text('Kết quả đã thay đổi. Hãy tìm lại.',exact=True)).to_be_visible()
        await choose(new_title)
        await expect(composer).to_have_value('')
        await expect(chip).to_have_count(0)
        await p.evaluate('window.hold62=false')
        await composer.fill(REVOKED);await scope();await goto(B_TITLE)
        await primary_patch(SETTINGS,"v.remoteDataCategories=v.remoteDataCategories.filter(x=>x!=='memory');v.consents.forEach(c=>c.categories=c.categories.filter(x=>x!=='memory'));v.memory.shareWithProvider=false;")
        await goto(new_title)
        await expect(composer).to_have_value('')
        await expect(chip).to_have_count(0)
        await expect(p.get_by_text('Bản nháp tạm đã bỏ vì hội thoại, kết nối hoặc quyền đã thay đổi.',exact=True)).to_be_visible()
        await p.evaluate('window.hold62=false')
        await label('Đóng').click()
        await enter()
        draft=await disk()
        await composer.fill(OFFLINE);await scope(only=True);await goto(B_TITLE)
        await show_history()
        await expect(history.get_by_test_id('dj-history-row').filter(has_text=new_title)
            .get_by_text('Bản nháp',exact=True)).to_be_visible()
        await choose(B_TITLE)
        await ctx.set_offline(True)
        await expect(label('Nói với AI DJ')).to_have_count(0)
        await ctx.set_offline(False)
        await enter()
        await goto(new_title)
        await expect(composer).to_have_value('')
        await composer.fill(COLD);await scope(only=True);await goto(B_TITLE)
        assert await disk()==draft and await received()==n
        await p.reload(wait_until='commit');await enter();await goto(new_title)
        await expect(composer).to_have_value('')
        assert await received()==0
        await safe()
        print('PASS',mode,width,'same-ID/revision replacement (events withheld), grant revoked (events withheld), offline and cold reload all withhold drafts and issue zero POST.',flush=True)
    except Exception:
        await shot('failure')
        print('FAIL',mode,errors,(await p.locator('body').inner_text())[-2200:],flush=True)
        raise
    finally:await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=lambda s:Path(s).resolve())
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path)
    ap.add_argument('--modes',default='chat,responses')
    ap.add_argument('--safety',action='store_true')
    ap.add_argument('--layout',action='store_true')
    ap.add_argument('--craft',action='store_true',help='Check R63 title, scope dock and keyboard focus')
    ap.add_argument('--craft-before',action='store_true',help='Measure the matching narrow R62 visual baseline')
    ap.add_argument('--baseline',action='store_true')
    ap.add_argument('--core-only',action='store_true')
    a=ap.parse_args()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in a.modes.split(','):await exercise(b,a,mode)
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
