"""Controlled provider and public catalogue; genuine PCM music in Player, edit and stop during inference."""
import argparse, asyncio, base64, json, mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS
from lyrics_editor_integrity_smoke import wav

async def run(root,exe,replace=False,shelf=False,remote=False,both=False,disconnect=False):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=exe,args=['--autoplay-policy=no-user-gesture-required','--no-sandbox'])
        ctx=await browser.new_context(viewport={'width':375,'height':812},service_workers='block')
        page=await ctx.new_page()
        page.set_default_timeout(13000)
        pending=asyncio.Queue()
        requests=[]
        second_batch=False
        async def serve(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                if u.path=='/seed':return await r.fulfill(body='seed',content_type='text/html')
                if u.path=='/audio.wav':return await r.fulfill(body=wav(),content_type='audio/wav')
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*'}
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=headers)
            if u.hostname=='itunes.apple.com':
                rows=[{'wrapperType':'track','kind':'song','trackId':(790 if second_batch else 390)+i,'trackName':('Encore ' if second_batch else 'Jazz ')+str(i),'artistId':(840 if second_batch else 540)+i,'artistName':'Band '+str(i),'trackTimeMillis':180000} for i in range(3)]
                return await r.fulfill(json={'results':rows,'resultCount':3},headers=headers)
            if u.hostname=='dj.invalid':
                body=r.request.post_data_json;requests.append(body)
                logs=[json.loads(m['content']) for m in body['messages'] if m['role']=='tool']
                def call(name,args):
                    return {'choices':[{'finish_reason':'tool_calls','message':{'tool_calls':[{'id':'c'+str(len(requests)),'type':'function','function':{'name':name,'arguments':json.dumps(args)}}]}}]}
                if not logs:
                    payload=call('dj-search-catalogue',{'queries':['jazz' if second_batch else 'night jazz']})
                elif len(logs)==1:
                    payload=call('dj-propose-queue',{'trackIds':[x['id'] for x in logs[-1]['result']['tracks']],'note':''})
                else:
                    release=asyncio.Event();await pending.put(release);await release.wait()
                    payload={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'reply':'Preview','searched':True,'toolCallCount':2})}}]}
                try:return await r.fulfill(json=payload,headers=headers)
                except Exception:return
            await r.abort()
        await page.route('**/*',serve);await page.goto('https://holysic.test/seed')
        await page.evaluate("""async ([data,encoded])=>{for(const [k,v] of Object.entries(data))localStorage.setItem(k,JSON.stringify(v));
          const queue=['Device current','Manual next'].map((title,i)=>({id:'private'+i,title,artist:'Private artist',source:'itunes',streamUrl:'https://holysic.test/audio.wav',durationSec:120,artworkUrl:''}));
          localStorage.setItem('@holysic/liked_tracks_v1',JSON.stringify([{...queue[1],id:'manual-late',title:'Manual late pick'}]));
          const cache=await caches.open('holysic-offline-audio-v1'),downloads={},bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));
          for(const t of queue){downloads[t.id]={track:t,localUri:'blob:previous',sizeBytes:bytes.length,downloadedAt:Date.now()};
            await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));}
          localStorage.setItem('@holysic/downloads_v1',JSON.stringify(downloads));
          localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue,index:0,positionSec:0,shuffle:false,repeat:'OFF'}));}""",[seed(),base64.b64encode(wav()).decode()])
        if both:
            # A second opt-in for on-device proposals cannot start this remote writer.
            await page.evaluate("""async k=>{
              const s=JSON.parse(localStorage.getItem(k));
              s.listeningDj={enabled:true,interval:0,pauseUntil:0,history:false,revision:1};
              localStorage.setItem(k,JSON.stringify(s));
              const key='@holysic/downloads_v1',d=JSON.parse(localStorage.getItem(key));
              d.available={...d.private1,track:{...d.private1.track,id:'available',title:'On device only'}};
              const cache=await caches.open('holysic-offline-audio-v1');
              await cache.put('/__holysic_offline__/available',await cache.match('/__holysic_offline__/private1'));
              localStorage.setItem(key,JSON.stringify(d));
            }""",SETTINGS)
        if shelf or remote:
            await page.evaluate("""()=>{
              const key='@holysic/playback_session_v1',v=JSON.parse(localStorage.getItem(key));
              const rows=v.queue.map(({streamUrl,...t},i)=>({...t,_playerRow:{key:'row'+i}}));
              const slot={id:'saved-one',name:'Private shelf',queue:rows,index:0,cursor:'row0',updated:Date.now(),
                paused:true,positionSec:0,pinned:false,repeat:'OFF',shuffle:false,stopAfterQueue:false};
              const other={...slot,id:'saved-two',name:'Second shelf',index:1,cursor:'row1'};
              localStorage.setItem('@holysic/manual_sessions_v1',JSON.stringify({version:1,revision:1,hidden:false,items:[slot,other]}));
              localStorage.setItem(key,JSON.stringify({...v,queue:rows,cursor:'row0',savedSessionId:slot.id}));
            }""")
        await page.goto('https://holysic.test');await page.get_by_text('Bỏ qua',exact=True).click()
        await page.context.set_offline(True)
        await page.get_by_test_id('mini-player').get_by_text('Device current',exact=True).click()
        await page.get_by_label('Phát',exact=True).last.click()
        await page.get_by_label('Tạm dừng',exact=True).last.wait_for()
        await page.context.set_offline(False)
        await page.get_by_text('Hàng chờ',exact=True).last.click()
        toggle=page.get_by_test_id('queue-dj-toggle')
        async def start():
            assert not await toggle.count()
            await page.get_by_test_id('queue-options').click()
            await toggle.click();await page.get_by_label('Yêu cầu nhạc').fill('night jazz')
            await page.get_by_text('Bắt đầu phiên DJ',exact=True).click()
        async def hold():return await asyncio.wait_for(pending.get(),18)
        if both:
            await page.get_by_test_id('listening-dj-open').wait_for(timeout=20000)
            assert not requests and pending.empty()
            assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.length") == 2
        await start();late=await hold()
        if disconnect:
            await toggle.wait_for()
            async def queue():
                return await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(t=>t.id)")
            before=await queue();count=len(requests)
            assert count==3 and before==['private0','private1'],(before,count)
            await ctx.set_offline(True);await toggle.wait_for(state='detached')
            assert not await page.get_by_test_id('queue-options').count()
            await page.get_by_label('Tạm dừng',exact=True).last.wait_for()
            await ctx.set_offline(False)
            await page.get_by_test_id('queue-options').wait_for()
            late.set()
            await page.wait_for_timeout(4400)
            assert len(requests)==count and pending.empty() and not await toggle.count()
            assert await queue()==before and not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
            await page.get_by_label('Tạm dừng',exact=True).last.wait_for()
            print('PASS Manual DJ loses network after two tool results. No auto-append, no replay and no player stop.')
            await browser.close()
            return
        if both:
            assert not await page.get_by_test_id('listening-dj-open').count()
            await toggle.click()
            late.set()
            await page.wait_for_timeout(1500)
            assert not await toggle.count() and not await page.get_by_test_id('listening-dj-open').count()
            assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.length") == 2
            assert all('On device only' not in json.dumps(request) for request in requests)
            assert pending.empty()
            print('PASS opt-in local suggestion sends 0 model calls; manual DJ takes over only on Start. Stop rejects late writer; original upcoming song intact.')
            await browser.close()
            return
        if shelf or remote:
            tid=page.get_by_test_id
            txt=lambda label:page.get_by_text(label,exact=True).last
            async def inspect(id):
                await tid('sessions-queue').click()
                await txt('Phiên đã cất').click()
                await tid('saved-'+id).last.click()
            if remote:
                await page.evaluate("""async()=>{
                  const f=document.createElement('iframe');
                  f.hidden=true;f.src='/seed';
                  const ready=new Promise(resolve=>{f.onload=resolve});
                  document.body.append(f);await ready;
                  const db=f.contentWindow.localStorage,k='@holysic/manual_sessions_v1';
                  const v=JSON.parse(db.getItem(k));
                  v.items=v.items.filter(x=>x.id!=='saved-one');v.revision++;
                  db.setItem(k,JSON.stringify(v));f.remove();
                }""")
                await page.wait_for_timeout(300)
            else:
                await inspect('saved-one')
                await txt('Xóa phiên').click()
                await txt('Xác nhận xóa').click()
                await tid('saved-saved-one').wait_for(state='detached')
                await tid('session-back').click()
                await tid('session-back').click()
            late.set()
            await page.wait_for_timeout(950)
            assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count(), 'stale DJ response wrote after deletion'
            assert not await page.get_by_text('đã thêm 3',exact=False).count(), 'stale refill counted'
            assert await toggle.count(), 'deletion should preserve the live grant'
            print('PASS removed linked slot invalidates pending DJ batch and preserves live grant')
            fresh=await hold()
            await inspect('saved-two')
            await tid('session-open').click()
            await txt('Hủy').click()
            await tid('session-open').click()
            await tid('session-discard').click()
            await tid('session-back').wait_for(state='detached')
            fresh.set()
            await page.wait_for_timeout(900)
            assert not await toggle.count() and pending.empty()
            assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
            current=await page.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))")
            assert current['savedSessionId']=='saved-two' and current['index']==1 and len(current['queue'])==2
            assert await page.evaluate("JSON.parse(localStorage.getItem('@holysic/manual_sessions_v1')).items.map(x=>x.id)")==['saved-two']
            assert all('Private shelf' not in json.dumps(b) and 'saved-one' not in json.dumps(b) and 'Device current' not in json.dumps(b) for b in requests)
            print('PASS committed switch stops DJ, rejects late response, deleted slot stays absent, no slot data sent')
            await browser.close()
            return
        if replace:
            await page.get_by_text('Xong',exact=True).last.click()
            await page.get_by_label('Thu nhỏ trình phát',exact=True).click()
            await page.get_by_role('tab',name='Thư viện',exact=True).click()
            await page.get_by_label('Tìm trong thư viện',exact=True).fill('Manual late pick')
            await page.get_by_text('Manual late pick',exact=True).filter(visible=True).last.click()
            await page.wait_for_timeout(850)
            if not await page.get_by_label('Thu nhỏ trình phát',exact=True).is_visible():
                await page.get_by_test_id('mini-player').get_by_text('Manual late pick',exact=True).click()
            await page.get_by_text('Hàng chờ',exact=True).last.click()
            await page.get_by_test_id('queue-options').wait_for()
            late.set()
            await page.wait_for_timeout(1800)
            assert not await toggle.count() and pending.empty()
            assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
            print('PASS new queue ends the opt-in DJ session, stale reply ignored')
            await browser.close()
            return
        await toggle.click();late.set()
        await page.wait_for_timeout(500)
        assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
        await start();accepted=await hold();accepted.set()
        await page.get_by_text('đã thêm 3',exact=False).wait_for()
        await page.get_by_label('Xoá Manual next khỏi hàng chờ, vị trí 2',exact=True).wait_for()
        await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ, vị trí 3',exact=True).wait_for()
        await toggle.click()
        for i in range(2,-1,-1):await page.get_by_label(f'Xoá Jazz {i} khỏi hàng chờ, vị trí {i+3}',exact=True).click()
        await page.get_by_label('Xoá Manual next khỏi hàng chờ, vị trí 2',exact=True).click()
        await start();outdated=await hold()
        await page.get_by_text('Xong',exact=True).last.click()
        await page.get_by_label('Thu nhỏ trình phát',exact=True).click()
        await page.get_by_role('tab',name='Thư viện',exact=True).click()
        await page.get_by_label('Tìm trong thư viện',exact=True).fill('Manual late pick')
        await page.get_by_role('button',name='Tuỳ chọn Manual late pick',exact=True).click()
        await page.get_by_text('Phát kế tiếp',exact=True).click()
        outdated.set();fresh=await hold()
        await page.get_by_test_id('mini-player').get_by_text('Device current',exact=True).click()
        await page.get_by_text('Hàng chờ',exact=True).last.click()
        await page.get_by_label('Xoá Manual late pick khỏi hàng chờ, vị trí 2',exact=True).wait_for()
        assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
        fresh.set();await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ, vị trí 3',exact=True).wait_for()
        await page.get_by_label('Xoá Manual late pick khỏi hàng chờ, vị trí 2',exact=True).wait_for()
        second_batch=True
        for i in range(2,-1,-1):await page.get_by_label(f'Xoá Jazz {i} khỏi hàng chờ, vị trí {i+3}',exact=True).click()
        refill=await hold();refill.set()
        await page.get_by_label('Xoá Encore 0 khỏi hàng chờ, vị trí 3',exact=True).wait_for()
        await page.get_by_text('đã thêm 6',exact=False).wait_for()
        await toggle.click()
        for i in range(2,-1,-1):await page.get_by_label(f'Xoá Encore {i} khỏi hàng chờ, vị trí {i+3}',exact=True).click()
        second_batch=False
        await start();revoked=await hold()
        other=await page.context.new_page()
        await other.route('**/*',serve)
        await other.goto('https://holysic.test/seed')
        async def master(enabled):
            await other.evaluate("""([k,v])=>{const s=JSON.parse(localStorage.getItem(k));
              s.masterEnabled=v;localStorage.setItem(k,JSON.stringify(s))}""",[SETTINGS,enabled])
        await master(False)
        await toggle.wait_for(state='detached')
        assert not await page.get_by_test_id('queue-options').count()
        revoked.set()
        await master(True)
        await page.get_by_test_id('queue-options').wait_for()
        await page.wait_for_timeout(500)
        assert not await toggle.count()
        assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
        await start();expired=await hold()
        await page.evaluate("()=>{const real=Date.now.bind(Date);Date.now=()=>real()+46*60000;}")
        await page.get_by_test_id('queue-options').click()
        await page.get_by_text('Phiên DJ đã kết thúc.',exact=True).wait_for()
        expired.set();await page.wait_for_timeout(350)
        assert not await page.get_by_label('Xoá Jazz 0 khỏi hàng chờ',exact=False).count()
        assert all('Device current' not in json.dumps(b) and 'Private artist' not in json.dumps(b) and 'Manual next' not in json.dumps(b) for b in requests)
        print('PASS real playback, model-selected rows appended after manual pick, stop before late reply, concurrent queue edit discards stale refill and replans, private queue stays local.')
        await browser.close()
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('export',type=Path);p.add_argument('--chromium',default='/tmp/chromium');p.add_argument('--remote',action='store_true');p.add_argument('--shelf',action='store_true');p.add_argument('--replace',action='store_true');p.add_argument('--both',action='store_true');p.add_argument('--disconnect',action='store_true');a=p.parse_args()
    asyncio.run(run(a.export.resolve(),a.chromium,a.replace,a.shelf,a.remote,a.both,a.disconnect))
