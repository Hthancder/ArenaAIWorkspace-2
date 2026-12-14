"""Actual rendered Home→mix sheet at 320px; real Chromium decodes a local MP3.
The catalogue, provider and CDN are synthetic, never accessed live. Requires ffmpeg.
Usage: python scripts/tests/ai_dj_mix_sample_ui_smoke.py path/to/web-export --chromium /path/to/chromium
"""
import argparse, asyncio, json, re, subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.async_api import async_playwright
from ai_dj_recipes_recovery_smoke import Fixture,begin,waitstage,job,read,LIB,WS,open_bench,nojob

class Samples(Fixture):
    def __init__(self,root,ctx,mp3):
        super().__init__(root,ctx);self.mp3=mp3;self.media=[];self.cdn_failure=False
    async def route(self,r):
        u=urlsplit(r.request.url);q=parse_qs(u.query)
        if u.hostname=='itunes.apple.com' and u.path=='/search' and q.get('limit')==['24']:
            self.search.append(q['term'][0])
            rows=[]
            for i in range(1,9):
                id=910100+i
                row={'wrapperType':'track','kind':'song','trackId':id,'trackName':f'Public take {id}','artistName':f'Public artist {i}','trackTimeMillis':200000}
                if i!=2:row['previewUrl']=f'https://audio-ssl.itunes.apple.com/clip-{id}.mp3'
                rows.append(row);self.rows[id]=row
            return await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'resultCount':len(rows),'results':rows})
        if u.hostname=='audio-ssl.itunes.apple.com':
            self.media.append(u.path)
            if self.cdn_failure:return await r.abort()
            assert not u.query and not u.fragment and re.fullmatch(r'/clip-91010[13-8]\.mp3',u.path)
            hdr={'Access-Control-Allow-Origin':'*','Accept-Ranges':'bytes','Cache-Control':'no-store'}
            rng=r.request.headers.get('range','')
            if rng:
                m=re.fullmatch(r'bytes=(\d+)-(\d*)',rng);assert m,rng
                lo=int(m[1]);hi=min(int(m[2]) if m[2] else len(self.mp3)-1,len(self.mp3)-1)
                hdr['Content-Range']=f'bytes {lo}-{hi}/{len(self.mp3)}'
                return await r.fulfill(status=206,headers=hdr,content_type='audio/mpeg',body=self.mp3[lo:hi+1])
            return await r.fulfill(headers=hdr,content_type='audio/mpeg',body=self.mp3)
        return await super().route(r)

async def state(p):
    return await p.evaluate("""()=>Object.fromEntries(['@holysic/playback_session_v1','@holysic/playlists_v1','@holysic/ai/mix_workspace_v1','@holysic/history_v1','@holysic/liked_tracks_v1'].map(k=>[k,localStorage.getItem(k)]))""")
async def advance(p,n):
    await p.wait_for_function("""n=>window.sampleAudio.length>=n&&window.sampleAudio[n-1].currentTime>0.12&&!window.sampleAudio[n-1].paused""",arg=n)
async def silent(p):
    await p.wait_for_function("()=>window.sampleAudio.every(el=>el.paused||el.ended||!el.src)")
async def saves(browser,root,mp3):
    ctx=await browser.new_context(viewport={'width':320,'height':680},service_workers='block')
    f=Samples(root,ctx,mp3);await f.start();p=await f.opened();tid=p.get_by_test_id
    original=await read(p,LIB)
    await begin(p);await waitstage(p,'ready');initial=await job(p);ids=initial['chosenIds']
    missing=ids[-1]
    assert not await tid(f'mix-sample-{missing}').count()
    await tid('mix-save').click();await nojob(p)
    pl=await read(p,LIB);assert len(pl)==len(original)+1
    first=next(x for x in pl if x not in original)
    assert first['trackIds']==['itunes-'+str(i) for i in ids]
    assert not first['tracks'][-1].get('streamUrl') and f.lookup==[ids] and not f.media
    await begin(p);await waitstage(p,'ready');j=await job(p);bad=j['chosenIds'][0]
    # This time the song itself, not just its preview, has changed since the ranking.
    f.rows[bad]['trackName']='Unverified catalogue replacement'
    await tid('mix-save').click()
    warning=tid('mix-replace-unavailable');await warning.wait_for()
    assert f'Public take {bad}' in await warning.inner_text() and 'Sửa danh sách bài' in await warning.inner_text()
    assert 'Unverified catalogue replacement' not in await tid('mix-workbench').inner_text()
    assert f.calls()==(2,2,2) and (await job(p))['chosenIds']==j['chosenIds'] and await read(p,LIB)==pl
    await tid('mix-edit-selection').click();assert not await warning.count()
    replacement=j['candidates'][-1]['id'];await tid(f'mix-pick-{bad}').click();await tid(f'mix-pick-{replacement}').click()
    await tid('mix-apply-selection').click()
    expected=[x for x in j['chosenIds'] if x!=bad]+[replacement]
    await p.wait_for_function('([key,ids])=>JSON.stringify(JSON.parse(localStorage.getItem(key)).job.chosenIds)===JSON.stringify(ids)',arg=[WS,expected])
    assert f.calls()==(2,2,2) and await read(p,LIB)==pl
    await tid('mix-save').evaluate('b=>{b.click();b.click()}');await nojob(p)
    both=await read(p,LIB);assert len(both)==len(pl)+1 and next(x for x in both if x not in pl)['trackIds']==['itunes-'+str(i) for i in expected]
    assert f.calls()==(2,2,3) and f.lookup==[ids,j['chosenIds'],expected] and not f.media and not f.errors
    # A withdrawn row can never remain visible in an old warning after a block in another tab.
    await begin(p);await waitstage(p,'ready');third=await job(p);bad=third['chosenIds'][1];gone=f.rows.pop(bad)
    await tid('mix-save').click();await warning.wait_for()
    assert gone['trackName'] in await warning.inner_text() and await read(p,LIB)==both
    q=await ctx.new_page();await q.goto('https://holysic.test/')
    await q.evaluate("""row=>{const k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k)||'{}');v.blacklist={artists:[],tracks:[{id:'itunes-'+row.trackId,title:row.trackName,artist:row.artistName}]};localStorage.setItem(k,JSON.stringify(v));}""",gone)
    await tid('mix-withheld').wait_for()
    assert not await warning.count() and gone['trackName'] not in await tid('mix-workbench').inner_text()
    await ctx.close()
    print('PASS explicit Save retains a valid track without sample; changed/removed rows → no write + actionable edit, exact ordered Save once; withheld row disappears from notice.',flush=True)

