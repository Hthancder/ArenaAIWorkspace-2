"""Actual Chat + decoded synthetic MP3. No app data or network services are used.
Run: python scripts/tests/ai_dj_collab_audition_smoke.py <web export> --chromium /path/to/chromium
"""
import argparse,asyncio,base64,json,mimetypes,re,subprocess
from pathlib import Path
from urllib.parse import parse_qs,unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_search_evidence_ui import tool

PREFS='@holysic/preferences_v1'
PL='@holysic/playlists_v1'
IDS=[76601,76602,76603,76604,76605]
NAMES=['Bên thềm','Đi qua rừng','Trời tháng ba','Một đêm dài','Đom đóm']
def make_rows():
    return [dict(wrapperType='track',kind='song',trackId=id,trackName=name,artistName='Nhóm '+str(i+1),
        collectionName='Live ở Huế' if i==0 else 'Tập '+str(i),trackTimeMillis=175000,artistId=990+i,
        collectionId=880+i,trackExplicitness='notExplicit',previewUrl=f'https://audio-ssl.itunes.apple.com/sample-{id}.mp3')
        for i,(id,name) in enumerate(zip(IDS,NAMES))]
def media_bytes():
    return subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=18','-ac','1','-ar','22050','-b:a','32k','-f','mp3','pipe:1'])
