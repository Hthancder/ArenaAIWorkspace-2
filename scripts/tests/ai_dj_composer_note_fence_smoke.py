"""Two-tab 320px Composer: compare actual note revisions before and after its planner POST."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, Error
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY
from ai_dj_disclosure_browser_smoke import HOST, NOTE, PROMPT

NOTES = '@holysic/ai/ai_dj_memory_v1'
NOTICE = 'Ghi chú dùng cho mix đã thay đổi hoặc không còn được chia sẻ. Mô tả của bạn vẫn ở đây; hãy tạo lại mix.'
CASES = ['delete', 'edit', 'restore', 'sharing-off', 'unrelated-add', 'during-response']

async def scenario(browser, root, case):
    d = seed(); d.pop(KEY,None); s = d[SETTINGS]; s['localPersonalization']='allowed'
    s['memory'] = dict(useLocally=True,shareWithProvider=True,inferredPreferences='off')
    s['remoteDataCategories'].append('memory')
    for receipt in s['consents']: receipt['categories'].append('memory')
    ctx = await browser.new_context(viewport={'width':320,'height':750},service_workers='block')
    posts=[]; errors=[]; catalogue=[]; release=asyncio.Event(); arrived=asyncio.Event()
    await ctx.add_init_script('if(!localStorage.getItem('+json.dumps(SETTINGS)+'))for(const [k,v] of Object.entries('+json.dumps(d)+'))localStorage.setItem(k,JSON.stringify(v));')
    await ctx.add_init_script("window.addEventListener('storage',e=>e.stopImmediatePropagation(),true);")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS': return await r.fulfill(status=204,headers=h)
            posts.append(r.request.post_data_json); arrived.set(); await release.wait()
            content=dict(summary='Fixture intent',searchTerms=['Instrumental swing'],proposedExclusions=[],
                         uncertainties=[],needsClarification=False,clarificationQuestion=None)
            try: return await r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps(content)}}]})
            except Error: return
        if any(host in u.netloc for host in ('apple','saavn','music.youtube','monochrome','zingmp3')):catalogue.append(unquote(r.request.url))
        await r.abort()
    await ctx.route('**/*',route)
    async def chat():
        p=await ctx.new_page(); p.set_default_timeout(12000)
        p.on('pageerror',lambda e:errors.append(str(e))); await p.goto(HOST)
        skip=p.get_by_text('Bỏ qua',exact=True); talk=p.get_by_label('Nói với AI DJ',exact=True)
        await skip.or_(talk).first.wait_for()
        if await skip.is_visible(): await skip.click()
        await talk.click(); return p
    try:
        a=await chat(); await a.get_by_test_id("dj-context-menu").click(); await a.get_by_text('Soạn một bản mix',exact=True).click()
        draft=a.get_by_label('Mô tả mix, tối đa 500 ký tự'); await draft.fill(PROMPT)
        await a.get_by_text('Tuỳ chỉnh mix',exact=True).click()
        await a.wait_for_function("document.querySelector('[data-testid=dj-composer-disclosure]')?.textContent.includes('1 ghi chú')")
        b=await chat(); await b.get_by_test_id("dj-context-menu").click(); await b.get_by_label('Điều DJ nhớ',exact=True).click(); await b.get_by_text(NOTE,exact=True).wait_for()
        data_before=await a.evaluate("()=>[localStorage.getItem('@holysic/playlists_v1'),localStorage.getItem('@holysic/playback_session_v1')]")
        if case!='during-response':
            # Initial capture -> first runtime preflight -> adapter's post-credential gate.
            # Delay ENTRY to the indicated read rather than freezing an obsolete lock result.
            await a.evaluate("""()=>{const orig=navigator.locks.request.bind(navigator.locks);let n=0;
              navigator.locks.request=async(name,...args)=>{if(name==='holysic.ai.notes.v1'&&++n===3){
                window.waiting=true;await new Promise(r=>window.resumeRead=r)}return orig(name,...args)}}""")
        catalogue.clear() # initial ordinary Home artwork/catalogue warmup is not a Composer lookup
        await a.get_by_text('Tạo mix',exact=True).click()
        if case=='during-response': await asyncio.wait_for(arrived.wait(),10)
        else: await a.wait_for_function('window.waiting');assert not posts
        if case in ('delete','during-response'):
            await b.get_by_label('Xoá ghi chú',exact=True).click()
            await b.get_by_text('Đã xoá ghi chú trên máy. Tin nhắn cũ vẫn còn.',exact=True).wait_for()
        elif case=='edit':
            await b.get_by_label('Sửa ghi chú',exact=True).click()
            await b.get_by_label('Nội dung ghi chú',exact=True).fill('New approved instrumental note')
            await b.get_by_label('Lưu sửa đổi',exact=True).click()
            await b.get_by_text('Đã lưu ghi chú trên máy.',exact=True).wait_for()
        elif case=='unrelated-add':
            await b.get_by_label('Nội dung ghi chú',exact=True).fill('Unrelated new preference')
            await b.get_by_label('Thêm ghi chú',exact=True).click()
            await b.get_by_text('Đã lưu ghi chú trên máy.',exact=True).wait_for()
        elif case=='restore':
            # Lower-level erased/restored fixture: identical canonical legacy bytes, new erase generation.
            await b.evaluate("k=>{const old=localStorage.getItem(k);localStorage.removeItem(k);localStorage.setItem(k+'::reset',JSON.stringify('after-purge-fixture'));localStorage.setItem(k,old)}",NOTES)
        elif case=='sharing-off':
            await b.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));s.memory.shareWithProvider=false;localStorage.setItem(k,JSON.stringify(s))}",SETTINGS)
        if case=='during-response': release.set()
        else: await a.evaluate('window.resumeRead()')
        if case=='unrelated-add':
            await asyncio.wait_for(arrived.wait(),10)
            assert json.loads(posts[0]['messages'][-1]['content'])['savedTasteNotes']==[NOTE] and len(posts)==1
        else:
            await a.get_by_text(NOTICE,exact=True).wait_for();assert await draft.input_value()==PROMPT
            assert not any('instrumental' in url.lower() for url in catalogue) and len(posts)==int(case=='during-response'), (case,catalogue,len(posts))
            if case=='edit': # retry only on tap; must use the new note, never the prior text.
                await a.get_by_text('Tạo mix',exact=True).click();await asyncio.wait_for(arrived.wait(),10)
                assert json.loads(posts[0]['messages'][-1]['content'])['savedTasteNotes']==['New approved instrumental note']
        assert await a.evaluate("()=>[localStorage.getItem('@holysic/playlists_v1'),localStorage.getItem('@holysic/playback_session_v1')]")==data_before
        assert not errors, errors
        print('PASS Composer note fence:',case,flush=True)
    finally:
        release.set();await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for c in ([args.case] if args.case else CASES): await scenario(b,args.export.resolve(),c)
        finally: await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--case',choices=CASES);asyncio.run(main(a.parse_args()))
