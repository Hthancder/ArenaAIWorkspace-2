"""Offline Expo/Chromium: actual Chat → reviewed Next Up → player order and recovery.
Run: python -B scripts/tests/dj_agent30_audit.py WEB --chromium CHROMIUM [--out PROOF]
All navigation including model requests is intercepted. No provider, live music or user data.
"""
import argparse, asyncio, base64, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, Error as BrowserError
from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS
from ai_dj_queue_lookup_smoke import tr, QUEUE
from dj_agent29_smoke import (
    HEADERS, HOST, PREF, PROVIDER, PROPOSE, SEARCH, TITLES, contract, correlated, song, tool_frames,
)
from lyrics_editor_integrity_smoke import wav

READ, PLAN = 'dj-read-queue', 'dj-plan-next'
LIB = '@holysic/playlists_v1'
MODES = ('rank', 'undo', 'playing', 'stale', 'stale-undo', 'revoked', 'shuffle',
         'repeat', 'off', 'stop', 'truncated', 'duplicate', 'unseen', 'landscape',
         'find', 'unread-find', 'skipped', 'revoked-live', 'stale-live', 'unchanged',
         'corrected', 'shuffle-back', 'close-live', 'names', 'names-stale', 'view', 'other-tab', 'full-disk', 'reserve-denied', 'receipt-lost')
DEST = 'Nắng đêm'
ASK = 'Trong hàng chờ, đưa bài thứ 3 rồi bài thứ 1 lên phát tiếp theo đúng thứ tự đó.'
ORIGINAL = [0, 1, 2, 3, 4, 5, 6]
RANKED = [0, 1, 4, 2, 3, 5, 6]
BANNER = 'Bản đang nghe'
DUP = 'Chạm bầu trời'
TRACKS = [('Đi qua', ''), (BANNER, ''), (DUP, 'Studio'), ('Bến lặng', ''),
          (DUP, 'Live'), ('Màu nắng', ''), (DUP, 'Live')]


def fixture(mode, resp, en):
    data = seed()
    data.pop(KEY)
    rows = [dict(tr(4 if i == 6 else i, title, album), durationSec=120,
                 _playerRow={'key': 'slot-'+str(i)}) for i, (title, album) in enumerate(TRACKS)]
    data[QUEUE] = dict(queue=rows, index=1, positionSec=12, shuffle=mode == 'shuffle',
                       repeat='ONE' if mode == 'repeat' else 'OFF')
    data[LIB] = []
    if mode.startswith('names'):
        for j,name in enumerate(('Dạo đầu riêng','Điệp khúc riêng')):
            t = tr(20+j,name)
            data[LIB].append(dict(id='list-local-'+str(j),name=DEST,createdAt=50+j,updatedAt=50+j,
                                  tracks=[t],trackIds=[t['id']]))
    data[PREF] = dict(language='en' if en else 'vi', launchAnimation='off', minimalHintSeen=True,
                      trackBanner=False, resumeQueue=True, autoPlaySimilar=False,
                      enabledModules=dict(itunes=True, jiosaavn=False, monochrome=False, innertube=False, zing=False))
    if mode=='skipped':
        rows[3]['artist']='Blocked'
        data[PREF]['blacklist']={'artists':['Blocked'],'tracks':[]}
    if mode != 'off':
        data[SETTINGS]['remoteDataCategories'].append('playback_context')
        data[SETTINGS]['consents'][-1]['categories'].append('playback_context')
    data[PROVIDER].update(apiFormat='responses' if resp else 'chat_completions', streamingEnabled=True)
    return data


async def start_audio(p, row):
    # Exercise a real, playing local WAV. A queue edit must not recreate or pause it.
    await p.evaluate("""async ({track,raw})=>{
        const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));
        const cache=await caches.open('holysic-offline-audio-v1');
        await cache.put('/__holysic_offline__/'+track.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
        localStorage.setItem('@holysic/downloads_v1',JSON.stringify({
          [track.id]:{track,localUri:'blob:cached',sizeBytes:bytes.length,downloadedAt:Date.now()}
        }));
    }""", {'track':row,'raw':base64.b64encode(wav()).decode()})


