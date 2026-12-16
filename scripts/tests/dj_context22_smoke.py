"""Real Chat UI → both wire formats → player + queue → final receipt.
All endpoints intercepted; no service credentials, playback or OS background claims.
Usage: python scripts/tests/dj_context22_smoke.py WEB --chromium PATH [--slow] [--out DIR]
"""
import argparse,asyncio,json,mimetypes,re,time
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_queue_lookup_smoke import QUEUE,PREF,tr

END='@holysic/ai/custom_provider_v1'
DJ='@holysic/ai/ai_dj_preferences_v1'
LIST='@holysic/playlists_v1'
QUESTION='Bây giờ là mấy giờ? Bài nào đang tạm dừng và hàng chờ còn bao lâu?'
REPLY='**Bên hiên vắng** đang dừng ở 0:17. Sau đó còn 6 phút nhạc.'
async def exercise(browser,root,mode,args):
    responses=mode.endswith('responses')
    mixed=mode.startswith('mixed-')
    cue=mode.split('-')[1] if mode.startswith('cue-') else None
    catalogue=[]
    w=320 if responses else 390
    ctx=await browser.new_context(viewport={'width':w,'height':730 if responses else 844},
                                  timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    d=seed(); d.pop(KEY);d[LIST]=[]
    d[END]['apiFormat']='responses' if responses else 'chat_completions'
    d[QUEUE]=dict(queue=[tr(1,'Bên hiên vắng'),tr(2,'Đầu hạ'),tr(3,'Phố cũ')],index=0,positionSec=17,shuffle=False,repeat='OFF')
    d[PREF]=dict(enabledModules={'itunes':True,'jiosaavn':False,'monochrome':False,'innertube':False,'zing':False},resumeQueue=True,language='vi',launchAnimation='off',minimalHintSeen=True)
    d[DJ]=dict(systemPrompt='',temperature=0.2,exactChatTimeout=True,timeoutSeconds=4 if args.slow else 25)
    if cue=='lyric':
        k=d[QUEUE]['queue'][0]['id']
        d[PREF]['lyricsOffsets']={k:1500}
        d['@holysic/lyrics_index_v1']={k:dict(kind='override',provider='User',fp='internal',synced=True,lines=4,savedAt=1)}
        d['@holysic/lyrics_v1/'+k]=dict(trackId=k,provider='User',synced=True,wordSynced=False,
            lines=[dict(id=str(i),startSec=ts,text=line) for i,(ts,line) in enumerate([
                (23.5,'PRIVATE verse tựa mây'),(30,'lướt qua thềm'),(90.5,'Tựa mây'),(97,'lướt qua nơi này')])])
    if mode=='off':d[SETTINGS]['masterEnabled']=False
    if mode!='utc':
        for k in ('local_preference','playback_context','playback_status'):
            d[SETTINGS]['remoteDataCategories'].append(k)
            d[SETTINGS]['consents'][-1]['categories'].append(k)
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for (const [k,v] of Object.entries("+json.dumps(d)+"))localStorage.setItem(k,JSON.stringify(v))")
    await ctx.add_init_script(r"""
    window.requests=[];
    const old=fetch;
    window.fetch=function(url,opts){
      if(!String(url).startsWith('https://dj.invalid/'))return old.apply(this,arguments);
      const responses=String(url).endsWith('/responses');
      const i=requests.length,r={responses,body:JSON.parse(opts.body),aborted:false,time:Date.now()};requests.push(r);
      return new Promise((resolve,reject)=>{
        opts.signal.addEventListener('abort',()=>{r.aborted=true;reject(new DOMException('Aborted','AbortError'))},{once:true});
        const finish=data=>resolve(new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json'}}));
        r.call=(name,args)=>{
          const fn={name,arguments:JSON.stringify(args)}, id='call_'+i;
          finish(responses?{status:'completed',output:[{type:'function_call',call_id:id,...fn}]}:
            {choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id,type:'function',function:fn}]}}]});
        };
        r.reply=text=>{const s=JSON.stringify({reply:text,searched:false,toolCallCount:i});
          finish(responses?{status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:s}]}]}:
            {choices:[{finish_reason:'stop',message:{content:s}}]})};
        r.cut=()=>resolve(new Response(new ReadableStream({start(c){
          c.enqueue(new TextEncoder().encode('data: '+JSON.stringify({choices:[{index:0,delta:{content:'{"reply":"PRIVATE_PREFIX'},finish_reason:null}]})+'\n\n'));
          setTimeout(()=>c.error(new TypeError('socket closed')),240);
        }}),{headers:{'Content-Type':'text/event-stream'}}));
      })
    };
    """)
    errs=[]; remote=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname=='itunes.apple.com' and mixed:
            from urllib.parse import parse_qs
            term=parse_qs(u.query).get('term')
            if term!=['jazz']:return await r.abort()
            catalogue.append(term)
            records=[dict(trackId=5201+i,trackName=t,artistName='Thềm',collectionName='Đêm',trackTimeMillis=180000,
                          previewUrl='https://media.invalid/demo.m4a') for i,t in enumerate(['Cửa sổ','Ngoài sân'])]
            return await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'resultCount':2,'results':records})
        if u.hostname=='dj.invalid':remote.append(u.path)
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page(); p.set_default_timeout(11500);p.set_default_navigation_timeout(35000)
    p.on('pageerror',lambda e:errs.append(str(e)))
    async def snap(which):
        if args.out and mode in ('chat','responses'):
            args.out.mkdir(parents=True,exist_ok=True)
            await p.screenshot(path=args.out/f'{which}-{w}.png',animations='disabled')
    async def wait(n):
        await p.wait_for_function('n=>requests.length===n',arg=n)
        body=await p.evaluate('requests.at(-1).body')
        s=json.dumps(body,ensure_ascii=False)
        assert 'PRIVATE verse' not in s and 'lướt qua thềm' not in s
        assert 'private-queue-id' not in s and 'Keep instrumental picks' not in s and 'Đầu hạ' not in s
        assert (await p.evaluate('requests.at(-1).responses'))==responses
        return body,s
    async def unchanged():
        assert not remote and not errs,(remote,errs)
        assert await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).length',LIST)==0
        assert await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.title)',QUEUE)==['Bên hiên vắng','Đầu hạ','Phố cũ']
    def result(body):
        m=body['input'] if responses else body['messages']
        key='output' if responses else 'content'
        return json.loads(next(t[key] for t in reversed(m) if t.get('type')=='function_call_output' or t.get('role')=='tool'))['result']
    async def allowedTime(s):
        found=re.search(r'Device local time now: (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)\+07:00 [A-Za-z]+ \[Asia/(?:Ho_Chi_Minh|Saigon)\]',s)
        assert found, ''.join(re.findall(r'.{0,15}time now:.{1,70}',s))
        return found.group(1)
    try:
        await p.goto('https://holysic.test/')
        home=p.get_by_label('Nói với AI DJ',exact=True)
        skip=p.get_by_text('Bỏ qua',exact=True)
        if mode=='off':
            await p.wait_for_timeout(900)
            if await skip.is_visible():await skip.click()
            await p.get_by_role('tab',name='Trang chủ',exact=True).wait_for()
            assert not await home.count() and not await p.evaluate('requests.length')
            await unchanged();print('PASS AI Off: no Chat entry, no endpoint handoff');return
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.click()
        assert not await p.get_by_test_id('dj-open-journal').count()
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(
            'Compare jazz, check credits, and show a draft' if mixed else
            'Tua đến câu «tua may luot qua» nhé' if cue=='lyric' else
            'Đặt hẹn giờ ngủ sau 20 phút' if cue=='sleep' else
            'Tua đến 4:00 nhé' if cue=='range' else 'Tua đến 1:23 nhé' if cue else QUESTION)
        await p.get_by_label('Gửi',exact=True).click()
        start=time.monotonic();body,s=await wait(1)
        stop=p.get_by_test_id('dj-stop-run')
        if mode=='utc':
            assert 'Current UTC' in s and 'Asia/' not in s and 'Bên hiên vắng' not in s and 'dj-now-playing' not in s
            await p.evaluate("requests[0].reply('Đây là giờ UTC.')")
            await stop.wait_for(state='detached');await unchanged();print('PASS UTC by default; player not granted');return
        first=await allowedTime(s)
        assert 'dj-now-playing' in s and 'Bên hiên vắng' not in s
        if args.slow and mode in ('chat','responses'):await p.wait_for_timeout(1720)
        await p.evaluate("requests[0].call('dj-now-playing',{})")
        body,s=await wait(2);now=result(body)
        assert now['state']=='paused' and now['title']=='Bên hiên vắng' and now['positionSec']==17 and now['durationSec']==180,now
        if cue:
            def toolnames(b):return {t.get('function',t)['name'] for t in b.get('tools',[])}
            assert now['remainingSec']==163 and 'dj-plan-player' in toolnames(body)
            assert 'dj-plan-player' not in toolnames(await p.evaluate('requests[0].body'))
            action='sleep' if cue=='sleep' else 'seek'
            amount=20 if cue=='sleep' else 240 if cue=='range' else 83
            if cue=='repair':
                await p.evaluate("requests[1].call('dj-plan-player',{action:'seek',amount:'1:23'})")
                body,_=await wait(3)
                assert toolnames(body)=={'dj-plan-player'}
            request=dict(action=action,amount=amount,phrase=None,reply='Dùng mốc này nhé?')
            if cue=='lyric':request.update(action='lyric',amount=0,phrase='tua may luot qua',reply='Bạn muốn nghe từ lần nào?')
            await p.evaluate("v=>requests.at(-1).call('dj-plan-player',v)",request)
            await stop.wait_for(state='detached')
            button=p.get_by_test_id('dj-cue-apply')
            async def position():return await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).positionSec',QUEUE)
            assert await position()==17
            if cue=='range':
                assert not await button.count() and 'nằm ngoài bài' in await p.locator('body').inner_text()
            else:
                if cue=='lyric':
                    times=p.get_by_test_id('dj-lyric-target')
                    await times.first.wait_for()
                    assert await times.all_inner_texts()==['0:25','1:32']
                    button=times.last
                await button.wait_for()
                if args.out:
                    args.out.mkdir(parents=True,exist_ok=True)
                    await p.screenshot(path=args.out/f'{mode}-preview.png',animations='disabled')
                if cue=='revoke':
                    await p.evaluate('''k=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;localStorage.setItem(k,JSON.stringify(s))}''',SETTINGS)
                await button.evaluate('(b)=>{b.click();b.click()}')
                await button.wait_for(state='detached')
                await p.wait_for_timeout(600)
                if cue!='revoke':
                    assert 'Đã gửi tới trình phát' in await p.get_by_test_id('dj-cue').inner_text()
                if args.out:await p.screenshot(path=args.out/f'{mode}-result.png',animations='disabled')
            await unchanged()
            assert await position()==(17 if cue in ('sleep','revoke','range') else 92 if cue=='lyric' else 83),await position()
            assert await p.evaluate('requests.length')==(3 if cue=='repair' else 2)
            assert not await p.evaluate("k=>(localStorage.getItem(k)||'').includes('playerPlan')",KEY)
            assert not await p.evaluate("JSON.stringify(requests.map(r=>r.body)).includes('PRIVATE verse')")
            await p.reload();await p.wait_for_timeout(450)
            if await skip.is_visible():await skip.click()
            if cue!='revoke':
                await home.click();await p.get_by_label('Tin nhắn cho DJ',exact=True).wait_for()
                assert not await button.count() and not await p.evaluate('requests.length')
            print('PASS',mode,'current read → optional field repair → cue, no double tap or reload replay')
            return
        if mode in ('stop','cut','disable'):
            if mode=='stop':await stop.click()
            elif mode=='disable':
                await p.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;localStorage.setItem(k,JSON.stringify(s))}""",SETTINGS)
                await p.evaluate("requests[1].call('dj-read-queue',{view:'duration',query:''})")
            else:await p.evaluate('requests[1].cut()')
            await stop.wait_for(state='detached');await p.wait_for_timeout(350)
            if mode=='stop':assert await p.evaluate('requests[1].aborted')
            assert not await p.get_by_test_id('dj-continue-text').count()
            assert not await p.evaluate("k=>(localStorage.getItem(k)||'').includes('PRIVATE_PREFIX')",KEY)
            assert await p.evaluate('requests.length')==2
            await unchanged();print('PASS',mode,'after real player tool; no duplicate approval, playback or private prefix');return
        await p.get_by_label('Đóng',exact=True).click()
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
        await p.get_by_role('tab',name='Trang chủ',exact=True).click()
        await home.click()
        await stop.wait_for()
        if args.slow:await p.wait_for_timeout(1020)
        await p.evaluate("requests[1].call('dj-read-queue',{view:'duration',query:''})")
        body,s=await wait(3)
        last=await allowedTime(s)
        assert result(body)['duration']['known']==360
        if mixed:
            await p.evaluate("requests[2].call('dj-search-catalogue',{queries:['jazz']})")
            body,s=await wait(4)
            assert [r['title'] for r in result(body)['tracks']]==['Cửa sổ','Ngoài sân']
            assert 'media.invalid' not in s and catalogue==[['jazz']]
            await p.evaluate("requests[3].call('dj-compare-recordings',{left:'t1',right:'t2'})")
            body,s=await wait(5)
            assert result(body)['status']=='checked' and body.get('tools')
            await p.evaluate("requests[4].call('dj-inspect-selection',{trackIds:['t1','t2']})")
            body,s=await wait(6)
            assert result(body)['status']=='checked' and body.get('tools')
            await p.evaluate("requests[5].call('dj-propose-queue',{trackIds:['t2','t1'],note:''})")
            body,s=await wait(7)
            assert result(body)['accepted'] and result(body)['trackCount']==2 and not body.get('tools')
            await p.evaluate("requests[6].reply('Đã so sánh hai bản thu. Đây là thứ tự nghe thử.')")
            await stop.wait_for(state='detached')
            await p.get_by_text('Bản mix nháp',exact=True).first.wait_for()
            assert catalogue==[['jazz']] and await p.evaluate('requests.length')==7
            await unchanged()
            if args.out:
                args.out.mkdir(parents=True,exist_ok=True)
                await p.screenshot(path=args.out/f'mixed-{w}.png',animations='disabled')
            print('PASS',mode,'7 provider hops, player → queue → search → compare → inspect → 1 verified draft → final; no write or replay')
            return
        if args.slow:assert last>first
        await snap('in-progress')
        if args.slow:await p.wait_for_timeout(1620)
        await p.evaluate('s=>requests[2].reply(s)','Bây giờ là '+last[11:16]+'. '+REPLY)
        await stop.wait_for(state='detached')
        await p.get_by_test_id('dj-saved-markdown').last.wait_for()
        assert 'dừng ở 0:17' in await p.get_by_test_id('dj-saved-markdown').last.inner_text()
        elapsed=time.monotonic()-start
        assert not args.slow or elapsed>4
        await unchanged();assert await p.evaluate('requests.length')==3
        await snap('result'); print('PASS',mode,'3 hops',round(elapsed,2),'s',first,'→',last,'paused player, queue, leave & re-enter')
    except Exception:
        print('FAIL',mode,errs,await p.evaluate('requests.length'),(await p.locator('body').inner_text())[-1250:]);raise
    finally:await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,headless=True)
        for x in args.modes.split(','):await exercise(b,args.root.resolve(),x,args)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--modes',default='chat,responses,utc,cut,stop,disable,off,mixed-chat,mixed-responses')
    ap.add_argument('--slow',action='store_true');ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