async def run(root,exe):
    mp3=subprocess.check_output(['ffmpeg','-v','error','-f','lavfi','-i','sine=frequency=440:duration=12','-ac','1','-ar','22050','-b:a','32k','-f','mp3','pipe:1'])
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox','--disable-dev-shm-usage'])
        for lang in ('vi','en'):
            ctx=await browser.new_context(viewport={'width':320,'height':680},service_workers='block')
            f=Samples(root,ctx,mp3);await f.start()
            await ctx.add_init_script("""window.sampleAudio=[];const saved=HTMLMediaElement.prototype.play;
              HTMLMediaElement.prototype.play=function(){if(this.src.includes('audio-ssl.itunes.apple.com')&&!window.sampleAudio.includes(this))window.sampleAudio.push(this);return saved.apply(this,arguments);}""")
            p=await f.home();tid=p.get_by_test_id
            await p.evaluate("""lang=>{let k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k)||'{}');v.language=lang;localStorage.setItem(k,JSON.stringify(v));}""",lang)
            await p.reload();await open_bench(p);await begin(p);await waitstage(p,'ready')
            expected=(await job(p))['chosenIds'];first,second,missing=expected
            one=tid(f'mix-sample-{first}');two=tid(f'mix-sample-{second}')
            assert not await tid(f'mix-sample-{missing}').count()
            assert await one.get_attribute('aria-label')==('Nghe đoạn mẫu từ iTunes: ' if lang=='vi' else 'Hear iTunes sample: ')+f'Public take {first}'
            assert (await one.bounding_box())['width']>=44 and (await one.bounding_box())['height']>=44
            assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
            assert f.calls()==(1,1,0) and not f.media
            original=await state(p)
            await one.focus();await p.keyboard.press('Enter');await advance(p,1)
            await tid(f'mix-sample-state-{first}').get_by_text('Đang nghe đoạn mẫu' if lang=='vi' else 'Playing sample').wait_for()
            assert f.lookup==[[first]] and set(f.media)=={f'/clip-{first}.mp3'}
            await two.click();await advance(p,2);assert await p.evaluate('window.sampleAudio[0].paused')
            assert f.lookup==[[first],[second]] and await state(p)==original
            await two.click();await silent(p)
            await one.click();await advance(p,3);await p.get_by_role('button',name='Đóng' if lang=='vi' else 'Close',exact=True).last.click();await silent(p)
            await open_bench(p);await waitstage(p,'ready');assert await state(p)==original and len(f.rank)==1
            await one.click();await advance(p,4);await tid('mix-edit-selection').click();await silent(p);assert await state(p)==original
            await tid('mix-cancel-selection').click()
            # The catalogue could remove a previously advertised sample (or fail): no bad URL/second model call.
            row=f.rows[first];url=row.pop('previewUrl')
            before=len(f.media);await one.click();await tid(f'mix-sample-state-{first}').get_by_text('Không còn đoạn mẫu' if lang=='vi' else 'Sample no longer available',exact=True).wait_for()
            assert not await one.count()
            assert len(f.media)==before and await state(p)==original and f.calls()==(1,1,5)
            row['previewUrl']=url
            f.cdn_failure=True;await two.click();await tid(f'mix-sample-state-{second}').get_by_text('Chưa nghe được' if lang=='vi' else 'Sample unavailable',exact=False).wait_for()
            assert await two.is_enabled();f.cdn_failure=False
            # Simulate same-device permission change with no storage event; the actual media must stop.
            await two.click();await advance(p,6)
            await p.evaluate("""()=>{let k='@holysic/preferences_v1',v=JSON.parse(localStorage.getItem(k));v.blacklist={artists:[],tracks:[{id:'itunes-910103',title:'Public take 910103',artist:'Public artist 3'}]};localStorage.setItem(k,JSON.stringify(v));}""")
            await silent(p);await tid('mix-withheld').wait_for();assert await read(p,LIB)==json.loads(original[LIB])
            assert not await tid(f'mix-music-row-{first}').count() and not f.errors,f.errors
            print(f'PASS {lang} 320px: real MP3 advances, on-tap ID only, one sample, stop/close/edit, missing audio, withheld block; no playlist/draft/player state writes.',flush=True)
            await ctx.close()
        await saves(browser,root,mp3)
        await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(run(a.export.resolve(),a.chromium))
