"""Real exported HolySic, synthetic catalogue/model only. Audit the per-call track list and current mix."""
import argparse, asyncio, json, mimetypes, re
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, KEY, SETTINGS

# The first two playable editions deliberately share both title and artist.
TRACKS = [
    ('Bên hiên vắng', 'Hạ Lam', 'Bản phòng thu'),
    ('Bên hiên vắng', 'Hạ Lam', 'Live ở Đà Lạt'),
    ('Cơn mưa dịu', 'An Nhiên', 'Góc phố'),
    ('Đêm vẫn xanh', 'Thủy An', 'Sau cửa sổ'),
    ('Một vòng quanh hồ', 'Ban công', 'Lặng'),
    ('Mây đầu mùa', 'Quế', 'Vòm trời'),
    ('Mùa tối', 'Hiên', 'Qua thềm'),
]
PAGES = {'mưa hiên': [0,1,2,3,4], 'phố nhỏ': [2,3,5,6]}
PLAYLISTS = '@holysic/playlists_v1'

def tool(n, name, args):
    return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[
        {'id':f'issued-{n}','type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}

async def run(browser, root, width, height, large, out):
    ctx=await browser.new_context(viewport={'width':width,'height':height}, service_workers='block')
    data=seed(); data.pop(KEY,None); data[PLAYLISTS]=[]
    # This fixture provides exactly one healthy catalogue. Other adapters are tested
    # separately with explicit partial/unavailable responses; do not pretend they succeeded.
    data.setdefault('@holysic/preferences_v1',{})['enabledModules']={
        'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False}
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    posts=[]; searches=[]; media=[]; errors=[]
    async def route(r):
        u=urlsplit(r.request.url)
        h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS': return await r.fulfill(status=204,headers=h)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query).get('term',[''])[0]; searches.append(q)
                tracks=[dict(trackId=3300+i,trackName=TRACKS[i][0],artistName=TRACKS[i][1],collectionName=TRACKS[i][2],
                    trackTimeMillis=180000,previewUrl='https://fixture-media.invalid/preview.m4a') for i in PAGES.get(q,[])]
                return await r.fulfill(headers=h,json={'resultCount':len(tracks),'results':tracks})
            if u.hostname=='dj.invalid' and u.path.endswith('/chat/completions'):
                m=r.request.post_data_json; posts.append(m); n=len(posts)
                if n<=2: resp=tool(n,'dj-search-catalogue',{'queries':[list(PAGES)[n-1]]})
                elif n==3:
                    receipts=[json.loads(x['content'])['result']['tracks'] for x in m['messages'] if x['role']=='tool']
                    assert [len(t) for t in receipts]==[5,4], receipts
                    assert [r['title'] for r in receipts[0]]==[TRACKS[i][0] for i in PAGES['mưa hiên']], receipts
                    assert [r['title'] for r in receipts[1]]==[TRACKS[i][0] for i in PAGES['phố nhỏ']], receipts
                    # Retain Studio and two other tracks; Live was found but is not in the mix.
                    chosen=[receipts[0][i]['id'] for i in [0,2,4]]
                    resp=tool(n,'dj-propose-queue',{'trackIds':chosen,'note':'Cho một buổi tối yên.'})
                elif n==4:
                    resp={'choices':[{'finish_reason':'stop','message':{'content':json.dumps(
                        {'reply':'Đây là bản mix buổi tối.','toolCallCount':3,'searched':True},ensure_ascii=False)}}]}
                else: raise AssertionError('Unexpected additional model request')
                return await r.fulfill(headers=h,json=resp)
            if u.hostname=='fixture-media.invalid': media.append(u.path)
            return await r.abort()
        except Exception as exc:
            errors.append(repr(exc));return await r.fulfill(status=500,headers=h,body='Fixture mismatch')
    await ctx.route('**/*',route)
    page=await ctx.new_page();page.set_default_timeout(14000)
    try:
        await page.goto('https://holysic.test/');await page.get_by_text('Bỏ qua',exact=True).click()
        await page.get_by_label('Nói với AI DJ',exact=True).click()
        composer=page.get_by_label('Tin nhắn cho DJ',exact=True)
        await composer.fill('Soạn cho mình một bản mix buổi tối.');await page.get_by_label('Gửi',exact=True).click()
        await page.get_by_test_id('dj-mix-card').wait_for()
        assert len(posts)==4 and not errors,(len(posts),errors)
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await page.screenshot(path=out/f'{width}-mix.png',animations='disabled')
        await page.get_by_test_id('dj-tool-receipt').click()
        b=[page.get_by_test_id('dj-search-results-'+str(i)) for i in (1,2)]
        d=[page.get_by_test_id('dj-search-detail-'+str(i)) for i in (1,2)]
        assert [await x.get_attribute('aria-expanded') for x in b]==['false','false']
        assert not await d[0].count() and not await d[1].count()
        initial_queries=searches.copy()
        snap="() => Object.fromEntries(Object.entries(localStorage).filter(([k])=>/playlists_v1|playback_queue|liked_tracks|ai_dj_memory/.test(k)))"
        before=await page.evaluate(snap)
        async def hit(i): await b[i].focus();await b[i].press('Enter')
        async def check(i,selected):
            which=list(PAGES.values())[i]
            await d[i].get_by_text(TRACKS[which[-1]][0],exact=True).wait_for()
            assert await b[i].get_attribute('aria-expanded')=='true'
            assert not await d[1-i].count()
            got=[x.strip() for x in (await d[i].inner_text()).splitlines() if x.strip()]
            expect=[]
            for pos,t in enumerate(which,1):
                title,artist,edition=TRACKS[t]
                expect.extend([f'{pos}.',title,artist+' · '+edition])
                if t in selected:expect.append('Trong mix hiện tại')
            assert got==expect,(got,expect)
        await hit(0);await check(0,{0,2,4})
        if large:
            # Stress actual text metrics, not a magnified screenshot; covers flex/width overflow.
            await d[0].evaluate("""v=>v.querySelectorAll('[dir=auto]').forEach(x=>{const s=getComputedStyle(x);
              const fs=parseFloat(s.fontSize);x.style.fontSize=fs*2+'px';x.style.lineHeight=(parseFloat(s.lineHeight)||fs*1.4)*2+'px'})""")
        box=await d[0].bounding_box();assert box['x']>=0 and box['x']+box['width']<=width+1,box
        assert await d[0].evaluate("v=>v.scrollWidth<=v.clientWidth+1")
        cb=await composer.bounding_box();assert cb['y']+cb['height']<=height+1,cb
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await page.get_by_test_id('dj-tool-receipt').evaluate("el=>el.scrollIntoView({block:'start',behavior:'instant'})")
            await page.screenshot(path=out/f'{width}-search-results.png',animations='disabled')
        await hit(1);await check(1,{2});await hit(0);await check(0,{0,2,4})
        menu=page.get_by_test_id('dj-mix-options')
        # Explicitly complete the user's scroll before tapping. Opening a finished card
        # is a disclosure here, not a new reply: the composer/tail must not steal the viewport.
        await menu.scroll_into_view_if_needed()
        box=await menu.bounding_box()
        await menu.click()
        await page.wait_for_function('''()=>document.querySelector('[data-testid="dj-mix-options"]')?.getAttribute('aria-expanded')==='true' ''')
        await page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))')
        after=await menu.bounding_box()
        assert abs(after['y']-box['y'])<=8, (width,'disclosure moved reading position',box,after)
        await page.get_by_label('Thay một bài trong bản xem trước',exact=True).click()
        await page.get_by_role('button',name='1. Bên hiên vắng · Hạ Lam · Bản phòng thu',exact=True).click()
        await page.get_by_role('button',name=re.compile(r'^\d+\. Bên hiên vắng · Hạ Lam · Live ở Đà Lạt$')).click()
        await page.get_by_label('Xác nhận thay bài này',exact=True).click()
        await page.get_by_label('Hoàn tác thay bài ở vị trí 1',exact=True).wait_for()
        if await b[0].get_attribute('aria-expanded')=='false':await hit(0)
        await check(0,{1,2,4})
        await page.get_by_label('Hoàn tác thay bài ở vị trí 1',exact=True).click()
        if await b[0].get_attribute('aria-expanded')=='false':await hit(0)
        await check(0,{0,2,4});await hit(0)
        assert not await d[0].count() and not await d[1].count()
        assert (len(posts),searches,media,await page.evaluate(snap),errors)==(4,initial_queries,[],before,[]), (len(posts),searches,media,errors)
        # Reopen the same conversation after remount: counts remain, ephemeral playable rows do not.
        await page.reload();await page.get_by_label('Nói với AI DJ',exact=True).click()
        await page.get_by_test_id('dj-tool-receipt').click()
        await page.get_by_test_id('dj-counts-only').wait_for()
        assert await page.get_by_text('5 kết quả',exact=True).count()==1
        assert not await b[0].count() and not await d[0].count()
        assert not await page.get_by_text('Hạ Lam · Live ở Đà Lạt',exact=True).count()
        assert len(posts)==4 and searches.count('mưa hiên')==1 and searches.count('phố nhỏ')==1 and not media and not errors
        print(f'PASS {width}x{height}: 5 and 4 originating records, edition-specific selection follows swap/undo; keyboard-only disclosure, stable composer, no extra catalogue/model/media requests or music writes; count-only history after reload')
    except Exception:
        print('Fixture observations:',len(posts),searches,errors,flush=True);raise
    finally: await ctx.close()

async def main(args):
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for w,h in [(390,844),(320,430)]:
                await run(b,args.export.resolve(),w,h,w==320,args.out)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
