"""Ordinary Chat -> keep occurrences -> ask for a different mood -> real tool calls -> compare -> Apply or decline.
Synthetic provider, songs and storage only; no live service/key. Run with an Expo web export and --chromium PATH."""
import argparse, asyncio, json
from pathlib import Path
from urllib.parse import parse_qs, urlsplit, unquote
import mimetypes
from playwright.async_api import async_playwright, expect as pw_expect
from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS

SONGS = ['Original '+str(n) for n in range(1,6)] + ['Soft alternative '+str(n) for n in range(1,4)]
SEARCH,PROPOSE='dj-search-catalogue','dj-propose-queue'
BRIEF='Đổi phần còn lại cho dịu hơn.'
ORIGINAL='Soạn cho mình 5 bài chill.'
HEAD={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
def tool(n,name,args):
    return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':'play-'+str(n),'type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}
def final():
    return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'DJ REVIEWED','searched':True,'toolCallCount':2})}}]}
async def run(br,root,mode):
    ctx=await br.new_context(viewport={'width':390,'height':844},service_workers='block')
    data=seed();data.pop(KEY,None); data['@holysic/playlists_v1']=[]
    data.setdefault('@holysic/preferences_v1',{})['enabledModules']={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False}
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    errors=[];queries=[];posted=[];media=[]
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEAD)
            if u.hostname=='itunes.apple.com':
                term=parse_qs(u.query).get('term',[''])[0]
                if term in ('chill','soft acoustic'):queries.append(term)
                nums=list(range(5)) if term=='chill' else ([5] if mode=='partial' else [5,6,7]) if term=='soft acoustic' else []
                rows=[{'trackId':27501+i,'trackName':SONGS[i],'artistName':'Synthetic artist '+str(i),'collectionName':'S'+str(i),
                    'artistId':28100+i,'trackTimeMillis':120000,'kind':'song','wrapperType':'track','previewUrl':'https://fixture.invalid/s.mp3'} for i in nums]
                return await r.fulfill(headers=HEAD,json={'results':rows,'resultCount':len(rows)})
            if u.hostname=='dj.invalid':
                payload=r.request.post_data_json;msgs=payload['messages']; user=[m['content'] for m in msgs if m['role']=='user'];q=user[-1]; is_revision=BRIEF in q
                responses=[json.loads(m['content']) for m in msgs if m['role']=='tool']
                posted.append(is_revision)
                if is_revision:
                    assert len(user)==1 and ORIGINAL not in q and 'Tìm 3 bài thay thế' in q,(user,q)
                    packed=json.dumps(payload,ensure_ascii=False)
                    assert not any(t in packed for t in SONGS[:5]+['Keep instrumental picks','approved-list','local-private-id']),packed
                    if not responses:
                        assert {t['function']['name'] for t in payload.get('tools',[])}=={SEARCH,PROPOSE},payload
                if not responses:res=tool(len(posted),SEARCH,{'queries':['soft acoustic' if is_revision else 'chill']})
                elif len(responses)==1:
                    tracks=responses[0]['result']['tracks'];assert tracks
                    res=tool(len(posted),PROPOSE,{'trackIds':[t['id'] for t in tracks],'note':''})
                else:res=final()
                return await r.fulfill(headers=HEAD,json=res)
            if u.hostname=='fixture.invalid':media.append(u.path)
            return await r.abort()
        except Exception as e:
            errors.append(repr(e));return await r.fulfill(status=500,headers=HEAD,body='Stub mismatch')
    await ctx.route('**/*',route)
    pg=await ctx.new_page();pg.set_default_timeout(12000)
    try:
        await pg.goto('https://holysic.test/');await pg.get_by_text('Bỏ qua',exact=True).click()
        await pg.get_by_label('Nói với AI DJ',exact=True).click()
        await pg.get_by_label('Tin nhắn cho DJ',exact=True).fill(ORIGINAL); await pg.get_by_label('Gửi',exact=True).click()
        by=pg.get_by_test_id
        await by('dj-mix-card').wait_for()
        if not await by('dj-draft-edit').is_visible(): await by('dj-mix-options').click()
        await by('dj-draft-edit').click()
        saved_copy=mode.startswith('copy')
        if saved_copy:
            await by('dj-pick-all').click();await by('dj-save-selection').click()
            await by('dj-edit-saved-copy').wait_for()
            await by('dj-draft-close').click()
            n=len(posted); before=await pg.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1'))")
            assert len(before)==1 and [t['title'] for t in before[0]['tracks']]==SONGS[:5],before
            if mode=='copy_legacy':
                await pg.evaluate("""()=>{let k='@holysic/ai/ai_dj_sessions_v1',xs=JSON.parse(localStorage.getItem(k));delete xs[0].turns.find(t=>t.playlistReceipt).playlistReceipt.publicCopyV1;localStorage.setItem(k,JSON.stringify(xs));}""")
                await pg.reload();await pg.get_by_label('Nói với AI DJ',exact=True).click();await by('dj-open-saved-playlist').wait_for()
                assert not await by('dj-edit-saved-copy').count() and len(posted)==n and not media
                print('PASS legacy receipt can open, never guessed copy provenance',flush=True);return
            # Cold restart, not just closing the overlay: only a digest is retained.
            await pg.reload();await pg.get_by_label('Nói với AI DJ',exact=True).click()
            assert await by('dj-mix-card').count()==0
            receipt=await pg.evaluate("() => JSON.parse(localStorage.getItem('@holysic/ai/ai_dj_sessions_v1'))[0].turns.find(t=>t.playlistReceipt).playlistReceipt")
            assert set(receipt)=={'id','createdAt','count','status','publicCopyV1'} and len(receipt['publicCopyV1'])==67,receipt
            await by('dj-edit-saved-copy').click();await by('dj-saved-copy-board').wait_for()
            assert len(posted)==n and not media
        await by('dj-pick-2').focus();await pg.keyboard.press('Space');await by('dj-pick-0').click()
        assert await pg.get_by_role('checkbox',checked=True).count()==2
        snap="() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists_v1|playback_queue|liked_tracks/.test(k)))"
        music=await pg.evaluate(snap)
        await by('dj-revise-open').click();await by('dj-revision-text').fill(BRIEF); await by('dj-request-revision').click()
        await by('dj-revision-diff').wait_for(); diff=await by('dj-revision-diff').inner_text()
        count=1 if mode=='partial' else 3;assert f'{count}/3' in diff and 'Chưa áp dụng' in diff,diff
        assert 'Original 1' not in diff and 'Original 3' not in diff
        assert queries==['chill','soft acoustic'] and not media and not errors and await pg.evaluate(snap)==music,(queries,media,errors)
        async def labels():return [await by(f'dj-pick-{i}').get_attribute('aria-label') for i in range(5)]
        old=await labels();assert all(SONGS[i] in old[i] for i in range(5)),old
        if mode=='copy':
            await by('dj-apply-revision').click();await by('dj-revision-undo').wait_for()
            choice=await labels();assert all(SONGS[j] in choice[i] for i,j in enumerate([0,5,2,6,7])),choice
            assert await pg.evaluate(snap)==music
            await by('dj-pick-all').click();await by('dj-save-selection').click()
            await pg.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length===2")
            latest=await pg.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1'))")
            assert latest[1:]==before and latest[0]['id']!=before[0]['id'] and latest[0]['name'].startswith('Bản sao · ')
            assert [t['title'] for t in latest[0]['tracks']]==[SONGS[j] for j in [0,5,2,6,7]],latest[0]
            assert not media and not errors
            print('PASS saved receipt ➝ copy ➝ public revision ➝ explicit independent playlist; original exact, no membership on wire',flush=True)
            return
        if mode=='copy_revoked':
            await pg.evaluate("k=>{let p=JSON.parse(localStorage.getItem(k));p.consents=[];localStorage.setItem(k,JSON.stringify(p));}",SETTINGS)
            await by('dj-apply-revision').click();await by('dj-saved-copy-board').wait_for(state='detached')
            assert await pg.evaluate(snap)==music and not media and not errors
            print('PASS held Apply: real consent revoked without event, no write or renewed request',flush=True);return
        if mode in ('copy_deleted','copy_changed'):
            await pg.evaluate("mode=>{let k='@holysic/playlists_v1',p=JSON.parse(localStorage.getItem(k));if(mode==='copy_deleted')p=[];else p[0].tracks[2].artist='Changed underneath';localStorage.setItem(k,JSON.stringify(p));}",mode)
            changed=await pg.evaluate(snap)
            await by('dj-apply-revision').click();await by('dj-saved-copy-board').wait_for(state='detached')
            assert not await by('dj-edit-saved-copy').count() and await pg.evaluate(snap)==changed and not media and not errors
            print('PASS held Apply: changed/deleted source retires copy, original not repaired',mode,flush=True)
            return
        if mode=='stale':
            await pg.evaluate("""()=>{let k='@holysic/preferences_v1',p=JSON.parse(localStorage.getItem(k));p.blacklist={tracks:[{id:'itunes-27506',title:'Soft alternative 1',artist:'Synthetic artist 5'}],artists:[]};localStorage.setItem(k,JSON.stringify(p));}""")
            await by('dj-apply-revision').click()
            assert await labels()==old
            await pg.get_by_text('Bản nháp hoặc nguồn đã đổi.',exact=False).wait_for()
        elif mode=='partial':
            await by('dj-discard-revision').click();assert await labels()==old
        else:
            await by('dj-apply-revision').click();await by('dj-revision-undo').wait_for()
            after=await labels();expect=[SONGS[j] for j in [0,5,2,6,7]]
            assert all(expect[i] in after[i] for i in range(5)),after
            if mode=='restart':
                requests=list(posted)
                await pg.close();pg=await ctx.new_page();await pg.goto('https://holysic.test/')
                gate=pg.get_by_text('Bỏ qua',exact=True);open_chat=pg.get_by_label('Nói với AI DJ',exact=True)
                await gate.or_(open_chat).first.wait_for()
                if await gate.is_visible():await gate.click()
                await open_chat.click();by=pg.get_by_test_id
                await by('dj-review-kept-tracks').click();await by('dj-edit-kept-mix').click()
                await by('dj-collab-board').wait_for()
                assert all(expect[i] in x for i,x in enumerate(await labels())),await labels()
                assert posted==requests and queries==['chill','soft acoustic']
            else:
                await by('dj-revision-undo').click()
                # Undo may be persisting the public checkpoint. Observe completion on each
                # exact occurrence, not a transient DOM snapshot just after the click.
                for i,label in enumerate(old):
                    await pw_expect(by(f'dj-pick-{i}')).to_have_attribute('aria-label',label,timeout=12000)
                assert await labels()==old
        assert not media and not errors and await pg.evaluate(snap)==music
        print('PASS actual UI',mode,'protected slots, semantic public query, preview/no writes, requests by stage:',posted,flush=True)
    except BaseException:
        print('OBSERVATIONS',mode,posted,queries,errors,(await pg.locator('body').inner_text())[-2500:],flush=True);raise
    finally:await ctx.close()
async def main(args):
    async with async_playwright() as p:
        br=await p.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in args.modes:await run(br,args.export.resolve(),mode)
        finally:await br.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');ap.add_argument('--modes',nargs='+',default=['apply','partial','stale','restart','copy','copy_deleted','copy_changed','copy_legacy','copy_revoked']);asyncio.run(main(ap.parse_args()))
