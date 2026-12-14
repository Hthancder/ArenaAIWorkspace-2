"""Offline Chromium: app Chat → real registered tools → intercepted inference transport.
Synthetic tracks, words and listener only. No provider, lyrics search or playback.
"""
import argparse,asyncio,json,mimetypes,re,time
from datetime import date,timedelta
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS
from ai_dj_queue_lookup_smoke import PREF,tr

HISTORY='@holysic/history_v1'
LIKES='@holysic/liked_tracks_v1'
INDEX='@holysic/lyrics_index_v1'
AI='@holysic/ai/custom_provider_v1'
FRAGMENT='Trăng trôi bên cửa xanh'
ASK='Mình hay nghe bản nào gần đây? So với bản đã thích, lời mở đầu khác nhau không?'

def fixture(mode):
    stamp=int(time.time()*1000)
    data=seed();data.pop(KEY);data['@holysic/playlists_v1']=[]
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,blacklist=dict(artists=['Chặn'],tracks=[]))
    data[AI]['apiFormat']='responses' if mode.endswith('responses') else 'chat_completions'
    for category in ['library','listening_history']+([] if mode=='legacy' else ['music_details']):
        data[SETTINGS]['remoteDataCategories'].append(category)
        data[SETTINGS]['consents'][-1]['categories'].append(category)
    studio=dict(tr(1,'Luna','Studio','Nova'),releaseYear=2021,genre='Jazz',streamUrl='https://private.invalid/play')
    concert=dict(tr(2,'Luna','Live','Nova'),releaseYear=2024,genre='Jazz')
    data[LIKES]=[studio]
    def play(i,t,seconds=120,kind='full'):
        return dict(id='event-secret-'+str(i),track=t,playedAt=stamp-i*60000,playbackKind=kind,listenedSec=seconds)
    data[HISTORY]=[play(1,studio),play(2,concert),play(3,concert),play(4,tr(3,'short-secret'),2),
        play(5,tr(4,'preview-secret'),31,'preview'),play(6,tr(5,'blocked-secret',artist='Chặn'))]
    if mode.startswith('days-'):
        # Same total. Only the live cut has been played on two separate days.
        data[HISTORY][0]['playedAt']=stamp
        data[HISTORY][1]['playedAt']=stamp
        data[HISTORY][2]['playedAt']=stamp-86400000
    if mode.startswith(('window-','calendar-')):
        # One play in the preceding span. More than twelve intervening
        # favourites, all unqualified by album, duration, or artist.
        data[HISTORY].append(play(9*24*60,concert,90))
        if mode.startswith('calendar-'):
            for index in (1,2):data[HISTORY][index]['playedAt']=stamp
            data[HISTORY][-1]['playedAt']=stamp-7*86400000
        data[LIKES].extend([dict(tr(i,'irrelevant-secret','Live','Nova'),durationSec=365) for i in range(50,66)])
        data[LIKES].extend([dict(tr(67,'other-secret','Live','Other'),durationSec=135),
            dict(tr(68,'Sương','Live','Nova'),durationSec=165),
            dict(tr(69,'Mưa','Live','Nova'),durationSec=135)])
    data[INDEX]={}
    for t,is_live in [(studio,False),(concert,True)]:
        source='LRCLib' if is_live else 'User'
        data[INDEX][t['id']]=dict(kind='saved' if is_live else 'override',provider=source,fp='luna|nova|45',synced=True,lines=2,savedAt=stamp)
        data['@holysic/lyrics_v1/'+t['id']]=dict(trackId=t['id'],provider=source,synced=True,wordSynced=True,
            lines=[dict(text=FRAGMENT if is_live else 'user-edit-secret',startSec=0),dict(text='second-line-secret',startSec=4)])
    return data

