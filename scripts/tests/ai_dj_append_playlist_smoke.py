"""Exported Expo app in Chromium, synthetic Chat/Responses. All network is intercepted.
python -B scripts/tests/ai_dj_append_playlist_smoke.py WEB --chromium CHROMIUM [--out DIR]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS
from dj_agent29_smoke import (HOST, PREF, PROVIDER, TITLES, ARTISTS, HEADERS, SEARCH, PROPOSE,
                              contract, correlated, song, tool_frames)
from playlist_editor_layout_smoke import LARGE_TEXT

LIB = '@holysic/playlists_v1'
TARGET = 'Bình minh'
MODES = ('partial', 'choose', 'undo', 'duplicate', 'quota', 'changed', 'removed',
         'revoked', 'stale-undo', 'no-hint', 'blocked', 'lost-ack', 'unknown', 'forged', 'private-search', 'closed', 'loose')
PLAYER = """() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>
            /queue|playback_session|listening_history|liked_tracks|ai_dj_memory/.test(k)).map(([k,v])=>{
            if(k!=='@holysic/playback_session_v1')return [k,v];
            const {queue,index,positionSec,shuffle,repeat}=JSON.parse(v);
            return [k,{queue,index,positionSec,shuffle,repeat}];}))"""


def fixture(mode, resp):
    data = seed()
    del data[KEY]
    data['@holysic/app_meta_v1'] = dict(schema=1, highestSchema=1, version='1.0.0-beta.1', build='dev+dev',
                                        launches=2, firstSeenAt=1, lastLaunchAt=2, log=[])
    tracks = [dict(id='itunes-810'+str(i), title='Bài riêng '+str(i), artist='Gió', source='itunes', artworkUrl='',
                   durationSec=160) for i in (1, 2, 1, 3)]
    data['@holysic/playback_session_v1'] = dict(queue=tracks, index=2, positionSec=17, shuffle=False, repeat='OFF')
    data[PREF] = dict(language='vi', launchAnimation='off', minimalHintSeen=True, onboarded=True, resumeQueue=True, themeMode='light' if resp else 'dark',
                      enabledModules={'itunes': True, 'jiosaavn': False, 'monochrome': False, 'innertube': False, 'zing': False})
    data[PROVIDER].update(apiFormat='responses' if resp else 'chat_completions', streamingEnabled=True)
    def old(i):
        return dict(id='itunes-'+str(9301+i), title=TITLES[i], artist=ARTISTS[i], durationSec=120+i*7, source='itunes')
    # A repeated existing recording and a different version of the same name.
    items = [old(0), old(0), dict(old(2), id='itunes-4201', album='Bản phòng thu')]
    if mode == 'duplicate':
        items.extend(old(i) for i in range(1, 4))
    pl = dict(name=TARGET, id='pick-private', creator='Nhi', description='Đã giữ', pinnedAt=32, coverTint='#664422',
              createdAt=101, updatedAt=210, tracks=items, trackIds=[t['id'] for t in items])
    data[LIB] = [dict(pl, id='other-private', createdAt=77, creator='Bạn', name=TARGET if mode=='choose' else 'Sóng kín'),
                 pl, dict(pl, id='readonly', name='Gợi ý', isSystem=True),
                 dict(pl, id='chart', name='Thịnh hành', chartSource=dict(cc='VN', genre=None, syncedAt=8))]
    if mode == 'partial':
        data[LIB][0].update(tracks=[], trackIds=[])
    if mode == 'loose':
        data[LIB][1]['name']='Binh minh'
    return data


async def scenario(browser, root, mode, out=None):
    resp = mode in ('choose', 'quota', 'removed', 'revoked', 'lost-ack')
    ctx = await browser.new_context(viewport={'width': 320 if resp else 390, 'height': 844},
                                    service_workers='block', has_touch=True, reduced_motion='reduce')
    data = fixture(mode, resp)
    await ctx.add_init_script("""if(!localStorage.getItem('fixture')){
      localStorage.setItem('fixture','1');
      for(const [k,v] of Object.entries(""" + json.dumps(data) + """))localStorage.setItem(k, JSON.stringify(v));
    }
    window.plays=0; window.writes=0;
    const play=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(){window.plays++;return play.apply(this,arguments)};
    const save=Storage.prototype.setItem, read=Storage.prototype.getItem;
    Storage.prototype.getItem=function(k) {
      if(k==='@holysic/playlists_v1' && window.writes && window.fail==='unknown')throw Error('no read-back');
      return read.call(this,k)
    };
    Storage.prototype.setItem=function(k,v){
      if (k==='@holysic/playlists_v1') {
        if(window.fail==='quota')throw new DOMException('disk full','QuotaExceededError');
        if(read.call(this,k)!==v)++window.writes;
        if(window.fail==='lost'||window.fail==='unknown'){save.call(this,k,v);throw Error('lost acknowledgment')}
      }
      return save.call(this,k,v)
    };""")
    calls, queries, errors, receipts = [], [], [], []
    async def route(r):
        u = urlsplit(r.request.url)
        try:
            if u.hostname == 'holysic.test':
                f = (root / (unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method == 'OPTIONS':
                return await r.fulfill(status=204, headers=HEADERS)
            if u.hostname == 'itunes.apple.com':
                q = parse_qs(u.query).get('term', [''])[0]
                # Unrelated Home recommendations and chart requests.
                if q in ('', 'tlinh Vũ HIEUTHUHAI Sơn Tùng Đen', 'The Weeknd Billie Eilish YOASOBI Kendrick Lamar',
                         'V-Pop', 'V-Pop Indie Chill R&B'):
                    return await r.fulfill(headers=HEADERS, json=dict(resultCount=0, results=[]))
                queries.append(q)
                assert q == 'night jazz', ('unexpected query', q)
                return await r.fulfill(headers=HEADERS, json=dict(resultCount=4, results=[song(i) for i in range(4)]))
            if u.hostname != 'dj.invalid':
                return await r.abort()
            payload = r.request.post_data_json
            calls.append(payload)
            names = contract(payload, resp, False)
            answers = correlated(payload, resp)
            receipts.append(answers)
            assert all(token not in json.dumps(payload, ensure_ascii=False) for token in
                       ('pick-private', 'other-private', 'Sóng kín', 'Đã giữ', 'Bản phòng thu', 'itunes-4201', 'Bài riêng', 'itunes-810'))
            turn = len(calls) - int(mode == 'private-search')
            if turn == 0:
                call = ('denied', SEARCH, {'queries':[TARGET]})
            elif turn == 1:
                if mode == 'private-search':
                    assert 'error' in answers['denied']
                assert SEARCH in names
                call = ('lookup', SEARCH, {'queries':['night jazz']})
            elif turn == 2:
                assert PROPOSE in names
                tracks = answers['lookup']['result']['tracks']
                ids = {t['title']:t['id'] for t in tracks}
                call = ('proposal', PROPOSE, dict(trackIds=[ids[t] for t in TITLES[:4]], note='',
                                                 playlistName=TARGET if mode!='no-hint' else ''))
            else:
                assert turn==3
                content = json.dumps(dict(reply='Mình chọn bốn bản nhạc này.', searched=True, toolCallCount=2))
                answer = (dict(status='completed', output=[dict(type='message', role='assistant',
                          content=[dict(type='output_text', text=content)])]) if resp else
                          dict(choices=[dict(finish_reason='stop', message=dict(role='assistant', content=content))]))
                return await r.fulfill(json=answer, headers=HEADERS)
            return await r.fulfill(headers=HEADERS, body=tool_frames([call], resp), content_type='text/event-stream')
        except Exception as e:
            errors.append(repr(e))
            return await r.fulfill(status=500, headers=HEADERS, body='fixture mismatch')

    await ctx.route('**/*', route)
    p = await ctx.new_page()
    p.set_default_timeout(12000)
    p.on('pageerror', lambda e: errors.append(str(e)))
    el = lambda name: p.get_by_test_id('dj-existing-' + name)
    dj = p.get_by_label('Nói với AI DJ', exact=True)
    primary = lambda: p.evaluate('k=>JSON.parse(localStorage.getItem(k))', LIB)
    receipt = p.get_by_test_id('dj-action-receipt')
    async def shot(name, anchor):
        if not out:
            return
        out.mkdir(exist_ok=True, parents=True)
        await anchor.evaluate("e=>e.scrollIntoView({block:'center'})")
        await p.wait_for_timeout(320)
        await p.screenshot(path=out/(mode + '-' + name + '.png'), animations='disabled')

    try:
        await p.goto(HOST)
        await dj.click()
        text = 'Tìm giúp mình vài bài night jazz'
        if mode not in ('no-hint','forged'):
            text += ' để thêm vào playlist ' + ('“Bình minh”' if resp else TARGET)
        await p.get_by_label('Tin nhắn cho DJ', exact=True).fill(text)
        before = await primary()
        player = await p.evaluate(PLAYER)
        await p.get_by_label('Gửi', exact=True).click()
        await p.get_by_test_id('dj-mix-card').wait_for()
        await p.get_by_test_id('dj-stop-run').wait_for(state='detached')
        if mode in ('no-hint','forged'):
            await expect(el('review')).to_have_count(0)
            await p.get_by_test_id('dj-mix-options').click()
            await el('open').click()
        await el('review').wait_for()
        if mode in ('choose', 'no-hint','forged','loose'):
            await expect(el('apply')).to_have_count(0)
            await expect(el('target-chart')).to_have_count(0)
            await expect(el('target-readonly')).to_have_count(0)
            if mode == 'choose':
                await el('search').fill('binh minh')
                await expect(el('target-other-private')).to_contain_text('Bạn')
                await expect(el('target-pick-private')).to_contain_text('Nhi')
                await shot('destinations', el('review'))
            await el('target-pick-private').tap()
        if mode=='partial':
            await shot('compact',el('review'))
        await el('expand').click()
        await expect(el('row-0')).to_be_disabled()
        await expect(el('row-0')).to_contain_text('Đã có')
        assert await primary() == before and await p.evaluate('window.plays===0 && window.writes===0')
        assert (len(calls)-int(mode=='private-search')) in (2,3) and queries==['night jazz'] and not errors, (len(calls),queries,errors,receipts)
        total = len(calls)
        if mode == 'duplicate':
            await expect(el('apply')).to_have_count(0)
            await el('close').click()
            assert not await receipt.count()
        else:
            apply = el('apply')
            if mode in ('partial','choose'):
                await el('all').click()
                await expect(apply).to_be_disabled()
                await el('all').click()
                await el('row-1').press('Space')
                await expect(el('row-1')).to_have_attribute('aria-checked','false')
                await expect(apply).to_have_accessible_name('Thêm 2 bài')
                if mode == 'partial':
                    await el('change').click()
                    await el('target-other-private').click()
                    await expect(el('row-0')).to_be_enabled()
                    await expect(el('row-0')).to_have_attribute('aria-checked','false')
                    await expect(apply).to_have_accessible_name('Thêm 2 bài')
                    await el('change').click()
                    await el('target-pick-private').click()
                    await expect(el('row-0')).to_be_disabled()
                    await expect(el('row-1')).to_have_attribute('aria-checked','false')
                    await expect(apply).to_have_accessible_name('Thêm 2 bài')
                await shot('review', el('review'))
                if mode == 'choose':
                    await p.evaluate(LARGE_TEXT)
                    await apply.scroll_into_view_if_needed()
                    box = await apply.bounding_box()
                    assert box['x']>=0 and box['x']+box['width']<=320 and box['height']>=44
                    await shot('large',apply)
            if mode in ('changed','removed','revoked','blocked','closed'):
                # Hold the same web lock as a second Library writer. Change a primary
                # without a storage notification after the review, before the write.
                await p.evaluate("""() => new Promise(ready => navigator.locks.request('holysic-playlists-owner-v1',
                    () => new Promise(done=>{window.unlock=done;ready()})))""")
                await apply.click()
                await expect(apply).to_be_disabled()
                await p.evaluate("""([mode,key,settings,pref])=>{
                    const read=k=>JSON.parse(localStorage.getItem(k)), put=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
                    const rows=read(key);
                    if(mode==='changed'){ rows[1].description='Chỉnh ở nơi khác';put(key,rows) }
                    if(mode==='removed'){rows.splice(1,1);put(key,rows)}
                    if(mode==='revoked'){const cfg=read(settings);cfg.masterEnabled=false;put(settings,cfg)}
                    if(mode==='blocked'){const cfg=read(pref);cfg.blacklist={artists:['Quế'],tracks:[]};put(pref,cfg)}
                }""",[mode,LIB,SETTINGS,PREF])
                if mode=='closed':
                    await p.wait_for_function("k=>localStorage.getItem(k)?.includes('pending')",arg=KEY)
                    await p.get_by_label('Đóng',exact=True).first.click()
                    await p.get_by_test_id('dj-mix-card').wait_for(state='hidden')
                untouched=await primary()
                await p.evaluate('window.unlock()')
                await p.wait_for_function("""()=>{const el=document.querySelector('[data-testid="dj-existing-apply"]');
                  return !el || !(el.disabled || el.getAttribute('aria-disabled')==='true');}""",timeout=15000)
                await p.wait_for_timeout(400)
                if mode=='closed':
                    await p.reload()
                    await dj.click()
                    await p.wait_for_timeout(400)
                assert await primary()==untouched and not await el('undo').count()
                assert 'Đã thêm' not in ' '.join(await receipt.all_text_contents())
            elif mode=='unknown':
                await p.evaluate("window.fail='unknown'")
                await apply.click()
                await expect(el('status')).to_contain_text('Chưa xác nhận',timeout=12000)
                await p.evaluate('window.fail=null')
                uncertain=await primary()
                assert len(uncertain[1]['tracks'])==len(before[1]['tracks'])+3
                await expect(el('undo')).to_have_count(0)
                await expect(el('apply')).to_have_count(0)
                await p.reload()
                await dj.click()
                await expect(receipt.last).to_contain_text('Chưa xác nhận')
                assert await primary()==uncertain and await p.evaluate('window.writes')==0
            else:
                if mode=='quota':
                    await p.evaluate("window.fail='quota'")
                    await apply.click()
                    await expect(el('status')).to_contain_text('Chưa lưu được',timeout=12000)
                    assert await primary()==before and not await el('undo').count()
                    await p.evaluate("window.fail=null")
                if mode=='lost-ack':
                    await p.evaluate("window.fail='lost'")
                await apply.evaluate('e=>{e.click();e.click()}')
                await el('undo').wait_for()
                await expect(receipt.last).to_contain_text('Đã thêm')
                updated=await primary()
                assert len(updated)==len(before) and updated[:1]+updated[2:]==before[:1]+before[2:]
                tail=['itunes-9303','itunes-9304'] if mode in ('partial','choose') else ['itunes-9302','itunes-9303','itunes-9304']
                assert updated[1]['trackIds']==before[1]['trackIds']+tail, updated[1]
                assert [t['id'] for t in updated[1]['tracks']]==updated[1]['trackIds']
                assert {**updated[1],**{k:before[1][k] for k in ('tracks','trackIds','updatedAt')}}==before[1]
                assert await p.evaluate('window.writes')==1
                if mode=='undo':
                    await p.get_by_test_id('dj-draft-edit').click()
                    await p.get_by_test_id('dj-draft-close').click()
                    await expect(el('undo')).to_be_visible()
                    await el('undo').evaluate('e=>{e.click();e.click()}')
                    await expect(el('undo')).to_have_count(0)
                    reverted=await primary()
                    assert {**reverted[1],'updatedAt':before[1]['updatedAt']}==before[1]
                    assert await p.evaluate('window.writes')==2
                    await expect(receipt.last).to_contain_text('Đã hoàn tác')
                elif mode=='stale-undo':
                    await p.evaluate("""k=>{const rows=JSON.parse(localStorage.getItem(k));rows[1].name='Ngọc';localStorage.setItem(k,JSON.stringify(rows))}""",LIB)
                    changed=await primary()
                    await el('undo').click()
                    await expect(el('undo')).to_have_count(0)
                    assert await primary()==changed
                elif mode in ('partial','lost-ack'):
                    await shot('saved',el('undo'))
                    await p.reload()
                    await dj.click()
                    await expect(receipt.last).to_contain_text('Đã thêm')
                    await expect(el('apply')).to_have_count(0)
                    assert await primary()==updated and await p.evaluate('window.writes')==0
        assert await p.evaluate(PLAYER)==player and not await p.evaluate('window.plays'), (player, await p.evaluate(PLAYER))
        assert not errors and len(calls)==total, (errors,len(calls),total)
        print('PASS',mode,'Responses' if resp else 'Chat',flush=True)
    except Exception:
        print('ERROR',mode,len(calls),queries,errors,receipts[-1:] if receipts else [],(await p.locator('body').inner_text())[-1200:])
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=out/(mode+'-failure.png'))
        raise
    finally:
        await ctx.close()


async def run(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in args.modes or MODES:
                await scenario(browser,args.export.resolve(),mode,args.out)
        finally:
            await browser.close()


if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('export',type=Path)
    cli.add_argument('--chromium')
    cli.add_argument('--out',type=Path)
    cli.add_argument('--modes',nargs='+',choices=MODES)
    asyncio.run(run(cli.parse_args()))
