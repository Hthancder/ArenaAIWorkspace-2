"""R28. No live requests: intercepted Chat Completions, Apple mock, three simulated days on one device."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,parse_qs,unquote
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_collaborative_revision_smoke import HEAD,tool,SEARCH,PROPOSE
RHY='@holysic/ai/miu_rhythm_v1'
LIB='@holysic/playlists_v1'
MAIN='Soạn cho mình 5 bài chill.'
VOICE='Kể mình nghe về nhạc thính phòng.'
SONGS=['Dưới mái hiên','Gió qua thềm','Mưa trên phố cũ','Nắng ven sông','Bản nhạc cuối ngày']
BANDS=['Hạ An','Mộc','Thành An','Làn Mây','Minh Dương']
async def run(br,root,width,out,video,mode):
    vp=dict(width=width,height=844)
    ctx=await br.new_context(viewport=vp,service_workers='block',timezone_id='Asia/Ho_Chi_Minh',
       **(dict(record_video_dir=str(video),record_video_size=vp) if video else {}))
    data=seed();data.pop(KEY,None);data[LIB]=[]
    data.setdefault('@holysic/preferences_v1',{})['enabledModules']={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False}
    if width==320:data['@holysic/preferences_v1'].update(themeMode='light',motionFx='off')
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v))")
    await ctx.add_init_script("""const epoch=Date; const ahead=+(sessionStorage.getItem('simDays')||0)*86400000; window.Date=class extends epoch{
       constructor(...args){if(args.length)super(...args);else super(epoch.now()+ahead)} static now(){return epoch.now()+ahead} };""")
    errors=[];requests=[];media=[]
    day=0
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
                rows=[{'trackId':27501+i+(6000 if day==2 and i==2 else 0),'trackName':SONGS[i],'artistName':BANDS[i],
                    'collectionName':'Live' if day==2 and i==2 else 'Tập '+str(i+1),
                    'artistId':28100+i,'trackTimeMillis':120000,'kind':'song','wrapperType':'track','previewUrl':'https://fixture.invalid/s.mp3'} for i in range(5)] if term=='chill' else []
                return await r.fulfill(headers=HEAD,json={'results':rows,'resultCount':len(rows)})
            if u.hostname=='dj.invalid':
                body=r.request.post_data_json;msgs=body['messages'];q=[m['content'] for m in msgs if m['role']=='user'][-1]
                packed=json.dumps(body,ensure_ascii=False)
                for forbidden in ['miu_rhythm','publicCopyV1','pl-dj-chat','Học từ cách bạn chọn','Dấu lựa chọn']:
                    assert forbidden not in packed,packed
                requests.append(packed)
                if MAIN not in q:
                    reply='Nhạc thính phòng thường dành cho một nhóm nhỏ. Bạn có thể thử một bản tứ tấu dây.' if 'Tóm gọn' not in q else 'Bắt đầu với tứ tấu dây nhé.'
                    payload={'choices':[{'finish_reason':'stop','message':{'content':reply}}]}
                else:
                    steps=[json.loads(m['content']) for m in msgs if m['role']=='tool']
                    if not steps:payload=tool(len(requests),SEARCH,{'queries':['chill']})
                    elif len(steps)==1:
                        tracks=steps[0]['result']['tracks'];assert len(tracks)==5
                        payload=tool(len(requests),PROPOSE,{'trackIds':[s['id'] for s in tracks],'note':''})
                    else:
                        payload={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Mình đã chọn năm bài cho bạn.','searched':True,'toolCallCount':2})}}]}
                return await r.fulfill(headers=HEAD,json=payload)
            if u.hostname=='fixture.invalid':media.append(u.path)
            return await r.abort()
        except Exception as ex:
            errors.append(repr(ex));return await r.fulfill(status=500,headers=HEAD,body='Fixture rejected')
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(7000)
    p.on('pageerror',lambda exc:errors.append(str(exc)))
    by=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True)
    async def snap(name,at=None):
        if at:await by(at).evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})")
        await p.wait_for_timeout(700 if video else 220)
        if out:await p.screenshot(path=str(out/f'{width}-{mode}-{name}.png'))
        assert (await p.evaluate("document.documentElement.scrollWidth<=innerWidth"))
    async def bigtext(wrapper,at,name):
        if width!=320:return
        await by(wrapper).evaluate("""root=>{
          const all=[...root.querySelectorAll('[dir=auto]')].map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);
          for(const [e,f] of all){e.style.setProperty('font-size',2*f+'px','important');e.style.setProperty('line-height','1.24','important');}
        }""")
        await snap(name,at)
        clipped=await by(wrapper).evaluate("""root=>[...root.querySelectorAll('[dir=auto]')].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>[e.textContent.slice(0,36),e.clientWidth,e.scrollWidth])""")
        assert not clipped,clipped
        await by(wrapper).evaluate("""root=>{for(const e of root.querySelectorAll('[dir=auto]')){e.style.removeProperty('font-size');e.style.removeProperty('line-height');}}""")
    async def get(k):return await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",k)
    async def go():
        skip=p.get_by_text('Bỏ qua',exact=True)
        open_=label('Nói với AI DJ')
        await skip.or_(open_).first.wait_for()
        if await skip.is_visible():await skip.click()
        await open_.click();await label('Tin nhắn cho DJ').wait_for()
    async def nextday(i):
        nonlocal day
        day=i;await p.evaluate("d=>sessionStorage.setItem('simDays',d)",i)
        await p.reload();await go();await label('Cuộc trò chuyện mới').click()
    async def setup():
        await by('dj-context-menu').click();await label('Cài đặt AI & Quyền riêng tư').click()
        await by('ai-settings-door-memory').click();await by('miu-rhythm-toggle').wait_for()
    async def send(text):
        await label('Tin nhắn cho DJ').fill(text);await label('Gửi').click()
        if text==MAIN:
            await by('dj-mix-card').wait_for()
            if not await by('dj-draft-edit').is_visible():await by('dj-mix-options').click()
            await by('dj-draft-edit').click()
        else:await label('Tuỳ chọn câu trả lời').first.wait_for()
    try:
        await p.goto('https://holysic.test/');await go();await setup()
        assert not requests and not await get(RHY)
        await by('miu-rhythm-toggle').click()
        await by('miu-rhythm-details').wait_for()
        if mode=='voice':
            await by('miu-rhythm-details').click();await by('miu-rhythm-adapt').click()
            await by('miu-rhythm-local').wait_for()
        await by('dj-settings-return').click();await label('Tin nhắn cho DJ').wait_for()
        assert not requests
        for n in range(2):
            if n:await nextday(n)
            if mode=='voice':
                await send(VOICE);await label('Tuỳ chọn câu trả lời').last.click()
                await label('Tóm gọn').click();await p.wait_for_timeout(150)
                assert len(requests)==n*2+1
                await label('Gửi').click()
                await p.get_by_text('Bắt đầu với tứ tấu dây nhé.',exact=True).first.wait_for()
            else:
                await send(MAIN)
                assert not await by('miu-echo').count()
                await by('dj-pick-0').click();await by('dj-pick-2').click()
                if n==0:await snap('selection','dj-collab-board')
                await by('dj-save-selection').click()
                await by('dj-edit-saved-copy').wait_for()
            await p.wait_for_function("([k,n])=>JSON.parse(localStorage.getItem(k))?.marks?.length===n",arg=[RHY,n+1])
            record=await get(RHY)
            assert all('pick' in row if mode!='voice' else 'pick' not in row for row in record['marks'])
            assert not any(t in json.dumps(record,ensure_ascii=False) for t in [MAIN,VOICE,SONGS[0],'pl-dj-chat','holysic.test'])
        await nextday(2)
        await setup();await by('miu-rhythm-details').click();await snap('evidence','miu-rhythm-group-'+('voice' if mode=='voice' else 'save'))
        await bigtext('miu-rhythm','miu-rhythm-group-'+('voice' if mode=='voice' else 'save'),'evidence-2x')
        await by('dj-settings-return').click()
        if mode=='voice':
            await send(VOICE)
            assert 'one meaningful distinction' not in requests[-1]
            assert 'Lead with one usable pick' in requests[-1],requests[-1][:1800]
            await snap('adapted')
            await setup();await by('miu-rhythm-details').click();await by('miu-rhythm-voice').click()
            await label('Học lại').first.wait_for();assert not (await get(RHY))['marks']
            await by('dj-settings-return').click()
            await label('Cuộc trò chuyện mới').click();await send(VOICE)
            assert 'Lead with one usable pick' not in requests[-1]
        else:
            assert len(requests)==6 and len(await get(LIB))==2
            await send(MAIN);await by('miu-echo').wait_for()
            assert 'Chọn 1 bản trùng' in await by('miu-echo').inner_text()
            assert 'Trùng bản thu' in await by('dj-pick-0').inner_text()
            assert 'Trùng bản thu' not in await by('dj-pick-2').inner_text()
            await snap('echo','miu-echo')
            await bigtext('dj-collab-board','miu-echo','echo-2x')
            await by('miu-echo-rest').click()
            await expect(by('dj-selected-count')).to_have_text('Đã chọn 4/5')
            await snap('selected','dj-collab-board')
            await by('miu-echo-clear').click();await by('miu-echo-same').click()
            await expect(by('dj-selected-count')).to_have_text('Đã chọn 1/5')
            count=len(requests)
            second=await ctx.new_page();await second.goto('https://holysic.test/')
            await second.evaluate("k=>{const xs=JSON.parse(localStorage.getItem(k));xs[0].name='Bản thay đổi';localStorage.setItem(k,JSON.stringify(xs))}",LIB)
            await by('miu-echo').wait_for(state='detached')
            await expect(by('dj-selected-count')).to_have_text('Đã chọn 0/5')
            assert len(await get(LIB))==2 and len(requests)==count and not media
            await snap('invalidated','dj-collab-board')
        assert not errors,errors
        print(f'PASS {mode} · {width}px · {day+1} simulated days · {len(requests)} intercepted calls, no live requests.',flush=True)
    except Exception:
        print('FAIL',day,mode,len(requests),errors,(await p.locator('body').inner_text())[-1400:],await get(RHY),flush=True)
        if out:await p.screenshot(path=str(out/'failed.png'))
        raise
    finally:await ctx.close()
async def main():
    a=argparse.ArgumentParser();a.add_argument('root',type=Path);a.add_argument('--chromium');a.add_argument('--out',type=Path)
    a.add_argument('--video',type=Path);a.add_argument('--width',type=int,default=390);a.add_argument('--mode',choices=['voice','echo','both'],default='both')
    opts=a.parse_args()
    if opts.out:opts.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as f:
        br=await f.chromium.launch(executable_path=opts.chromium,args=['--disable-gpu','--no-sandbox'])
        for mode in (['echo','voice'] if opts.mode=='both' else [opts.mode]):
            await run(br,opts.root.resolve(),opts.width,opts.out,opts.video,mode)
        await br.close()
if __name__=='__main__':asyncio.run(main())
