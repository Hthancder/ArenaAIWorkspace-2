"""Real exported HolySic; synthetic clocks and data. No provider, network or iPhone.
Pass a local web export and --chromium executable. Optional --out captures layouts."""
import argparse
import asyncio
import datetime
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote

from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY as CHAT

HOST='https://holysic.test'
KEY='@holysic/ai/music_schedules_v1'
PREF='@holysic/preferences_v1'
LIKES='@holysic/liked_tracks_v1'
LISTS='@holysic/playlists_v1'
PLAYER='@holysic/playback_session_v1'
WALL= datetime.datetime(2026,12,14,0,0,tzinfo=datetime.timezone.utc)
SEVEN=int(WALL.timestamp()*1000)
HOUR=3600000

def fixture(locale):
    d={k:v for k,v in seed().items() if k==SETTINGS or 'custom_provider' in k}
    d[PREF]=dict(language=locale,themeMode='light' if locale=='en' else 'dark',launchAnimation='off',minimalHintSeen=True)
    d[LIKES]=[dict(id='song-'+str(i),source='itunes',artist=artist,title=title,artworkUrl='',durationSec=215+i)
              for i,(artist,title) in enumerate([('An Nhiên','Vườn mưa'),('Tùng','Con đường về nhà'),('Phù Sa','Ban mai')])]
    d[KEY]=[dict(timing='interval',time='',date='2026-12-14',zone='Asia/Ho_Chi_Minh',interval=60,goal='five',
        id='private-0714',rev=1,limit=5,anchor=SEVEN-HOUR,expires=SEVEN+30*24*HOUR,nextAt=SEVEN,paused=False,runs=0)]
    return d

