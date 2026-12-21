"""Offline Chromium: real Home recipe workbench, staged recovery, exact-once Save and stale work fences.
Run: python scripts/tests/ai_dj_recipes_recovery_smoke.py <Expo web export> [--chromium <executable>]
"""
import argparse, asyncio, json, mimetypes, re
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, Error as PlaywrightError
from ai_dj_cross_tab_smoke import seed, SETTINGS

WS='@holysic/ai/mix_workspace_v1'
LIB='@holysic/playlists_v1'
CONFIG='@holysic/ai/custom_provider_v1'
NAME='My quiet Thursday ritual'
EDIT='Private Friday ritual'
EXTRA='Temporary local recipe'
VIBES=('jazz','acoustic','ambient','classical','electronic','soul')

class Fixture:
    def __init__(self,root,ctx):
        self.root=root;self.ctx=ctx;self.search=[];self.rank=[];self.lookup=[];self.errors=[]
        self.rows={};self.fail=False;self.hold=False;self.held=asyncio.Event();self.release=asyncio.Event()
        self.expected_occasion=None;self.drop_lookup=False;self.hold_lookup=False;self.entered_lookup=asyncio.Event();self.reverse=[3,1,2]
    async def start(self):
        data=seed()
        # Do not reinstall AI data after deliberate erasure, even on a new tab.
        await self.ctx.add_init_script("if(!localStorage.getItem('fixture.once')){localStorage.setItem('fixture.once','1');for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));}")
        await self.ctx.add_init_script("""const put=Storage.prototype.setItem,del=Storage.prototype.removeItem;
        window.recipePlaybackStarts=0;
        const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.recipePlaybackStarts++;return play.apply(this,arguments)};
        const wk='@holysic/ai/mix_workspace_v1';
        Storage.prototype.setItem=function(k,v){if(window.failKey===k||(window.failCleanup&&k===wk&&JSON.parse(this.getItem(k)||'{}').job&&!JSON.parse(v).job))
            throw new DOMException('Fixture quota','QuotaExceededError');return put.call(this,k,v)};
        Storage.prototype.removeItem=function(k){if(window.failCleanup&&k===wk)throw new DOMException('Fixture quota','QuotaExceededError');return del.call(this,k)};""")
        await self.ctx.route('**/*',self.route)
    def calls(self):return len(self.search),len(self.rank),len(self.lookup)
    async def route(self,r):
        u=urlsplit(r.request.url);h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
        try:
            if u.hostname=='holysic.test':
                asset=(self.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if asset.is_relative_to(self.root) and asset.is_file():return await r.fulfill(path=asset,content_type=mimetypes.guess_type(asset)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            wire=unquote(r.request.url)+' '+(r.request.post_data or '')
            assert all(n not in wire for n in [NAME,EDIT,EXTRA,'Earlier instruction','approved-note','Keep instrumental picks','approved-track']),'private local data on wire'
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            q=parse_qs(u.query)
            if u.hostname=='itunes.apple.com' and u.path=='/search':
                term=q.get('term',[''])[0]
                # The app's ordinary home music cards may issue unrelated searches on mount.
                # Workbench searches are explicitly capped at 24 and use its fixed public vocabulary.
                if q.get('limit')==['24'] and any(v in term.lower() for v in VIBES):
                    self.search.append(term);base=910000+len(self.search)*100
                    rows=[dict(wrapperType='track',kind='song',trackId=base+i,trackName=f'Public take {base+i}',artistName=f'Public artist {i}',
                       trackTimeMillis=(200 if i<=3 else 233+i)*1000,previewUrl='https://audio-ssl.itunes.apple.com/fixture.m4a') for i in range(1,9)]
                    self.rows.update({t['trackId']:t for t in rows})
                else:rows=[]
                return await r.fulfill(headers=h,json={'resultCount':len(rows),'results':rows})
            if u.hostname=='itunes.apple.com' and u.path=='/lookup':
                ids=[int(x) for x in q['id'][0].split(',')];self.lookup.append(ids)
                if self.hold_lookup:self.entered_lookup.set();await self.release.wait()
                rows=[self.rows[i] for i in ids if i in self.rows]
                if self.drop_lookup:rows=rows[:-1]
                return await r.fulfill(headers=h,json={'resultCount':len(rows),'results':list(reversed(rows))})
            if u.hostname in ('dj.invalid','new.invalid') and u.path.endswith('/chat/completions'):
                assert u.hostname=='dj.invalid','old draft silently transferred to newly configured recipient'
                body=r.request.post_data_json;self.rank.append(body)
                assert not body.get('tools') and 'audio-ssl' not in wire and 'Public take' in wire
                payload=json.loads(body['messages'][-1]['content'])
                assert set(payload)<= {'vibe','count','minutes','tracks'}|({'occasion'} if self.expected_occasion else set()) and payload['count']==3
                assert payload.get('occasion')==self.expected_occasion
                assert all(set(t)<= {'position','title','artist','durationSec'} for t in payload['tracks'])
                if self.hold:self.held.set();await self.release.wait()
                if self.fail:return await r.fulfill(status=503,headers=h,json={'error':{'message':'offline'}})
                return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'positions':self.reverse})}}]})
            return await r.abort()
        except PlaywrightError:
            if not self.hold and not self.hold_lookup:raise
        except Exception as exc:
            self.errors.append(repr(exc));await r.fulfill(status=500,headers=h,body='fixture mismatch')
    async def home(self):
        p=await self.ctx.new_page();p.set_default_timeout(12000)
        await p.goto('https://holysic.test/')
        skip=p.get_by_text('Bỏ qua',exact=True)
        await skip.or_(p.get_by_label('Nói với AI DJ',exact=True)).first.wait_for()
        if await skip.is_visible():await skip.click()
        return p
    async def opened(self):
        p=await self.home();await open_bench(p);return p
