"""Shared-origin Chromium race tests: stale sends/writes and late completions after rewind.
Usage: python scripts/tests/ai_dj_cross_tab_smoke.py <web-export-dir> [--chromium <path>]
All HTTP intercepted; no external provider, credentials or listening history.
"""
import argparse
import asyncio
import json
import mimetypes
import time
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright, Error as BrowserError

KEY = '@holysic/ai/ai_dj_sessions_v1'
SETTINGS = '@holysic/ai/settings_v1'
OLDER, FIRST, SUFFIX, LAST = 'Earlier instruction', 'Explain swing again', 'Removed B marker', 'Removed C marker'
REGENERATED='New answer to the surviving instruction'
HELD, LATE = 'Unfinished D marker', 'Late completion marker'
OTHER, FOLLOW = 'Separate chat update', 'Clean follow up'
DENIED = (SUFFIX,LAST,HELD,LATE)

def seed():
    now=int(time.time()*1000)
    def session(id,title,qs,ts):
        return dict(id=id,title=title,createdAt=ts-10,updatedAt=ts,turns=[
            dict(role=r,text=t,scopeVersion=1) for q in qs for r,t in [('user',q),('assistant','Answer: '+q)]])
    feat=['ai-dj','ai-dj-search','ai-dj-agent'];cats=['prompt','catalogue_query','catalogue_result']
    return {KEY:[session('main','Main fixture',[OLDER,FIRST,SUFFIX,LAST],now),session('other','Unrelated fixture',['Other seed'],now-5000)],
        '@holysic/playlists_v1':[dict(id='approved-list',name='My saved set',trackIds=['approved-track'],tracks=[],createdAt=now,updatedAt=now)],
        '@holysic/ai/ai_dj_memory_v1':[dict(id='approved-note',text='Keep instrumental picks',createdAt=now,usedCount=0)],
        SETTINGS:dict(version=1,masterEnabled=True,providerProfileId='custom-openai-compatible',modelId='test',enabledFeatureIds=feat,remoteDataCategories=cats,
            consents=[dict(providerId='custom-openai-compatible',featureId=f,policyVersion='ai-dj-custom-endpoint-v4',grantedAt=now,categories=cats[:i+1]) for i,f in enumerate(feat)]),
        '@holysic/ai/custom_provider_v1':dict(version=1,label='Offline',baseUrl='https://dj.invalid/v1',allowInsecureHttp=False,modelId='test',modelMode='manual',apiFormat='chat_completions',models=[],customHeaderNames=[])}

