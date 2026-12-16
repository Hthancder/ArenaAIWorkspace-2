"""Player → Queue → live Miu set. Real WAVs, synthetic library, no external calls.
Each track has a distinct measured duration. Jump near the end, then wait for
Chromium's real 'ended' event and verify the next actual media element and head.
"""
import argparse,asyncio,json,mimetypes,io,math,struct,wave,re
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
from ai_dj_queue_lookup_smoke import PREF,QUEUE,tr

DISK='@holysic/downloads_v1'
TITLE=['Gió đầu mùa','Ven sông','Nắng cuối ngày','Thư gửi mùa thu','Vườn nhỏ',
       'Mưa qua phố','Màu của biển','Bình minh','Qua cầu','Nửa đêm']
ARTIST=['Hải My','An Nhiên','Nhóm Mộc','Nhật Nam','Mai Hà']
TAIL=[4,2,5,6,3,8,1,7,9]
SONGS=[dict(tr(31+i,t,'Tầng mây' if i%2 else 'Bình yên',ARTIST[i%5]),durationSec=41+i,genre='Jazz' if i%2 else 'Indie') for i,t in enumerate(TITLE)]

def online(n):
    # Same-origin substitute for an existing direct-stream queued row.
    # The Player's production resolver and native media element choose it.
    buf=io.BytesIO()
    with wave.open(buf,'wb') as out:
        out.setnchannels(1);out.setsampwidth(2);out.setframerate(8000)
        tone=b''.join(struct.pack('<h',int(512*math.sin(j*math.tau*(220+11*n)/8000))) for j in range(8000))
        out.writeframes(tone*SONGS[n]['durationSec'])
    return buf.getvalue()

async def audio(p,tracks):
    # Generate uncompressed PCM locally and seed exactly the public offline
    # cache contract. Never intercept the transport, decoder or app events.
    await p.evaluate("""async ([tracks,key])=>{
      const cache=await caches.open('holysic-offline-audio-v1'),data={};
      for (const [i,track] of tracks.entries()){
        const n=track.durationSec*8000,raw=new Uint8Array(44+2*n),v=new DataView(raw.buffer);
        const tag=(i,t)=>raw.set(new TextEncoder().encode(t),i),short=(i,x)=>v.setInt16(i,x,true),long=(i,x)=>v.setInt32(i,x,true);
        tag(0,'RIFF');long(4,n*2+36);tag(8,'WAVEfmt ');long(16,16);short(20,1);short(22,1);
        long(24,8000);long(28,16000);short(32,2);short(34,16);tag(36,'data');long(40,n*2);
        for(let j=0;j<n;j++)short(44+2*j,500*Math.sin(j*(220+11*i)*Math.PI/4000));
        await cache.put('/__holysic_offline__/'+track.id,new Response(raw,{headers:{'Content-Type':'audio/wav'}}));
        data[track.id]={track,localUri:'blob:cached',sizeBytes:raw.length,downloadedAt:Date.now()-i-200};
      }
      localStorage.setItem(key,JSON.stringify(data));
    }""",[tracks,DISK])

