"""Miu live set. Synthetic music and intercepted model only. Playback uses
an actual cache and audio engine. No test hooks or local edits once live."""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from dj_journey33_smoke import audio, SONGS, PREF, QUEUE, TITLE, seed, SETTINGS, KEY
from dj_agent29_smoke import HEADERS

PL='@holysic/playlists_v1'
CFG='@holysic/ai/custom_provider_v1'
CUE='Đổi gió chút, nghiêng về Jazz. Đừng xếp Indie.'
MODES=('live','auto','swap','model','responses','badmodel','cancel','changed','isolated','small','landscape','disabled','count','route','noauto','denied')

async def case(browser,root,mode,out=None,film=None):
    resp=mode in ('responses','badmodel','changed')
    small=resp or mode=='small'
    data=seed();data.pop(KEY);data[PL]=[]
    data[CFG]['apiFormat']='responses' if resp else 'chat_completions'
    data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True,blacklist=dict(artists=[],tracks=[]),
                     resumeQueue=True,autoPlaySimilar=False,crossfadeSec=0,showBeatDots=False)
    if mode=='disabled':data[SETTINGS]['masterEnabled']=False
    if mode=='isolated':data[SETTINGS]['consents']=[]
    ctx=await browser.new_context(viewport=dict(width=740 if mode=='landscape' else 320 if small else 390,
        height=320 if mode=='landscape' else 650 if small else 844),
        device_scale_factor=2 if film else 1,timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    calls=[]; errors=[]; held=asyncio.Event(); release=asyncio.Event()
    async def serve(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/prepare':return await r.fulfill(content_type='text/html',body='<!doctype html><title>Local fixture</title>')
            src=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if src.is_relative_to(root) and src.is_file():
                return await r.fulfill(path=src,content_type=mimetypes.guess_type(src)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
        if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=HEADERS)
        if r.request.method!='POST':return await r.abort()
        body=r.request.post_data_json
        calls.append(body)
        try:
            assert u.hostname=='dj.invalid' and u.path==('/v1/responses' if resp else '/v1/chat/completions')
            text=json.dumps(body,ensure_ascii=False)
            assert CUE in text and 'tools' not in body and len(calls)==1
            assert not any(x in text for x in TITLE+['private-queue-id-','blob:cached','Keep instrumental picks','approved-note'])
            if mode in ('cancel','changed','denied'):
                held.set();await release.wait()
            reply=json.dumps(dict(arc='roam',length='any',bias='not-in-command' if mode=='badmodel' else 'Jazz',avoid='Indie'))
            msg=dict(status='completed',output=[dict(type='message',role='assistant',content=[dict(type='output_text',text=reply)])]) if resp else dict(
                 choices=[dict(index=0,finish_reason='stop',message=dict(role='assistant',content=reply))])
            await r.fulfill(headers=HEADERS,json=msg)
        except AssertionError as exc:errors.append(str(exc) or 'unexpected payload');await r.abort()
    await ctx.route('**/*',serve)
    await ctx.add_init_script("""window.streams=[];const orig33=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){
        if(this.tagName==='AUDIO'&&!streams.includes(this))streams.push(this);
        return orig33.apply(this,args);
      };window.active=()=>streams.filter(s=>s.currentTime>.12&&!s.paused&&!s.muted&&s.volume>0);
    """)
    p=await ctx.new_page();p.set_default_timeout(10000)
    p.on('pageerror',lambda exc:errors.append(exc.stack or str(exc)))
    tid=lambda key:p.get_by_test_id('miu-set-'+key)
    async def click(key):
        await tid(key).click()
        if film and (mode!='auto' or hasattr(film,'cdp')): await p.wait_for_timeout(420)
    async def shot(name):
        if out:
            out.mkdir(exist_ok=True,parents=True)
            await p.wait_for_timeout(240)
            await p.screenshot(path=out/f'{mode}-{name}.png')
        if film and (mode!='auto' or hasattr(film,'cdp')): await p.wait_for_timeout(870)
    async def progress(number):
        await p.wait_for_function('n=>streams.length===n&&active().length===1&&active()[0]===streams.at(-1)',arg=number)
        return await p.evaluate("()=>[Math.round(active()[0].duration)-41,active()[0].currentTime]")
    async def end():
        await p.evaluate("()=>{const s=active()[0];s.currentTime=s.duration-.35}")
    async def rows(prefix=''):
        return [min((text.index(t),i) for i,t in enumerate(TITLE) if t in text)[1]
                for text in await p.locator('[data-testid^="miu-set-item-'+prefix+'"]').all_inner_texts()]
    async def stored(key):
        return await p.evaluate('key=>JSON.parse(localStorage.getItem(key))',key)
    try:
        await p.goto('https://holysic.test/prepare')
        # Album cover stand-ins are drawn once at fixture creation, not a UI overlay.
        tracks=await p.evaluate("""titles=>titles.map((item,i)=>{
          const c=document.createElement('canvas');c.width=c.height=144;const ctx=c.getContext('2d');
          const palette=[['#252d4b','#ec9471','#ffca76'],['#19225d','#9bc7ca','#ed5c44'],['#b34b50','#fbd881','#422749'],
          ['#535142','#c5ac87','#f3bf65'],['#168478','#fdd486','#f68e66'],['#174969','#d66965','#ffccba']][i%6];
          const g=ctx.createLinearGradient(0,0,90,144);
          g.addColorStop(0,palette[0]);g.addColorStop(1,palette[1]);ctx.fillStyle=g;ctx.fillRect(0,0,144,144);
          ctx.fillStyle=palette[2];ctx.beginPath();ctx.arc(50+i*4,53+(i%4)*7,33,0,Math.PI*2);ctx.fill();
          for(let j=0;j<6;j++){ctx.globalAlpha=.45;ctx.fillStyle=palette[0];ctx.beginPath();ctx.moveTo(-2,86+j*9);
            ctx.quadraticCurveTo(64,43+j*10+i*6,146,89+j*9);ctx.lineTo(146,146);ctx.lineTo(-2,146);ctx.fill();}
          return {...item,artworkUrl:c.toDataURL('image/png')};
        })""",SONGS)
        original=[0,4,9]
        data[QUEUE]=dict(queue=[tracks[i] for i in original],index=0,positionSec=0,shuffle=False,repeat='OFF')
        await p.evaluate("d=>Object.entries(d).forEach(([k,v])=>localStorage.setItem(k,JSON.stringify(v)))",data)
        await audio(p,tracks)
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        mini=p.get_by_test_id('mini-player')
        await mini.get_by_label('Phát',exact=True).click()
        assert (await progress(1))[0]==0
        await mini.click()
        if film and mode!='auto':await film.start(p,ctx)
        await p.get_by_label('Hàng chờ',exact=True).last.click()
        await p.wait_for_timeout(440);await shot('queue')
        if mode in ('before','disabled'):
            assert not await tid('open').count() and not calls
            print('PASS',mode,'No session affordance');return
        await click('open')
        await expect(tid('apply')).to_be_enabled()
        if mode=='small':
            await p.add_style_tag(content='div[dir="auto"]{font-size:1.9em!important}')
        await shot('draft')
        before=await rows()
        assert len(before)==3 and not calls
        if mode=='isolated':
            assert await tid('ask').count()==0
        if mode in ('model','responses','cancel','badmodel','changed','denied'):
            await click('ask');await tid('brief').fill(CUE);await shot('brief')
            assert not calls
            await click('send')
            if mode in ('cancel','changed','denied'):
                await asyncio.wait_for(held.wait(),timeout=6)
                if mode=='cancel':await click('send')
                elif mode=='denied':
                    await p.evaluate("k=>{let d=JSON.parse(localStorage.getItem(k));d.consents=[];localStorage.setItem(k,JSON.stringify(d))}",SETTINGS)
                else:
                    await end();assert (await progress(2))[0]==4
                release.set();await p.wait_for_timeout(600)
                assert not await tid('direction').count()
                assert before==await rows()
                if mode=='changed':await expect(tid('reload')).to_be_visible()
            elif mode=='badmodel':
                await expect(tid('notice')).to_contain_text('chưa hiểu')
                assert before==await rows()
            else:
                await expect(tid('direction')).to_contain_text('Jazz')
                assert all(i%2==1 for i in await rows()),await rows()
                await shot('plan')
            assert len(calls)==1 and not errors and not await stored(PL)
            assert [track['title'] for track in (await stored(QUEUE))['queue']]==[TITLE[i] for i in original]
            print('PASS',mode,'one isolated request; no action',flush=True);return
        if mode in ('small','landscape','swap'):
            await click('track-0');await tid('find').fill(TITLE[7])
            await shot('picker');await click('track-pick-0')
            assert (await rows())[0]==7
            await click('reroll');assert (await rows())[0]==7
            await click('close');await expect(tid('open')).to_be_visible()
            await click('open');assert await rows()==before
            assert not await stored(PL) and not calls
            print('PASS',mode,'local edition selection, hold, discard',flush=True);return
        if mode=='count':
            await click('length');await click('count-4');assert len(await rows())==4
            await click('pin-3');await click('size-3');assert len(await rows())==4
            await expect(tid('notice')).to_contain_text('bỏ ghim')
            await click('pin-3');await click('source')
            assert set(await rows())=={4,9}
            await click('source')
            assert await rows()==before
            assert not calls
            print('PASS count 4, preserved pins, local ↔ queue draft switch');return
        if mode in ('auto','noauto'):
            await click('size-5')
            for slot,ix in [(0,1),(2,6),(1,2)]:
                await click('track-'+str(slot));await tid('find').fill(TITLE[ix]);await click('track-pick-0')
                await click('pin-'+str(slot))
            await click('pin-4')
            if mode=='auto':
                if film:
                    await tid('auto').scroll_into_view_if_needed()
                    await film.start(p,ctx);await p.wait_for_timeout(700)
                await click('auto')
            await shot('auto')
        else:await click('pin-2')
        plan=await rows()
        await click('apply');await expect(tid('live')).to_be_visible()
        assert await rows('live')==plan and (await progress(1))[0]==0
        await shot('intro')
        await end()
        first=await progress(2)
        assert first[0]==plan[0] and await rows('live')==plan[1:],(plan,first,await rows('live'))
        await shot('first')
        if mode in ('auto','noauto'):
            await click('next');assert (await progress(3))[0]==plan[1]
            if mode=='noauto':
                await p.wait_for_timeout(900)
                assert await rows('live')==plan[2:] and not await tid('adapted').count() and not calls
                print('PASS noauto: no silent adjustment without opt-in');return
            await expect(tid('adapted')).to_be_visible()
            after=await rows('live')
            assert after[0]!=plan[2] and after[1:]==plan[3:],(plan,after)
            await shot('reacted')
            if film:await p.wait_for_timeout(1200)
            await click('undo');await expect(tid('adapted')).to_have_count(0)
            if film:await p.wait_for_timeout(1200)
            assert await rows('live')==plan[2:] and (await progress(3))[0]==plan[1]
            await click('finish');await expect(tid('recap')).to_be_visible()
            assert 'Bạn bỏ qua sớm' in await tid('recap').inner_text()
            await shot('recap')
        else:
            if mode=='route':
                await click('close');await p.get_by_label('Hàng chờ',exact=True).last.click()
                await click('resume')
                await expect(tid('live')).to_be_visible()
                assert await rows('live')==plan[1:]
            await click('edit');await click('arc-roam')
            after=await rows()
            if after==plan[1:]:await click('reroll');after=await rows()
            await shot('change')
            assert after[-1]==plan[-1] and after[0]!=plan[1],(before,plan,after)
            await click('apply');await expect(tid('live')).to_be_visible()
            assert await rows('live')==after
            now=await progress(2)
            assert now[0]==first[0] and now[1]>first[1]
            await shot('revised')
            for i,expected in enumerate(after):
                await end();actual=await progress(3+i)
                assert expected==actual[0]
                await shot('then-'+str(i))
            await end();await expect(tid('recap')).to_be_visible()
            assert (await progress(5))[0]==next(i for i in original[1:] if i not in [plan[0],*after])
            await click('check-1')
            await shot('recap')
            await click('save')
            await expect(tid('saved')).to_contain_text('Đã lưu')
            saved=await stored(PL)
            assert len(saved)==1 and [t['title'] for t in saved[0]['tracks']]==[TITLE[plan[0]],TITLE[plan[-1]]]
            await shot('saved')
            if mode=='route':
                await click('close');await p.get_by_label('Hàng chờ',exact=True).last.click()
                await click('open')
                await expect(tid('saved')).to_contain_text('Đã lưu')
                assert not await tid('save').count() and len(await stored(PL))==1
        assert not errors and not calls
        print('PASS',mode,'initial',plan,'revised',after,'actual player on',await progress(3 if mode=='auto' else 5),flush=True)
        if film:await film.end()
    except Exception:
        await shot('error')
        print('FAIL',mode,errors,'body',(await p.locator('body').inner_text())[-700:],'requests',len(calls),flush=True)
        raise
    finally:
        release.set()
        await ctx.close()

async def run(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--no-sandbox','--disable-dev-shm-usage'])
        try:
            for mode in a.modes.split(','):await case(b,Path(a.web).resolve(),mode,a.out)
        finally:await b.close()
if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('web');args.add_argument('--out',type=Path)
    args.add_argument('--chromium');args.add_argument('--modes',default=','.join(MODES))
    asyncio.run(run(args.parse_args()))