async def scenario(browser,root,mode):
    ctx=await browser.new_context(viewport={'width':420,'height':900},service_workers='block')
    captured=[];origins=[];errors=[]; held=asyncio.Event();release=asyncio.Event()
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(seed())+")) localStorage.setItem(k, JSON.stringify(v));")
    # Install before any application listeners. Withhold real storage notifications in the
    # stale case without tampering with getItem/setItem semantics or the production write lock.
    await ctx.add_init_script('''window.staleEvents=[];window.auditWrites=[];window.holdEvents=false;
        window.addEventListener('storage',e=>{if(window.holdEvents){window.staleEvents.push(e);e.stopImmediatePropagation()}},true);
        const orig=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){
          if(window.auditAfter && k===window.auditKey)window.auditWrites.push(v);return orig.call(this,k,v)};''')
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            b=r.request.post_data_json; captured.append(b);origins.append(r.request.frame.page);q=next(m['content'] for m in reversed(b['messages']) if m['role']=='user')
            if q==HELD:
                held.set();await release.wait()
            try:await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':LATE if q==HELD else REGENERATED if q==FIRST else 'Answer: '+q,'searched':False,'toolCallCount':0})}}]})
            except BrowserError:
                if q!=HELD:raise
        elif u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        else:await r.abort()
    await ctx.route('**/*',route)
    async def page():
        pg=await ctx.new_page();pg.set_default_timeout(10000);pg.on('pageerror',lambda e:errors.append(str(e)))
        await pg.goto('https://holysic.test/')
        # First tab completes onboarding; subsequent tabs share the completed preference.
        await pg.get_by_text('Bỏ qua',exact=True).or_(pg.get_by_label('Nói với AI DJ',exact=True)).first.wait_for()
        skip=pg.get_by_text('Bỏ qua',exact=True)
        if await skip.is_visible():await skip.click()
        await pg.get_by_label('Nói với AI DJ',exact=True).click()
        await pg.get_by_text('Answer: '+LAST,exact=True).wait_for()
        return pg
    async def send(pg,q):
        await pg.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await pg.get_by_label('Gửi',exact=True).click()
    async def rewind(pg):
        await pg.get_by_label('Tuỳ chọn tin nhắn',exact=True).nth(2).click()
        await pg.get_by_text('Quay lại trước tin nhắn',exact=True).click()
        await pg.get_by_test_id('dj-confirm-cut').click()
        await pg.get_by_text(REGENERATED,exact=True).wait_for()
        await pg.wait_for_function("([k,t])=>JSON.parse(localStorage.getItem(k)).find(s=>s.id==='main').turns.some(x=>x.text===t)",arg=[KEY,REGENERATED])
    def clean(x):
        val=json.dumps(x,ensure_ascii=False); found=[s for s in DENIED if s in val]; assert not found,(mode,'removed text resurfaced',found)
    try:
        a=await page();b=await page()
        if mode=='other':
            await b.get_by_label('Danh sách cuộc trò chuyện',exact=True).click();await b.get_by_text('Unrelated fixture',exact=True).click()
            await b.get_by_text('Answer: Other seed',exact=True).wait_for()
        if mode in ('before','other'):await b.evaluate('window.holdEvents=true')
        if mode=='held':
            await send(b,HELD);await asyncio.wait_for(held.wait(),10)
            # The request text is committed before inference; make the editing tab obtain this
            # exact authoritative revision, not an earlier base that should refuse truncation.
            await a.reload();await a.get_by_label('Nói với AI DJ',exact=True).click()
            await a.get_by_text(HELD,exact=True).wait_for()
        for p in [a,b]:await p.evaluate('k=>{window.auditKey=k;window.auditAfter=true}',KEY)
        actions_before=await a.evaluate("""() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue|ai_dj_memory|liked_tracks/.test(k)))""")
        cutoff=len(captured)
        await rewind(a)
        resumed=captured[cutoff:]
        assert len(resumed)==1 and origins[cutoff] is a,'only the tab committing the rewind should regenerate'
        history=[(m['role'],m['content']) for m in resumed[0]['messages'] if m['role'] in ('user','assistant')]
        # Even the surviving assistant answer is retained as context. Continuation policy,
        # if expressed as text, is application-owned, not a made-up new user message.
        assert history==[('user',OLDER),('assistant','Answer: '+OLDER),('user',FIRST),('assistant','Answer: '+FIRST)],history
        assert resumed[0]['messages'][-1]['role'] in ('developer','system'), 'continuation must not impersonate the user'
        clean(resumed)
        post_resume=len(captured)
        if mode=='held':
            release.set()
            await b.get_by_label('Dừng',exact=True).wait_for(state='hidden')
            assert not await b.get_by_text(LATE,exact=True).is_visible()
        elif mode=='other':
            await send(b,OTHER);await b.get_by_text('Answer: '+OTHER,exact=True).wait_for()
        else:
            if mode=='before':
                assert await b.get_by_text('Answer: '+LAST,exact=True).is_visible(), 'test did not exercise a stale rendered transcript'
            if mode=='after':
                await b.get_by_text('Answer: '+LAST,exact=True).wait_for(state='hidden')
            await send(b,FOLLOW)
            # A stale draft may be explicitly refused OR refreshed; wait for an observable
            # completion/refusal, never a fixed timeout that can pass before a queued send.
            await b.wait_for_function("""() => {const s=document.body.innerText;
                return s.includes('Answer: Clean follow up') || /hội thoại đã thay đổi|cuộc trò chuyện đã thay đổi|mở lại hội thoại|bị thay đổi ở|đã thay đổi ở|mở lại cuộc trò chuyện/i.test(s)}""")
        if mode in ('before','other'):
            await b.evaluate("window.holdEvents=false;for(const e of window.staleEvents)window.dispatchEvent(new StorageEvent('storage',{key:e.key,newValue:e.newValue,oldValue:e.oldValue,url:e.url,storageArea:localStorage}))")
        for req in captured[cutoff:]:clean(req)
        assert all(pg is b for pg in origins[post_resume:]),'duplicate origin regeneration'
        assert all(req['messages'][-1]['content'] in (FOLLOW,OTHER) for req in captured[post_resume:]),'notifying a passive tab must not replay C'
        if mode=='other':assert len(captured[post_resume:])==1
        if mode=='held':assert len(captured[post_resume:])==0
        for p in [a,b]:clean(await p.evaluate('window.auditWrites'))
        disk=await a.evaluate('k=>JSON.parse(localStorage.getItem(k))',KEY);clean(disk)
        main=next(s for s in disk if s['id']=='main')
        assert [t['text'] for t in main['turns'] if t['role']=='user'].count(FIRST)==1
        assert [t['text'] for t in main['turns'] if t['role']=='assistant'].count(REGENERATED)==1
        separate=next(s for s in disk if s['id']=='other')
        if mode=='other':assert [t['text'] for t in separate['turns']][-2:]==[OTHER,'Answer: '+OTHER]
        await b.reload();await b.get_by_label('Nói với AI DJ',exact=True).click()
        await b.get_by_label('Tin nhắn cho DJ',exact=True).wait_for()
        for word in DENIED:assert not await b.get_by_text(word,exact=True).is_visible()
        actions_after=await b.evaluate("""() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists|queue|ai_dj_memory|liked_tracks/.test(k)))""")
        assert actions_before==actions_after,'regeneration must not apply or replay a note or music action'
        assert not errors, errors
        print('PASS cross-tab:',mode,flush=True)
    finally:release.set();await ctx.close()

async def main(root,exe,modes):
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True,executable_path=exe,args=['--disable-dev-shm-usage'])
        try:
            for mode in modes:await scenario(browser,root.resolve(),mode)
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export_dir',type=Path);ap.add_argument('--chromium');ap.add_argument('--case',choices=['before','after','other','held'])
    args=ap.parse_args();asyncio.run(main(args.export_dir,args.chromium,[args.case] if args.case else ['before','after','other','held']))
