"""R34: a later list, a lost answer and a failed local commit require different repairs.
Drive the compiled app. All media, account, storage and remote answers use test fixtures."""
import asyncio,argparse,json,mimetypes
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,unquote
from playwright.async_api import async_playwright,expect
from dj_agent31_audit import (fixture,SETTINGS,QUEUE,KEY,PREF,HOST,HEADERS,SEARCH,PROPOSE,
                         NOW,LIBRARY,JOBS,contract,correlated,tool_frames,PRIVATE)
from dj_room32_smoke import hit
from dj_agent29_smoke import PROVIDER,MEM
OLDER='night jazz'
NEWER='dawn jazz'
TAKE='Lấy bài thứ 3 rồi bài thứ 1, đúng thứ tự đó.'
REC='Đây là những bản thu vừa tìm được.'
DONE='Theo mình, Góc trời bản Live đáng nghe trước.'
CHOICES=('twins','second','discard','choose-stale','multiple','fixed','wrong','contradict','ambiguous','compact','landscape')
RECOVERY=('drop','deny','switch','cold','stopped','bad','mix','no-repeat','after-preview','second-drop','false-write','two-reads')
SAVES=('quota','silent','stale-save','lost','quota-revoke')
def row(i,batch):
    t=hit(i)
    if batch==NEWER:
        t.update(trackId=t['trackId']+1000,collectionName='Studio mới' if i==2 else 'Ban mai')
        if i not in (0,2):t.update(trackName='Trời sáng '+str(i))
    return t