async def exercise(browser,root,mode,out):
    responses=mode.endswith('responses')
    width=320 if responses else 390
    ctx=await browser.new_context(viewport={'width':width,'height':825},timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    p=await ctx.new_page();p.set_default_timeout(14000)
    data=fixture(mode)
    calendar=mode.startswith('calendar-')
    windows=calendar or mode.startswith('window-')
    pressure=mode.startswith('pressure-')
    if pressure:
        # Default 8192 window with other optional schemas and 8 long recording labels.
        for category in ['playback_context','playback_status','local_preference','memory']:
            data[SETTINGS]['remoteDataCategories'].append(category)
            data[SETTINGS]['consents'][-1]['categories'].append(category)
        data[SETTINGS]['memory']=dict(useLocally=True,shareWithProvider=True,inferredPreferences='review')
        data[SETTINGS]['localPersonalization']='allowed'
        data.pop('@holysic/ai/ai_dj_memory_v1')
        # Combined pressure: profile + requested preferences + custom role active.
        import hashlib
        compact=lambda obj:json.dumps(obj,ensure_ascii=False,separators=(',',':'))
        route=compact([data[SETTINGS]['providerProfileId'],data[AI]['baseUrl'],data[AI]['modelId'],data[AI]['apiFormat']])
        data[PREF].update(profileName='Mây 夏',playerStyle='LIQUID')
        for category in ('listener_profile','requested_memory'):
            data[SETTINGS]['remoteDataCategories'].append(category)
            data[SETTINGS]['consents'][-1]['categories'].append(category)
        data[SETTINGS]['memory']['explicitRequests']='automatic'
        # R28 no longer treats a name as ownership. Use the same effective
        # local listener, grant epoch and policy as a real explicit save.
        granted=data[SETTINGS]['consents'][-1]
        owner='e'*64
        data['@holysic/ai/dj_memory_owner_v1']=owner
        binding=compact([route,granted['grantedAt'],granted['policyVersion']])
        key=hashlib.sha256(compact(['dj:requested:v2',binding,owner]).encode()).hexdigest()
        data['@holysic/ai/ai_dj_memory_v1']=[dict(id='nauto-fixture'+str(n),text='Tôi thích màu xanh da trời khi chọn bìa, phối màu và tông sáng '+str(n),topic='personal_preference',requestedFor=key,autoLocalOnly=True,createdAt=100+n,usedCount=0) for n in range(12)]
        rid='role-test012345678901234567'
        data['@holysic/ai/ai_dj_roles_v1']=dict(revision=rid+'book',defaultId=rid,roles=[dict(id=rid,revision=rid+'rev',recipient=route,name='Nhạc tuần',style='Sử dụng giọng văn ấm áp như một người bạn nhạc sĩ khi trò chuyện. '*13)])
        for i in range(6):
            title='Tìm một chiếc lá đã rơi trên đường phố sau khi trời vừa đổ mưa ở nơi này '+str(i)
            credit='Nguyễn Văn Nhạc, Artist Collective mùa hạ '+str(i)+' là bản nhạc xưa và người bên cạnh'
            album='Trở lại thành phố trong một ngày mưa đầu mùa năm ấy ở đây đang nghe kỷ niệm '+str(i)
            song=tr(i+100,title,album=album,artist=credit)
            for j in range(3):
                data[HISTORY].append(dict(id='event-secret-more-'+str(i)+'-'+str(j),track=song,
                    playedAt=int(time.time()*1000)-(60+i*10+j)*60000,playbackKind='full',listenedSec=120))
            data[LIKES].append(song)
    await p.add_init_script('if (!localStorage.getItem('+json.dumps(SETTINGS)+')) for(const [k,v] of Object.entries('+json.dumps(data)+'))localStorage.setItem(k,JSON.stringify(v));')
    errs=[];wire=[];external=[]
    p.on('pageerror',lambda e:errs.append(str(e)))
    h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'OPTIONS,POST'}
    async def snap(label):
        if out and (windows or mode.startswith('days-') or mode in ('responses','chat')):
            out.mkdir(exist_ok=True,parents=True)
            prefix='calendar' if calendar else 'window' if windows else 'days' if mode.startswith('days-') else 'music'
            await p.screenshot(path=out/f'{prefix}-{width}-{label}.png',animations='disabled')
    async def route(r):
        u=urlsplit(r.request.url)
        try:
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            if u.hostname!='dj.invalid':
                # Home's independent public charts are mocked too. No personal lookup on any external route.
                if u.hostname in ('private.invalid','api.tavily.com') or any(x in unquote(r.request.url+' '+(r.request.post_data or '')) for x in
                    ['Luna','-secret','Nova','private-queue-id',FRAGMENT]):external.append(u.hostname)
                return await r.abort()
            if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
            assert u.path.endswith('/responses' if responses else '/chat/completions'),u.path
            body=r.request.post_data_json;wire.append(body);n=len(wire)
            txt=json.dumps(body,ensure_ascii=False)
            assert not any(s in txt for s in ['-secret','private.invalid','private-queue-id','Keep instrumental picks'])
            tools=[t['name'] if responses else t['function']['name'] for t in body.get('tools',[])]
            def last():
                items=body['input'] if responses else body['messages']
                item=next(i for i in reversed(items) if i.get('type')=='function_call_output' or i.get('role')=='tool')
                assert item.get('call_id',item.get('tool_call_id'))=='q'+str(n-1)
                return json.loads(item['output' if responses else 'content'])['result']
            def call(name,**args):
                assert name in tools,(name,tools)
                fn=dict(name=name,arguments=json.dumps(args));cid='q'+str(n)
                return dict(status='completed',output=[dict(type='function_call',call_id=cid,**fn)]) if responses else dict(
                    choices=[dict(finish_reason='tool_calls',message=dict(tool_calls=[dict(id=cid,type='function',function=fn)]))])
            def reply(text):
                msg=json.dumps(dict(reply=text,searched=False,toolCallCount=n-1),ensure_ascii=False)
                return dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=msg)])]) if responses else dict(
                    choices=[dict(finish_reason='stop',message=dict(content=msg))])
            if windows and n<=5:
                if n in (1,2):
                    if n==2:
                        a=last()
                        assert (a['status'],a['plays'],a['recordings'],a['listenedSeconds'])==('ok',2,1,240),a
                        assert a['songs'][0]['title']=='Luna' and a['songs'][0]['album']=='Live'
                        if calendar:
                            assert date.fromisoformat(a['start']).weekday()==0
                            first_end=date.fromisoformat(a['end'])
                            assert first_end-timedelta(days=first_end.weekday())==date.fromisoformat(a['start'])
                    output=call('dj-listening-patterns',order='duration',days=7,endDaysAgo=0 if n==1 or calendar else 7,
                        week=('this' if n==1 else 'last') if calendar else '',
                        artist='Nova',album='Live',title='')
                elif n==3:
                    a=last()
                    assert (a['status'],a['plays'],a['listenedSeconds'],a['activeDays'])==('ok',1,90,1),a
                    if calendar:
                        assert date.fromisoformat(a['start']).weekday()==0
                        assert date.fromisoformat(a['end'])==date.fromisoformat(a['start'])+timedelta(days=6)
                    output=call('dj-find-saved-tracks',collection='liked',playlistName='',query='',
                        artist='Nova',album='Live',minSeconds=120,maxSeconds=240,order='shortest')
                elif n==4:
                    a=last()
                    assert a['status']=='ok' and [(x['title'],x['seconds']) for x in a['tracks']]==[('Mưa',135),('Sương',165)],a
                    assert all(set(x)=={'id','title','artist','seconds'} for x in a['tracks'])
                    output=call('dj-song-details',id=a['tracks'][0]['id'],lyrics=False)
                else:
                    a=last()
                    assert a['album']=='Live' and a['title']=='Mưa' and a['seconds']==135 and 'lyrics' not in a,a
                    await snap('progress')
                    span='4 phút tuần này, so với 1 phút 30 giây tuần trước.' if calendar else '4 phút trong 7 ngày qua, so với 1 phút 30 giây trong 7 ngày trước đó.'
                    output=reply('Luna · Live: '+span+' Đã thích: Mưa (2:15), Sương (2:45).')
            elif n==1:
                if pressure:assert 'Mây 夏' in txt and 'phối màu' in txt and 'giọng văn' in txt
                assert 'Luna' not in txt and 'dj-song-details' not in tools
                if mode=='legacy':
                    assert 'dj-listening-patterns' not in tools and 'dj-recall-listening-day' in tools
                    output=reply('Không dùng phân tích.')
                else:output=call('dj-listening-patterns',order='frequent',days=7)
            elif n==2:
                a=last()
                assert a['status']=='ok'
                if pressure:
                    assert a['plays']==21 and a['recordings']==8 and len(a['songs'])==8
                else:
                    assert a['plays']==3 and a['recordings']==2 and a['topArtists']==[dict(artist='Nova',plays=3)],a
                assert [(x['album'],x['plays']) for x in a['songs'][-2:]]==[('Live',2),('Studio',1)],a
                if mode.startswith('days-'):
                    assert [s['daysSeen'] for s in a['songs']]==[2,1],a
                    assert a['activeDays']==2 and 'Never infer motives' in txt
                assert FRAGMENT not in txt
                if mode=='revoke':await p.evaluate("""k=>{const s=JSON.parse(localStorage.getItem(k));s.remoteDataCategories=s.remoteDataCategories.filter(x=>x!=='music_details');localStorage.setItem(k,JSON.stringify(s))}""",SETTINGS)
                if mode=='erase':await p.evaluate("k=>localStorage.setItem(k,'[]')",HISTORY)
                if mode in ('chat','responses'):
                    # The current song gains listening time during a normal, uninterrupted run.
                    await p.evaluate("k=>{const h=JSON.parse(localStorage.getItem(k));h[0].listenedSec+=9;localStorage.setItem(k,JSON.stringify(h))}",HISTORY)
                output=call('dj-song-details',id=a['songs'][-2]['id'],lyrics=True)
            elif n==3:
                assert mode not in ('revoke','erase'),'later handoff after invalidation'
                a=last()
                assert a['album']=='Live' and a['year']==2024 and a['genre']=='Jazz' and a['lyrics']==dict(status='saved',timing='words',lineCount=2,excerpt=FRAGMENT),a
                output=call('dj-find-saved-tracks',collection='liked',playlistName='',query='')
            elif n==4:
                a=last();assert len(a['tracks'])==(7 if pressure else 1) and a['tracks'][0]['id']=='t1',a
                output=call('dj-song-details',id='t1',lyrics=True)
            elif n==5:
                a=last();assert a['album']=='Studio' and a['origin']=='liked' and a['lyrics']==dict(status='private'),a
                await snap('progress')
                output=reply('**Luna · Live** có 2 lượt nghe trong 7 ngày. Bản bạn đã thích là **Studio**. Lời bản Studio chỉ lưu riêng trên máy.')
            elif n==6:
                # Preserve the approved profile / active voice, not a detail
                # about cover colour after the listener changed the subject.
                if pressure:assert 'Mây 夏' in txt and 'phối màu' not in txt and 'giọng văn' in txt
                assert 'Luna' not in txt and FRAGMENT not in txt
                output=reply('Đã chuyển chủ đề.')
            else:raise AssertionError('extra inference')
            await r.fulfill(headers=h,json=output)
        except Exception as e:
            errs.append(repr(e))
            try:await r.abort()
            except Exception:pass
    await ctx.route('**/*',route)
    try:
        await p.goto('https://holysic.test/')
        skip=p.get_by_text('Bỏ qua',exact=True);home=p.get_by_label('Nói với AI DJ',exact=True)
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.click()
        async def send(msg):
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(msg)
            await p.get_by_label('Gửi',exact=True).click()
        if calendar:
            await send('Tôi đã nghe album Live của Nova bao nhiêu phút tuần này so với tuần trước? Trong Đã thích, bài nào của album này dài từ 2 đến 4 phút? Xếp từ ngắn đến dài.')
        elif windows:
            await send('So sánh thời lượng nghe album Live của Nova trong 7 ngày qua với 7 ngày liền trước. Trong Đã thích, bài nào của album này dài từ 2 đến 4 phút? Xếp từ ngắn đến dài.')
        else:await send(ASK+(' Dùng màu bìa mình đã chọn.'+' Chỉ dùng dữ liệu trên máy để so sánh cẩn thận nhé.'*8 if pressure else ''))
        for _ in range(120):
            if errs or wire and not await p.get_by_test_id('dj-stop-run').count():break
            await p.wait_for_timeout(100)
        assert not errs,errs
        if mode in ('erase','revoke'):
            await p.wait_for_timeout(600);assert len(wire)==2 and not await p.get_by_test_id('dj-stop-run').count()
        elif mode=='legacy':
            assert len(wire)==1
        else:
            assert len(wire)==5,len(wire)
            last=p.get_by_test_id('dj-saved-markdown').last
            assert 'Luna' in await last.inner_text()
            await p.wait_for_timeout(300);await snap('answer')
            await p.get_by_test_id('dj-tool-receipt').last.click()
            await p.get_by_text('Xem thói quen nghe',exact=True).first.wait_for()
            if windows:
                await p.get_by_text(re.compile(r'^\d{2}/\d{2}(?:–\d{2}/\d{2})? · 4:00 · 2 lượt nghe$')).wait_for()
                await p.get_by_text(re.compile(r'^\d{2}/\d{2}–\d{2}/\d{2} · 1:30 · 1 lượt nghe$')).wait_for()
                await p.get_by_text('2 bài phù hợp',exact=True).wait_for()
                assert await p.get_by_text('Đọc chi tiết bản thu',exact=True).count()==1
                assert await p.evaluate('k=>JSON.parse(localStorage.getItem(k)).length',LIKES)==20
            else:
                assert await p.get_by_text('Đọc chi tiết bản thu',exact=True).count()==2
                await p.get_by_text('Hay nghe · 21 lượt nghe, 8 bản thu' if pressure else 'Hay nghe · 3 lượt nghe, 2 bản thu',exact=True).wait_for()
                await p.get_by_text('Đã thích · giữ lời riêng trên máy',exact=True).wait_for()
            if mode.startswith('days-'):
                assert await p.get_by_test_id('dj-window-coverage').inner_text()=='2 ngày có nghe · 1 bản trong kết quả xuất hiện ở nhiều ngày.'
            await p.wait_for_timeout(280);await snap('tools')
            await send('Đổi chủ đề nhé.')
            await p.get_by_text('Đã chuyển chủ đề.',exact=False).first.wait_for()
            assert len(wire)==6
        assert not errs and not external,(errs,external)
        print('PASS',mode,'handoffs',len(wire))
    except Exception:
        print('FAIL',mode,len(wire),errs,(await p.locator('body').inner_text())[-860:]);raise
    finally:await ctx.close()

async def main(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,headless=True)
        for mode in args.modes.split(','):await exercise(b,args.root.resolve(),mode,args.out)
        await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('root',type=Path);ap.add_argument('--chromium')
    ap.add_argument('--modes',default='chat,responses,days-chat,days-responses,legacy,erase,revoke,pressure-chat,pressure-responses,window-chat,window-responses,calendar-chat,calendar-responses');ap.add_argument('--out',type=Path)
    asyncio.run(main(ap.parse_args()))