async def open_bench(p):
    await p.get_by_test_id('ai-dj-workbench-open').click();await p.get_by_test_id('mix-workbench').wait_for()
async def read(p,k):return await p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'null')",k)
async def ws(p):return await read(p,WS) or {'recipes':[]}
async def job(p):return (await ws(p)).get('job')
async def waitstage(p,stage):
    await p.wait_for_function("([key,stage])=>{const job=JSON.parse(localStorage.getItem(key)||'{}').job;return job?.stage===stage&&!job.busyUntil}",arg=[WS,stage])
    await p.get_by_test_id('mix-job-'+stage).wait_for()
async def nojob(p):await p.wait_for_function("k=>!JSON.parse(localStorage.getItem(k)||'{}').job",arg=WS)
async def pin(p,name):
    await p.get_by_test_id('mix-recipe-name').fill(name);await p.get_by_test_id('mix-pin').click()
    await p.wait_for_function("([k,name])=>JSON.parse(localStorage.getItem(k)||'{}').recipes?.some(x=>x.name===name)",arg=[WS,name])
async def discard(p):
    # Ready drafts tuck destructive controls away. Saving/withheld drafts still expose recovery directly.
    more=p.get_by_test_id('mix-more-actions');button=p.get_by_test_id('mix-discard')
    await more.or_(button).first.wait_for()
    if not await button.count():await more.click()
    await p.get_by_test_id('mix-discard').click();await p.get_by_test_id('mix-confirm-discard').click();await nojob(p)
async def begin(p):
    await p.get_by_test_id('mix-count-3').click();await p.get_by_test_id('mix-start').click()
async def hub(f,door):
    p=await f.home();await p.get_by_label('Nói với AI DJ',exact=True).click()
    c=p.get_by_role('button',name='Cài đặt AI & Quyền riêng tư',exact=True)
    if not await c.is_visible():await p.get_by_test_id('dj-context-menu').click()
    await c.click()
    # A change of recipient can route straight to the privacy detail on reopen.
    back=p.get_by_test_id('ai-settings-detail-back')
    target=p.get_by_test_id('ai-settings-door-'+door)
    await back.or_(target).first.wait_for()
    if await back.is_visible():await back.click()
    await target.click();return p