async def resize_text(page):
    # React Native Web uses fixed px values, so enlarge the *actual* rendered text and line boxes.
    await page.evaluate("""() => {
        const changes=[];
        for(const el of document.querySelectorAll('body [dir=auto],body textarea,body input')){
          if(el.querySelector('svg') || el.dataset.measured)continue;
          const s=getComputedStyle(el), f=parseFloat(s.fontSize), l=parseFloat(s.lineHeight)||1.35*f;
          if(f>0)changes.push([el,f,l]);
        }
        for(const [el,f,l] of changes){
          el.dataset.measured='1';
          el.style.setProperty('font-size',(2*f)+'px','important');
          el.style.setProperty('line-height',(2*l)+'px','important');
        }
    }""")
    await page.wait_for_timeout(120)


async def step(browser, root, mode, resp, out, before):
    assert mode in MODES
    en = mode == 'landscape'
    locale = lambda vi,eng: eng if en else vi
    tag = mode + ('-responses' if resp else '-chat')
    data = fixture(mode, resp, en)
    ctx = await browser.new_context(viewport={'width':320 if resp else 390,'height':812},
                                    service_workers='block', reduced_motion='reduce')
    await ctx.add_init_script("""window.playCalls=0;
        const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
          if (this.src.startsWith('blob:')){window.currentAudio=this;window.playCalls++}
          return play.apply(this,arguments)
        };""")
    p = await ctx.new_page()
    p.set_default_timeout(10500)
    errors, calls, queries, traces = [], [], [], []
    held, release = asyncio.Event(), asyncio.Event()
    p.on('pageerror', lambda e: errors.append(e.stack or str(e)))
    tid = p.get_by_test_id
    label = lambda vi,eng: p.get_by_label(locale(vi,eng),exact=True)
    dj = label('Nói với AI DJ','Talk to AI DJ')
    composer = label('Tin nhắn cho DJ','Message to the DJ')
    plan, apply, undo = map(tid, ('dj-next-plan','dj-next-apply','dj-next-undo'))
    find = mode in ('find','unread-find')
    names_case = mode.startswith('names')
    msg = ('Thêm 3 bài night jazz vào playlist “'+DEST+'”.' if names_case else
           'Look up night jazz. Just show the results.' if en else
           'Tìm Chạm bầu trời trong hàng chờ, đưa lượt Live đầu tiên lên phát tiếp.' if find else ASK)
    ranked = [0,1,5,2,3,4,6] if mode=='skipped' else RANKED

    async def snap(name):
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=out/(tag+'-'+name+'.png'),animations='disabled')

    async def reply(r, text):
        value = json.dumps(dict(reply=text,searched=False,toolCallCount=0), ensure_ascii=False)
        if resp:
            body = dict(status='completed',output=[dict(type='message',role='assistant',
                        content=[dict(type='output_text',text=value)])])
        else:
            body = dict(choices=[dict(finish_reason='stop',message=dict(role='assistant',content=value))])
        await r.fulfill(json=body,headers=HEADERS)

    async def dispatch(r, key, name, args, complete=True):
        await r.fulfill(body=tool_frames([(key,name,args)],resp,complete),headers=HEADERS,
                        content_type='text/event-stream')

    async def route(r):
        url = urlsplit(r.request.url)
        try:
            if url.hostname=='holysic.test':
                if url.path=='/seed':
                    return await r.fulfill(content_type='text/html',body='fixture')
                f=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':
                return await r.fulfill(status=204,headers=HEADERS)
            if (en or names_case) and url.hostname=='itunes.apple.com' and parse_qs(url.query).get('term')==['night jazz']:
                queries.append('night jazz')
                return await r.fulfill(headers=HEADERS,json=dict(resultCount=5,results=[song(i) for i in range(5)]))
            if url.hostname!='dj.invalid':
                return await r.abort()
            assert url.path==('/v1/responses' if resp else '/v1/chat/completions')
            payload=r.request.post_data_json
            calls.append(payload)
            n=len(calls)
            assert n<=4,n
            names=contract(payload,resp,False)
            results=correlated(payload,resp)
            traces.append(results)
            wire=json.dumps(payload,ensure_ascii=False)
            assert not any(s in wire for s in ('private-queue-id-', 'slot-', 'Đi qua', BANNER)),wire[-350:]
            if names_case:
                assert n<=3 and all(x not in wire for x in ('list-local-','Dạo đầu riêng','Điệp khúc riêng'))
                if n==1:return await dispatch(r,'lookup',SEARCH,{'queries':['night jazz']})
                if n==2:
                    handles=[t['id'] for t in results['lookup']['result']['tracks'][:3]]
                    return await dispatch(r,'propose',PROPOSE,dict(trackIds=handles,note='',playlistName=DEST))
                assert results['propose']['result']['accepted']
                return await reply(r,'Đã soạn bản nghe thử.')
            if en:
                if n==1:return await dispatch(r,'lookup',SEARCH,{'queries':['night jazz']})
                assert n==2 and len(results['lookup']['result']['tracks'])==5
                return await reply(r,'Here are five songs.')
            if n==1:
                assert PLAN not in names,names
                if mode=='off':
                    assert READ not in names
                    return await reply(r,'Không đọc hàng chờ.')
                assert READ in names,names
                return await dispatch(r,'read',READ,{'view':'find','query':DUP} if find else {'view':'tracks','query':''})
            if n==2:
                rows=results['read']['result']['tracks']
                if find:
                    matches=results['read']['result']['lookup']['matches']
                    assert not rows and [x['position'] for x in matches]==[1,3,5],matches
                    assert [x['track']['album'] for x in matches]==['Studio','Live','Live'],matches
                else:
                    expected=[t for t,_ in TRACKS[2:] if mode!='skipped' or t!='Bến lặng']
                    assert [v['title'] for v in rows]==expected,rows
                    assert all('album' not in v and 'rawId' not in v for v in rows),rows
                    assert [v['id'] for v in rows]==['position-'+str(i+1) for i in range(len(rows))],rows
                if before or mode in ('shuffle','repeat') and PLAN not in names:
                    assert PLAN not in names
                    return await reply(r,'Chưa đổi hàng chờ.')
                assert PLAN in names,names
                if mode in ('stop','stale-live','revoked-live','close-live'):
                    held.set()
                    await release.wait()
                order={'duplicate':[3,3], 'unseen':[8], 'find':[3], 'unread-find':[2],
                       'corrected':[9], 'unchanged':[1,2]}.get(mode,[3,1])
                return await dispatch(r,'next',PLAN,{'positions':order},mode!='truncated')
            if mode=='corrected':
                assert n==3 and results['next'].get('error') and PLAN in names,(results,names)
                return await dispatch(r,'fixed',PLAN,{'positions':[3,1]})
            assert before or mode in ('duplicate','unseen','shuffle','repeat','unread-find','stale-live','revoked-live'),(mode,n,list(results))
            return await reply(r,'Chưa đổi hàng chờ.')
        except BrowserError as ex:
            if not (mode in ('stop','revoked-live','stale-live') and release.is_set()):errors.append(str(ex))
        except Exception as ex:
            errors.append(repr(ex))
            await r.fulfill(status=500,headers=HEADERS,body='Fixture mismatch')

    async def storage(key):
        return await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",key)

    async def confirmed(kind,count,state):
        # Only a passive receipt belongs on disk. No remote or local song IDs,
        # queue positions, serialized model arguments or undo tokens.
        rows=await storage(KEY)
        acts=[t['localAction'] for s in rows for t in s['turns'] if 'localAction' in t]
        assert acts==[dict(kind=kind,count=count,state=state)],acts

    async def order(expected):
        await p.wait_for_function("""([k,slots])=>{
            const s=JSON.parse(localStorage.getItem(k));
            return s && slots.join(',')===s.queue.map(t=>t._playerRow?.key).join(',')
        }""",arg=[QUEUE, ['slot-'+str(i) for i in expected]],timeout=4700)
        s=await storage(QUEUE)
        assert [t['id'] for t in s['queue']]==[data[QUEUE]['queue'][i]['id'] for i in expected]
        assert s['index']==1 and s['repeat']==data[QUEUE]['repeat'] and s['shuffle']==data[QUEUE]['shuffle']
        if not names_case:assert not await storage(LIB)
        if mode=='playing':
            assert await p.evaluate("""() => window.currentAudio===window.atStart &&
                !atStart.paused && atStart.currentTime>window.atTime && window.playCalls===1""")
        else:
            assert s['positionSec']==12,s['positionSec']
            assert not await p.evaluate('window.playCalls')

    async def actual_player(expected, remove=False, toggle=False, direct=False):
        # Read the player rendered by the app as well as the persisted owner.
        if direct:
            await plan.get_by_text('Xem hàng chờ',exact=True).click()
        else:
            await tid('dj-header').get_by_label('Đóng',exact=True).click()
            await tid('mini-player').get_by_text(BANNER,exact=True).click()
            await p.get_by_label('Hàng chờ',exact=True).last.click()
        await p.get_by_text('Hàng chờ phát',exact=True).wait_for()
        def remove_btn(i,slot):
            return p.get_by_label(f'Xoá {TRACKS[slot][0]} khỏi hàng chờ, vị trí {i+1}', exact=True)
        for i,slot in enumerate(expected):
            await remove_btn(i,slot).wait_for(state='attached')
        if toggle:
            for checked in (True, False):
                await p.get_by_role('switch',name='Trộn bài',exact=True).first.click()
                await p.wait_for_function('([k,v])=>JSON.parse(localStorage.getItem(k)).shuffle===v',arg=[QUEUE,checked])
        elif remove:
            i=expected.index(3)
            await remove_btn(i,3).click()
            await order([j for j in expected if j!=3])
        else:
            await snap('inspect-player' if direct else 'player')
        await p.get_by_text('Xong',exact=True).last.click()
        await p.get_by_label('Thu nhỏ trình phát',exact=True).click()
        await dj.click()
        await p.get_by_text(msg,exact=True).wait_for()

    async def usable(control):
        await control.scroll_into_view_if_needed()
        await p.wait_for_timeout(110)
        state=await control.evaluate("""el=>{
            const r=el.getBoundingClientRect();
            return [r.x>=-1 && r.y>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1,
                r.width>=43 && r.height>=43,el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),
                [r.x,r.y,r.width,r.height]]
        }""")
        assert all(state[:3]),state
        assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')

    async def inert(control):
        if await control.is_visible() and await control.is_enabled():
            await control.click()
        await p.wait_for_timeout(270)

    async def revoke():
        # Same-origin record changes before React receives an update. Recheck at commit.
        await p.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));
            s.remoteDataCategories=s.remoteDataCategories.filter(c=>c!=='playback_context');
            localStorage.setItem(k,JSON.stringify(s))}""",SETTINGS)

    async def same_name_playlists():
        # An AI hint is not a destination ID or a write. Both rows have the same
        # name and count; distinguish them by their actual first-track label.
        assert len(calls)==3 and queries==['night jazz']
        one,two=[tid('dj-existing-target-list-local-'+str(i)) for i in range(2)]
        for item,t in zip([one,two],['Dạo đầu riêng','Điệp khúc riêng']):
            await item.wait_for()
            assert t in await item.inner_text()
        await two.scroll_into_view_if_needed()
        await snap('destinations')
        add=tid('dj-existing-apply')
        assert not await add.count()
        await two.click()
        await tid('dj-existing-expand').click()
        await tid('dj-existing-row-1').press('Space')
        assert await tid('dj-existing-row-1').get_attribute('aria-checked')=='false'
        await usable(add)
        await snap('select')
        assert data[LIB]==await storage(LIB)
        if mode=='names-stale':
            # A normal same-name replacement before Save. Hold the old view just
            # as an inactive tab may not yet have received a storage notice.
            expected=[data[LIB][0],dict(data[LIB][1],id='list-replacement',createdAt=500,updatedAt=500)]
            await p.evaluate('([k,rows])=>localStorage.setItem(k,JSON.stringify(rows))',[LIB,expected])
            await add.click()
            await tid('dj-existing-status').wait_for()
            assert expected==await storage(LIB) and not await tid('dj-existing-undo').count()
            assert not await tid('dj-action-receipt').count()
            await snap('changed')
        else:
            await add.click()
            revert=tid('dj-existing-undo')
            await revert.wait_for()
            rows=await storage(LIB)
            assert len(rows)==2 and rows[0]==data[LIB][0] and rows[1]['id']==data[LIB][1]['id']
            assert rows[1]['trackIds']==data[LIB][1]['trackIds']+['itunes-9301','itunes-9303']
            await confirmed('append',2,'applied')
            await snap('added')
            await revert.click()
            await revert.wait_for(state='detached')
            await confirmed('append',2,'undone')
            assert [r['tracks'] for r in await storage(LIB)]==[r['tracks'] for r in data[LIB]]
        await order(ORIGINAL)
        assert len(calls)==3 and queries==['night jazz']

    async def run():
        await ctx.route('**/*',route)
        await p.goto(HOST+'seed')
        await p.evaluate('rows=>{for(const [k,v] of Object.entries(rows))localStorage.setItem(k,JSON.stringify(v))}',data)
        if mode=='playing':await start_audio(p,data[QUEUE]['queue'][1])
        await p.goto(HOST)
        await p.get_by_text(locale('Bỏ qua','Skip'),exact=True).click()
        mini=tid('mini-player')
        await mini.get_by_text(BANNER,exact=True).wait_for()
        if mode=='playing':
            await mini.get_by_label('Phát',exact=True).click()
            await p.wait_for_function('window.currentAudio && !currentAudio.paused && currentAudio.currentTime>0.25')
            await p.evaluate('() => {window.atStart=currentAudio;window.atTime=atStart.currentTime}')
        await dj.click()
        if en:await p.set_viewport_size({'width':740,'height':320})
        await composer.fill(msg)
        assert not calls
        await label('Gửi','Send').click()
        if mode in ('stop','stale-live','revoked-live','close-live') and not before:
            await asyncio.wait_for(held.wait(),12)
            if mode=='stop':
                await usable(tid('dj-stop-run'))
                await snap('live')
                await tid('dj-stop-run').click()
            elif mode=='stale-live':await actual_player(ORIGINAL,remove=True)
            elif mode=='close-live':await tid('dj-header').get_by_label('Đóng',exact=True).click()
            else:await revoke()
            release.set()
            if mode=='close-live':
                await p.wait_for_function("""k=>JSON.parse(localStorage.getItem(k)||'[]')
                    .some(x=>x.turns.some(t=>t.role==='assistant'&&t.text.includes('thứ tự phát tiếp')))""",arg=KEY)
                await dj.click()
        for _ in range(100):
            if calls and not await tid('dj-stop-run').count():break
            await p.wait_for_timeout(100)
        assert calls and not await tid('dj-stop-run').count() and not errors,errors
        await p.wait_for_timeout(250)
        assert not errors,errors
        phase=await tid('dj-task-phase').all_text_contents()
        print(tag,'provider',len(calls),'activity',phase,flush=True)
        assert not await tid('dj-action-receipt').count()
        await order([j for j in ORIGINAL if j!=3] if mode=='stale-live' else ORIGINAL)
        if not before:
            assert 'Chưa tạo được danh sách bài' not in await p.locator('body').inner_text()
        if names_case:return await same_name_playlists()
        if en:
            assert not await tid('dj-mix-card').count()
            await usable(tid('dj-tool-receipt'))
            await tid('dj-tool-receipt').click()
            if before:
                await snap('detail-old')
                return
            detail=tid('dj-search-detail-1')
            await detail.wait_for()
            for t in TITLES:
                await detail.get_by_text(t,exact=True).wait_for()
            await p.wait_for_timeout(300)
            # No second tap or scrolling to the first result, even on a short landscape.
            first=await detail.get_by_text(TITLES[0],exact=True).bounding_box()
            bar=await tid('dj-header').bounding_box()
            box=await composer.bounding_box()
            assert first['y']>=bar['y']+bar['height']-1 and first['y']+first['height']<=box['y']+1,(first,bar,box)
            await snap('open-detail')
            await detail.get_by_text(TITLES[4],exact=True).scroll_into_view_if_needed()
            await snap('detail')
            await composer.fill('Sửa yêu cầu / nghe tiếp')
            await usable(label('Gửi','Send'))
            assert not errors and queries==['night jazz'] and len(calls)==2
            return
        if before:
            assert not await plan.count()
            await snap('before')
            await actual_player(ORIGINAL)
            await order(ORIGINAL)
            return
        if mode in ('off','shuffle','repeat','stop','truncated','duplicate','unseen','unread-find','stale-live','revoked-live','unchanged'):
            assert not await apply.count() and not await undo.count()
            assert len(calls)==1 if mode=='off' else 2<=len(calls)<=3
            if mode=='unchanged':
                assert len(calls)==2 and 'đã ở đúng thứ tự' in await p.locator('body').inner_text()
            assert not await tid('dj-mix-card').count()
            await snap('no-change')
            return
        expected_calls=3 if mode=='corrected' else 2
        assert len(calls)==expected_calls
        assert all('Có bước chưa xong' not in s and 'Không thực hiện được' not in s for s in phase),phase
        await plan.wait_for()
        plan_text=await plan.inner_text()
        assert DUP in plan_text and ('Live' in plan_text or mode=='skipped'),plan_text
        if not find:assert 'Studio' in plan_text,plan_text
        if mode=='skipped':assert 'Bến lặng' not in plan_text
        if mode=='rank' and resp:await resize_text(p)
        await usable(apply)
        await snap('plan')
        if mode=='other-tab':
            # A second app makes a real player edit while the first shows
            # a plan. Remove exactly one Live occurrence, not every copy.
            peer=await ctx.new_page()
            peer.set_default_timeout(10500)
            peer.on('pageerror', lambda e: errors.append(e.stack or str(e)))
            await peer.goto(HOST)
            skip=peer.get_by_text('Bỏ qua',exact=True)
            song=peer.get_by_test_id('mini-player').get_by_text(BANNER,exact=True)
            await skip.or_(song).first.wait_for()
            if await skip.is_visible():await skip.click()
            await song.click()
            await peer.get_by_label('Hàng chờ',exact=True).last.click()
            await peer.get_by_label(f'Xoá {DUP} khỏi hàng chờ, vị trí 5',exact=True).click()
            await order([0,1,2,3,5,6])
            await p.bring_to_front()
            await apply.wait_for(state='detached')
            await snap('expired')
            await order([0,1,2,3,5,6])
            assert not await tid('dj-action-receipt').count() and not await undo.count()
            assert len(calls)==2
            return
        if mode=='view':
            await actual_player(ORIGINAL,direct=True)
            await order(ORIGINAL)
            await plan.wait_for()
            assert not await tid('dj-action-receipt').count() and len(calls)==2
        if mode in ('revoked','stale','shuffle-back'):
            if mode=='revoked':
                await revoke()
            else:
                await actual_player(ORIGINAL,remove=mode=='stale',toggle=mode=='shuffle-back')
            await inert(apply)
            await order([j for j in ORIGINAL if j!=3] if mode=='stale' else ORIGINAL)
            assert not await tid('dj-action-receipt').count()
            assert not await undo.count() and len(calls)==2
            await snap('expired')
            return
        if mode in ('full-disk','reserve-denied','receipt-lost'):
            # Fail exactly one boundary: session reservation, playback-session
            # storage, or the committed receipt. Never replay an uncertain write.
            block=QUEUE if mode=='full-disk' else KEY
            phase=None if block==QUEUE else 'applied' if mode=='receipt-lost' else 'pending'
            expected=RANKED if mode=='receipt-lost' else ORIGINAL
            await p.evaluate("""([k,state])=>{
                const old=Storage.prototype.setItem;
                window.failedSaves=0;
                Storage.prototype.setItem=function(key,value){
                    if(key===k&&(!state||JSON.parse(value).some(s=>s.turns.some(t=>t.localAction?.state===state)))){
                      window.failedSaves++;
                      throw new DOMException('Test storage full','QuotaExceededError')}
                    return old.call(this,key,value);
                };
            }""",[block,phase])
            await apply.click()
            await p.wait_for_function('window.failedSaves>0')
            await p.wait_for_timeout(550)
            await snap('full')
            await order(expected)
            assert not await p.get_by_text('Đã xếp lại 2 bài trong hàng chờ.',exact=True).count()
            assert not await undo.count() and len(calls)==2
            await p.reload()
            await dj.click()
            await p.get_by_text(msg,exact=True).wait_for()
            await order(expected)
            if mode!='reserve-denied':
                await confirmed('order',2,'pending')
                await tid('dj-action-receipt').filter(has_text='Chưa xác nhận thay đổi. Kiểm tra hàng chờ.').wait_for()
            assert not await apply.count() and not await undo.count() and len(calls)==2
            assert not await p.get_by_text('Đã xếp lại 2 bài trong hàng chờ.',exact=True).count()
            await snap('reopened')
            return
        if mode=='corrected':
            await apply.evaluate('el=>{el.click();el.click()}')
        else:await apply.click()
        receipt=tid('dj-action-receipt')
        count=1 if find else 2
        await receipt.filter(has_text=f'Đã xếp lại {count} bài trong hàng chờ.').wait_for()
        await confirmed('order',count,'applied')
        await order(ranked)
        if mode=='rank' and resp:await resize_text(p)
        await usable(undo)
        await snap('applied')
        if mode=='stale-undo':
            await actual_player(ranked,remove=True)
            await inert(undo)
            await order([j for j in ranked if j!=3])
            assert 'Đã hoàn tác xếp lại hàng chờ.' not in await p.locator('body').inner_text()
            assert len(calls)==2 and not errors
            return
        if mode in ('undo','playing'):
            await undo.click()
            await p.get_by_text('Đã hoàn tác xếp lại hàng chờ.',exact=True).wait_for()
            await order(ORIGINAL)
            assert not await undo.count()
            await confirmed('order',count,'undone')
            await snap('undone')
            if mode=='playing':return
        expected=ORIGINAL if mode=='undo' else ranked
        await actual_player(expected)
        await p.reload()
        await dj.click()
        await p.get_by_text(msg,exact=True).wait_for()
        await order(expected)
        await confirmed('order',count,'undone' if mode=='undo' else 'applied')
        assert not await apply.count() and not await undo.count()
        assert len(calls)==expected_calls and not errors and not queries
        await snap('reopened')
    try:
        await run()
        assert not errors,errors
    except BaseException:
        print('FAIL',tag,errors,len(calls),str(traces[-1:])[-640:],(await p.locator('body').inner_text())[-500:],
              (await storage(QUEUE) or {}).get('positionSec'),flush=True)
        await snap('failed')
        raise
    finally:
        release.set()
        await ctx.close()


async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        count=0
        try:
            for mode in a.modes.split(','):
                for fmt in a.formats.split(','):
                    assert fmt in ('chat','responses'),fmt
                    await step(browser,a.root.resolve(),mode,fmt=='responses',a.out,a.before)
                    count+=1
            print('BASELINE' if a.before else 'PASS',count,'Chromium queue / landscape cases')
        finally:
            await browser.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path)
    ap.add_argument('--chromium')
    ap.add_argument('--out',type=Path)
    ap.add_argument('--before',action='store_true',help='R29 only; use --modes rank,playing,landscape')
    ap.add_argument('--modes',default=','.join(MODES))
    ap.add_argument('--formats',default='chat,responses')
    asyncio.run(main(ap.parse_args()))
