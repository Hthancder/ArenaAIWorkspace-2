"""Real Home -> Chat, one user message, controlled catalogue/provider, no live sources."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import urlsplit, unquote, parse_qs
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY
SEARCH='dj-search-catalogue'
PROPOSE='dj-propose-queue'

async def scenario(br,root,complete,wording=None,target=3):
    ctx=await br.new_context(viewport={'width':320,'height':760},service_workers='block')
    data=seed();data.pop(KEY,None)
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    bodies=[];queries=[];errors=[];terms=['night jazz','nu jazz']
    hdr={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'}
    def call(name,args):
        return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':'k'+str(len(bodies)),'type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}
    def answer():
        return {'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Miu đã thêm toàn bộ vào hàng chờ.','searched':True,'toolCallCount':4})}}]}
    def row(i,n,a,aid=None):
        return {'wrapperType':'track','kind':'song','trackId':i,'trackName':n,'artistName':a,'trackTimeMillis':178000,**({'artistId':aid} if aid else {})}
    first=[row(87101,'First Light','Tide',8111),row(87102,'Second Light','Alternate Tide',8111),row(87103,'Paper Moon','Tide',8112),row(87104,'Unresolved','Loose credit'),row(87105,'Guests','O & K',8113)]
    second=[row(87106,'Late Evening','Reed',8114)] if complete else [row(87108,'Same Again','Alternate Tide',8111)]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=hdr)
        if u.hostname=='itunes.apple.com':
            q=parse_qs(u.query).get('term',[''])[0];rows=first if q==terms[0] else second if q==terms[1] else []
            if q in terms: queries.append(q)
            return await r.fulfill(headers=hdr,json={'resultCount':len(rows),'results':rows})
        if u.hostname=='dj.invalid' and u.path=='/v1/chat/completions':
            body=r.request.post_data_json;bodies.append(body);log=[json.loads(m['content']) for m in body['messages'] if m['role']=='tool']
            if not log: payload=call(SEARCH,{'queries':[terms[0]]})
            elif complete:
                if len(log)==1:
                    payload=call('dj-inspect-selection',{'trackIds':[x['id'] for x in log[0]['result']['tracks']]})
                elif len(log)==2:
                    check=log[1]['result']
                    assert check['status']=='checked' and check['repeatedArtist'] and check['unverifiedArtist']
                    payload=call(SEARCH,{'queries':[terms[1]]})
                elif len(log)==3:
                    check=log[1]['result']
                    excluded=set(check['repeatedArtist']+check['unverifiedArtist'])
                    candidates=log[0]['result']['tracks']+log[2]['result']['tracks']
                    payload=call(PROPOSE,{'trackIds':[x['id'] for x in candidates if x['id'] not in excluded],'note':''})
                else:payload=answer()
            elif len(log)==1: payload=call(PROPOSE,{'trackIds':[x['id'] for x in log[-1]['result']['tracks']],'note':'Miu đã thêm toàn bộ vào hàng chờ.'})
            elif len(log)==2: payload=call(SEARCH,{'queries':[terms[1]]})
            elif len(log)==3: payload=call(PROPOSE,{'trackIds':[x['id'] for x in log[-1]['result']['tracks']],'note':'Miu đã thêm toàn bộ vào hàng chờ.'})
            else:payload=answer()
            return await r.fulfill(headers=hdr,json=payload)
        return await r.abort()
    await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(16000);p.on('pageerror',lambda e:errors.append(str(e)))
    try:
        await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_label('Nói với AI DJ',exact=True).click()
        music="Object.fromEntries(Object.entries(localStorage).filter(([k])=>/queue|playlists|liked_tracks|listening_history/.test(k)))"
        before=await p.evaluate(music);q=wording or ('Tìm đúng 3 bài jazz, mỗi bài một nghệ sĩ; tìm night jazz hoặc nu jazz.' if complete else 'Cho mình đúng 3 bài của 3 nghệ sĩ khác nhau, night jazz hoặc nu jazz.')
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(q);await p.get_by_label('Gửi',exact=True).click()
        await p.get_by_text('Đã xác minh '+('3' if complete else '2')+f'/{target} bài',exact=False).wait_for()
        await p.get_by_text('First Light',exact=True).wait_for();await p.get_by_text('Paper Moon',exact=True).wait_for()
        if complete:
            # The compact card initially mounts two tracks. Expand before checking slot 3.
            await p.get_by_test_id('dj-mix-tracklist').click()
            await p.get_by_text('Late Evening',exact=True).wait_for()
        else:await p.get_by_text(f'Còn thiếu {target-2} nghệ sĩ',exact=False).wait_for()
        assert not await p.get_by_text('Second Light',exact=True).count() and not await p.get_by_text('Unresolved',exact=True).count()
        assert not await p.get_by_text('Miu đã thêm toàn bộ vào hàng chờ.',exact=True).count()
        assert queries==terms and 5<=len(bodies)<=7 and not errors,(queries,len(bodies),errors)
        assert before==await p.evaluate(music)
        assert not any(x in json.dumps(bodies) for x in ['itunes-871','artistId','streamUrl','artworkUrl'])
        tools={f['function']['name']:f['function'] for f in bodies[0]['tools']}
        assert 'temporary' in tools[PROPOSE]['parameters']['properties']['trackIds']['description'] and tools[PROPOSE]['parameters']['additionalProperties']==False
        await p.get_by_label('Đóng',exact=True).click();await p.get_by_label('Nói với AI DJ',exact=True).click()
        await p.get_by_text('Đã xác minh '+('3' if complete else '2')+f'/{target} bài',exact=False).wait_for()
        assert queries==terms and before==await p.evaluate(music)
        model_calls=len(bodies)
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Danh sách vừa gợi ý dài bao lâu?');await p.get_by_label('Gửi',exact=True).click()
        await p.get_by_text(('3 bài dài tổng cộng 8:54' if complete else '2 bài dài tổng cộng 5:56'),exact=False).wait_for()
        await p.get_by_test_id('dj-context-menu').click()
        assert 'Đã kiểm tra trên thiết bị' in await p.get_by_test_id('dj-chat-disclosure').inner_text()
        assert len(bodies)==model_calls and queries==terms and before==await p.evaluate(music), 'duration-only follow-up remained local'
        print('PASS real Chat',f'{3 if complete else 2}/{target}',len(bodies),'model fixture requests')
    finally:await ctx.close()
async def run(root,exe):
    async with async_playwright() as pw:
        br=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
        try:
            await scenario(br,root.resolve(),True);await scenario(br,root.resolve(),False)
            await scenario(br,root.resolve(),False,'Can I have three songs by three different artists? Try night jazz or nu jazz.')
            await scenario(br,root.resolve(),False,'Cho mình mười ba bài của mười ba nghệ sĩ khác nhau, night jazz hoặc nu jazz.',13)
            await scenario(br,root.resolve(),False,'Give me twenty-three songs by twenty-three different artists; try night jazz or nu jazz.',23)
        finally:await br.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');args=ap.parse_args();asyncio.run(run(args.export,args.chromium))
