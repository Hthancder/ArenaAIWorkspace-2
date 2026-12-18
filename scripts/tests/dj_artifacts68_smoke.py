"""Real Chat, printed mix / order / cue reviews. All services are local fixtures.
python -B scripts/tests/dj_artifacts68_smoke.py WEB OUT --chromium BIN [--before]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

from playwright.async_api import async_playwright, expect

from ai_dj_collab_audition_smoke import media_bytes
from ai_dj_cross_tab_smoke import KEY, SETTINGS, seed
from ai_dj_search_evidence_ui import tool
from dj_agent30_audit import HEADERS, HOST, PREF, QUEUE, correlated, fixture, tool_frames
from library_download_continuity_smoke import SCALE

ALBUM = 'Bìa chỉ hiện tại máy'
TITLE = 'Bên kia hồ'
STUDIO = 'Bản phòng thu 2019'
LIVE = 'Live ở Đà Lạt'
TRACKS = [(TITLE, 'Hạ Lam', STUDIO, 222), (TITLE, 'Hạ Lam', LIVE, 257),
          ('Đom đóm sau ô cửa', 'Ban Công', 'Đêm yên', 180)]
ROWS = [dict(wrapperType='track', kind='song', trackId=93000+i, trackName=t, artistName=art,
             collectionName=album, trackTimeMillis=sec*1000, artistId=880 if i<2 else 881,
             collectionId=9900+i, trackExplicitness='notExplicit',
             artworkUrl100=f'https://covers.invalid/{i}.jpg',
             previewUrl=f'https://audio-ssl.itunes.apple.com/sample-{93000+i}.mp3')
        for i,(t,art,album,sec) in enumerate(TRACKS)]
READY = {'choices':[{'finish_reason':'stop','message':{'content':json.dumps(
    {'reply':'Hai bản cùng tên nhưng khác bản thu. Bản phòng thu đứng trước, bản Live nghe sau.',
     'searched':True,'toolCallCount':2},ensure_ascii=False)}}]}
PL = '@holysic/playlists_v1'
STATE = """()=>Object.fromEntries(Object.entries(localStorage).filter(([k])=>
    /playback_session|playlists_v1|ai_dj_schedule|liked_tracks|history_v1|ai.settings_v1/.test(k)))"""
HIT = """e=>{
    const b=e.getBoundingClientRect();
    return [b.x,b.y,b.width,b.height,e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))];
}"""

async def case(browser,a,kind,width,large,mp3):
    light=width==320
    ctx=await browser.new_context(viewport=dict(width=width,height=568 if large else 844 if width==390 else 760),
        service_workers='block',color_scheme='light' if light else 'dark',
        reduced_motion='reduce' if light or large else 'no-preference',has_touch=True)
    if kind=='mix':
        data=seed();data.pop(KEY);data[PL]=[]
        data[PREF]=dict(language='vi',allowPreviewFallback=True,minimalHintSeen=True,
            enabledModules=dict(itunes=True,monochrome=False,jiosaavn=False,innertube=False,zing=False))
        request='Soạn bản mix đúng 3 bài, có Bên kia hồ bản phòng thu và Live.'
    else:
        data=fixture('rank',False,False)
        current=data[QUEUE]['queue'][1]
        current.update(title='Gió trên đồi',album=ALBUM)
        if kind=='cue':
            data[SETTINGS]['remoteDataCategories'].append('playback_status')
            data[SETTINGS]['consents'][-1]['categories'].append('playback_status')
            request='Tua đến 30 giây cuối bài đang mở.'
        else:
            # Same title, artist and first Live vs later Live remain different occurrences.
            request='Xếp bài thứ 3 rồi bài thứ 1 lên phát tiếp.'
    data[PREF].update(themeMode='light' if light else 'dark',launchAnimation='off',
                      motionFx='off' if light or large else 'full')
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))"+
        "for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
    await ctx.add_init_script("""window.clips=[];const play=HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play=function(){
            if(this.src.includes('/sample-')&&!clips.includes(this))clips.push(this);
            return play.apply(this,arguments);
        };""")
    posts,queries,lookups,samples,covers,errors=[],[],[],[],[],[]
    async def route(route):
        u=urlsplit(route.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(a.web) and f.is_file():
                    return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await route.fulfill(status=404)
            if route.request.method=='OPTIONS':
                return await route.fulfill(status=204,headers=HEADERS)
            if u.hostname=='itunes.apple.com' and kind=='mix':
                query=parse_qs(u.query)
                if u.path=='/lookup':
                    wanted=int(query['id'][0]);lookups.append(wanted)
                    row=next(r for r in ROWS if r['trackId']==wanted)
                    exact=[ROWS[0],row] if row is not ROWS[0] else [row]
                    return await route.fulfill(headers=HEADERS,json=dict(results=exact,resultCount=len(exact)))
                found=ROWS if query.get('term')==['bên kia hồ'] else []
                if found:queries.append(query.get('term'))
                return await route.fulfill(headers=HEADERS,json=dict(results=found,resultCount=len(found)))
            if u.hostname=='audio-ssl.itunes.apple.com' and u.path.startswith('/sample-'):
                samples.append(u.path)
                return await route.fulfill(headers=HEADERS,content_type='audio/mpeg',body=mp3)
            if u.hostname=='covers.invalid':
                covers.append(u.path)
            if u.hostname!='dj.invalid':
                return await route.abort()
            body=route.request.post_data_json;posts.append(body);n=len(posts)
            assert ALBUM not in json.dumps(body,ensure_ascii=False),'A local cue label leaked to the provider'
            if kind=='mix':
                if n==1:payload=tool(n,'dj-search-catalogue',dict(queries=['bên kia hồ']))
                elif n==2:
                    result=json.loads(next(m['content'] for m in body['messages'] if m['role']=='tool'))['result']
                    ids={item['album']:item['id'] for item in result['tracks']}
                    payload=tool(n,'dj-propose-queue',dict(trackIds=[ids[album] for _,_,album,_ in TRACKS],note=''))
                else:
                    assert n==3
                    payload=READY
                return await route.fulfill(headers=HEADERS,json=payload)
            assert n<=2
            if kind=='order':
                if n==2:
                    observed=correlated(body,False)['read']['result']['tracks']
                    assert [t['id'] for t in observed[:3]]==['position-1','position-2','position-3'],observed
                    assert all('album' not in t for t in observed),observed
                name,params=('dj-read-queue',dict(view='tracks',query='')) if n==1 else ('dj-plan-next',dict(positions=[3,1],reply=None))
                first='read'
            else:
                if n==2:assert correlated(body,False)['now']['result']['durationSec']==120
                name,params=('dj-now-playing',{}) if n==1 else ('dj-plan-player',dict(action='from_end',amount=30,phrase=None,occurrence=None,reply=None))
                first='now'
            return await route.fulfill(headers=HEADERS,body=tool_frames([(first if n==1 else 'plan',name,params)],False),
                                       content_type='text/event-stream')
        except Exception as e:
            errors.append(repr(e))
            return await route.fulfill(status=502)
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(13000)
    tid=p.get_by_test_id
    suffix=f'{width}'+('-2x' if large else '')
    camera=lambda el:el.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
    async def shot(name,focus):
        await camera(focus)
        await p.wait_for_timeout(210)
        await p.screenshot(path=a.out/f'{name}-{suffix}.png',animations='disabled')
    async def hit(control,scale):
        if scale is not None and large:await scale.evaluate(SCALE)
        await camera(control)
        await p.wait_for_timeout(90)
        x,y,w,h,touched=await control.evaluate(HIT)
        print(kind,suffix,await control.get_attribute('data-testid'),[round(q,1) for q in (x,y,w,h)]+[touched],flush=True)
        if not a.before:
            assert min(w,h)>=43.9 and touched and x>=0 and x+w<=width+1 and y>=0 and y+h<=p.viewport_size['height']+1,(x,y,w,h,touched)
    try:
        await p.goto(HOST)
        skip=p.get_by_text('Bỏ qua',exact=True);home=p.get_by_label('Nói với AI DJ',exact=True)
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.tap()
        initial=await p.evaluate(STATE)
        field=p.get_by_label('Tin nhắn cho DJ',exact=True)
        await field.fill(request)
        await p.get_by_label('Gửi',exact=True).tap()
        if kind=='mix':
            card=tid('dj-mix-card');await card.wait_for()
            tracklist=tid('dj-mix-tracklist');await tracklist.press('Enter')
            await expect(card.get_by_text(STUDIO,exact=False)).to_be_visible()
            await expect(card.get_by_text(LIVE,exact=False)).to_be_visible()
            if large:await card.evaluate(SCALE)
            queue,edit,options=(tid(t) for t in ('dj-mix-queue','dj-draft-edit','dj-mix-options'))
            await hit(queue,card);await hit(options,card);await hit(edit,card)
            assert await card.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), 'Mix exceeds its own column'
            await shot('mix',card if not large else queue)
            await edit.press('Enter')
            board=tid('dj-collab-board');await board.wait_for()
            if not a.before:
                # Escape works on the editor's entry focus too, not only in a row.
                await expect(board.locator('..')).to_be_focused()
                await p.keyboard.press('Escape')
                await expect(board).to_have_count(0)
                await expect(edit).to_be_focused()
                await edit.press('Enter');await board.wait_for()
            pick=tid('dj-pick-1')
            await hit(pick,board);await pick.press('Space')
            await expect(pick).to_have_attribute('aria-checked','true')
            assert LIVE in await pick.get_attribute('aria-label')
            assert not samples and not lookups and not covers and initial==await p.evaluate(STATE)
            if not large:await shot('editor',board)
            sample=tid('dj-draft-sample-1')
            await hit(sample,board)
            await sample.press('Enter')
            await p.wait_for_function("clips.length===1&&clips[0].currentTime>.12&&!clips[0].paused")
            assert lookups==[93001] and set(samples)=={'/sample-93001.mp3'} and not covers
            if not a.before:
                await p.keyboard.press('Escape')
            else:await tid('dj-draft-close').tap()
            await expect(board).to_have_count(0);await expect(edit).to_be_focused()
            await p.wait_for_function('clips.every(c=>c.paused)')
            await options.press('Enter')
            await p.keyboard.press('Tab')
            await expect(tid('dj-mix-play')).to_be_focused()
            later=tid('dj-mix-later');await later.press('Enter')
            row=tid('dj-mix-later-1')
            await hit(row,card);await expect(row).to_contain_text(LIVE)
            if not large:await shot('schedule-rows',row)
            await row.focus();await p.keyboard.press('Escape')
            await expect(row).to_have_count(0)
            await expect(later).to_be_focused()
            await p.keyboard.press('Escape')
            await expect(options).to_be_focused()
            await expect(options).to_have_attribute('aria-expanded','false')
            assert await field.is_visible() and initial==await p.evaluate(STATE)
            assert len(posts)==3 and len(queries)==1 and lookups==[93001] and not covers
        elif kind=='cue':
            card=tid('dj-cue');await card.wait_for()
            seek=tid('dj-cue-apply');await hit(seek,card)
            if not a.before:
                await expect(card.get_by_text(ALBUM,exact=False)).to_be_visible()
                ruler=tid('dj-cue-ruler');await expect(ruler).to_be_visible()
                await expect(ruler.get_by_text('2:00',exact=True)).to_be_visible()
                assert await ruler.get_attribute('aria-hidden')=='true'
                assert await ruler.locator('div[style*="left: 75%"]').count()==1
            await shot('cue',card if not large else seek)
            assert await p.evaluate(STATE)==initial
            await seek.press('Enter')
            await expect(card.get_by_text('Đã gửi tới trình phát',exact=False)).to_be_visible()
            changed=await p.evaluate(STATE);same=dict(initial)
            old=json.loads(same.pop(QUEUE));new=json.loads(changed.pop(QUEUE))
            assert new['positionSec']==90 and new['index']==old['index']
            assert [t['id'] for t in new['queue']]==[t['id'] for t in old['queue']]
            assert new['queue'][new['index']]['album']==ALBUM
            assert same==changed and len(posts)==2
            log=await p.evaluate("k=>localStorage.getItem(k)",KEY)
            assert ALBUM not in log and 'playerPlan' not in log
        else:
            card=tid('dj-next-plan');await card.wait_for()
            apply=tid('dj-next-apply');await hit(apply,card)
            if not a.before:
                await expect(tid('dj-next-anchor')).to_contain_text('Gió trên đồi')
                await expect(tid('dj-next-slot-0')).to_contain_text('Live')
                await expect(tid('dj-next-slot-1')).to_contain_text('Studio')
            await shot('order',card if not large else apply)
            assert await p.evaluate(STATE)==initial
            await apply.press('Enter')
            undo=tid('dj-next-undo');await expect(undo).to_be_visible()
            changed=await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",QUEUE)
            assert changed['positionSec']==12 and changed['index']==1
            assert [x['_playerRow']['key'] for x in changed['queue']]==['slot-'+str(i) for i in (0,1,4,2,3,5,6)]
            await undo.press('Enter');await expect(undo).to_have_count(0)
            restored=await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",QUEUE)
            original=json.loads(initial[QUEUE])
            identity=lambda window:[(t['id'],t.get('album',''),t['_playerRow']['key']) for t in window['queue']]
            assert identity(restored)==identity(original) and len(posts)==2
            assert restored['positionSec']==original['positionSec'] and restored['index']==original['index']
        assert not errors,errors
        print('PASS',kind,suffix, 'R67 reference' if a.before else 'R68',flush=True)
    except Exception:
        print('FAIL',kind,suffix,errors, len(posts), queries,lookups,samples,covers,flush=True)
        await p.screenshot(path=a.out/f'FAIL-{kind}-{suffix}.png',animations='disabled')
        raise
    finally:await ctx.close()

async def main(a):
    a.web=a.web.resolve();a.out.mkdir(parents=True,exist_ok=True)
    mp3=media_bytes() if 'mix' in a.cases else b''
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for kind in a.cases:
                for width,large in ((390,False),(320,False),(320,True)):
                    await case(browser,a,kind,width,large,mp3)
        finally:await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true')
    ap.add_argument('--cases',nargs='+',choices=['mix','order','cue'],default=['mix','order','cue'])
    asyncio.run(main(ap.parse_args()))
