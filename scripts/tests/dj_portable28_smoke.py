"""Current Miu settings → real JSON download + picker → isolated destination → relaunch.
No account, music or provider. All network routes intercepted. Usage:
python scripts/tests/dj_portable28_smoke.py <web-export> --chromium <chromium> [--out DIR]
"""
import argparse,asyncio,json,mimetypes,time
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_queue_lookup_smoke import PREF

NOTES='@holysic/ai/ai_dj_memory_v1'
ROLES='@holysic/ai/ai_dj_roles_v1'
MIX='@holysic/ai/mix_workspace_v1'
SCHEDULE='@holysic/ai/music_schedules_v1'
VIEW='@holysic/dj_appearance_v1'
FENCE='@holysic/ai/portable_fence_v1'
API='@holysic/ai/custom_provider_v1'
OWNER='@holysic/ai/dj_memory_owner_v1'
NAME='Gió qua hiên'
TASTE='Lúc vẽ, mình mở đầu bằng cello 🎻'
LATER='Để dành lời cuối album cho tối muộn'
HIDDEN='Không chọn ghi nhớ này'
ASK='Đi bộ về nhà lúc trời vừa tạnh'
STYLE='Gợi ý một bản rồi để nhạc tự kể.'
AT=int(time.time()*1000)-800000
def sample(source):
    data=seed()
    data[PREF]=dict(language='vi',profileName='Mây' if source else 'Nhi',launchAnimation='off',motionFx='off',minimalHintSeen=True)
    data[OWNER]=('e' if source else 'f')*64
    data[VIEW]=dict(mascot=True,reveal=source)
    data[NOTES]=[dict(id='nauto-pt1',text=TASTE,topic='personal_preference',origin='requested',autoLocalOnly=True,
                       createdAt=AT-5000,updatedAt=AT,usedCount=4,revision='v2',requestedFor='b'*64),
                 dict(id='nxx',text=HIDDEN,usedCount=0,createdAt=AT)] if source else [dict(id='local-note',text='Dữ liệu đang dùng',createdAt=AT,usedCount=0)]
    role='role-'+('a' if source else 'b')*20
    data[ROLES]=dict(revision='role-'+'f'*20,defaultId=role,roles=[dict(id=role,revision='role-'+'c'*20,
      name=NAME,style=STYLE if source else 'Ngắn gọn, súc tích.',recipient='private-scope-28')])
    data[KEY]=[dict(id='from-a' if source else 'from-b',title=NAME,createdAt=AT,updatedAt=AT+100,
      turns=[dict(role='user',text=ASK if source else 'Hôm nay nghe gì nhỉ?',scopeVersion=1),
             dict(role='assistant',text='Thử một bài acoustic nhé.',scopeVersion=1),
             dict(role='user',text='Còn cách nào khác?',scopeVersion=1),
             dict(role='assistant',text='Một bản phối mới của bài đó thì sao?',scopeVersion=1)])]
    if source:
        data[KEY].append(dict(id='private',title='Không kèm dữ liệu ẩn',createdAt=AT,updatedAt=AT-1+1,
          turns=[dict(role='assistant',text='PRIVATE_SCOPE',scopeVersion=1,privateScopes=['memory'],privateRecipient='PRIVATE_PROVIDER')]))
        data[MIX]=dict(version=1,recipes=[dict(id='mysaved',revision='rev1',name='Nhạc sáng mưa',
          criteria=dict(vibe='jazz',count=4,minutes=15))])
        data[SCHEDULE]=[dict(id='private-schedule-28',timing='daily',time='08:25',date='2026-12-13',
          zone='Asia/Ho_Chi_Minh',interval=60,goal='five',limit=10,rev=1,anchor=AT-10000,expires=AT+86400000,
          nextAt=AT+3600000,paused=True,runs=1,history=[dict(at=AT-2000,checkedAt=AT,state='missed')],
          job=dict(kind='note',instruction='Đến giờ nghỉ trưa và nghe album mới.'))]
    return data

