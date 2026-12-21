"""Intercepted Chat and Responses sound check. No live credentials or provider.
python -B scripts/tests/ai_dj_miu_intro_smoke.py <web-export> [--out PATH] [--chromium CHROME]
"""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect,Error
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
PREFS='@holysic/preferences_v1'
PROVIDER='@holysic/ai/custom_provider_v1'
INTRO='@holysic/ai/miu_intro_v1'
OWNER='@holysic/ai/dj_memory_owner_v1'
ROLES='@holysic/ai/ai_dj_roles_v1'
HOST='https://holysic.test/'
DRAFT='Trò chuyện gần gũi. Gợi ý một album và kể thêm một chi tiết đáng nghe.'
HELLO='Một album thật hợp để bắt đầu buổi tối.'
async def flow(browser,opt,case):
    model='responses' if case in ('responses','drop') else 'chat_completions'
    width=256 if case=='tiny' else 320 if case in ('responses','local') else 390
    height=730 if width<350 else 844
    old=case=='local'
    data=seed()
    data[PREFS]=dict(language='vi',profileName='An',themeMode='light' if case in ('local','tiny') else 'dark',
      launchAnimation='off',onboarded=case not in ('tour','fresh','off'),minimalHintSeen=True,playerStyle='TYPOGRAPHY',motionFx='off' if width<350 else 'medium')
    if case in ('tour','fresh','off'):data[PREFS]['setupProgress']='tour'
    data[PROVIDER]['apiFormat']=model
    if not old:data.pop(KEY)
    if old:
        role={'id':'role-olderdefault123','revision':'role-olderdefault459','name':'Cùng Miu','style':'Prior role sentinel',
          'recipient':json.dumps(['custom-openai-compatible','https://dj.invalid/v1','test',model],separators=(',',':'))}
        data[ROLES]={'revision':'role-priorrevision123','defaultId':role['id'],'roles':[role]}
    if case in ('chat','responses','revoke'):
        s=data[SETTINGS];s['localPersonalization']='allowed'
        s['memory']=dict(useLocally=True,shareWithProvider=True,inferredPreferences='off')
        s['consents'][-1]['categories']+=['listener_profile','memory']
        s['remoteDataCategories']+=['listener_profile','memory']
    if case=='new':data.pop('@holysic/ai/ai_dj_memory_v1',None)
    if case=='fresh':data={PREFS:data[PREFS]}
    if case=='off':data[SETTINGS]['masterEnabled']=False
    if case=='tiny':data['@holysic/dj_appearance_v1']={'mascot':False,'reveal':False}
    ctx=await browser.new_context(viewport=dict(width=width,height=height),has_touch=True,
      reduced_motion='reduce' if width<350 else 'no-preference',service_workers='block')
    await ctx.add_init_script("if(!localStorage.getItem('introTest')){localStorage.setItem('introTest','1');for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));}")
    calls=[];errors=[];release=asyncio.Event();started=asyncio.Event()
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(opt.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(opt.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname=='other.invalid':errors.append('unexpected request to new recipient')
        if u.hostname!='dj.invalid':return await r.abort()
        headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=headers)
        request=r.request.post_data_json;calls.append((u.path,request))
        is_setup='Draft a reusable conversational role' in json.dumps(request)
        started.set()
        if case in ('drop','race','kill','stop','change','offline','close','owner','withdraw') and len(calls)==1:
            if case=='drop':return await r.abort('connectionreset')
            await release.wait()
        else:await asyncio.sleep(.6)
        reply=json.dumps(dict(reply=DRAFT if is_setup else HELLO,searched=False,toolCallCount=0),ensure_ascii=False)
        answer={'choices':[{'finish_reason':'stop','message':{'content':reply}}]} if model=='chat_completions' else {
          'status':'completed','output':[{'type':'message','role':'assistant','content':[{'type':'output_text','text':reply}]}]}
        try:await r.fulfill(headers=headers,json=answer)
        except Error:pass
    await ctx.route('**/*',route)
    async def tab():
        q=await ctx.new_page();q.set_default_timeout(18000);q.on('pageerror',lambda e:errors.append(str(e)))
        await q.goto(HOST);return q
    p=await tab()
    async def snap(name):
        if opt.out and name in ('failed','first-chat','uncertain','recovered','draft','in-flight','after','fresh','owner','tight','profile','declined'):
            await p.wait_for_timeout(1530 if name=='after' else 500)
            await p.screenshot(path=opt.out/f'{case}-{name}.png')
    async def open_sheet(q):
        if case in ('tour','fresh'):
            await q.get_by_test_id('miu-welcome-setup').click()
            if case=='fresh':
                await q.get_by_test_id('ai-settings-master').click()
                await q.get_by_role('button',name='Bật AI DJ',exact=True).click()
                await q.get_by_role('button',name='Kết nối mô hình',exact=True).click()
                await q.get_by_label('API base URL',exact=True).fill('https://dj.invalid/v1')
                await q.get_by_role('radio',name='Nhập thủ công',exact=True).click()
                await q.get_by_label('Model ID',exact=True).fill('test')
                await q.get_by_role('button',name='Lưu cấu hình',exact=True).click()
                await q.get_by_role('button',name='Xem và xác nhận',exact=True).click()
                await q.get_by_role('button',name='Cho phép và lưu',exact=True).click()
                assert not calls
                await snap('profile')
        else:
            home=q.get_by_label('Nói với AI DJ',exact=True)
            chat=q.get_by_label('Tin nhắn cho DJ',exact=True)
            # Let Home hydrate before navigating; no retries on billable actions.
            await home.wait_for()
            await q.wait_for_timeout(610)
            await home.click()
            await chat.wait_for()
            await q.wait_for_timeout(430)
            menu=q.get_by_test_id('dj-context-menu')
            settings=q.get_by_label('Cài đặt AI & Quyền riêng tư',exact=True)
            await menu.click()
            try:await settings.wait_for(timeout=2400)
            except Error:
                if not await settings.is_visible():await menu.click()
            await settings.click()
        await q.get_by_test_id('miu-intro-open').click()
        await q.get_by_test_id('miu-intro-sheet').wait_for()
    def get(item):return p.get_by_test_id('miu-intro-'+item)
    async def state(key):return await p.evaluate('key=>JSON.parse(localStorage.getItem(key))',key)
    async def stage(name):
        await p.wait_for_function('([k,s])=>JSON.parse(localStorage.getItem(k))?.body.stage===s',arg=[INTRO,name])
    async def click(key):await get(key).click()
    try:
        if case=='off':
            await p.get_by_text('Khám phá HolySic',exact=True).wait_for()
            await p.wait_for_timeout(600)
            await expect(p.get_by_test_id('miu-welcome-setup')).to_have_count(0)
            assert not errors and not calls
            print('PASS explicit Off hides optional tour setup',flush=True)
            return
        await open_sheet(p)
        await get('sample').wait_for()
        if case=='tiny':
            await expect(p.get_by_test_id('miu-soundcheck')).to_have_count(0)
            await p.add_style_tag(content='[data-testid=miu-intro-sheet] [dir=auto] { font-size: 200% !important; line-height: 1.3 !important; }')
        if case in ('chat','new','tiny') and opt.out:
            await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden')
            await snap('fresh' if case=='new' else ('tight' if case=='tiny' else 'owner'))
        assert await get('sheet').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
        await click('story');await click('focus');await click('album')
        await expect(get('sample')).to_contain_text('album')
        await snap('album')
        assert not calls
        if old:
            await click('local');await click('apply')
            await get('undo').wait_for();book=await state(ROLES)
            assert book['roles'][0]['name']=='Cùng Miu 2' and book['roles'][1]==role
            assert (await state(KEY))[0]['turns']==data[KEY][0]['turns']
            await click('undo');await get('sample').wait_for()
            assert (await state(ROLES))['roles']==[role] and (await state(ROLES))['defaultId']==role['id']
        elif case in ('tiny','tour','new','fresh'):
            await click('dismiss');await stage('dismissed')
            assert not calls and not await state(ROLES)
        else:
            await click('review');await stage('consent');await get('send').wait_for()
            assert not calls
            if case=='chat':await snap('draft')
            if case=='stale':
                await p.evaluate('''key=>{
                  const s=JSON.parse(localStorage.getItem(key));s.baseUrl="https://other.invalid/v1";localStorage.setItem(key,JSON.stringify(s));
                }''',PROVIDER)
                await click('send')
                await get('refresh').wait_for()
                assert not calls and (await state(INTRO))['body']['stage']=='consent' and not await state(ROLES)
                assert not errors
                print('PASS recipient changed before sending: no POST, no role',flush=True)
                return
            if case=='race':
                q=await tab();await open_sheet(q)
                await q.get_by_test_id('miu-intro-send').wait_for()
                tap="e=>{e.click();e.click()}"
                await asyncio.gather(get('send').evaluate(tap),q.get_by_test_id('miu-intro-send').evaluate(tap))
            else:
                if case in ('storage','nostore'):
                    await p.evaluate('''([key,stage])=>{
                      const store=Storage.prototype.setItem;window.rejectMiu=true;
                      Storage.prototype.setItem=function(k,v){
                        if(window.rejectMiu && k===key && JSON.parse(v).body.stage===stage)throw Error('QuotaExceededError');
                        return store.call(this,k,v);
                      };
                    }''',[INTRO,'pending' if case=='nostore' else 'ready'])
                await click('send')
            if case=='nostore':
                await p.get_by_role('alert').last.wait_for()
                await p.wait_for_timeout(650)
                assert not calls and (await state(INTRO))['body']['stage']=='consent'
                assert not errors
                print('PASS before-transfer write failure; zero POST',flush=True)
                return
            await asyncio.wait_for(started.wait(),8)
            await stage('pending')
            if case=='storage':
                await get('retry-storage').wait_for()
                await p.evaluate('window.rejectMiu=false')
                await click('retry-storage')
            if case=='race':
                assert len(calls)==1
                release.set()
                await stage('ready');assert len(calls)==1 and not await state(ROLES) and not errors
                print('PASS simultaneous double-click in two tabs: exactly one POST and one persisted result',flush=True)
                return
            if case in ('change','owner','withdraw'):
                # Mutate this tab's storage without emitting a DOM storage event.
                if case=='change':
                    await p.evaluate('key=>{const s=JSON.parse(localStorage.getItem(key));s.modelId="other";localStorage.setItem(key,JSON.stringify(s))}',PROVIDER)
                if case=='owner':await p.evaluate('key=>localStorage.removeItem(key)',OWNER)
                if case=='withdraw':
                    await p.evaluate('key=>{const s=JSON.parse(localStorage.getItem(key));s.consents=[];localStorage.setItem(key,JSON.stringify(s))}',SETTINGS)
                release.set()
                await p.wait_for_timeout(900)
                assert len(calls)==1 and not await state(ROLES) and (await state(INTRO))['body']['stage']=='pending'
                assert not await get('apply').count() and not errors
                print('PASS',case,'while drafting: no late preview or role',flush=True)
                return
            if case=='close':
                await p.get_by_label('Đóng và giữ bản nháp',exact=True).click()
                await get('sheet').wait_for(state='hidden')
                release.set();await stage('ready');await click('open')
            if case in ('drop','stop','kill','offline'):
                if case=='stop':await click('stop')
                if case=='kill':
                    await p.close();p=await tab()
                if case=='offline':
                    await ctx.set_offline(True)
                    await get('sheet').wait_for(state='hidden')
                    await ctx.set_offline(False)
                release.set()
                await p.wait_for_timeout(1200)
                assert len(calls)==1 and (await state(INTRO))['body']['stage']=='pending'
                await p.reload();await open_sheet(p);await get('send').wait_for()
                await expect(get('send')).to_have_accessible_name('Gửi lại một lần')
                if case=='drop':await snap('uncertain')
                assert len(calls)==1 and not await state(ROLES)
                await click('send');await stage('ready')
                assert len(calls)==2 and not await state(ROLES) and not errors
                print('PASS',case,model,'one original POST; reopen never retries; one explicit retry',flush=True)
                return
            await stage('ready');await get('apply').wait_for()
            if case=='chat':await snap('recovered')
            assert len(calls)==1
            assert not await state(ROLES)
            endpoint,request=calls[0]
            assert endpoint==('/v1/responses' if model=='responses' else '/v1/chat/completions')
            assert not request.get('tools')
            body=json.dumps(request,ensure_ascii=False)
            assert all(v not in body for v in ('Keep instrumental picks','preferredName','Earlier instruction','TYPOGRAPHY','An"','prior role'))
            assert 'album' in body and 'kể thêm' in body
            await p.reload();await open_sheet(p)
            await get('apply').wait_for();assert len(calls)==1
            if case in ('close','storage'):
                print('PASS',case,'result persisted; no second POST',flush=True)
                assert not errors
                return
            await click('apply');await stage('accepted')
            await get('finish').wait_for()
            if case=='chat':await snap('after')
            assert (await state(ROLES))['roles'][0]['style']==DRAFT
            await click('finish')
            if case=='revoke':
                await p.evaluate('''key=>{ const v=JSON.parse(localStorage.getItem(key));
                  v.memory.useLocally=false;v.memory.shareWithProvider=false;
                  v.remoteDataCategories=v.remoteDataCategories.filter(c=>!['memory','listener_profile'].includes(c));
                  for (const r of v.consents) r.categories=r.categories.filter(c=>!['memory','listener_profile'].includes(c));
                  localStorage.setItem(key,JSON.stringify(v));
                }''',SETTINGS)
            await p.get_by_test_id('dj-settings-return').click()
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Instrumental music, please.')
            await p.get_by_role('button',name='Gửi',exact=True).click()
            await p.get_by_text(HELLO,exact=True).wait_for()
            last=json.dumps(calls[-1][1],ensure_ascii=False)
            assert len(calls)==2 and DRAFT in last and 'Draft a reusable conversational role' not in last
            if case=='revoke':assert 'preferredName' not in last and 'Keep instrumental picks' not in last
            else:assert 'preferredName' in last and 'An' in last and 'Keep instrumental picks' in last
            if case=='chat':await snap('first-chat')
        assert not errors,errors
        print('PASS',case,width,model,len(calls),'requests',flush=True)
    except Exception:
        await snap('failed')
        print(case,'failed',errors,'requests',len(calls),await state(INTRO),(await p.locator('body').inner_text())[-840:],flush=True)
        raise
    finally:release.set();await ctx.close()

async def main(args):
    args.web=args.web.resolve()
    if args.out:args.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for case in args.cases.split(','):await flow(b,args,case)
        finally:await b.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('web',type=Path);parser.add_argument('--chromium');parser.add_argument('--out',type=Path)
    parser.add_argument('--cases',default='chat,responses,local,tiny,tour,new,fresh,off,drop,stop,race,kill,offline,change,close,storage,nostore,revoke,stale,withdraw,owner')
    asyncio.run(main(parser.parse_args()))
