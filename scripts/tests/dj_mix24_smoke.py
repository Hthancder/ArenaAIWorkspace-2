"""Home -> DJ -> failed fit -> more tracks -> exact fit -> positional follow-up -> save once.
Both provider protocols; all network intercepted and all media blocked."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit,parse_qs
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

SEARCH,FIT,PREV,PROPOSE='dj-search-catalogue','dj-fit-selection','dj-last-proposal','dj-propose-queue'
LIST='@holysic/playlists_v1'
END='@holysic/ai/custom_provider_v1'
HEADER={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS'}
Q='Tìm đúng 3 bài jazz, mỗi bài một nghệ sĩ, tổng 9 phút. Khép lại bằng Mưa (Live). Thử night jazz hoặc nu jazz.'
FOLLOW='Giữ bản live ở vị trí 3 làm bài mở đầu. Chọn lại 2 bài từ bản nháp, tổng 5 phút 40 giây.'
NAMES=['Đèn bên cửa sổ','Trăng nghiêng','Mưa (Live)','Mưa (Studio)','Gió đêm','Mây về']
def row(i):
    seconds=[200,145,210,200,None,130][i]
    return dict(trackId=99941+i,trackName=NAMES[i],artistName=['Minh An','Minh An','Vân','Vân','Sol','Anh Kha'][i],
        artistId=[811,811,812,812,813,814][i],collectionName=['Đêm xanh','Đêm xanh','Tại phòng trà','Mùa mưa','Mờ xa','Hạt nắng'][i],
        trackTimeMillis=seconds*1000 if seconds else None,wrapperType='track',kind='song',previewUrl='https://media.invalid/track.m4a')

async def scenario(br,root,width,out,mode):
    resp=width==320
    ctx=await br.new_context(viewport={'width':width,'height':740 if resp else 844},timezone_id='Asia/Ho_Chi_Minh',
                             device_scale_factor=2,service_workers='block')
    d=seed();d.pop(KEY);d[LIST]=[]
    d[END]['apiFormat']='responses' if resp else 'chat_completions'
    d.setdefault('@holysic/preferences_v1',{})['enabledModules']={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False}
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(d)+"))localStorage.setItem(k,JSON.stringify(v))")
    errors=[];media=[];queries=[];calls=[];offered=[];codes={};matched=asyncio.Event();release=asyncio.Event()
    def call(name,args):
        i='t'+str(len(calls));fn={'name':name,'arguments':json.dumps(args)}
        if resp:return {'status':'completed','output':[dict(type='function_call',call_id=i,**fn)]}
        return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[dict(id=i,type='function',function=fn)]}}]}
    def answer():
        text=json.dumps({'reply':'MODEL FALSE CLAIM ⟪dj:happy⟫','searched':False,'toolCallCount':0})
        if resp:return {'status':'completed','output':[{'type':'message','role':'assistant','content':[{'type':'output_text','text':text}]}]}
        return {'choices':[{'finish_reason':'stop','message':{'content':text}}]}
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADER)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query).get('term',[''])[0]
                if q in ('night jazz','nu jazz'):queries.append(q)
                items=list(range(5)) if q=='night jazz' else [5] if q=='nu jazz' else []
                return await r.fulfill(headers=HEADER,json={'results':[row(i) for i in items],'resultCount':len(items)})
            if u.hostname=='media.invalid':media.append(u.path)
            if u.hostname!='dj.invalid':return await r.abort()
            body=r.request.post_data_json;s=json.dumps(body,ensure_ascii=False)
            assert u.path==('/v1/responses' if resp else '/v1/chat/completions')
            assert not any(x in s for x in ('itunes-999','streamUrl','media.invalid','artistId','Keep instrumental picks','approved-list'))
            msgs=body['input' if resp else 'messages']
            logs=[json.loads(m['output' if resp else 'content']) for m in msgs if m.get('type')=='function_call_output' or m.get('role')=='tool']
            last=logs[-1].get('result') if logs else None
            tools={x['name'] if resp else x['function']['name'] for x in body.get('tools',[])}
            follow=FOLLOW in s
            calls.append((follow,list(tools),last))
            if not logs:
                assert FIT not in tools,tools
                if follow:
                    assert PREV in tools,tools
                    payload=call(PREV,{'view':'positions','positions':[3,2]})
                else:payload=call(SEARCH,{'queries':['night jazz']})
            elif follow:
                if len(logs)==1:
                    assert last['total']==3 and [x['position'] for x in last['tracks']]==[3,2] and [x['title'] for x in last['tracks']]==[NAMES[2],NAMES[5]],last
                    h=[t['id'] for t in last['tracks']]
                    payload=call(FIT,dict(trackIds=h[::-1],count=2,minSeconds=340,maxSeconds=340,distinctArtists=False,pins=[{'id':h[0],'position':1}]))
                elif len(logs)==2:
                    assert last['status']=='matched' and last['seconds']==340 and last['positions']==[1],last
                    payload=call(PROPOSE,{'trackIds':last['trackIds'],'note':''})
                else:
                    assert last['accepted'];offered.append(last['trackCount']);payload=answer()
            elif logs[-1]['tool']==SEARCH:
                assert FIT in tools,tools
                codes.update({t['title']:t['id'] for t in last['tracks']})
                payload=call(FIT,dict(trackIds=[codes[n] for n in NAMES if n in codes],count=3,minSeconds=540,maxSeconds=540,
                     distinctArtists=True,pins=[{'id':codes[NAMES[2]],'position':3}]))
            elif logs[-1]['tool']==FIT:
                if len(logs)==2:
                    assert last['status']=='no_fit',last
                    payload=call(SEARCH,{'queries':['nu jazz']})
                else:
                    assert last=={'status':'matched','seconds':540,'distinctArtists':True,'positions':[3],
                        'trackIds':[codes[NAMES[i]] for i in (0,5,2)]},last
                    matched.set()
                    if mode=='stop':await release.wait()
                    payload=call(PROPOSE,{'trackIds':last['trackIds'],'note':''})
            else:
                assert last['accepted'] and last['trackCount']==3,last
                offered.append(last['trackCount']);payload=answer()
            return await r.fulfill(headers=HEADER,json=payload)
        except Exception as e:
            if not(mode=='stop' and release.is_set()):errors.append(repr(e))
            try:return await r.fulfill(status=500,headers=HEADER,body='Stub mismatch')
            except Exception:return
    await ctx.route('**/*',route);p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(15000);p.set_default_navigation_timeout(40000)
    by=p.get_by_test_id
    async def send(q):
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await p.get_by_label('Gửi',exact=True).click()
    async def snap(tag,element=None):
        if element:await element.evaluate("el=>el.scrollIntoView({block:'center'})")
        await p.wait_for_timeout(400)
        assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if out:
            out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=out/f'{tag}-{width}.png')
    music="Object.fromEntries(Object.entries(localStorage).filter(([k])=>/queue|liked_tracks|listening_history/.test(k)))"
    lists="JSON.parse(localStorage.getItem('@holysic/playlists_v1'))"
    try:
        await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        before=await p.evaluate(music);await send(Q)
        if mode=='stop':
            await asyncio.wait_for(matched.wait(),15);await by('dj-stop-run').click();release.set()
            await by('dj-stop-run').wait_for(state='detached');await p.wait_for_timeout(450)
            assert not offered and not await by('dj-mix-card').count() and not await p.evaluate(lists)
            assert before==await p.evaluate(music) and not errors and not media,(errors,media)
            print('PASS Stop after fit: no preview, playlist, media, queue mutation or provider replay');return
        card=by('dj-mix-card').first;await card.wait_for();await card.get_by_test_id('dj-mix-tracklist').click()
        await p.get_by_text('Đã xếp 3 bài của 3 nghệ sĩ trong 9:00',exact=False).wait_for()
        await snap('preview',card);text=await card.inner_text()
        await by('dj-miu-review').wait_for()
        assert text.index(NAMES[0])<text.index(NAMES[5])<text.index(NAMES[2]) and NAMES[3] not in text,text
        assert await card.get_by_test_id('dj-held-slot-2').count()==1
        await card.get_by_test_id('dj-draft-edit').click()
        assert await by('dj-pick-2').get_attribute('aria-checked')=='true'
        assert await p.get_by_role('checkbox',checked=True).count()==1
        await by('dj-pick-2').click();assert await p.get_by_role('checkbox',checked=True).count()==0
        await by('dj-draft-close').click()
        receipt=by('dj-tool-receipt').first
        assert 'Có bước chưa xong' not in await receipt.inner_text()
        if await receipt.get_attribute('aria-expanded')!='true':await receipt.click()
        await p.get_by_text('3 bài · 9:00 · giữ 1 vị trí',exact=True).wait_for()
        await p.get_by_text('Chưa có tổ hợp phù hợp',exact=True).wait_for()
        await snap('steps',p.get_by_text('Chưa có tổ hợp phù hợp',exact=True))
        await receipt.click()
        assert not await p.evaluate(lists) and before==await p.evaluate(music)
        await send(FOLLOW)
        await by('dj-mix-card').nth(1).wait_for()
        second=by('dj-mix-card').nth(1);txt=await second.inner_text()
        assert txt.index(NAMES[2])<txt.index(NAMES[5]) and '5:40' in txt,txt
        assert queries==['night jazz','nu jazz'] and offered==[3,2] and len(calls)==10,(queries,offered,calls)
        assert not await p.evaluate(lists) and before==await p.evaluate(music)
        assert await second.get_by_test_id('dj-held-slot-0').count()==1
        await snap('refined',second)
        await second.get_by_test_id('dj-mix-options').click()
        save=second.get_by_test_id('dj-mix-save')
        await save.evaluate("el=>{el.click();el.click()}")
        await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playlists_v1')).length===1")
        await p.wait_for_timeout(250)
        lib=await p.evaluate(lists)
        assert len(lib)==1 and [t['id'] for t in lib[0]['tracks']]==['itunes-99943','itunes-99946'],lib
        assert 'MODEL FALSE CLAIM' not in await p.locator('body').inner_text()
        assert before==await p.evaluate(music) and not errors and not media,(errors,media)
        await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).click()
        assert len(calls)==10 and not media and queries==['night jazz','nu jazz'] and lib==await p.evaluate(lists)
        print('PASS',width,'Responses' if resp else 'Chat Completions','two queries, no-fit + retry, 9:00 exact, 3→1 pin, 5:40 exact, double Save once after reload')
    except Exception:
        print('DEBUG',width,mode,errors,queries,calls,(await p.locator('body').inner_text())[-800:])
        raise
    finally:
        release.set();await ctx.close()

async def run(args):
    async with async_playwright() as pw:
        br=await pw.chromium.launch(executable_path=args.chromium,args=['--no-sandbox'])
        try:
            for w in [390,320]:await scenario(br,args.export.resolve(),w,args.out,'save')
            await scenario(br,args.export.resolve(),390,args.out,'stop')
        finally:await br.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    asyncio.run(run(ap.parse_args()))