async def check(browser,root,locale,width,out):
    t=lambda a,b:a if locale=='vi' else b
    ctx=await browser.new_context(viewport=dict(width=width,height=740 if width==320 else 844),timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    errors=[];calls=[]
    async def intercept(req):
        u=urlsplit(req.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/blank':return await req.fulfill(content_type='text/html',body='fixture')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await req.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await req.fulfill(status=404,body='')
        if req.request.method=='POST' or u.hostname=='dj.invalid':calls.append((u.hostname,u.path))
        await req.abort()
    await ctx.route('**/*',intercept)
    remote=await ctx.new_page()
    await remote.goto(HOST+'/blank')
    await remote.evaluate('d=>{for(const [k,v] of Object.entries(d))localStorage.setItem(k,JSON.stringify(v))}',fixture(locale))
    async def device(when):
        p=await ctx.new_page()
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.set_default_timeout(12500)
        await p.clock.install(time=when)
        await p.add_init_script('''Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.copied=text}}});
         window.holdSchedule=false;
         addEventListener('storage',e=>{if(window.holdSchedule)e.stopImmediatePropagation()},true);''')
        await p.goto(HOST+'/')
        return p
    p=await device(WALL-datetime.timedelta(minutes=4))
    tid=p.get_by_test_id
    composer=p.get_by_label(t('Tin nhắn cho DJ','Message to the DJ'),exact=True)
    history=tid('dj-schedule-history')
    async def get(key):
        return await remote.evaluate('k=>JSON.parse(localStorage.getItem(k)||"null")',key)
    async def row():
        return (await get(KEY))[0]
    async def open_runs(page,draft=None):
        await page.get_by_label(t('Nói với AI DJ','Talk to AI DJ'),exact=True).click()
        if draft:await page.get_by_label(t('Tin nhắn cho DJ','Message to the DJ'),exact=True).fill(draft)
        await page.get_by_test_id('dj-context-menu').click()
        await page.get_by_label(t('Lịch DJ','DJ schedules'),exact=True).click()
        await page.get_by_test_id('dj-tab-runs').click()
        await page.get_by_test_id('dj-run-open').first.wait_for()
    async def shot(name):
        if not out:return
        out.mkdir(exist_ok=True,parents=True)
        await p.screenshot(path=out/f'{locale}-{width}-{name}.png')
    async def stress(container):
        issues=await container.evaluate("""p=>{
        const raw=[...p.querySelectorAll('div,textarea,input')].filter(e=>e.matches('input,textarea') ||
           [...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()));
        const orig=raw.map(e=>{const c=getComputedStyle(e);return [e,parseFloat(c.fontSize),parseFloat(c.lineHeight),e.getAttribute('style')];});
        for(const [e,f,l] of orig){
          e.style.setProperty('font-size',2*f+'px','important');if(l)e.style.setProperty('line-height',2*l+'px','important');
        }
        const issues=[...p.querySelectorAll('div,[role=button],[role=checkbox]')].flatMap(e=>{
          const b=e.getBoundingClientRect();
          if(!b.width||!b.height||e.closest('svg'))return [];
          return b.right>innerWidth+1||b.left< -1||e.scrollWidth>e.clientWidth+2||
            (e.matches('[role=button],[role=checkbox]')&&(b.width<43.5||b.height<43.5))
           ? [[e.innerText?.slice(0,26),b.width,b.height,e.clientWidth,e.scrollWidth]] : [];
        });
        for(const [e,,,style] of orig){if(style===null)e.removeAttribute('style');else e.setAttribute('style',style);}
        return issues;
        }""")
        assert not issues,issues[:7]
    async def forward(ms):
        await p.clock.fast_forward(await p.evaluate('ms=>ms-Date.now()',ms))
    try:
        await p.get_by_text(t('Bỏ qua','Skip'),exact=True).click()
        await p.get_by_label(t('Nói với AI DJ','Talk to AI DJ'),exact=True).wait_for()
        await forward(SEVEN+20500)
        await tid('schedule-home-draft').wait_for()
        first=await row()
        assert first['runs']==1 and first['receipt']['at']==SEVEN
        await ctx.set_offline(True)
        await expect(tid('schedule-home-draft')).to_have_count(0)
        await forward(SEVEN+HOUR+20000)
        assert await row()==first
        await ctx.set_offline(False)
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].history?.length===2",arg=KEY)
        missed=await row()
        assert missed['receipt']==first['receipt'] and missed['history'][1]['state']=='missed'
        await open_runs(p)
        await expect(tid('dj-run-open')).to_have_count(2)
        await tid('dj-run-open').first.click()
        await tid('dj-run-recover').wait_for()
        await stress(history);await shot('missed')
        # Two live HolySic tabs look at the same missed instance. The stale
        # tab misses its storage event. Its action must still lose the lock.
        q=await device(WALL+datetime.timedelta(hours=1,seconds=22))
        await open_runs(q)
        await q.get_by_test_id('dj-run-open').first.click()
        await q.get_by_test_id('dj-run-recover').wait_for()
        await q.evaluate('()=>{window.holdSchedule=true;}')
        await tid('dj-run-recover').click()
        await expect(tid('dj-run-open')).to_have_count(3)
        await tid('dj-run-discuss').wait_for()
        await shot('catch-up')
        after=await row()
        assert after['runs']==1 and after['nextAt']==missed['nextAt']
        assert after['receipt']['recoveredFrom']==SEVEN+HOUR and after['runOutputs'][0]['at']==SEVEN
        await q.get_by_test_id('dj-run-recover').click()
        await expect(q.get_by_test_id('dj-run-open')).to_have_count(3)
        assert await row()==after
        await q.close()
        await p.reload()
        await open_runs(p)
        await tid('dj-run-open').last.click()
        await expect(tid('dj-run-detail')).to_contain_text('Vườn mưa')
        await tid('dj-run-save').click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].runOutputs[0].saveState==='saved'",arg=KEY)
        current=await row()
        assert current['receipt']==after['receipt']
        assert len(await get(LISTS))==1 and (await get(LISTS))[0]['trackIds']==first['receipt']['trackIds']
        await tid('dj-run-archive').click()
        await expect(tid('dj-run-open')).to_have_count(2)
        await tid('dj-archive-filter').click()
        await expect(tid('dj-run-open')).to_have_count(1)
        await tid('dj-run-open').click()
        await expect(tid('dj-run-detail')).to_contain_text('Vườn mưa')
        await tid('dj-run-archive').click()
        await expect(tid('dj-run-open')).to_have_count(0)
        await tid('dj-archive-filter').click()
        await expect(tid('dj-run-open')).to_have_count(3)
        await tid('dj-run-open').first.click()
        await tid('dj-run-delete').click()
        assert len((await row())['history'])==3
        await tid('dj-run-confirm').click()
        await expect(tid('dj-run-open')).to_have_count(2)
        assert len(await get(LISTS))==1
        await tid('dj-run-open').first.click()
        await expect(tid('dj-run-recover')).to_have_count(0)
        await tid('dj-run-open').last.click()
        before=await get(CHAT)
        await tid('dj-run-discuss').click()
        preview=await tid('dj-run-preview').inner_text()
        assert 'Vườn mưa' in preview and 'private-0714' not in preview and 'song-0' not in preview and len(preview)<=500
        await tid('dj-run-transfer').scroll_into_view_if_needed()
        await stress(history)
        await shot('discussion')
        await tid('dj-run-transfer').click()
        await expect(composer).to_have_value(preview)
        await shot('composer')
        assert await get(CHAT)==before and not calls
        await p.reload()
        await open_runs(p,'Bản nháp của mình')
        await tid('dj-run-open').last.click()
        await tid('dj-run-discuss').click()
        await tid('dj-run-transfer').click()
        assert await p.evaluate('()=>window.copied')==preview
        await remote.evaluate("k=>localStorage.setItem(k,'[]')",LIKES)
        await expect(tid('dj-run-preview')).to_have_count(0)
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].runOutputs[0].state==='source_changed'",arg=KEY)
        await remote.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[LIKES,fixture(locale)[LIKES]])
        await expect(tid('dj-run-discuss')).to_have_count(0)
        await tid('dj-tab-rules').click()
        await expect(tid('dj-schedules')).to_be_visible()
        await expect(tid('dj-schedules').get_by_role('button',name=t('Soạn bù ngay','Prepare missed draft'),exact=True)).to_have_count(0)
        panel=tid('dj-schedules')
        btn=lambda v,e:panel.get_by_role('button',name=t(v,e),exact=True)
        await btn('Quản lý','Manage').click()
        await btn('Bỏ qua lần tới','Skip next run').click()
        await btn('Xác nhận bỏ qua','Confirm skip').click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].history.at(-1).state==='skipped'",arg=KEY)
        skipped=await row()
        assert skipped['nextAt']==SEVEN+3*HOUR and skipped['runs']==1
        assert skipped['history'][-1]['skippedFor']==SEVEN+2*HOUR
        await btn('Tạm dừng','Pause').click()
        await btn('Tiếp tục','Resume').click()
        await expect(btn('Tạm dừng','Pause')).to_be_visible()
        assert (await row())['nextAt']==SEVEN+3*HOUR, 'pause/resume reinstated a deliberate skip'
        await btn('Xoá','Delete').click()
        await btn('Kết thúc và giữ kết quả','End and keep results').click()
        await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].nextAt===null",arg=KEY)
        ended=await row()
        assert ended['history']==skipped['history'] and len(await get(LISTS))==1
        # Imported records represent inert archive stamps, not a source,
        # job run or consent. Exercise the editor after actual app restart.
        sample=fixture(locale)[KEY][0]
        template=dict(sample,id='p28-'+'b'*36,manualOffer=None,importedTemplate='history',nextAt=None,paused=True,
                      job=dict(kind='recap',days=7,order='frequent',instruction='Tổng kết tuần qua',count=3),
                      history=[dict(at=SEVEN-HOUR,checkedAt=SEVEN-HOUR,state='ready',imported=True)])
        source=dict(sample,id='p28-'+'c'*36,manualOffer=None,importedTemplate='playlist',nextAt=None,paused=True,history=[])
        await remote.evaluate("([k,rows])=>localStorage.setItem(k,JSON.stringify(rows))",[KEY,[ended,template,source]])
        await p.reload()
        await p.get_by_role('tab',name='HolySic',exact=True).click()
        await p.get_by_text(t('AI & Quyền riêng tư','AI & Privacy'),exact=True).last.click()
        await tid('ai-settings-schedule-door').click()
        await expect(tid('dj-schedule-template')).to_have_count(2)
        await btn('Lần chạy đã nhập','Imported runs').click()
        await expect(tid('dj-run-open')).to_have_count(1)
        await tid('dj-run-open').click()
        await expect(tid('dj-run-detail')).to_contain_text(t('Không nhập dữ liệu','No results or permissions'))
        await expect(tid('dj-run-transfer')).to_have_count(0)
        await tid('dj-tab-rules').click()
        await btn('Xem lại lịch','Review template').first.click()
        await expect(btn('Lưu và bật lịch','Save and activate')).to_be_disabled()
        await tid('dj-job-history-allow').click()
        await expect(btn('Lưu và bật lịch','Save and activate')).to_be_enabled()
        await btn('Lưu và bật lịch','Save and activate').click()
        await expect(tid('dj-schedule-template')).to_have_count(1)
        activated=(await get(KEY))[1]
        assert activated['id']==template['id'] and activated['history']==template['history']
        assert activated['job']['historyApproved'] and activated['nextAt']>SEVEN+HOUR
        assert not activated['paused'] and not activated.get('receipt') and not activated.get('importedTemplate')
        await btn('Xem lại lịch','Review template').click()
        await expect(btn('Lưu và bật lịch','Save and activate')).to_be_disabled()
        await btn('Chọn nguồn','Choose source').click()
        await btn('Đã thích','Liked').click()
        await expect(btn('Lưu và bật lịch','Save and activate')).to_be_enabled()
        await btn('Lưu và bật lịch','Save and activate').click()
        await expect(tid('dj-schedule-template')).to_have_count(0)
        activated=(await get(KEY))[2]
        assert activated['id']==source['id'] and activated['runs']==0 and not activated.get('source')
        assert not activated.get('reminderLanguage') and not activated.get('readyAlertLanguage')
        await stress(panel)
        await shot('activated')
        assert not calls and not errors,(calls,errors)
        player=await get(PLAYER)
        if player:assert not player.get('queue'),player
        assert await get(CHAT)==before
        print('PASS',locale,width,'two live tabs, exact 07/08, 2× CSS, no duplicate, save/archive/unarchive/delete, reviewed composer, blocked overwrite & revocation, skip/end, inactive import + fresh grants, no provider/queue/chat write',flush=True)
    except Exception:
        await shot('error')
        print('PAGE',locale,width,(await p.locator('body').inner_text())[-1100:],errors,flush=True)
        raise
    finally:
        await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for lang in ([args.lang] if args.lang else ['vi','en']):
                for width in ([args.width] if args.width else [320,390]):
                    await check(browser,args.root.resolve(),lang,width,args.out)
        finally:
            await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--out',type=Path)
    ap.add_argument('--lang',choices=['vi','en'])
    ap.add_argument('--width',type=int)
    asyncio.run(main(ap.parse_args()))