async def core(f):
    p=await f.opened();tid=p.get_by_test_id
    for v in VIBES:await tid('mix-vibe-'+v).wait_for()
    for n in range(3,9):await tid('mix-count-'+str(n)).wait_for()
    await tid('mix-vibe-jazz').click();await tid('mix-count-3').click();await pin(p,NAME)
    rec=(await ws(p))['recipes'][0];card=tid('mix-recipe-'+rec['id']);await card.get_by_role('button',name='Sửa công thức').click()
    await tid('mix-vibe-ambient').click();await tid('mix-minutes-10').click();await tid('mix-recipe-name').fill(EDIT);await tid('mix-edit-save').click()
    await p.wait_for_function("([k,n])=>JSON.parse(localStorage.getItem(k)).recipes[0].name===n",arg=[WS,EDIT])
    await pin(p,EXTRA);temp=next(x for x in (await ws(p))['recipes'] if x['name']==EXTRA)
    await tid('mix-recipe-'+temp['id']).get_by_role('button',name='Xoá công thức').click();await tid('mix-confirm-delete').click()
    await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).recipes.length===1",arg=WS)
    before=await read(p,LIB);assert f.calls()==(0,0,0)
    await p.reload();await open_bench(p);await card.get_by_role('button',name='Dùng công thức').click()
    assert f.calls()==(0,0,0);f.fail=True;await tid('mix-start').click();await waitstage(p,'ranking')
    j=await job(p);assert len(j['candidates'])==8 and j['criteria']['count']==3 and j['criteria']['vibe']=='ambient' and j['criteria']['minutes']==10
    assert all(x not in json.dumps(j) for x in [EDIT,'fixture.m4a','approved-track','Earlier instruction'])
    assert f.calls()==(1,1,0) and await read(p,LIB)==before
    await p.reload();await open_bench(p);await waitstage(p,'ranking');assert f.calls()==(1,1,0)
    f.fail=False;await tid('mix-resume').click();await waitstage(p,'ready')
    ready=await job(p);expected=[j['candidates'][i-1]['id'] for i in f.reverse]
    duration_text=await tid('mix-duration-review').inner_text()
    assert 'Đã xác minh: 10:00' in duration_text and '+0:00' in duration_text,duration_text
    assert ready['chosenIds']==expected and f.calls()==(1,2,0) and await read(p,LIB)==before
    # Changed/deleted catalogue rows and local playlist failures must preserve pending review.
    f.drop_lookup=True;await tid('mix-save').click()
    await tid('mix-replace-unavailable').wait_for();await wait_idle(p);assert await job(p) and await read(p,LIB)==before and f.lookup[-1]==expected
    f.drop_lookup=False;await p.evaluate('k=>window.failKey=k',LIB);await tid('mix-save').click()
    await p.get_by_text(re.compile('Chưa xác nhận được thao tác lưu')).wait_for();await wait_idle(p);assert await job(p) and await read(p,LIB)==before
    await p.evaluate('window.failKey=null;window.failCleanup=true')
    await tid('mix-save').evaluate('(b)=>{b.click();b.click()}')
    await p.wait_for_function("([k,n])=>JSON.parse(localStorage.getItem(k)).length===n+1",arg=[LIB,len(before)])
    assert len(f.lookup)==3 and (await job(p))['id']==ready['id']
    # The durable write-ahead receipt fails closed if the successful save cannot clear the draft.
    # Another tab or restart may inspect/discard it, never replay the original external action.
    await p.get_by_test_id('mix-job-saving').wait_for()
    other=await f.opened();await other.get_by_test_id('mix-job-saving').wait_for()
    assert not await other.get_by_test_id('mix-save').count() and not await other.get_by_test_id('mix-resume').count()
    await p.evaluate('window.failCleanup=false');await discard(other);assert len(f.lookup)==3; saved=await read(other,LIB)
    assert len(saved)==len(before)+1 and before[0] in saved
    assert next(x for x in saved if x not in before)['trackIds']==[f'itunes-{i}' for i in expected]
    assert all(ids==expected for ids in f.lookup)
    at=f.calls();await other.reload();await open_bench(other);assert not await job(other) and f.calls()==at
    await other.get_by_test_id('mix-recipe-'+rec['id']).get_by_role('button',name='Dùng công thức').click()
    await other.get_by_test_id('mix-start').click();await waitstage(other,'ready')
    renewed=await job(other);assert len(f.search)==2 and len(f.rank)==3 and not set(expected)&set(renewed['chosenIds'])
    await p.reload();await open_bench(p);await waitstage(p,'ready')
    # Both tabs see the same revision; dispatch both real UI handlers without a long
    # Playwright retry in a losing tab whose button may be removed by storage events.
    await asyncio.gather(*(pg.evaluate("document.querySelector('[data-testid=mix-save]')?.click()") for pg in (p,other)))
    await nojob(other);saved2=await read(other,LIB)
    assert len(saved2)==len(saved)+1 and all(row in saved2 for row in saved)
    assert next(row for row in saved2 if row not in saved)['trackIds']==['itunes-'+str(i) for i in renewed['chosenIds']]
    assert not f.errors,f.errors
    print('PASS preset CRUD + fresh searches, rank-only recovery, live ID recheck, quota and cleanup failures, duplicate clicks/tabs → exactly one ordered durable playlist.',flush=True)

async def wait_idle(p):
    # Wait for the button to be enabled again AFTER at least one render of its blocked state.
    await p.get_by_test_id('mix-save').wait_for()
    await p.wait_for_function("()=>{const b=document.querySelector('[data-testid=mix-save]');return b&&b.getAttribute('aria-disabled')!=='true'&&!b.disabled}")

