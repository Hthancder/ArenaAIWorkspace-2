"""Actual Expo Chat, intercepted offline catalogue and model. Pass --before for the preceding UI."""
import argparse,asyncio,json,re,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote,parse_qs
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
NAMES=['Mưa trên hiên','Thành phố sau mưa','Qua con phố nhỏ','Chạm vào nắng','Một buổi chiều yên']
ARTISTS=['Ban công','Mai An','Phố vắng','Quế','Phòng thu số 3']
async def run(root,binary,out,before=False,width=390,height=720,scale=1,leave=False,folio=False,revised=False):
    data=seed();data.pop(KEY,None);data['@holysic/playlists_v1']=[]
    # Exercise a single successful catalogue. Multiple-failing-source status has its own test.
    data.setdefault('@holysic/preferences_v1',{})['enabledModules']={
        'itunes':True,'monochrome':False,'jiosaavn':False,'innertube':False,'zing':False}
    if folio:
        data['@holysic/preferences_v1'].update({'accentColor':'#40B5AE','themeMode':'dark'})
    calls=[];errors=[];catalogue=asyncio.Event();release=asyncio.Event();wire=[]
    out.mkdir(parents=True,exist_ok=True);root=root.resolve();suffix=f'{width}x{height}'+('-large' if scale>1 else '')
    def call(n,name,args):return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':'m'+str(n),'type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=binary,headless=True,args=['--disable-dev-shm-usage'])
        try:
            page=await browser.new_page(viewport={'width':width,'height':height},service_workers='block')
            page.set_default_timeout(14000)
            await page.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+")) for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
            async def route(r):
                u=urlsplit(r.request.url);h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST,GET,OPTIONS'}
                try:
                    if u.hostname=='holysic.test':
                        f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                        if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    if u.hostname=='itunes.apple.com':
                        if parse_qs(u.query).get('term')!=['jazz with rain']:return await r.fulfill(headers=h,json={'resultCount':0,'results':[]})
                        catalogue.set();await release.wait()
                        rows=[dict(trackId=1200+i,trackName=q,artistName=ARTISTS[i],trackTimeMillis=180000,previewUrl='https://media.invalid/m.m4a') for i,q in enumerate(NAMES)]
                        return await r.fulfill(headers=h,json={'resultCount':len(rows),'results':rows})
                    if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
                        m=r.request.post_data_json;calls.append(m);n=len(calls)
                        if n==1:resp=call(n,'dj-search-catalogue',{'queries':['jazz with rain']})
                        elif n==2:
                            rows=json.loads([v for v in m['messages'] if v['role']=='tool'][-1]['content'])['result']['tracks']
                            resp=call(n,'dj-propose-queue',{'trackIds':[t['id'] for t in rows[:5]],'note':'Một bản mix cho chiều mưa.'})
                        elif n==3:resp={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Mình chọn năm bài cho buổi chiều mưa.','searched':True,'toolCallCount':2},ensure_ascii=False)}}]}
                        else:raise AssertionError('unexpected inference')
                        return await r.fulfill(headers=h,json=resp)
                    wire.append(u.hostname)
                    await r.abort()
                except Exception as e:errors.append(repr(e));await r.fulfill(status=500,headers=h,body='Fixture mismatch')
            await page.route('**/*',route);await page.goto('https://holysic.test/')
            await page.get_by_text('Bỏ qua',exact=True).click();await page.get_by_label('Nói với AI DJ',exact=True).click()
            composer=page.get_by_label('Tin nhắn cho DJ',exact=True);await composer.fill('Soạn cho mình 5 bài nhạc nhẹ, hợp một buổi chiều mưa.')
            await page.get_by_label('Gửi',exact=True).click()
            await asyncio.wait_for(catalogue.wait(),13)
            if not before:
                receipt=page.get_by_test_id('dj-tool-receipt');await receipt.wait_for();assert await receipt.count()==1
                await receipt.click();await page.get_by_text('Đang thực hiện',exact=True).wait_for()
                await page.screenshot(path=out/f'{suffix}-live.png')
                assert await page.get_by_text('jazz with rain',exact=True).count()==0
            if leave:
                await page.get_by_label('Đóng',exact=True).last.click()
            release.set()
            if leave:
                # Leaving the sheet is not stopping the agent. Wait for a real completed reply on disk
                # before reattaching; do not simulate a result by clicking Send again.
                await page.wait_for_function('''key=>JSON.parse(localStorage.getItem(key)||'[]').some(s=>s.turns?.some(t=>t.role==='assistant'&&t.localActivity?.total===2))''',arg=KEY)
                await page.get_by_label('Nói với AI DJ',exact=True).click()
            await page.get_by_text(NAMES[0],exact=True).wait_for()
            if before:
                await page.get_by_text(NAMES[3],exact=True).scroll_into_view_if_needed()
                await page.screenshot(path=out/f'{suffix}-before.png');return
            card=page.get_by_test_id('dj-mix-card');trace=page.get_by_test_id('dj-tool-receipt')
            await card.wait_for()
            assert len(calls)==3 and not errors, (len(calls),errors)
            if scale>1:
                # RN Web emits explicit text sizes. Increase actual font metrics/line boxes, not screenshot magnification.
                await page.evaluate("""s=>{for(const el of document.querySelectorAll('body *')){
                  if(el.matches('[dir=auto],textarea,input') && !el.querySelector('svg')){const x=getComputedStyle(el);
                    if(parseFloat(x.fontSize)>0){const f=parseFloat(x.fontSize),l=parseFloat(x.lineHeight)||f*1.35;el.style.setProperty('font-size',f*s+'px','important');el.style.setProperty('line-height',l*s+'px','important')}}}}""",scale)
            assert await page.get_by_text(NAMES[2],exact=True).count()==0
            assert await card.get_by_text('5 bài  ·  15:00',exact=True).count()==1
            assert await page.get_by_test_id('dj-mix-save').is_visible()==False and await page.get_by_test_id('dj-mix-play').is_visible()==False
            primary=page.get_by_test_id('dj-mix-queue')
            await primary.scroll_into_view_if_needed()
            if folio:
                colors=await primary.evaluate("e=>getComputedStyle(e).backgroundColor")
                stamp=await page.get_by_text('MIU / HOLYSIC',exact=True).count()
                phase=await trace.get_by_test_id('dj-task-phase').inner_text()
                print('MIU_MUSIC_CARD',suffix,colors,'imprint',stamp,phase,flush=True)
                if revised:
                    chan=[int(n) for n in re.findall(r'\d+',colors)[:3]]
                    assert len(chan)==3 and min(chan[1:])>=chan[0]+20,colors
                    assert stamp==0 and 'Cách DJ chọn nhạc' in phase,phase
                    box=await primary.bounding_box()
                    assert box and box['width']>=44 and box['height']>=44,box
                else:assert stamp==1 and 'Xem 5 bài' in phase,phase
            await page.screenshot(path=out/f'{suffix}-after.png')
            assert await composer.is_visible()
            bb=await composer.bounding_box();assert bb['y']>=0 and bb['y']+bb['height']<=height+1,bb
            assert await page.evaluate('()=>document.documentElement.scrollWidth<=innerWidth')
            assert await card.get_by_test_id('dj-draft-print').count()==1
            for i in range(2):
                assert await card.get_by_test_id(f'dj-row-time-{i}').inner_text()=='3:00'
            if scale>1:
                print('PASS LARGE CHAT REOPEN SAME TURN AND 3 REQUESTS; COMPOSER IN VIEWPORT',suffix,flush=True)
                return
            if not leave:
                # The normal mix editor is reachable directly, before opening ⋯.
                edit=card.get_by_test_id('dj-draft-edit')
                size=await edit.bounding_box()
                assert size and min(size['width'],size['height'])>=44,size
                await edit.press('Enter')
                await card.get_by_test_id('dj-pick-1').press('Space')
                selection=card.get_by_test_id('dj-selected-count')
                assert '1/5' in await selection.inner_text()
                if folio:
                    positions=[await node.bounding_box() for node in (selection,card.get_by_test_id('dj-pick-0'))]
                    dy=round(positions[0]['y']-positions[1]['y'])
                    print('Miu selection count vs first track',dy,flush=True)
                    assert dy<0 if revised else dy>0,positions
                    await selection.scroll_into_view_if_needed()
                    await page.screenshot(path=out/f'{suffix}-edit.png')
                await card.get_by_test_id('dj-draft-close').click()
                await page.wait_for_function('document.activeElement?.dataset.testid==="dj-draft-edit"')
                assert await edit.is_visible() and len(calls)==3
                assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length")==0
            await trace.scroll_into_view_if_needed()
            if await trace.get_attribute('aria-expanded')!='true':await trace.click()
            search=trace.locator('..').get_by_test_id('dj-search-results-1')
            await search.wait_for()
            if await search.get_attribute('aria-expanded')!='true':await search.click()
            batch=page.get_by_test_id('dj-search-detail-1')
            await batch.get_by_text(NAMES[4],exact=True).wait_for()
            for n in NAMES: assert await batch.get_by_text(n,exact=True).count()==1
            assert len(calls)==3
            await search.click()
            await page.get_by_text('Đã chuẩn bị 5 bài',exact=True).wait_for()
            assert 'jazz with rain' not in await trace.inner_text()
            await page.screenshot(path=out/f'{suffix}-steps.png')
            await page.get_by_test_id('dj-mix-tracklist').click();await page.get_by_text(NAMES[4],exact=True).wait_for()
            await page.get_by_test_id('dj-mix-options').click();await page.get_by_test_id('dj-mix-save').click()
            await page.get_by_text('Đã tạo playlist gồm 5 bài.',exact=True).wait_for()
            assert len(calls)==3 and await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length")==1
            # The receipt points at a particular approved Library object, not the most recent or same-name row.
            link=page.get_by_test_id('dj-open-saved-playlist')
            receipt=await page.evaluate("""() => JSON.parse(localStorage.getItem('@holysic/ai/ai_dj_sessions_v1'))[0].turns.find(t=>t.playlistReceipt).playlistReceipt""")
            assert set(receipt)=={'id','count','createdAt','status','publicCopyV1'} and receipt['status']=='saved'
            assert re.fullmatch(r'v1:[0-9a-f]{64}',receipt['publicCopyV1']), 'Expected only the local provenance digest, no track details'
            await page.reload();await page.get_by_label('Nói với AI DJ',exact=True).click();await link.wait_for()
            await page.evaluate("""id=>{const k='@holysic/playlists_v1',rows=JSON.parse(localStorage.getItem(k)),pl=rows.find(p=>p.id===id);
              localStorage.setItem(k,JSON.stringify([{...pl,id:'newer-same-title',tracks:[],trackIds:[]},{...pl,name:'DJ fixture renamed',updatedAt:pl.updatedAt+5}]));}""",receipt['id'])
            await link.click();await page.get_by_text('DJ fixture renamed',exact=True).first.wait_for()
            await page.reload();await page.get_by_label('Nói với AI DJ',exact=True).click();await link.wait_for()
            await page.evaluate("""id=>{const k='@holysic/playlists_v1';localStorage.setItem(k,JSON.stringify(JSON.parse(localStorage.getItem(k)).filter(p=>p.id!==id)));}""",receipt['id'])
            await link.click();await page.get_by_text('Không tìm thấy playlist này trong Thư viện.',exact=True).wait_for()
            assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).map(p=>p.id)")==['newer-same-title']
            assert len(calls)==3 and not errors,errors
            print('PASS exact saved playlist after reload/rename, same-title decoy ignored, deleted result not recreated; no extra model requests')
            print('PASS',suffix,'2 host steps, 5→2→5 tracks, 3 provider requests, only named action saved 1 playlist; composer in viewport')
        finally:release.set();await browser.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--out',type=Path,required=True);a.add_argument('--chromium');a.add_argument('--before',action='store_true');a.add_argument('--leave',action='store_true',help='Close Chat during discovery; reopen the completed turn');a.add_argument('--width',type=int,default=390);a.add_argument('--height',type=int,default=720);a.add_argument('--scale',type=float,default=1);a.add_argument('--folio',action='store_true');a.add_argument('--revised',action='store_true')
    k=a.parse_args();asyncio.run(run(k.export,k.chromium,k.out,k.before,k.width,k.height,k.scale,k.leave,k.folio,k.revised))
