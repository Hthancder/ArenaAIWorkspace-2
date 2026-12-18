"""Synthetic provider in Chromium → proposal → review → 2 windows → relaunch.
Uses the real app and transports. No live endpoint, account, music or private data.
"""
import argparse,asyncio,datetime,json,mimetypes,re
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
from ai_dj_queue_lookup_smoke import PREF,QUEUE,tr

JOBS='@holysic/ai/music_schedules_v1'
AI='@holysic/ai/custom_provider_v1'
LIBRARY='@holysic/playlists_v1'
NOW=datetime.datetime(2026,12,14,0,0,tzinfo=datetime.timezone.utc)
TOOL='dj-propose-schedule'

async def setup_audio(page,edition_style=None):
    """Two real WAVs with the same title and artist. No hidden playback shim."""
    import base64,io,math,struct,wave
    tracks=[]
    for i,(edition,hz) in enumerate([('Studio',220),('Live',330)]):
        album='Tuyển tập ven sông' if edition_style else edition
        track=dict(tr(31+i,'Đường về',album,'An Nhiên'),durationSec=20)
        if edition_style=='editions':track['releaseYear']=(2012,2024)[i]
        buf=io.BytesIO()
        with wave.open(buf,'wb') as a:
            a.setnchannels(1);a.setsampwidth(2);a.setframerate(8000)
            a.writeframes(b''.join(struct.pack('<h',int(512*math.sin(j*math.tau*hz/8000))) for j in range(8000))*20)
        tracks.append(dict(track=track,raw=base64.b64encode(buf.getvalue()).decode()))
    await page.evaluate("""async tracks=>{
        const cache=await caches.open('holysic-offline-audio-v1'),data={};
        for(const {track,raw} of tracks){
          const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));
          await cache.put('/__holysic_offline__/'+track.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}));
          data[track.id]={track,localUri:'blob:cached',sizeBytes:bytes.length,downloadedAt:Date.now()}
        }
        localStorage.setItem('@holysic/downloads_v1',JSON.stringify(data));
    }""",tracks)
    await page.reload()