async def scenario(browser,args,width,source=None):
    export=source is None
    initial=sample(export)
    errors=[];wire=[]
    ctx=await browser.new_context(viewport=dict(width=width,height=820 if width==390 else 704),
      timezone_id='Asia/Ho_Chi_Minh',service_workers='block',accept_downloads=True)
    await ctx.add_init_script("""if(!localStorage.getItem('pt28')){
        localStorage.setItem('pt28','1');
        for(const [key,value] of Object.entries("""+json.dumps(initial)+"""))localStorage.setItem(key,JSON.stringify(value));
      }
      window.disk=false;window.dropped=false;
      const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){
        if(window.disk&&k.endsWith('ai_dj_memory_v1'))throw new DOMException('Storage full','QuotaExceededError');
        return set.apply(this,arguments);
      };
      addEventListener('storage',e=>{if(window.dropped)e.stopImmediatePropagation()},true);
    """)
    root=args.export.resolve()
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if r.request.method=='POST' or u.hostname in ('dj.invalid','api.tavily.com'):wire.append(u.hostname)
        return await r.abort()
    await ctx.route('**/*',route)
    page=await ctx.new_page();page.set_default_timeout(8400)
    page.on('pageerror',lambda e:errors.append(str(e)))
    by=page.get_by_test_id
    label=lambda s:page.get_by_label(s,exact=True)
    text=lambda s:page.get_by_text(s,exact=True)
    async def snap(name):
        if args.out:
            args.out.mkdir(exist_ok=True,parents=True)
            await page.screenshot(path=args.out/(name+'-'+str(width)+'.png'),animations='disabled')
    async def storage(k):
        return await page.evaluate("k=>JSON.parse(localStorage.getItem(k))",k)
    async def data():
        await by('ai-settings-door-data').click()
        await by('miu-file-write').wait_for()
    async def open_screen():
        await page.goto('https://holysic.test/',timeout=30000)
        skip=text('Bỏ qua');home=label('Nói với AI DJ')
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.click()
        await by('dj-context-menu').click()
        await label('Cài đặt AI & Quyền riêng tư').click()
        await data()
    async def pick(payload):
        async with page.expect_file_chooser() as fc:await by('miu-file-read').click()
        chooser=await fc.value
        await chooser.set_files(dict(name='Tệp nhạc • 🎶.json',mimeType='application/json',
          buffer=payload if isinstance(payload,bytes) else json.dumps(payload,ensure_ascii=False).encode()))
    async def check_layout():
        box=await by('miu-file-sheet').bounding_box()
        assert box and abs(box['width']-width)<2,box
        assert await by('miu-file-sheet').evaluate('(n)=>n.scrollWidth<=n.clientWidth+2')
        for test in ['miu-file-review','miu-file-commit','miu-file-pick-0']:
            if await by(test).is_visible():
                b=await by(test).bounding_box()
                assert b and b['x']>=-1 and b['x']+b['width']<=width+1 and b['height']>=43,b
    async def large_text():
        # CSS approximation; real Dynamic Type remains an iPhone acceptance step.
        panel=by('miu-file-sheet')
        n=await panel.evaluate("""n=>{
            const text=[...n.parentElement.querySelectorAll('[dir="auto"]')].filter(x=>!x.children.length && /[a-z]/i.test(x.textContent));
            for(const x of text){
                const style=getComputedStyle(x);
                const size=parseFloat(style.fontSize),height=parseFloat(style.lineHeight)||size*1.25;
                x.dataset.savedStyle=x.getAttribute('style')||'';
                x.style.fontSize=size*2+'px';x.style.lineHeight=height*2+'px';
            }
            return text.length;
        }""")
        assert n>3,n
        await check_layout()
        await panel.evaluate("""n=>{
            for(const x of n.parentElement.querySelectorAll('[data-saved-style]')){
              x.setAttribute('style',x.dataset.savedStyle);delete x.dataset.savedStyle;
            }
        }""")
    async def group(g,index=0):
        await by('miu-file-'+g).click()
        await by('miu-file-pick-'+str(index)).click()
        await check_layout()
    async def commit(title):
        await by('miu-file-review').click()
        await by('miu-file-commit').click()
        await text('Đã nhập 1 · '+title).wait_for()
    async def close():
        await label('Đóng tệp').click()
        await by('miu-file-sheet').wait_for(state='hidden')
    try:
        await open_screen()
        current={k:await storage(k) for k in (API,SETTINGS,NOTES,KEY,VIEW,OWNER,ROLES,SCHEDULE,MIX)}
        if export:
            await by('miu-file-write').click()
            await by('miu-file-notes').wait_for()
            await check_layout();await snap('chon-du-lieu');await large_text()
            for kind in ('notes','roles','chats','schedules','recipes','appearance'):
                await group(kind,1 if kind=='appearance' else 0)
                await by('miu-file-back').click()
            await by('miu-file-review').click()
            await check_layout()
            await snap('xem-truoc')
            async with page.expect_download() as info:await by('miu-file-commit').click()
            download=await info.value
            raw=(await download.path()).read_bytes()
            blob=json.loads(raw)
            assert blob['format']=='holysic-ai-data-v2' and len(blob['items'])==6,blob
            assert all(x.encode() not in raw for x in ['requestedFor','requested_memory','ai-dj-agent','provider','recipient',
              'private-scope-28','private-schedule-28','private-schedule-28','PRIVATE_SCOPE','PRIVATE_PROVIDER',HIDDEN,'Mây','e'*64]),blob
            assert TASTE.encode() in raw and STYLE.encode() in raw and ASK.encode() in raw
            for k,v in current.items():assert v==await storage(k),k
            assert not wire and not errors,(wire,errors)
            print(f'PASS {width} export: six exact selections, real download, no credential/consent/private artifacts or writes',flush=True)
            return raw
        await pick(source)
        await by('miu-file-notes').wait_for()
        await check_layout()
        for k,v in current.items():assert v==await storage(k),k
        await group('roles');await snap('trung-ten');await large_text()
        await commit('Vai trò')
        rb=await storage(ROLES)
        assert rb['defaultId']==current[ROLES]['defaultId'] and len(rb['roles'])==2 and rb['roles'][1]==current[ROLES]['roles'][0]
        assert rb['roles'][0]['name']==NAME+' · 2' and rb['roles'][0]['style']==STYLE and 'recipient' not in rb['roles'][0]
        await group('notes');await commit('Ghi nhớ')
        notes=await storage(NOTES)
        assert len(notes)==2 and notes[1]==current[NOTES][0]
        assert notes[0]['text']==TASTE and notes[0]['origin']=='imported' and notes[0]['autoLocalOnly']
        assert notes[0]['createdAt']==AT-5000 and notes[0]['updatedAt']==AT and notes[0]['importedAt']>AT
        assert 'requestedFor' not in notes[0] and 'confirmedAt' not in notes[0]
        await group('chats')
        await by('miu-file-info-0').click()
        await text(ASK).wait_for()
        await commit('Trò chuyện')
        items=await storage(KEY)
        assert len(items)==2 and current[KEY][0] in items
        imported=next(t for t in items if t['id'].startswith('p28'))
        assert all(t.get('messageOnly') is True and t.get('fromFile') is True and set(t)=={'text','role','messageOnly','fromFile'} for t in imported['turns'])
        await group('schedules');await commit('Lịch DJ')
        job=(await storage(SCHEDULE))[0]
        assert job['paused'] and not job['nextAt'] and job['runs']==0 and job['importedTemplate']=='private' and job['history'][0]['imported']
        assert not set(job)&{'receipt','source','readyAlertLanguage','reminderLanguage'}
        await group('recipes');await commit('Công thức mix')
        assert (await storage(MIX))['recipes'][0]['criteria']['count']==4
        await group('appearance');await commit('Hiển thị Miu')
        assert (await storage(VIEW))['reveal']
        await by('miu-file-notes').click()
        assert await by('miu-file-pick-0').is_disabled()
        await close()
        await page.reload()
        await label('Nói với AI DJ').click()
        await label('Danh sách cuộc trò chuyện').click()
        await by('dj-history-row').get_by_text(NAME+' · 2',exact=True).click()
        await by('dj-file-history').wait_for()
        await text(ASK).wait_for()
        await snap('doan-nhap')
        await label('Tuỳ chọn tin nhắn').nth(1).click()
        await text('Quay lại trước tin nhắn').click()
        await page.get_by_test_id('dj-confirm-cut').click()
        await page.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).find(s=>s.id.startsWith("p28"))?.turns.length===2',arg=KEY)
        await page.wait_for_timeout(350)
        assert not wire,wire
        await open_screen()
        for k in [NOTES,ROLES,KEY,VIEW,SCHEDULE,MIX]:assert await storage(k)
        await by('ai-settings-detail-back').click()
        await by('ai-settings-door-memory').click()
        await label('Xoá ghi chú: '+TASTE).click()
        await label('Xoá ghi chú: '+TASTE).wait_for(state='hidden')
        retired=await storage(FENCE)
        assert retired and all(len(x)==64 for x in retired) and TASTE not in str(retired)
        await by('ai-settings-detail-back').click();await data()
        await pick(source);await by('miu-file-notes').click()
        await text('Đã xoá ở máy này').wait_for()
        assert await by('miu-file-pick-0').is_disabled()
        await close()
        legacy=dict(format='holysic-ai-data-v1',exportedAt='2024-09-11T01:01:02.300Z',
          settings=dict(masterEnabled=False,consents=['DONOTCOPY']),preferences=dict(systemPrompt='DONOTCOPY'),
          counts=dict(conversations=999),notes=[dict(text=LATER,usedCount=1234,autoLocalOnly=False,requestedFor='q'*64)] +
          [dict(text='Bản nghe đầu tuần số '+str(i),createdAt='2020-01-03T15:02:11.000Z') for i in range(150)])
        await pick(legacy)
        await label('Trang sau').click()
        await text('Bản nghe đầu tuần số 11').wait_for()
        await label('Trang trước').click()
        await label('Tìm trong nhóm').fill('tuan so 14')
        # 14, 140–149: selecting a filtered group must not touch nonmatches.
        await by('miu-file-group').click()
        assert '11' in await by('miu-file-review').text_content()
        await by('miu-file-group').click()
        assert not await by('miu-file-review').is_visible()
        await label('Tìm trong nhóm').fill('tuan so 149')
        await text('Bản nghe đầu tuần số 149').wait_for()
        await label('Xoá từ khoá').click()
        await label('Tìm trong nhóm').fill('de danh loi')
        await by('miu-file-pick-0').click()
        await check_layout();await snap('tep-cu');await large_text()
        await by('miu-file-review').click()
        before=await storage(NOTES)
        await page.evaluate("window.disk=true")
        await by('miu-file-commit').click()
        await by('miu-file-review').wait_for()
        assert before==await storage(NOTES)
        await page.evaluate("window.disk=false")
        await commit('Ghi nhớ')
        copied=await storage(NOTES)
        assert len(copied)==len(before)+1 and copied[0]['text']==LATER and not copied[0]['createdAt']
        assert copied[0]['usedCount']==0 and copied[0]['autoLocalOnly'] and 'requestedFor' not in copied[0]
        await close()
        forged=json.loads(source)
        forged['items'][0]['recipient']='PRIVATE_SCOPE'
        await pick(forged)
        await page.get_by_text('Tệp này không đúng định dạng.',exact=False).wait_for()
        assert copied==await storage(NOTES) and not await by('miu-file-sheet').is_visible()
        await pick(b' '*(4*1024*1024+1))
        await page.get_by_text('Mỗi tệp tối đa',exact=False).wait_for()
        assert copied==await storage(NOTES) and not await by('miu-file-sheet').is_visible()
        # Another tab enters guest mode. Withhold StorageEvents to prove commit
        # validates the canonical profile, not just the visible Settings UI.
        await pick(legacy);await by('miu-file-pick-1').click();await by('miu-file-review').click()
        await page.evaluate("window.dropped=true")
        other=await ctx.new_page()
        await other.goto('https://holysic.test/secondary',wait_until='load')
        await other.evaluate("k=>localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),guestMode:true}))",PREF)
        await other.close();await page.bring_to_front()
        await by('miu-file-commit').click()
        await by('miu-file-sheet').wait_for(state='hidden')
        assert copied==await storage(NOTES)
        for k in (API,SETTINGS,OWNER):assert await storage(k)==current[k],k
        assert not wire and not errors,(wire,errors)
        print(f'PASS {width} import: separate atomic groups, conflicts, role, chat, recipe, Miu, paused schedule, local notes, v1/151, page + filter select, CSS 200%, retry, erase + reload, search, hostile/oversized file, rewind, stale tab, no remote',flush=True)
    except Exception:
        print(errors,wire,(await page.locator('body').inner_text())[-1400:],flush=True)
        if args.out:await snap('error')
        raise
    finally:
        await ctx.close()
async def main(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
        try:
            data=await scenario(browser,args,390)
            await scenario(browser,args,320,data)
        finally:await browser.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--out',type=Path)
    parser.add_argument('--chromium')
    asyncio.run(main(parser.parse_args()))
