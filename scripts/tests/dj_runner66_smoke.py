"""Miu R66: verified catalogue preview, interrupted final prose, exact approval.
Run: python -B scripts/tests/dj_runner66_smoke.py WEB_EXPORT --chromium CHROMIUM
All pages, responses, catalogue data and player state are local fixtures.
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, expect
from dj_agent31_audit import (fixture, KEY, PREF, HOST, HEADERS, SEARCH, PROPOSE,
    NOW, QUEUE, LIBRARY, JOBS, correlated, tool_frames, PRIVATE)
from dj_agent29_smoke import MEM, PROVIDER
from dj_room32_smoke import hit

APPROVAL = ('approval', 'same-edition', 'stale-approval')
CASES = APPROVAL+('transport', 'stop', 'revoke', 'stop-read', 'revoke-read', 'backoff')
QUERY = 'night jazz'
QUESTION = 'Tìm night jazz, ghép những bản hợp nhau cho anh nghe thử.'

async def review_usability(p, card, before, out, tag):
    """Exercise the real draft disclosure at 320 and twice normal text size."""
    await p.set_viewport_size(dict(width=320,height=844))
    edit=p.get_by_test_id('dj-draft-edit')
    menu=p.get_by_test_id('dj-mix-options')
    await expect(menu).to_be_visible()
    visible_edit='Chọn bài' in await edit.inner_text() if await edit.count() else False
    if not before:assert visible_edit,'the compact card should name the existing track editor'
    if out:
        out.mkdir(exist_ok=True,parents=True)
        await card.scroll_into_view_if_needed()
        await p.screenshot(path=out/(tag+'-review-320.png'),animations='disabled')
    await card.evaluate("""root=>{
      const cells=[...root.querySelectorAll('*')].filter(e=>e.children.length===0&&e.textContent.trim()&&e.offsetWidth);
      for(const [e,s] of cells.map(e=>[e,parseFloat(getComputedStyle(e).fontSize)])){
        e.style.setProperty('font-size',s*2+'px','important');e.style.setProperty('line-height','1.24','important');
      }
    }""")
    await menu.focus();await menu.press('Enter')
    await expect(menu).to_have_attribute('aria-expanded','true')
    play=p.get_by_test_id('dj-mix-play');await expect(play).to_be_visible()
    await play.scroll_into_view_if_needed()
    rect=await menu.bounding_box()
    assert rect and rect['x']>=0 and rect['x']+rect['width']<=320.5 and rect['width']>=44 and rect['height']>=44,rect
    if out:await p.screenshot(path=out/(tag+'-review-2x.png'),animations='disabled')
    if not before:
        later=p.get_by_test_id('dj-mix-later')
        await later.focus();await later.press('Enter')
        await expect(later).to_have_attribute('aria-expanded','true')
        track=p.get_by_test_id('dj-mix-later-0')
        await expect(track).to_be_visible()
        await track.focus();await track.press('Escape')
        await expect(later).to_have_attribute('aria-expanded','false')
        await expect(menu).to_have_attribute('aria-expanded','true')
        assert await later.evaluate('e=>document.activeElement===e'), 'nested schedule disclosure focus returned'
    await play.focus();await play.press('Escape')
    closed=await menu.count() and await menu.get_attribute('aria-expanded')=='false'
    if before:
        print('R66 review:',{'visible_label':visible_edit,'esc_stays_and_collapses':bool(closed)},flush=True)
        # The old modal consumes Escape. Comparison ends before any action.
        return False
    assert closed and await menu.evaluate('e=>document.activeElement===e'), 'Escape collapsed this menu, not Chat'
    await expect(p.get_by_label('Tin nhắn cho DJ',exact=True)).to_be_visible()
    print('R67 review: visible Chọn bài; 2× keyboard options, 44px target, submenu and Escape restore focus in Chat',flush=True)
    return True

async def case(browser, root, mode, responses, out=None, before=False, review=False, review_before=False):
    tag = mode + ('-responses' if responses else '-chat')
    seed = fixture('read-search', responses)
    song = hit(2)
    studio = dict(id='itunes-9310', source='itunes', title=song['trackName'], artist=song['artistName'],
        album='Studio', artistId='4303', durationSec=20, artworkUrl='', _playerRow=dict(key='studio-slot'))
    seed[QUEUE]['queue'].append(studio)
    if mode=='same-edition':
        seed[QUEUE]['queue'].append(dict(studio,id='itunes-9303',album='Live',_playerRow=dict(key='live-slot')))
    ctx = await browser.new_context(viewport=dict(width=320 if responses else 390,height=844),
        timezone_id='Asia/Ho_Chi_Minh', service_workers='block', reduced_motion='reduce')
    await ctx.add_init_script("""if(!localStorage.getItem('ready66')){
      localStorage.setItem('ready66','1');
      for(const [k,v] of Object.entries(""" + json.dumps(seed) + """))localStorage.setItem(k,JSON.stringify(v));}
      window.plays=0
      const play66=HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play=function(){++window.plays;return play66.apply(this,arguments)}
    """)
    p = await ctx.new_page()
    p.set_default_timeout(9000)
    await p.clock.install(time=NOW)
    tid = p.get_by_test_id
    label = lambda s:p.get_by_label(s, exact=True)
    sent, queries, errors = [], [], []
    blocked = asyncio.Event()
    release = asyncio.Event()
    p.on('pageerror', lambda e:errors.append(e.stack or str(e)))
    async def action(route, call, tool, args):
        return await route.fulfill(headers=HEADERS, content_type='text/event-stream',
            body=tool_frames([(call,tool,args)], responses, True))
    async def route(r):
        try:
            req = r.request
            uri = urlsplit(req.url)
            if uri.hostname == 'holysic.test':
                path = (root/(unquote(uri.path).lstrip('/') or 'index.html')).resolve()
                if path.is_relative_to(root) and path.is_file():
                    return await r.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if req.method == 'OPTIONS':
                return await r.fulfill(status=204, headers=HEADERS)
            if uri.hostname == 'itunes.apple.com':
                if parse_qs(uri.query).get('term',[''])[0].lower() != QUERY: return await r.abort()
                queries.append(req.url)
                assert req.method == 'GET'
                if mode in ('stop-read','revoke-read','backoff') and len(queries) == 1:
                    headers = dict(HEADERS)
                    if mode=='backoff':
                        headers.update({'Retry-After':'120','Access-Control-Expose-Headers':'Retry-After'})
                    await r.fulfill(headers=headers,status=503,json={})
                    blocked.set()
                    return
                return await r.fulfill(headers=HEADERS, json={'results':[hit(i) for i in range(5)]})
            if uri.hostname != 'dj.invalid':
                assert req.method != 'POST', uri.hostname
                return await r.abort()
            body = req.post_data_json
            sent.append(body)
            assert len(sent)<=3 and all(x not in json.dumps(body, ensure_ascii=False)
                for x in [PRIVATE, 'itunes-9303', 'itunes-9310', 'sourceRetry', 'localActivity', 'studio-slot'])
            calls = correlated(body,responses)
            if not calls:
                return await action(r,'find',SEARCH,dict(queries=[QUERY]))
            if mode in ('backoff','revoke-read'):
                assert calls['find']['result']['status']=='unavailable'
                return await r.fulfill(headers=HEADERS,status=502,json={})
            rows = calls['find']['result']['tracks']
            assert len(rows)==5, rows
            if 'draft' not in calls:
                return await action(r,'draft',PROPOSE,dict(trackIds=[rows[2]['id'],rows[0]['id']],note=''))
            assert calls['draft']['result']['accepted'] and calls['draft']['result']['trackCount']==2
            if mode in ('stop','revoke'):
                blocked.set()
                await release.wait()
            if mode in APPROVAL:return await r.fulfill(headers=HEADERS,status=502,json={})
            return await r.abort('connectionreset')
        except Exception:
            import traceback
            errors.append(traceback.format_exc())
            await r.abort()

    async def stored(key):
        return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
    async def nonqueue():
        return [await stored(k) for k in (LIBRARY,JOBS,MEM)]
    async def row_ids():
        return [t['id'] for t in (await stored(QUEUE))['queue']]
    async def shot(suffix):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=out/(tag+'-'+suffix+'.png'))
    try:
        await ctx.route('**/*',route)
        await p.goto(HOST)
        await p.get_by_text('Bỏ qua',exact=True).click()
        await label('Nói với AI DJ').click()
        await label('Tin nhắn cho DJ').fill(QUESTION)
        await p.wait_for_timeout(180)
        initial, side = await row_ids(), await nonqueue()
        assert 'itunes-9310' in initial
        await label('Gửi').click()
        if mode in ('stop','stop-read','revoke','revoke-read'):
            await asyncio.wait_for(blocked.wait(),timeout=10)
            if mode.startswith('stop'):
                await tid('dj-stop-run').click()
            else:
                which = PREF if mode.endswith('-read') else PROVIDER
                await p.evaluate("""([k,source])=>{const v=JSON.parse(localStorage[k]);
                  if(source)v.enabledModules.itunes=false;else v.modelId='other-model';
                  localStorage.setItem(k,JSON.stringify(v))}""",[which,which==PREF])
            release.set()
        await expect(tid('dj-stop-run')).to_have_count(0)
        await p.wait_for_timeout(800)
        assert not errors and len(queries)==1 and initial==await row_ids() and side==await nonqueue(),(queries,errors)
        await shot('preview')
        card = tid('dj-mix-card')
        if mode not in APPROVAL+('transport',):
            assert not await card.count()
            assert len(sent)==({'stop-read':1,'backoff':2,'revoke-read':2}.get(mode,3)),len(sent)
            return
        assert len(sent)==3
        if before and not await card.count():
            print('BEFORE',tag,'accepted=2, visible preview=0')
            return
        await expect(card).to_contain_text('Live')
        assert 'Quế · Studio' not in await card.inner_text()
        before_reload = json.dumps(await stored(KEY), ensure_ascii=False)
        assert all(s not in before_reload for s in ['itunes-9303','Góc trời','proposalId','studio-slot'])
        if not before:
            proof=(await stored(KEY))[0]['turns'][-1]['localActivity']
            assert proof==dict(total=2, steps=[dict(tool=SEARCH,phase='done',ordinal=1,count=5),
                                               dict(tool=PROPOSE,phase='done',ordinal=2,count=2)]),proof
        if review:
            proceed=await review_usability(p,card,review_before,out,tag)
            assert initial==await row_ids() and side==await nonqueue() and len(sent)==3
            if not proceed:return
        if mode in APPROVAL:
            if mode=='stale-approval':
                # Same-tab simulation: revoke the source between the Chat claim
                # and the Player seeing that claim; no storage event is emitted.
                await p.evaluate("""([chat,pref])=>{
                  const save=Storage.prototype.setItem;
                  Storage.prototype.setItem=function(k,v){
                    save.call(this,k,v);
                    if(k===chat && JSON.parse(v)[0]?.turns.at(-1)?.queueReceipt?.status==='unknown'){
                      const data=JSON.parse(this.getItem(pref));
                      data.enabledModules.itunes=false;
                      save.call(this,pref,JSON.stringify(data));
                    }
                  };
                }""",[KEY,PREF])
            await tid('dj-mix-queue').click()
            await tid('dj-queue-receipt').wait_for()
            await p.wait_for_timeout(650)
            if before:
                print('BEFORE',tag,'approved two, appended', (await row_ids())[len(initial):])
                return
            if mode=='stale-approval':
                await expect(tid('dj-queue-receipt')).to_contain_text('Chưa thêm bài')
                assert await row_ids()==initial
                assert (await stored(PREF))['enabledModules']['itunes']==False
                assert len(sent)==3 and len(queries)==1 and side==await nonqueue()
                return
            extra=['itunes-9301'] if mode=='same-edition' else ['itunes-9303','itunes-9301']
            proof_text='Đã thêm '+str(len(extra))+' bài'
            await expect(tid('dj-queue-receipt')).to_contain_text(proof_text)
            assert await row_ids()==initial+extra,await row_ids()
            assert (await stored(QUEUE))['index']==seed[QUEUE]['index']
            assert await tid('dj-mix-queue').is_disabled()
            await shot('applied')
        expected=await row_ids()
        await p.reload()
        await label('Nói với AI DJ').click()
        await label('Tin nhắn cho DJ').wait_for()
        await p.wait_for_timeout(480)
        assert len(sent)==3 and len(queries)==1 and expected==await row_ids()
        assert side==await nonqueue() and not await p.evaluate('window.plays')
        assert not await card.count() and not await tid('dj-finish-search').count()
        if mode in APPROVAL:
            await expect(tid('dj-queue-receipt')).to_contain_text(proof_text)
        else:
            await expect(p.get_by_text('Đã chuẩn bị 2 bài',exact=False).first).to_be_visible()
        await shot('reopened')
    except Exception:
        await shot('failure')
        print('FAIL',tag,'POST',len(sent),'GET',len(queries),errors,(await p.locator('body').inner_text())[-770:])
        raise
    finally:
        release.set()
        await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in a.modes.split(','):
                for api in a.formats.split(','):
                    await case(b,a.root.resolve(),mode,api=='responses',a.out,a.before,a.review,a.review_baseline)
                    print('BASE' if a.before else 'PASS',mode,api,flush=True)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    ap.add_argument('--before',action='store_true');ap.add_argument('--formats',default='chat,responses')
    ap.add_argument('--modes',default=','.join(CASES))
    ap.add_argument('--review',action='store_true');ap.add_argument('--review-baseline',action='store_true')
    asyncio.run(main(ap.parse_args()))