async def case(browser,root,mode,out):
    width=320 if mode in ('finish','offline','stale') else 390
    ctx=await browser.new_context(viewport=dict(width=width,height=780),service_workers='block',timezone_id='Asia/Ho_Chi_Minh')
    errors=[];posts=[];selection=[];fetched=[];awaiting=asyncio.Event()
    streams=mode.startswith('stream')
    media={i:online(i) for i in range(len(SONGS))} if streams else {}
    library=[dict(t,id=f'audius-miu-{i}',source='audius',streamUrl=f'https://holysic.test/track/{i}.wav') for i,t in enumerate(SONGS)] if streams else SONGS
    data=seed();data.pop(KEY)
    original=[1] if mode=='solo' else TAIL if mode not in ('inject','intro') else [8,9]
    data[QUEUE]=dict(queue=[library[i] for i in [0,*original]],index=0,positionSec=0,shuffle=False,repeat='OFF')
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,blacklist=dict(artists=[],tracks=[]),
                    resumeQueue=True,autoPlaySimilar=mode=='solo',crossfadeSec=0)
    async def serve(r):
        u=urlsplit(r.request.url)
        if r.request.method=='POST':posts.append(str(u.hostname))
        if u.hostname!='holysic.test':return await r.abort()
        if u.path=='/prepare':return await r.fulfill(content_type='text/html',body='<!doctype html><title>PCM</title>')
        if u.path.startswith('/track/'):
            n=int(Path(u.path).stem)
            if n not in fetched:fetched.append(n)
            if mode=='stream-fault' and n and len(fetched)==2:return await r.fulfill(status=404,body='')
            if mode in ('stream-stall','stream-pause','stream-end') and n and len(fetched)==2:await awaiting.wait()
            b=media[n]
            headers={'Accept-Ranges':'bytes','Cache-Control':'no-store'}
            byte_range=r.request.headers.get('range','')
            if byte_range.startswith('bytes='):
                lo,hi=byte_range[6:].split('-',1)
                start=int(lo or 0);end=min(len(b)-1,int(hi) if hi else len(b)-1)
                headers['Content-Range']=f'bytes {start}-{end}/{len(b)}'
                return await r.fulfill(status=206,content_type='audio/wav',headers=headers,body=b[start:end+1])
            return await r.fulfill(content_type='audio/wav',headers=headers,body=b)
        src=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if src.is_relative_to(root) and src.is_file():
            return await r.fulfill(path=src,content_type=mimetypes.guess_type(src)[0] or 'application/octet-stream')
        return await r.fulfill(status=404,body='')
    await ctx.route('**/*',serve)
    await ctx.add_init_script("""window.media=[];window.history33=[];
       const original=HTMLMediaElement.prototype.play;
       HTMLMediaElement.prototype.play=function(...args){
        if(this.tagName==='AUDIO'&&!media.includes(this)){
          media.push(this);this.addEventListener('playing',()=>history33.push([Math.round(this.duration)-41,performance.now()]));
        }
        return original.apply(this,args)
      };window.audible=()=>media.filter(m=>m.currentTime>.15&&!m.paused&&!m.muted&&m.volume>0);
    """)
    p=await ctx.new_page();p.set_default_timeout(6500)
    p.on('pageerror',lambda e:errors.append(str(e)))
    tid=p.get_by_test_id
    async def shot(label):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.wait_for_timeout(350);await p.screenshot(path=out/f'set-{mode}-{label}.png')
    async def stored():
        value=await p.evaluate('key=>JSON.parse(localStorage.getItem(key))',QUEUE)
        return value['index'],[TITLE.index(row['title']) for row in value['queue']]
    async def live(n):
        await p.wait_for_function('n=>media.length===n&&audible().length===1&&audible()[0]===media.at(-1)',arg=n)
        item=await p.evaluate("Math.round(audible()[0].duration)-41")
        assert 0<=item<len(SONGS),item
        await p.wait_for_function("""([key,name])=>{const v=JSON.parse(localStorage.getItem(key));
          return v?.queue?.[v.index]?.title===name}""",arg=[QUEUE,TITLE[item]])
        return item
    async def end():
        await p.evaluate("()=>{const m=audible()[0];m.currentTime=m.duration-0.35}")
    async def current():
        return await p.evaluate("""()=>({calls:media.length,heads:audible().map(m=>[m.duration,m.currentTime]),history33})""")
    try:
        await p.goto('https://holysic.test/prepare')
        await p.evaluate("d=>Object.entries(d).forEach(([k,v])=>localStorage.setItem(k,JSON.stringify(v)))",data)
        if not streams:await audio(p,SONGS[:2] if mode=='solo' else SONGS)
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        mini=tid('mini-player')
        await mini.get_by_label('Phát',exact=True).click()
        assert await live(1)==0
        await mini.click()
        await p.get_by_label('Hàng chờ',exact=True).last.click()
        await tid('miu-set-open').click()
        await expect(tid('miu-set-apply')).to_be_enabled()
        if mode in ('stop','stream-stop'):await tid('miu-set-end').click()
        if mode=='switch':
            await expect(tid('miu-set-source-label')).to_have_text('Từ nhạc trên máy')
            await tid('miu-set-source').click()
        if streams or mode=='switch':await expect(tid('miu-set-source-label')).to_have_text('Chỉ xếp lại hàng chờ')
        preview=await p.locator('body').inner_text()
        await shot('draft')
        before=await current()
        await tid('miu-set-apply').click()
        await expect(tid('miu-set-live')).to_be_visible()
        await shot('intro')
        assert await live(1)==0
        assert (await current())['heads'][0][1]>=before['heads'][0][1]
        assert await stored()==(0,[0,*original]),await stored()
        if streams:assert fetched==[0],fetched
        if mode in ('stream-pause','stream-end'):
            await end()
            await p.wait_for_function('()=>media.length===2&&!audible().length')
            await p.wait_for_timeout(350)
            assert len(fetched)==2,fetched
            await shot('buffering')
            await tid('miu-set-toggle' if mode=='stream-pause' else 'miu-set-finish').click()
            awaiting.set()
            await p.wait_for_timeout(1350)
            assert not (await current())['heads'] and len(fetched)==2,(await current(),fetched)
            await shot('silent')
            if mode=='stream-pause':
                await tid('miu-set-toggle').click()
                assert await live(3)==fetched[1],await current()
                await shot('resumed')
            else:
                await expect(tid('miu-set-recap')).to_be_visible()
                await expect(tid('miu-set-check-0')).to_have_count(0)
                await expect(tid('miu-set-name')).to_have_count(0)
                # Ending the set cancels the unresolved automatic attempt,
                # not the listener's option to play this exact queue row.
                await tid('miu-set-toggle').click()
                assert await live(3)==fetched[1]
                await shot('manual-retry')
        elif mode in ('stream-fault','stream-stall'):
            await end()
            await p.wait_for_function('()=>audible().length===1&&audible()[0].duration>41',timeout=18000 if mode=='stream-stall' else 6500)
            awaiting.set()
            await p.wait_for_timeout(650)
            now=round(await p.evaluate('audible()[0].duration'))-41
            assert len(fetched)==3 and now==fetched[2] and TITLE[fetched[1]] in preview,(now,fetched)
            await expect(tid('miu-set-live')).to_contain_text('Không phát được')
            await shot('recovered')
            await tid('miu-set-finish').click()
            await expect(tid('miu-set-recap')).to_be_visible()
        elif mode=='intro':
            await tid('miu-set-finish').click()
            await expect(tid('miu-set-recap')).to_be_visible()
            assert await stored()==(0,[0,*original])
            assert await live(1)==0
        elif mode=='silent-revoke':
            # Simulate another tab's revoke with delayed storage listener.
            await p.evaluate("k=>localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),masterEnabled:false}))",SETTINGS)
            await end()
            assert await live(2)==original[0]
            assert await stored()==(1,[0,*original])
        elif mode=='solo':
            await end()
            assert await live(2)==1
            await end()
            await expect(tid('miu-set-recap')).to_be_visible()
            await p.wait_for_timeout(1380)
            assert await stored()==(1,[0,1])
            assert not (await current())['heads'] and (await current())['calls']==2
            await shot('last-in-queue')
        elif mode=='manual':
            # A real Queue edit wins over the active plan. Its removed row
            # must not come back on the next transition or relaunch.
            await tid('miu-set-close').click()
            remove=p.get_by_label(re.compile(r'^Xoá .+ khỏi hàng chờ, vị trí 3$'))
            title=(await remove.get_attribute('aria-label')).split(' khỏi hàng')[0][4:]
            cut=TITLE.index(title)
            await remove.click()
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)).queue.length===9",arg=QUEUE)
            index,after=await stored()
            assert index==0 and cut not in after,(index,cut,after)
            await tid('miu-set-open').click()
            await expect(tid('miu-set-recap')).to_contain_text('Hàng chờ đã đổi')
            assert await live(1)==0
            await end()
            assert await live(2)==after[1]
            assert await stored()==(1,after)
            await shot('edited')
        elif mode=='stale':
            await p.evaluate("""k=>{const raw=JSON.parse(localStorage.getItem(k));
              for(const item of Object.values(raw)) item.downloadedAt+=86400;
              localStorage.setItem(k,JSON.stringify(raw))}""",DISK)
            await end()
            await expect(tid('miu-set-recap')).to_be_visible()
            await expect(tid('miu-set-recap')).to_contain_text('Không')
            assert await live(2)==original[0]
            await shot('unavailable')
        else:
            await end()
            first=await live(2);selection.append(first)
            assert first!=0 and TITLE[first] in preview,(first,preview)
            await shot('on-air')
            projection=[0,first]+[i for i in original if i!=first]
            assert await stored()==(1,projection),await stored()
            if mode in ('reload','offline','finish','disable'):
                if mode=='reload':
                    await p.reload()
                    await expect(tid('mini-player')).to_be_visible()
                    await expect(tid('mini-player')).to_contain_text(TITLE[first])
                    assert not (await current())['heads']
                elif mode=='offline':
                    await ctx.set_offline(True)
                    await expect(tid('miu-set-live')).to_have_count(0)
                    await expect(tid('miu-set-open')).to_have_count(0)
                elif mode=='disable':
                    peer=await ctx.new_page();await peer.goto('https://holysic.test/prepare')
                    await peer.evaluate("k=>localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),masterEnabled:false}))",SETTINGS)
                    await expect(tid('miu-set-live')).to_have_count(0)
                else:
                    await tid('miu-set-finish').click()
                    await expect(tid('miu-set-recap')).to_be_visible()
                await shot('returned')
                assert await stored()==(1,projection),await stored()
                if mode!='reload':
                    assert await live(2)==first
                    await end()
                    assert await live(3)==projection[2]
            else:
                for n in (3,4):
                    await end();row=await live(n)
                    assert row not in [0,*selection] and TITLE[row] in preview,(selection,row,preview)
                    selection.append(row)
                await shot('last')
                await end()
                await expect(tid('miu-set-recap')).to_be_visible()
                rest=[i for i in original if i not in selection]
                if mode in ('stop','stream-stop'):
                    await p.wait_for_timeout(800)
                    status=await current()
                    assert len(status['heads'])==0 and status['calls']==4,status
                    index=3
                else:
                    if rest:
                        assert await live(5)==rest[0]
                        index=4
                    else:
                        index=3
                        assert not (await current())['heads']
                assert await stored()==(index,[0,*selection,*rest]),await stored()
                if streams:
                    assert fetched==([0,*selection] if mode=='stream-stop' else [0,*selection,rest[0]]),fetched
                    assert not await p.evaluate('k=>Object.keys(JSON.parse(localStorage.getItem(k)||"{}")).length',DISK)
                await shot('recap')
        assert not errors and not posts,(errors,posts)
        print('PASS',mode,dict(selected=selection,session=await stored(),streams=fetched,audio=await current()),flush=True)
    except BaseException:
        await shot('error')
        print('FAIL',mode,fetched,await current(),await stored(),(await p.locator('body').inner_text())[-1150:],
              await p.evaluate("Array.from(document.querySelectorAll('[data-testid]')).map(e=>e.dataset.testid).slice(-38)"),errors,posts,flush=True)
        raise
    finally:
        awaiting.set();await ctx.close()

async def main(args):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=args.chromium,headless=True,args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:
            for mode in args.modes.split(','):await case(b,args.root.resolve(),mode,args.out)
        finally:await b.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--modes',default='return,stop,finish,offline,disable,reload,inject,intro,stale,stream,stream-fault,stream-stall,stream-pause,stream-end,stream-stop,switch,silent-revoke,manual,solo')
    parser.add_argument('--out',type=Path)
    asyncio.run(main(parser.parse_args()))