async def case(browser,root,mp3,width,primary,button,revision=False):
    ctx=await browser.new_context(viewport={'width':width,'height':680},service_workers='block')
    data=seed();data.pop(KEY,None);data[PL]=[]
    data.setdefault(PREFS,{}).update(allowPreviewFallback=True,enabledModules=dict(itunes=True,monochrome=False,jiosaavn=False,innertube=False,zing=False))
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+")) for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
    await ctx.add_init_script("""window.clips=[];window.remote={};const real=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){ if(this.src.startsWith('blob:'))window.main=this;
        if(this.src.includes('itunes.apple.com/sample-')&&!window.clips.includes(this))window.clips.push(this);
        return real.apply(this,arguments);};
      const mediaSet=MediaSession.prototype.setActionHandler;MediaSession.prototype.setActionHandler=function(k,h){window.remote[k]=h;return mediaSet.apply(this,arguments)};""")
    posts=[];lookups=[];hits=[];errors=[];rows=make_rows()
    alts=[dict(row,trackId=row['trackId']+200,trackName='Biển nhẹ '+str(j+1),artistName='Thử '+str(j+1),
        collectionName='Phòng thu A',previewUrl=f"https://audio-ssl.itunes.apple.com/sample-{row['trackId']+200}.mp3") for j,row in enumerate(rows[:2])]
    byid={row['trackId']:row for row in rows+alts}
    wrong=dict(rows[0],trackId=88800,collectionName='Studio',trackTimeMillis=183000,previewUrl='https://audio-ssl.itunes.apple.com/sample-WRONG.mp3')
    miss=set();late=asyncio.Event();release=asyncio.Event();held=[]
    async def route(r):
        u=urlsplit(r.request.url);h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query)
                if u.path=='/lookup' and 'id' in q:
                    rid=int(q['id'][0]);lookups.append(rid);row=byid[rid]
                    if rid in held:late.set();await release.wait()
                    other=dict(wrong,trackName=row['trackName'],artistName=row['artistName'])
                    found=[other,dict(row,previewUrl='')] if rid in miss else [other,row]
                    return await r.fulfill(headers=h,json=dict(resultCount=2,results=found))
                found=rows if q.get('term')==['lullaby'] else (alts if q.get('term')==['soft acoustic'] else [])
                return await r.fulfill(headers=h,json=dict(resultCount=len(found),results=found))
            if u.hostname=='audio-ssl.itunes.apple.com':
                hits.append(u.path);h.update({'Accept-Ranges':'bytes','Cache-Control':'no-store'})
                m=re.fullmatch(r'bytes=(\d+)-(\d*)',r.request.headers.get('range',''))
                if not m:return await r.fulfill(headers=h,content_type='audio/mpeg',body=mp3)
                lo=int(m[1]);hi=min(int(m[2]) if m[2] else len(mp3)-1,len(mp3)-1)
                h['Content-Range']=f'bytes {lo}-{hi}/{len(mp3)}'
                return await r.fulfill(status=206,headers=h,content_type='audio/mpeg',body=mp3[lo:hi+1])
            if u.hostname=='dj.invalid' and u.path.endswith('/chat/completions'):
                request=r.request.post_data_json;posts.append(request);n=len(posts)
                if n==1 or (revision and n==4):answer=tool(n,'dj-search-catalogue',dict(queries=['lullaby' if n==1 else 'soft acoustic']))
                elif n==2 or (revision and n==5):
                    items=json.loads([m for m in request['messages'] if m['role']=='tool'][-1]['content'])['result']['tracks']
                    answer=tool(n,'dj-propose-queue',dict(trackIds=[x['id'] for x in items],note='Một bản mix để thử.'))
                elif n==3 or (revision and n==6):answer={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Đây là năm bài.','searched':True,'toolCallCount':2})}}]}
                else:raise AssertionError('Extra model POST')
                return await r.fulfill(headers=h,json=answer)
            return await r.abort()
        except Exception as e:errors.append(repr(e));return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(10000);tid=p.get_by_test_id
    try:
        await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click()
        if primary:
            await p.evaluate("""async raw=>{const t={id:'itunes-manual-981',title:'Fixture main',artist:'Fixture main artist',source:'itunes',durationSec:18,artworkUrl:''};
              localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue:[t],index:0,positionSec:0,shuffle:false,repeat:'OFF'}));
              const bytes=Uint8Array.from(atob(raw),c=>c.charCodeAt(0)),cache=await caches.open('holysic-offline-audio-v1');
              await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/mpeg'}}));
              localStorage.setItem('@holysic/downloads_v1',JSON.stringify({[t.id]:{track:t,localUri:'blob:old',sizeBytes:bytes.length,downloadedAt:Date.now()}}));}""",base64.b64encode(mp3).decode())
            await p.reload();await p.get_by_label('Phát',exact=True).last.click();await p.wait_for_function('window.main?.currentTime>0.1')
        await p.get_by_label('Nói với AI DJ',exact=True).click();await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Soạn cho mình 5 bài nhé.')
        await p.get_by_label('Gửi',exact=True).click();await tid('dj-mix-card').wait_for()
        if not await tid(button).is_visible():await tid('dj-mix-options').click()
        await tid(button).click()
        if revision:
            for i in [0,2,4]:await tid('dj-pick-'+str(i)).click()
            await tid('dj-revise-open').click();await tid('dj-revision-text').fill('Đổi những bài còn lại cho thật nhẹ nhàng.')
            await tid('dj-request-revision').click()
            diff=tid('dj-revision-diff');await diff.wait_for()
            assert len(posts)==6 and not lookups and not hits and not errors,(len(posts),lookups,hits,errors)
            assert '2/2' in await diff.inner_text()
            before=[await tid('dj-pick-'+str(i)).get_attribute('aria-label') for i in range(5)]
            music="() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists_v1|playback_queue|liked_tracks|history_v1/.test(k)))"
            original=await p.evaluate(music)
            assert not await diff.get_by_test_id('dj-draft-plan-sample-0').count()
            a=diff.get_by_test_id('dj-draft-plan-sample-1').get_by_role('button')
            await a.wait_for(timeout=2500)
            assert 'Biển nhẹ 1' in await a.get_attribute('aria-label') and 'Phòng thu A' in await a.get_attribute('aria-label')
            await a.focus();await p.keyboard.press('Enter')
            await p.wait_for_function('window.clips.length===1 && window.clips[0].currentTime>.1')
            assert lookups==[76801] and set(hits)=={'/sample-76801.mp3'} and await p.evaluate(music)==original
            # A second exact replacement lookup is held while the listener discards the unapplied proposal.
            held.append(76802)
            b=diff.get_by_test_id('dj-draft-plan-sample-3').get_by_role('button');await b.click()
            await asyncio.wait_for(late.wait(),5);await p.wait_for_function('window.clips.every(c=>c.paused)')
            await tid('dj-discard-revision').click();await diff.wait_for(state='detached');release.set()
            await p.wait_for_timeout(240)
            assert [await tid('dj-pick-'+str(i)).get_attribute('aria-label') for i in range(5)]==before
            assert await p.evaluate(music)==original and lookups==[76801,76802] and set(hits)=={'/sample-76801.mp3'} and len(posts)==6 and not errors
            print('PASS review-before-Apply 320px: decoded exact proposed edition, 3 kept rows untouched, no autoplay/queue/write, discarded pending second sample cannot play',flush=True)
            return
        a,b=tid('dj-draft-sample-0'),tid('dj-draft-sample-1')
        await a.wait_for();assert len(posts)==3 and lookups==[] and hits==[] and not errors
        assert 'Live ở Huế' in await a.get_attribute('aria-label')
        bounds=await a.bounding_box();assert bounds['width']>=44 and bounds['height']>=44,bounds
        if primary:
            assert not await a.is_enabled();await p.get_by_text('Nhạc chính vẫn đang phát.',exact=False).wait_for()
            await p.evaluate('window.remote.pause()');await p.wait_for_function('window.main.paused')
            pos=await p.evaluate('window.main.currentTime')
        await a.focus();await p.keyboard.press('Enter');await p.wait_for_function('window.clips.length===1 && window.clips[0].currentTime>.1')
        assert lookups==[IDS[0]] and set(hits)=={'/sample-76601.mp3'}
        assert (await tid('dj-draft-sample-status').inner_text()).startswith('Đang nghe thử')
        if primary:
            assert await p.evaluate('window.main.paused && window.main.currentTime')==pos
            await p.evaluate('window.remote.play()');await p.wait_for_function('window.clips[0].paused && !window.main.paused')
            await p.wait_for_function('p=>window.main.currentTime>p+.1',arg=pos)
            assert await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').every(row=>!row.track.id.startsWith('itunes-766'))")
        else:
            await b.click();await p.wait_for_function('window.clips.length===2 && window.clips[1].currentTime>.12 && window.clips[0].paused')
            assert lookups==IDS[:2] and set(hits)=={'/sample-76601.mp3','/sample-76602.mp3'}
            await b.click();await p.wait_for_function('window.clips.every(el=>el.paused)')
            miss.add(IDS[1]);await b.click();await tid('dj-draft-sample-status').get_by_text('Không có đoạn nghe thử cho đúng bản thu này.',exact=True).wait_for()
            assert await p.evaluate('window.clips.length')==2
            held.append(IDS[0]);await a.click();await asyncio.wait_for(late.wait(),5)
            # Intentionally do not dispatch a storage event. The pre-media canonical fence still wins.
            await p.evaluate("""k=>{const prefs=JSON.parse(localStorage.getItem(k));prefs.allowPreviewFallback=false;localStorage.setItem(k,JSON.stringify(prefs))}""",PREFS)
            release.set();await p.wait_for_timeout(430);assert await p.evaluate('window.clips.length')==2
            assert lookups==[IDS[0],IDS[1],IDS[1],IDS[0]] and '/sample-WRONG.mp3' not in hits
        assert len(posts)==3 and await p.evaluate('k=>localStorage.getItem(k)',PL)=='[]' and not errors,errors
        print(f'PASS actual draft audition {width}px: no passive source/media access; exact edition even with wrong same-title first; '+('main audio remains at position; main resume preempts sample' if primary else 'keyboard, switch/stop, missing sample and revoke during lookup prevent playback'),flush=True)
    except Exception:
        print('fixture state',len(posts),lookups,hits,errors,flush=True);raise
    finally:release.set();await ctx.close()
async def run(root,binary,button,only_revision):
    mp3=media_bytes()
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=binary,args=['--disable-dev-shm-usage']);root=root.resolve()
        try:
            if not only_revision:
                await case(b,root,mp3,390,False,button);await case(b,root,mp3,320,True,button)
            await case(b,root,mp3,320,False,button,revision=True)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--button',default='dj-draft-edit');a.add_argument('--only-revision',action='store_true');k=a.parse_args()
    asyncio.run(run(k.export,k.chromium,k.button,k.only_revision))