async def safety(f,mode):
    p=await f.opened();original=await read(p,LIB);playback_key='@holysic/playback_session_v1';queue_before=await read(p,playback_key)
    if mode=='nolocks':
        await p.add_init_script("Object.defineProperty(navigator,'locks',{value:undefined})");await p.reload();await open_bench(p)
        start=p.get_by_test_id('mix-start')
        denied=p.get_by_text(re.compile('Không mở được bộ nhớ an toàn'))
        await denied.or_(start).first.wait_for()
        if await start.count() and await start.is_enabled():
            await start.click();await p.get_by_text(re.compile('Chưa hoàn tất')).wait_for()
        assert not await job(p) and f.calls()==(0,0,0) and await read(p,LIB)==original;return
    if mode=='quota':
        await p.evaluate('k=>window.failKey=k',WS)
        await p.get_by_test_id('mix-recipe-name').fill(NAME);await p.get_by_test_id('mix-pin').click()
        await p.get_by_text(re.compile('Không lưu được thay đổi')).wait_for()
        assert not (await ws(p))['recipes'] and f.calls()==(0,0,0)
        await begin(p);await p.get_by_text(re.compile('Chưa hoàn tất')).wait_for()
        assert not await job(p) and f.calls()==(0,0,0)
        await p.evaluate('window.failKey=null');await pin(p,NAME);return
    if mode in ('lookup_discard','lookup_erase'):
        await begin(p);await waitstage(p,'ready');ready=await job(p)
        other=await f.opened() if mode=='lookup_discard' else await hub(f,'data')
        f.hold_lookup=True;await p.get_by_test_id('mix-save').click()
        await asyncio.wait_for(f.entered_lookup.wait(),10)
        assert f.lookup==[ready['chosenIds']]
        if mode=='lookup_discard':
            await other.get_by_test_id('mix-job-ready').wait_for();await discard(other)
        else:
            await other.get_by_text('Xoá toàn bộ dữ liệu AI',exact=True).click()
            await other.get_by_text('Xoá tất cả',exact=True).click()
            await other.wait_for_function('k=>localStorage.getItem(k)===null',arg=WS)
        assert await read(p,LIB)==original,'music committed while exact lookup still outstanding'
        f.release.set()
        # Wait for the original Save to settle (not merely for the other tab to remove the row).
        await p.get_by_test_id('mix-running').wait_for(state='hidden')
        await p.reload()
        if mode=='lookup_erase':
            # Full AI erasure removes the Workbench doorway as well as the draft.
            await p.get_by_role('tab',name='Trang chủ',exact=True).wait_for()
            assert await p.get_by_test_id('ai-dj-workbench-open').count()==0
        else:await open_bench(p)
        assert not await job(p)
        assert f.calls()==(1,1,1) and await read(p,LIB)==original and await read(p,playback_key)==queue_before
        return
    if mode=='blocked':
        await begin(p);await waitstage(p,'ready');target=(await job(p))['candidates'][0];before=f.calls()
        await p.evaluate("""t=>{const k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k)||'{}');
            v.blacklist={artists:[],tracks:[{id:'itunes-'+t.id,title:t.title,artist:t.artist}]};localStorage.setItem(k,JSON.stringify(v))}""",target)
        await p.get_by_test_id('mix-save').click()
        async def assert_withheld():
            await p.get_by_test_id('mix-withheld').wait_for()
            retained=await job(p);assert retained and retained['stage']=='ready'
            visible=await p.get_by_test_id('mix-workbench').inner_text()
            assert all(t['title'] not in visible and t['artist'] not in visible for t in retained['candidates'])
            assert not await p.get_by_test_id('mix-save').count() and not await p.get_by_test_id('mix-resume').count()
            assert await read(p,LIB)==original and f.calls()==before,'blocked track went through lookup/inference'
        await assert_withheld();await p.reload();await open_bench(p);await assert_withheld()
        await discard(p);assert not await job(p) and f.calls()==before
        return
    if mode in ('discard','erase','nav_stop','nav_finish','restart'):f.hold=True
    else:f.fail=True
    await pin(p,NAME);await begin(p)
    if f.hold:await asyncio.wait_for(f.held.wait(),12)
    else:await waitstage(p,'ranking')
    before=f.calls();assert before==(1,1,0)
    if mode=='discard':
        other=await f.opened();await other.get_by_test_id('mix-job-ranking').wait_for()
        await discard(other);f.release.set();await p.get_by_test_id('mix-start').wait_for();await nojob(p)
    elif mode in ('nav_stop','nav_finish'):
        await p.get_by_label('Đóng',exact=True).last.click()
        await p.get_by_role('tab',name='Thư viện',exact=True).click()
        await p.get_by_test_id('mix-workbench').wait_for(state='hidden')
        if mode=='nav_finish':
            f.release.set()
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').job?.stage==='ready'",arg=WS)
            assert await read(p,LIB)==original and f.calls()==before
        await p.get_by_role('tab',name='Trang chủ',exact=True).click();await open_bench(p)
        if mode=='nav_stop':
            await p.get_by_test_id('mix-stop').click();f.release.set()
            await waitstage(p,'ranking');assert not (await job(p))['chosenIds']
        else:
            await waitstage(p,'ready');assert len((await job(p))['chosenIds'])==3
    elif mode=='restart':
        # Destroy every tab executing the run, unlike merely closing the workbench or
        # navigating. Chromium retains localStorage but the execution owner is gone.
        await p.close();f.release.set();p=await f.opened()
        assert (await job(p))['stage']=='ranking' and f.calls()==before
        # Reproduce an elapsed owner lease deterministically without waiting 90 s. Only
        # shorten its deadline; no application method is called and the TTL stays intact.
        await p.evaluate("""k=>{const v=JSON.parse(localStorage.getItem(k));if(v.job.busyUntil){v.job.busyUntil=v.job.createdAt+1;
            localStorage.setItem(k,JSON.stringify(v))}}""",WS)
        await p.reload();await open_bench(p)
        await p.get_by_test_id('mix-resume').wait_for();assert f.calls()==before
        f.hold=False;await p.get_by_test_id('mix-resume').click();await waitstage(p,'ready')
        assert f.calls()==(1,2,0) and await read(p,LIB)==original and not f.errors;return
    elif mode=='erase':
        other=await hub(f,'data');await other.get_by_text('Xoá toàn bộ dữ liệu AI',exact=True).click()
        await other.get_by_text('Xoá tất cả',exact=True).click()
        await other.wait_for_function('k=>localStorage.getItem(k)===null',arg=WS)
        f.release.set();await p.reload();assert not (await ws(p))['recipes'] and not await job(p)
    elif mode=='ttl':
        # Advance the clock by aging only this persisted job; app still has to enforce its
        # regular expiry on a real restore, not via a test-only application API.
        await p.evaluate("""k=>{const v=JSON.parse(localStorage.getItem(k));v.job.createdAt-=2*86400000;v.job.expiresAt-=2*86400000;
            localStorage.setItem(k,JSON.stringify(v))}""",WS)
        await p.reload();await open_bench(p);await nojob(p);await p.get_by_test_id('mix-start').wait_for()
        assert (await ws(p))['recipes'][0]['name']==NAME
    elif mode in ('revoke','recipient'):
        other=await hub(f,'privacy' if mode=='revoke' else 'connection')
        if mode=='revoke':
            await other.get_by_text('Thu hồi',exact=True).click();await other.wait_for_function("k=>!JSON.parse(localStorage.getItem(k)).consents.length",arg=SETTINGS)
        else:
            await other.get_by_placeholder('https://api.example.com/v1').fill('https://new.invalid/v1')
            await other.get_by_text('Lưu cấu hình',exact=True).click()
            await other.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).baseUrl==='https://new.invalid/v1'",arg=CONFIG)
        await p.reload();await open_bench(p)
        # Either prompt erasure or a blocked/discard-only draft is acceptable; no reuse.
        if await job(p):
            btn=p.get_by_test_id('mix-resume');await btn.wait_for();assert await btn.is_disabled()
            await discard(p)
        assert (await ws(p))['recipes'][0]['name']==NAME
    assert f.calls()==before and await read(p,LIB)==original and not f.errors,(mode,f.calls(),f.errors)
    assert await read(p,playback_key)==queue_before and await p.evaluate('window.recipePlaybackStarts')==0,'unexpected media playback or queue change'

async def main(root,binary,cases):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=binary,args=['--disable-dev-shm-usage'])
        try:
            for case in cases:
                ctx=await browser.new_context(viewport={'width':430,'height':920},service_workers='block')
                f=Fixture(root.resolve(),ctx)
                try:
                    await f.start()
                    if case=='core':await core(f)
                    else:await safety(f,case);assert not f.errors,f.errors;print('PASS',case,flush=True)
                except Exception:
                    print('Case',case,'requests',f.calls(),'fixture errors',f.errors,flush=True);raise
                finally:f.release.set();await ctx.close()
        finally:await browser.close()
if __name__=='__main__':
    cases=['core','quota','discard','nav_stop','nav_finish','restart','erase','revoke','recipient','ttl','nolocks','blocked','lookup_discard','lookup_erase']
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--case',choices=cases)
    args=a.parse_args();asyncio.run(main(args.export,args.chromium,[args.case] if args.case else cases))