async def case(browser,root,out,mode,resp,before,film=None):
    tag=mode+('-responses' if resp else '-chat')
    data=fixture('read-search',resp)
    if mode=='compact':data[PROVIDER].update(compactTools=True)
    ctx=await browser.new_context(viewport=dict(width=740 if mode=='landscape' else 320 if resp else 390,height=320 if mode=='landscape' else 844),service_workers='block',
        timezone_id='Asia/Ho_Chi_Minh',device_scale_factor=2 if film else 1,reduced_motion='no-preference' if film else 'reduce')
    await ctx.add_init_script("""if(!localStorage.getItem('ready34')){
      localStorage.setItem('ready34','1');
      for(const [k,v] of Object.entries("""+json.dumps(data)+"""))localStorage.setItem(k,JSON.stringify(v));}
      window.writes=0;window.fault='';window.playCount=0
      const setter=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){
        if(window.fault&&k===('"""+KEY+"""')&&v.includes('"""+REC+"""')){
          ++window.writes;if(window.fault==='silent')return;
          if(window.fault==='lost')setter.apply(this,arguments);
          throw new DOMException('Synthetic disk error','QuotaExceededError')}
        return setter.apply(this,arguments)
      };
      const play34=HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play=function(){++window.playCount;return play34.apply(this,arguments)}
    """)
    p=await ctx.new_page();p.set_default_timeout(10500)
    await p.clock.install(time=NOW)
    tid=p.get_by_test_id;label=lambda s:p.get_by_label(s,exact=True)
    sent=[];queries=[];bodies=[];previous=[];errs=[];events=[];stalled=asyncio.Event();release=asyncio.Event()
    p.on('pageerror',lambda e:errs.append(e.stack or str(e)))
    g='';message=''
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True);await p.wait_for_timeout(350)
            await p.screenshot(path=out/(tag+'-'+name+'.png'),animations='allow' if film else 'disabled')
        if film:await p.wait_for_timeout(1250)
    async def finish(n):
        for _ in range(120):
            if (len(sent)>n or n<0) and not await tid('dj-stop-run').count():break
            await p.wait_for_timeout(95)
        await p.wait_for_timeout(360)
        assert (n<0 or len(sent)>n) and not await tid('dj-stop-run').count() and not errs,(n,len(sent),errs)
    async def start(text):
        nonlocal message
        message=text
        f=label('Tin nhắn cho DJ');await f.fill(text);await p.wait_for_timeout(160)
        if not await f.input_value():await f.fill(text)
        n=len(sent);await label('Gửi').click()
        return n
    async def post(text):
        await finish(await start(text))
    async def say(r,v):
        msg=json.dumps(dict(reply=v,searched=not g,toolCallCount=1),ensure_ascii=False)
        payload=dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=msg)])]) if resp else dict(
            choices=[dict(finish_reason='stop',message=dict(role='assistant',content=msg))])
        await r.fulfill(headers=HEADERS,json=payload)
    async def action(r,cid,tool,args):
        events.append(tool)
        await r.fulfill(headers=HEADERS,content_type='text/event-stream',body=tool_frames([(cid,tool,args)],resp,True))
    async def route(r):
        try:
            req=r.request;u=urlsplit(req.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if req.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
            if u.hostname=='itunes.apple.com':
                q=parse_qs(u.query).get('term',[''])[0].lower()
                if q not in (OLDER,NEWER):return await r.abort()
                queries.append(q)
                return await r.fulfill(headers=HEADERS,json={'results':[row(i,q) for i in range(5)]})
            if u.hostname!='dj.invalid':
                assert req.method!='POST',u.hostname
                return await r.abort()
            b=req.post_data_json;sent.append(b);txt=json.dumps(b,ensure_ascii=False);bodies.append(txt)
            assert len(sent)<14 and all(x not in txt for x in [PRIVATE,'itunes-9303','itunes-10303','device-','demo-2.m4a','private-queue-id-'])
            trace=correlated(b,resp)
            if g=='resolve':
                names=contract(b,resp,mode=='compact')
                if 'take' not in trace:
                    if 'dj-last-proposal' not in names:return await say(r,'Anh chỉ rõ danh sách giúp mình nhé.')
                    return await action(r,'take','dj-last-proposal',dict(view='positions',positions=[3,1]))
                rows=trace['take']['result']['tracks']
                if 'mix' not in trace:
                    previous.append([(t.get('position'),t.get('album')) for t in rows])
                    ids=[t['id'] for t in rows]
                    if mode=='fixed':ids.reverse()
                    if mode in ('wrong','contradict'):ids[1]='t999'
                    return await action(r,'mix',PROPOSE,dict(trackIds=ids,note=''))
                if mode in ('fixed','wrong') and 'redo' not in trace:
                    assert trace['mix'].get('error') or not trace['mix'].get('result',{}).get('accepted',True),trace['mix']
                    return await action(r,'redo',PROPOSE,dict(trackIds=[t['id'] for t in rows],note=''))
                return await say(r,'Miu đã thêm hai bài vào hàng chờ.' if mode=='contradict' else 'Hai bản này đứng theo thứ tự anh chọn.')
            if g=='finish':
                assert not b.get('tools') and not trace
                assert 'Góc trời' in txt and 'Live' in txt and 'Màu chiều' in txt
                if mode=='second-drop' and len(sent)<4:return await r.fulfill(status=502,headers=HEADERS,json={})
                if mode=='false-write':return await say(r,'Miu đã thêm 5 bài vào hàng chờ cho anh rồi.')
                return await say(r,DONE)
            if not trace:
                return await action(r,'find',SEARCH,dict(queries=[NEWER if NEWER in message and mode!='multiple' else OLDER]))
            assert len(trace['find']['result']['tracks'])==5,trace
            if mode=='multiple' and 'find2' not in trace:
                return await action(r,'find2',SEARCH,dict(queries=[NEWER]))
            if mode in RECOVERY:
                if mode=='after-preview' and 'draft' not in trace:
                    ids=[x['id'] for x in trace['find']['result']['tracks']]
                    return await action(r,'draft',PROPOSE,dict(trackIds=[ids[2],ids[0]],note=''))
                if mode=='two-reads' and 'check' not in trace:
                    return await action(r,'check','dj-inspect-selection',dict(trackIds=['t3','t1']))
                if mode=='mix' and 'remember' not in trace:
                    return await action(r,'remember','dj-suggest-memory',dict(action='save_requested',
                        requestEvidence='Hãy nhớ',category='personal_preference',quote='anh thích màu xanh da trời',
                        subject=None,horizon=None,replaces=None,continueTask=True))
                if mode=='stopped':
                    stalled.set();await release.wait();return await say(r,'Không hiện tin muộn này')
                if mode=='bad':return await r.fulfill(headers=HEADERS,json={})
                return await r.fulfill(headers=HEADERS,status=502,json={'notice':'mock'})
            if mode in SAVES:await p.evaluate('k=>window.fault=k',mode)
            return await say(r,REC if NEWER not in message else 'Có năm kết quả nữa.')
        except Exception as e:
            import traceback
            errs.append(traceback.format_exc());await r.abort()
    async def state():
        return await p.evaluate('''ks=>ks.map((k,i)=>{const raw=localStorage.getItem(k);if(i||!raw)return raw;
          const q=JSON.parse(raw);return q&&{tracks:q.queue.map(t=>t.id),index:q.index,positionSec:q.positionSec}})''',[QUEUE,LIBRARY,JOBS,MEM])
    async def transcript():return await p.evaluate('k=>localStorage.getItem(k)||""',KEY)
    try:
        await ctx.route('**/*',route);await p.goto(HOST);await p.get_by_text('Bỏ qua',exact=True).click()
        await label('Nói với AI DJ').click()
        await label('Tin nhắn cho DJ').wait_for()
        initial=await state()
        if film:await film.start(p,ctx)
        first='Tìm night jazz và dawn jazz, tra cả hai danh mục.' if mode=='multiple' else 'night jazz có bài gì?'
        if mode=='after-preview':first='Tìm night jazz, ghép những bản hợp nhau cho anh nghe thử.'
        if mode=='mix':first='anh thích màu xanh da trời. Hãy nhớ. Night jazz có bài nào?'
        if mode=='stopped':
            await start(first);await asyncio.wait_for(stalled.wait(),timeout=9)
            await tid('dj-stop-run').click();release.set();await finish(-1)
        else:await post(first)
        await shot('first')
        if mode in CHOICES:
            if mode!='multiple':await post('dawn jazz có gì?')
            await shot('lists')
            assert queries==[OLDER,NEWER],(queries,errs)
            g='resolve'
            if before:
                await post(TAKE)
                if mode=='twins':assert previous==[[(3,'Studio mới'),(1,'Ban mai')]],previous
                if mode=='multiple':assert not previous
                print('BEFORE positional',previous,'POST',len(sent))
                await shot('assumed')
            else:
                n=await start('Lấy bản thứ ba rồi bài thứ nhất' if mode=='ambiguous' else TAKE);await tid('dj-bind-choice').wait_for();await shot('choose')
                assert len(sent)==n and not previous
                await expect(tid('dj-bind-0')).to_contain_text('Live')
                await expect(tid('dj-bind-1')).to_contain_text('Studio mới')
                if mode=='discard':
                    await tid('dj-bind-dismiss').click()
                    await expect(label('Tin nhắn cho DJ')).to_have_value(TAKE)
                    assert not await tid('dj-bind-choice').count() and len(sent)==n
                elif mode=='choose-stale':
                    await p.evaluate('k=>{const v=JSON.parse(localStorage[k]);v.modelId="other-model";localStorage.setItem(k,JSON.stringify(v))}',PROVIDER)
                    await tid('dj-bind-0').click();await p.wait_for_timeout(700)
                    assert len(sent)==n and not previous
                else:
                    pick=1 if mode=='second' else 0
                    await tid('dj-bind-'+str(pick)).click();await finish(n)
                    await shot('picked')
                    if mode=='contradict':
                        assert not await tid('dj-mix-card').count() and 'Miu đã thêm' not in await transcript()
                    else:
                        assert previous==([[(3,'Studio mới'),(1,'Ban mai')]] if pick else [[(3,'Live'),(1,'Studio')]]),previous
                        await expect(tid('dj-mix-card')).to_be_visible()
                        card=await tid('dj-mix-card').inner_text()
                        assert card.find('Góc trời')<card.find('Mưa trên hiên') and 'Góc trời' in card,card
                    assert queries==[OLDER,NEWER] and all('dawn jazz' not in t and 'night jazz' not in t for t in bodies[n:])
        elif mode in RECOVERY:
            if before:
                print('BEFORE read',queries,'answer',DONE in await transcript(),'button',await tid('dj-finish-search').count(),(await p.locator('body').inner_text())[-220:])
            else:
                n=len(sent);assert queries==[OLDER]
                if mode in ('stopped','mix','after-preview'):
                    assert not await tid('dj-finish-search').count()
                    if mode=='after-preview':
                        await tid('dj-mix-card').wait_for()
                        assert events==[SEARCH,PROPOSE] and len(sent)==3
                        card=await tid('dj-mix-card').inner_text()
                        assert 'Góc trời' in card and 'Mưa trên hiên' in card,card
                    if mode=='mix':
                        assert len(sent)==3 and events==[SEARCH,'dj-suggest-memory']
                        assert (await state())[-1].count('anh thích màu xanh da trời')==1
                elif mode=='cold':
                    await p.reload();await label('Nói với AI DJ').click()
                    await label('Tin nhắn cho DJ').wait_for();await shot('reopened')
                    assert len(sent)==n and not await tid('dj-finish-search').count()
                    assert 'Góc trời' not in await transcript()
                elif mode in ('switch','deny'):
                    await tid('dj-finish-search').wait_for()
                    if mode=='switch':
                        await p.evaluate('k=>{const v=JSON.parse(localStorage[k]);v.modelId="other-model";localStorage.setItem(k,JSON.stringify(v))}',PROVIDER)
                    else:
                        await p.evaluate('k=>{const v=JSON.parse(localStorage[k]);v.enabledModules.itunes=false;localStorage.setItem(k,JSON.stringify(v))}',PREF)
                    await tid('dj-finish-search').click();await p.wait_for_timeout(800)
                    assert len(sent)==n
                else:
                    g='finish'
                    await tid('dj-finish-search').click();await finish(n)
                    await shot('finished')
                    if mode=='second-drop':
                        n+=1
                        assert len(sent)==n
                        await tid('dj-finish-search').click();await finish(n)
                        await shot('second')
                    if mode=='false-write':
                        assert 'Miu đã thêm' not in await transcript()
                    else:
                        assert DONE in await transcript(),await transcript()
                    assert len(sent)==n+1 and queries==[OLDER] and events==([SEARCH,'dj-inspect-selection'] if mode=='two-reads' else [SEARCH])
                    assert not await tid('dj-finish-search').count()
                    if mode=='no-repeat':
                        await p.reload();await label('Nói với AI DJ').click();await p.wait_for_timeout(500)
                        assert len(sent)==n+1 and not await tid('dj-finish-search').count()
        elif mode in SAVES:
            if before:
                print('BEFORE final POST',len(sent),'writes',await p.evaluate('window.writes'),'persisted',REC in await transcript(),'visible',REC in await p.locator('body').inner_text())
            else:
                n=len(sent)
                assert n==2 and await p.evaluate('window.writes')>0
                if mode!='lost':
                    assert REC not in await transcript()
                    await tid('dj-save-answer').wait_for()
                    if mode=='stale-save':
                        await p.evaluate('k=>localStorage.setItem(k,"[]")',KEY)
                    elif mode=='quota-revoke':
                        await p.evaluate('k=>{const v=JSON.parse(localStorage[k]);v.modelId="other-model";localStorage.setItem(k,JSON.stringify(v))}',PROVIDER)
                    else:
                        await tid('dj-save-answer').click();await p.wait_for_timeout(550)
                        assert REC not in await transcript()
                    await p.evaluate('window.fault=""')
                    await tid('dj-save-answer').click()
                    await p.wait_for_timeout(540);await shot('saved')
                assert len(sent)==n and queries==[OLDER] and not await tid('dj-save-answer').count()
                if mode in ('stale-save','quota-revoke'):
                    assert REC not in await transcript()
                else:
                    assert (await transcript()).count(REC)==1,await transcript()
                    await p.reload();await label('Nói với AI DJ').click()
                    await expect(p.get_by_text(REC,exact=False).first).to_be_visible()
                    assert len(sent)==n and queries==[OLDER]
        if mode=='mix':initial[-1]=(await state())[-1]
        assert not errs and not await p.evaluate('window.playCount') and await state()==initial,(initial,await state())
        if film:await film.end()
    except Exception:
        await shot('failed');print('FAIL',tag,events,errs,(await p.locator('body').inner_text())[-830:],flush=True);raise
    finally:
        release.set();await ctx.close()

async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in a.modes.split(','):
                for api in a.formats.split(','):
                    await case(b,a.root.resolve(),a.out,mode,api=='responses',a.before)
                    print('BASE' if a.before else 'PASS',mode,api,flush=True)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('root',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    ap.add_argument('--before',action='store_true');ap.add_argument('--formats',default='chat,responses')
    ap.add_argument('--modes',default=','.join(CHOICES+RECOVERY+SAVES))
    asyncio.run(main(ap.parse_args()))