async def exercise(browser,root,mode,out):
    responses=mode.endswith('responses')
    width=320 if responses else 390
    ctx=await browser.new_context(viewport=dict(width=width,height=815),timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    wire=[];errs=[]
    repeat='repeat' in mode
    play=mode.startswith('play')
    edition_style=next((style for style in ('editions','twins') if style in mode),None)
    manual=mode.startswith('local')
    at=mode.startswith('at')
    ask=('Đặt lịch sau 30 phút phát bài Đường về của An Nhiên.' if play else 'Đặt lịch mỗi 30 phút nhắc anh luyện đàn, tất cả 3 lần.' if repeat
         else 'Đặt lịch lúc 07:30 nhắc anh luyện đàn.' if at
         else 'Đặt lịch sau 30 phút nhắc anh luyện đàn.')
    data=seed();data.pop(KEY)
    data[AI]['apiFormat']='responses' if responses else 'chat_completions'
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,blacklist=dict(artists=[],tracks=[]))
    if 'busy' in mode or 'peer' in mode:
        data[QUEUE]=dict(queue=[dict(tr(31,'Đường về','Studio','An Nhiên'),durationSec=20)],index=0,positionSec=0,shuffle=False,repeat='OFF')
        data[PREF].update(resumeQueue=True,autoPlaySimilar=False)
        if 'peer-set' in mode:
            data[QUEUE]['queue'].append(dict(tr(33,'Gió sớm','Ký ức','Nhật Nam'),durationSec=43))
    now=int(NOW.timestamp()*1000)
    for c in data[SETTINGS]['consents']:c['grantedAt']=now-100000
    await ctx.add_init_script('if(!localStorage.getItem("dj31")){localStorage.setItem("dj31","1");'
        'for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));}'
        'Object.defineProperties(document,{hidden:{get:()=>false},visibilityState:{get:()=>"visible"}});')
    if play:
        await ctx.add_init_script("""window.mediaCalls=[];
          const play=HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play=function(){
            if(this.src.startsWith('blob:'))window.mediaCalls.push(this);
            return play.apply(this,arguments)
          };""")
    if 'early' in mode:
        # A cut right at unmute, *before* any post-adoption progress. It is
        # too late to safely repeat but too early to log a listening event.
        await ctx.add_init_script("""const proto=HTMLMediaElement.prototype;
          const muted=Object.getOwnPropertyDescriptor(proto,'muted');
          Object.defineProperty(proto,'muted',{...muted,set(value){
            muted.set.call(this,value);
            if(!value&&this.src.startsWith('blob:'))queueMicrotask(()=>{
              this.pause();this.dispatchEvent(new Event('error'))
            })
          }});""")
    p=await ctx.new_page();p.set_default_timeout(12000);p.on('pageerror',lambda e:errs.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if u.hostname!='dj.invalid':
            if r.request.method=='POST':errs.append('Unexpected handoff '+str(u.hostname))
            return await r.abort()
        h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'OPTIONS,POST'}
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
        try:
            body=r.request.post_data_json;wire.append(body)
            assert u.path.endswith('/responses' if responses else '/chat/completions')
            tools=[t if responses else t['function'] for t in body.get('tools',[])]
            schema=next(t for t in tools if t['name']==TOOL)['parameters']
            assert not schema['additionalProperties']
            assert 'delayMinutes' in schema['properties'] and 'limit' in schema['properties']
            assert ask in json.dumps(body,ensure_ascii=False)
            op=dict(kind='note',evidence=ask,timing='interval' if repeat else 'once',
                    interval=30 if repeat else None,delayMinutes=None if repeat or at else 30,
                    time='07:30' if at else None,limit=3 if repeat else 1)
            assert 'reply' in schema['properties']
            if play:
                assert 'play' in schema['properties']['kind']['enum']
                op.update(kind='play',query='Đường về của An Nhiên')
            op['reply']='Anh chọn đúng bản mình muốn nghe nhé.' if play else 'Anh xem giờ tập đàn này nhé.'
            fn=dict(name=TOOL,arguments=json.dumps(op))
            reply=dict(status='completed',output=[dict(type='function_call',call_id='new1',**fn)]) if responses else dict(
                choices=[dict(finish_reason='tool_calls',message=dict(tool_calls=[dict(id='new1',type='function',function=fn)]))])
            return await r.fulfill(headers=h,json=reply)
        except Exception as e:
            errs.append(repr(e))
            return await r.abort()
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.wait_for_timeout(360);await p.screenshot(path=out/f'jobs-{mode}-{width}-{name}.png')
    async def jobs():return await p.evaluate("k=>JSON.parse(localStorage.getItem(k)||'[]')",JOBS)
    await ctx.route('**/*',route)
    await p.clock.install(time=NOW)
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        if play:
            await setup_audio(p,edition_style)
            if 'busy' in mode:
                await p.get_by_test_id('mini-player').get_by_label('Phát',exact=True).click()
                await p.wait_for_function("()=>mediaCalls.some(a=>a.currentTime>0.3&&!a.muted&&!a.paused&&a.volume>0)")
            await p.get_by_label('Nói với AI DJ',exact=True).click()
        box=p.get_by_label('Tin nhắn cho DJ',exact=True);await box.fill(ask);await p.wait_for_timeout(200)
        if not await box.input_value():await box.fill(ask)
        before=await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[QUEUE,LIBRARY])
        shortcut=p.get_by_test_id('dj-local-schedule-shortcut')
        await expect(shortcut).to_be_visible()
        send=p.get_by_label('Gửi',exact=True)
        await expect(send).to_be_enabled()
        if manual:
            await shortcut.click()
        else:
            op_text='Anh chọn đúng bản mình muốn nghe nhé.' if play else 'Anh xem giờ tập đàn này nhé.'
            await send.click()
            door=p.get_by_test_id('dj-schedule-create-door')
            await door.wait_for()
            assert not await jobs() and len(wire)==1
            await expect(p.get_by_text(op_text,exact=True)).to_be_visible()
            await shot('chat')
            await door.click()
        panel=p.get_by_test_id('dj-schedules')
        btn=lambda txt:panel.get_by_role('button',name=txt,exact=True)
        save=btn('Lưu và cho phép phát' if play else 'Lưu lịch')
        if play:
            await expect(save).to_be_disabled()
            first,second={'editions':('2012','2024'),'twins':('Bản 1','Bản 2')}.get(edition_style,('Studio','Live'))
            await expect(panel.get_by_test_id('dj-play-song-1')).to_contain_text(second)
            await expect(panel.get_by_test_id('dj-play-song-0')).to_contain_text(first)
            if edition_style:
                await expect(panel.get_by_test_id('dj-play-song-1')).to_have_attribute('aria-label',re.compile(second))
                await panel.get_by_test_id('dj-play-song-0').scroll_into_view_if_needed()
            await shot('options')
            await panel.get_by_test_id('dj-play-song-1').click()
            selected=panel.get_by_test_id('dj-play-selected')
            await expect(selected).to_contain_text(second)
            await expect(panel.get_by_test_id('dj-play-review')).to_contain_text(second)
            if edition_style:
                await expect(selected).not_to_contain_text(first)
                await selected.scroll_into_view_if_needed()
                await shot('selected')
            assert not await jobs() and await p.evaluate('mediaCalls.length')==int('busy' in mode)
            if 'preview' in mode:
                listen=panel.get_by_test_id('dj-play-listen')
                await listen.click()
                await expect(listen).to_contain_text('Dừng nghe thử')
                await p.wait_for_function("()=>mediaCalls.some(a=>!a.paused&&!a.muted&&a.volume>0&&a.currentTime>0.25)")
                await shot('listen')
                await listen.click()
                await p.wait_for_function("()=>mediaCalls.length>0&&mediaCalls.every(a=>a.paused||!a.src)")
                assert not await jobs()
                assert before==await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[QUEUE,LIBRARY])
        await expect(save).to_be_enabled()
        count=panel.get_by_test_id('dj-run-count')
        if repeat:
            await expect(count).to_have_value('3')
            await count.fill('15');await expect(save).to_be_disabled()
            await count.fill('0');await expect(save).to_be_disabled()
            await count.fill('3')
        else:
            await expect(count).to_have_count(0)
            if at:
                await expect(panel.get_by_label('Giờ HH:MM',exact=True)).to_have_value('07:30')
            else:
                delay=panel.get_by_test_id('dj-once-delay')
                await expect(delay).to_have_value('30')
                await delay.fill('0');await expect(save).to_be_disabled()
                await delay.fill('30')
        await expect(save).to_be_enabled()
        await panel.get_by_test_id('dj-schedule-preview').scroll_into_view_if_needed();await shot('editor')
        await p.clock.fast_forward(90000)
        assert not await jobs()
        await save.click();await p.get_by_test_id('miu-calendar-pin').wait_for()
        row,=await jobs()
        assert row['runs']==0 and row['limit']==(3 if repeat else 1) and 'receipt' not in row
        assert row['timing']==('interval' if repeat else 'once') and 'delayMinutes' not in row
        assert row['nextAt']==(now if at else row['anchor'])+30*60000
        assert row['anchor']>=now+90000
        await shot('saved')
        if play:
            assert row['recording']['album']==('Tuyển tập ven sông' if edition_style else 'Live')
            assert row['playApproved'] and row['job']['kind']=='play'
            if edition_style:assert set(row['recording'])=={'id','stamp','source','title','artist','album','duration'}
            assert 'blob:' not in str(row) and 'private-queue-id' not in str(row)
            assert await p.evaluate('mediaCalls.length')==int('busy' in mode or 'preview' in mode)
            if 'external' in mode:
                # A separate, audible same-document player which is neither
                # the HolySic player nor its sample owner. No mocked methods.
                await p.evaluate("""async()=>{
                    const cache=await caches.open('holysic-offline-audio-v1');
                    const bytes=await (await cache.match('/__holysic_offline__/private-queue-id-31')).blob();
                    const external=new Audio(URL.createObjectURL(bytes));external.loop=true;
                    document.body.appendChild(external);window.otherSound=external;await external.play();
                }""")
                await p.wait_for_function("()=>otherSound.currentTime>0.2&&!otherSound.paused")
            if 'peer' in mode:
                other=await ctx.new_page()
                await other.goto('https://holysic.test/')
                mini=other.get_by_test_id('mini-player')
                await mini.get_by_label('Phát',exact=True).click()
                await other.wait_for_function("()=>mediaCalls.some(a=>a.currentTime>.4&&!a.muted&&!a.paused&&a.volume>0)")
                if 'peer-set' in mode:
                    await mini.click()
                    await other.get_by_label('Hàng chờ',exact=True).last.click()
                    await other.get_by_test_id('miu-set-open').click()
                    await other.get_by_test_id('miu-set-apply').click()
                    await expect(other.get_by_test_id('miu-set-live')).to_be_visible()
                    await other.get_by_test_id('miu-set-toggle').click()
                    await other.wait_for_function("()=>mediaCalls.length===1&&mediaCalls[0].paused")
                    # Exercise pagehide/pageshow event handling with a real Web
                    # Lock, without claiming this synthetic cycle is OS eviction.
                    async def lease(active):
                        await p.wait_for_function("""async expected=>(await navigator.locks.query()).held.filter(
                            owner=>owner.name==='holysic.active-player.v1').length===expected""",arg=active,timeout=2000)
                    await lease(1)
                    await other.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
                    await lease(0)
                    await other.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
                    await lease(1)
                peer_at=await other.evaluate('mediaCalls[0].currentTime')
            if 'two' in mode:
                other=await ctx.new_page()
                await other.goto('https://holysic.test/')
                await other.get_by_label('Nói với AI DJ',exact=True).click()
            if 'down' in mode:
                await ctx.set_offline(True)
                await panel.wait_for(state='detached')
                await p.clock.fast_forward(31*60000)
                assert (await jobs())==[row] and await p.evaluate('mediaCalls.length')==0
                await ctx.set_offline(False)
                await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.state==='missed'",arg=JOBS)
                notice=p.get_by_test_id('schedule-home-playback')
                await notice.wait_for()
                assert 'Đường về' not in await notice.inner_text()
                await p.wait_for_timeout(2600);await shot('home')
                await notice.click()
                await expect(btn('Phát ngay')).to_be_visible()
                await expect(panel).not_to_contain_text('Kết quả bạn mở đã thay đổi')
                await shot('missed')
                await btn('Phát ngay').click()
            if 'changed' in mode:
                await p.evaluate("""()=>{
                    const k='@holysic/downloads_v1', rows=JSON.parse(localStorage.getItem(k));
                    rows['private-queue-id-32'].downloadedAt+=1;
                    localStorage.setItem(k,JSON.stringify(rows));
                }""")
            if 'missing' in mode:
                await p.evaluate("()=>{window.undoTracks=localStorage.getItem('@holysic/downloads_v1');localStorage.setItem('@holysic/downloads_v1','{}')}")
            if 'peer' in mode:
                # Advance only the scheduling page. The other tab owns the
                # ordinary real decoder, not the same accelerated clock.
                await p.evaluate("""due=>{
                    const clock=Date.now,offset=due-clock()+100;
                    Date.now=()=>clock()+offset;
                    document.dispatchEvent(new Event('visibilitychange'));
                }""",row['nextAt'])
            elif 'down' not in mode:
                await p.clock.fast_forward(await p.evaluate('a=>a-Date.now()+100',row['nextAt']))
            await p.wait_for_function("k=>{const s=JSON.parse(localStorage.getItem(k))[0].receipt?.playback;return s&&s!=='pending'}",arg=JOBS)
            done,=await jobs()
            assert done['runs']==int('down' not in mode) and done['nextAt'] is None
            if edition_style:
                assert done['receipt']['playback']=='started'
                await p.wait_for_function("""k=>{
                    const q=JSON.parse(localStorage.getItem(k)||'{}').queue;
                    return q?.length===1&&q[0].id==='private-queue-id-32';
                }""",arg=QUEUE)
                await p.wait_for_function('()=>mediaCalls.length===1&&!mediaCalls[0].muted&&!mediaCalls[0].paused&&mediaCalls[0].currentTime>.25')
                await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).wait_for()
                await p.clock.fast_forward(31*60000)
                assert await jobs()==[done] and await p.evaluate('mediaCalls.length')==0 and len(wire)==1 and not errs,errs
                print('PASS',mode,width,'exact second downloaded edition, no ambiguous approval, display hint never stored, no relaunch replay',flush=True)
                return
            if 'peer' in mode:
                assert done['receipt']['playback']=='busy',done['receipt']
                await expect(panel).to_contain_text('ở thẻ HolySic khác')
                assert await p.evaluate('mediaCalls.length===0')
                await expect(btn('Hẹn sau 5 phút')).to_be_visible()
                await shot('peer')
                if 'peer-set' in mode:
                    await expect(other.get_by_test_id('miu-set-live')).to_be_visible()
                    assert await other.evaluate('mediaCalls.length===1&&mediaCalls[0].paused')
                else:
                    assert await other.evaluate('at=>mediaCalls.length===1&&!mediaCalls[0].paused&&mediaCalls[0].currentTime>at',peer_at)
                assert len(wire)==1 and not errs
                await other.close()
                # Browser page closure and release of its client-owned locks
                # are distinct events. Observe release, never sleep or clear it.
                await p.wait_for_function("""async()=>!(await navigator.locks.query()).held.some(
                    owner=>owner.name==='holysic.active-player.v1')""",timeout=2000)
                # No owner heartbeat or permanent reservation after a closed
                # tab. A fresh tap, and only that tap, may play the exact Live.
                await btn('Phát ngay').click()
                await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.playback==='started'",arg=JOBS)
                await p.wait_for_function('()=>mediaCalls.length===1&&!mediaCalls[0].muted&&mediaCalls[0].currentTime>.2')
                assert (await jobs())[0]['runs']==1
                await shot('peer-recovered')
                print('PASS',mode,width,'active peer preserved; explicit same-song recovery after close, single playback',flush=True);return
            if 'early' in mode:
                assert done['receipt']['playback']=='uncertain' and done['manualOffer'] is None
                await expect(btn('Phát ngay')).to_have_count(0)
                await p.wait_for_timeout(2600);await shot('early')
                assert await p.evaluate('mediaCalls.length===1&&mediaCalls[0].paused')
                assert not await p.evaluate("JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').some(e=>e.track.album==='Live')")
                assert not errs and len(wire)==1,errs
                print('PASS',mode,width,'uncertain handoff: no listening history, no replay',flush=True);return
            if 'external' in mode:
                if 'legacy' in mode:
                    assert done['receipt']['playback']=='started'
                    await p.wait_for_function('()=>mediaCalls.filter(a=>!a.muted&&!a.paused&&a.volume>0&&a.currentTime>0.2).length===2')
                    print('REPRO',mode,width,'two players audible, external not protected',flush=True);return
                assert done['receipt']['playback']=='otherAudio' and await p.evaluate('mediaCalls.length===1&&!otherSound.paused')
                assert before==await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[QUEUE,LIBRARY])
                again=btn('Hẹn sau 5 phút')
                await expect(again).to_be_visible();await shot('other')
                await again.click()
                await expect(delay).to_have_value('5')
                await expect(panel.get_by_test_id('dj-play-selected')).to_contain_text('Live')
                await expect(save).to_be_enabled();await shot('rebook')
                await btn('Huỷ').click()
                assert (await jobs())==[done]
                await again.click();await expect(delay).to_have_value('5')
                assert (await jobs())==[done] and await p.evaluate('mediaCalls.length===1&&!otherSound.paused')
                await save.click();await p.get_by_test_id('miu-calendar-pin').wait_for()
                old,later=await jobs()
                assert old['manualOffer'] is None and old['history']==done['history'] and later['recording']==row['recording']
                assert later['timing']=='once' and later['limit']==1 and later['nextAt']==later['anchor']+300000
                assert await p.evaluate('mediaCalls.length===1&&!otherSound.paused')
                await p.evaluate('otherSound.pause()')
                await p.clock.fast_forward(await p.evaluate('a=>a-Date.now()+100',later['nextAt']))
                await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[1].receipt?.playback==='started'",arg=JOBS)
                await p.wait_for_function("()=>mediaCalls.length===2&&!mediaCalls[1].paused&&mediaCalls[1].currentTime>0.3")
                await expect(panel.get_by_test_id('dj-schedule-item')).to_have_count(1)
                await shot('later')
                old,done=await jobs()
                assert done['runs']==1 and done['nextAt'] is None
                await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).wait_for()
                await p.clock.fast_forward(31*60000)
                assert [old,done]==await jobs() and await p.evaluate('mediaCalls.length')==0 and len(wire)==1 and not errs,errs
                print('PASS',mode,width,'external uninterrupted; 5 min preview / cancel / save / exact playback once',flush=True);return
            if 'changed' in mode:
                assert done['receipt']['playback']=='changed' and await p.evaluate('mediaCalls.length')==0
                await shot('changed')
                await btn('Hẹn lại').click()
                await expect(save).to_be_disabled()
                await expect(panel.get_by_label('Giờ HH:MM',exact=True)).to_have_value(row['time'])
                await expect(panel.get_by_test_id('dj-play-query')).to_have_value(row['job']['query'])
                assert (await jobs())==[done] and not errs,errs
                print('PASS',mode,width,'same ID replacement blocked, reschedule retains clock and query',flush=True)
                return
            if 'busy' in mode:
                assert done['receipt']['playback']=='busy' and await p.evaluate('mediaCalls.length===1&&!mediaCalls[0].paused')
                assert (await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).queue.map(s=>s.album)',QUEUE))==['Studio']
                await shot('busy')
                print('PASS',mode,width,'active studio preserved, no start',flush=True)
                return
            if 'missing' in mode:
                assert done['receipt']['playback']=='missing' and await p.evaluate('mediaCalls.length')==0
                await shot('missing')
                await p.evaluate("()=>localStorage.setItem('@holysic/downloads_v1',window.undoTracks)")
                await btn('Phát ngay').click()
                await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.playback==='started'",arg=JOBS)
                done,=await jobs()
                assert done['runs']==1 and done['nextAt'] is None and done['receipt']['recoveredFrom']==row['nextAt']
            assert done['receipt']['playback']=='started',done
            if 'two' in mode:
                await p.wait_for_timeout(600)
                sinks=[await tab.evaluate("()=>mediaCalls.filter(a=>a.currentTime>0.3&&!a.muted&&!a.paused&&a.volume>0).length") for tab in [p,other]]
                assert sum(sinks)==1,sinks
                print('Two tabs · actual audible counts',sinks)
            else:
                await p.wait_for_function("()=>mediaCalls.some(a=>a.currentTime>0.3&&!a.muted&&!a.paused&&a.volume>0)")
            await expect(btn('Phát ngay')).to_have_count(0)
            await shot('started')
            if 'cut' in mode:
                await p.wait_for_function("()=>JSON.parse(localStorage.getItem('@holysic/history_v1')||'[]').some(e=>e.track.album==='Live')")
                # Decoder fails AFTER confirmed unmuted progression. This event
                # used to trigger a CORS retry on another element from zero.
                await p.evaluate("""()=>{const el=mediaCalls.at(-1);el.pause();el.dispatchEvent(new Event('error'))}""")
                if 'legacy' in mode:
                    await p.wait_for_function('()=>mediaCalls.length>1&&mediaCalls[1].currentTime>0.3&&!mediaCalls[1].paused')
                    print('REPRO',mode,width,'scheduled track automatically replayed after error',flush=True);return
                await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt.playback==='startedInterrupted'",arg=JOBS)
                result,=await jobs()
                assert result['manualOffer'] is None and result['runs']==1 and len(result['history'])==1
                assert result['history'][0]['playback']=='startedInterrupted'
                assert await p.evaluate('mediaCalls.length===1&&mediaCalls[0].paused')
                await expect(btn('Phát ngay')).to_have_count(0)
                await expect(btn('Hẹn sau 5 phút')).to_have_count(0)
                await p.wait_for_timeout(2600)
                await shot('cut');await panel.get_by_test_id('dj-tab-runs').click()
                await p.get_by_test_id('dj-run-open').first.click()
                await expect(p.get_by_test_id('dj-schedule-history')).to_contain_text('Đã phát rồi bị ngắt')
                await shot('history');await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).wait_for()
                await p.clock.fast_forward(31*60000)
                assert [result]==await jobs() and await p.evaluate('mediaCalls.length')==0 and len(wire)==1 and not errs,errs
                print('PASS',mode,width,'interruption after onset persisted, no fallback or duplicate retry',flush=True);return
            if 'preview' in mode:
                await p.evaluate("()=>{const song=mediaCalls.at(-1);song.currentTime=song.duration-0.5}")
                await p.wait_for_function("()=>mediaCalls.at(-1).paused||mediaCalls.at(-1).ended")
                await p.wait_for_timeout(500)
                assert await p.evaluate("mediaCalls.filter(a=>!a.paused).length===0")
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'{}').queue?.at(-1).album==='Live'",arg=QUEUE)
            queue=await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).queue",QUEUE)
            assert len([s for s in queue if s['album']=='Live'])==1
            await panel.get_by_test_id('dj-tab-runs').click()
            await p.get_by_test_id('dj-run-open').first.click()
            await expect(p.get_by_test_id('dj-schedule-history')).to_contain_text('Đã bắt đầu phát')
            await shot('runs')
            if 'two' in mode:await other.close()
            await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).wait_for()
            await p.clock.fast_forward(31*60000)
            assert (await jobs())==[done] and await p.evaluate('mediaCalls.length')==0
            assert len(wire)==1 and not errs,errs
            print('PASS',mode,width,'Live (not Studio) · Chromium active playback · no replay on relaunch',flush=True)
            return
        other=await ctx.new_page();other.set_default_timeout(12000);await other.goto('https://holysic.test/')
        await other.get_by_label('Nói với AI DJ',exact=True).wait_for()
        if mode.startswith('offline'):
            await ctx.set_offline(True)
            await panel.wait_for(state='detached')
            await p.clock.fast_forward(31*60000)
            assert (await jobs())==[row]
            await ctx.set_offline(False)
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].receipt?.state==='missed'",arg=JOBS)
            missed,=await jobs()
            assert missed['runs']==0 and missed['nextAt'] is None and len(missed['history'])==1
            await p.get_by_label('Nói với AI DJ',exact=True).click()
            await p.get_by_test_id('dj-context-menu').click()
            await p.get_by_label('Lịch DJ',exact=True).click()
            await btn('Chạy bù ngay').click()
            await btn('Ẩn kết quả').wait_for()
            catchup,=await jobs()
            assert catchup['runs']==0 and catchup['receipt']['recoveredFrom']==row['nextAt']
            assert catchup['nextAt'] is None and len(catchup['history'])==2
            await expect(btn('Chạy bù ngay')).to_have_count(0)
            assert len(wire)==1 and not errs,errs
            print('PASS',mode,width,'offline → missed → manual catchup once',flush=True)
            return
        n=row['limit'];last=row
        for runs in range(1,n+1):
            await p.clock.fast_forward(await p.evaluate('a=>a-Date.now()+70000',last['nextAt']))
            await p.wait_for_function("([key,n])=>JSON.parse(localStorage.getItem(key))[0].runs===n",arg=[JOBS,runs])
            current,=await jobs()
            assert current['id']==row['id'] and current['receipt']['at']==last['nextAt']
            assert current['receipt']['state']=='ready' and len(current['history'])==runs
            assert current['nextAt']==(None if runs==n else last['nextAt']+30*60000)
            if runs==1 and mode.startswith('edit'):
                await btn('Quản lý').click()
                await btn('Tạm dừng').click()
                await btn('Tiếp tục').wait_for()
                await btn('Sửa').click()
                await count.fill('1');await expect(save).to_be_disabled()
                await count.fill('2');await expect(save).to_be_enabled()
                await save.click();await btn('Quản lý').wait_for()
                adjusted,=await jobs()
                for k in ('id','history','receipt','anchor','nextAt','runs','expires'):
                    assert current[k]==adjusted[k],k
                assert adjusted['paused'] and adjusted['limit']==2
                await btn('Quản lý').click()
                await btn('Tiếp tục').click()
                await btn('Tạm dừng').wait_for()
                last,=await jobs()
                assert not last['paused']
                n=2
                continue
            last=current
            if current['nextAt'] is None:break
        await btn('Xem kết quả').click()
        result=panel.get_by_test_id('dj-job-result');await expect(result).to_contain_text('luyện đàn')
        await panel.get_by_test_id('dj-tab-runs').click()
        await expect(p.get_by_test_id('dj-run-row')).to_have_count(n)
        await p.get_by_test_id('dj-run-open').first.click()
        await expect(p.get_by_test_id('dj-schedule-history')).to_contain_text('luyện đàn')
        await shot('runs')
        await p.reload();await p.get_by_test_id('schedule-home-result').click()
        await expect(result).to_contain_text('luyện đàn')
        await p.clock.fast_forward(31*60000)
        assert (await jobs())==[last]
        assert before==await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[QUEUE,LIBRARY])
        assert len(wire)==(0 if manual else 1) and not errs,errs
        print('PASS',mode,width,'POST',len(wire),'runs',n,flush=True)
    except Exception:
        print('FAIL',mode,len(wire),errs,(await jobs()),(await p.locator('body').inner_text())[-1500:],flush=True)
        await shot('failure');raise
    finally:
        await ctx.close()


async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for mode in a.modes.split(','):await exercise(browser,a.root.resolve(),mode,a.out)
        await browser.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--modes',default='once-chat,once-responses,repeat-chat,repeat-responses,at-chat,local-responses,edit-repeat-chat,offline-responses,play-preview-chat,play-responses,play-down-responses,play-missing-responses,play-changed-chat,play-two-chat,play-busy-chat,play-external-responses,play-cut-chat,play-early-responses');ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
