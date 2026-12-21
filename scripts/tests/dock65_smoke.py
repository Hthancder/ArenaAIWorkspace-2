"""Navigation and rotation on top of a playing local track. No network."""
import argparse
import asyncio
import base64
import mimetypes
import re
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright, expect
from library_journey61_smoke import CASE, HOST, SCALE, SEED, SETUP
from lyric_transition60_smoke import wav


async def setup(b,a,width,labels):
    height=568 if width==320 else 844
    ctx=await b.new_context(viewport={'width':width,'height':height},has_touch=True,
          service_workers='block',timezone_id='Asia/Ho_Chi_Minh',reduced_motion='reduce' if width==320 else 'no-preference')
    p=await ctx.new_page()
    p.set_default_timeout(18000)
    err=[];outside=[]
    p.on('pageerror',lambda e:err.append(str(e)))
    await ctx.add_init_script("""Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});
      window.starts=0;const f=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){if(this instanceof HTMLAudioElement){
        window.activeAudio=this;this.addEventListener('playing',()=>window.starts++,{once:true});
      }return f.apply(this,arguments);}""")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='listen.invalid':
            if u.path=='/seed':return await r.fulfill(body='<title>Fixture</title>',content_type='text/html')
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        outside.append(u.hostname)
        return await r.abort()
    await ctx.route('**/*',route)
    await p.goto(HOST+'/seed',wait_until='commit')
    audio=base64.b64encode(wav()).decode()
    covers=await p.evaluate(SEED,[10,audio])
    await p.evaluate(CASE,[covers,width,audio])
    await p.evaluate(SETUP,[covers,width])
    await p.evaluate('''([w,labels])=>{
        const k='@holysic/preferences_v1';
        localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)),
          profileName:'Minh',tabLabels:labels,offlinePill:false,motionFx:'medium'}));
        localStorage.setItem('@holysic/app_meta_v1',JSON.stringify({schema:1,highestSchema:1,
          build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]}));
    }''',[width,labels])
    await ctx.set_offline(True)
    await p.goto(HOST,wait_until='commit')
    dock=p.get_by_test_id('app-bottom-dock')
    tabs=dock.get_by_role('tab')

    return ctx,p,dock,tabs,err,outside

async def start_track(p,tabs):
    await expect(tabs).to_have_count(4,timeout=32000)
    await tabs.nth(2).tap()
    await p.get_by_test_id('scene-library').get_by_text('Vọng mưa',exact=True).first.tap()
    await p.wait_for_function('window.activeAudio&&!activeAudio.paused&&activeAudio.currentTime>0')
    await p.evaluate('window.initial=activeAudio;window.count=starts')
    await tabs.nth(2).tap()
    await expect(tabs.nth(2)).to_have_attribute('aria-selected','true')

async def run(b,a,width,labels):
    ctx,p,dock,tabs,err,outside=await setup(b,a,width,labels)
    height=568 if width==320 else 844
    profile=str(width)+('-labels' if labels else '-icons')
    async def shot(where):
        await p.screenshot(path=a.out/(profile+'-'+where+'.png'))
    async def readings():
        return await dock.evaluate('''d=>{
           const list=d.querySelector('[role="tablist"]');
           const tabs=[...list.querySelectorAll('[role="tab"]')];
           return tabs.map(n=>{
             const b=n.getBoundingClientRect();
             const at=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
             const label=[...n.querySelectorAll('[dir=auto]')].pop();
             return [b.height.toFixed(1),n.contains(at),label?getComputedStyle(label).color:null];
           });
        }''')
    try:
        await expect(tabs).to_have_count(4,timeout=32000)
        await p.wait_for_timeout(650)
        home=await readings()
        print('HOME',profile,home)
        if labels and not a.before:
            # Check the fixture's intended colour pair, not device contrast.
            def luma(rgb):
                n=[v/255 for v in rgb]
                return sum(c*(a/12.92 if a<.04045 else ((a+.055)/1.055)**2.4)
                    for a,c in zip(n,[.2126,.7152,.0722]))
            for _,_,ink in home:
                assert ink.startswith('rgb('),ink
                a1=luma([int(x) for x in re.findall('[0-9]+',ink)])
                a2=luma([245,245,250] if width==390 else [14,14,20])
                assert (max(a1,a2)+.05)/(min(a1,a2)+.05)>4.5,ink
        await shot('home')
        await start_track(p,tabs)
        await p.wait_for_timeout(780)
        rows=await readings()
        print('STATS',profile,rows)
        await shot('library')
        if not a.before:assert all(float(h)>=43.9 and hit for h,hit,_ in rows),rows
        await tabs.nth(2).press('End')
        await expect(tabs.nth(3)).to_be_focused()
        await expect(tabs.nth(3)).to_have_attribute('aria-selected','true')
        await p.wait_for_timeout(760)
        await p.evaluate('''()=>{
            const row=document.querySelector('[data-testid="app-bottom-dock"] [role="tablist"]');
            const at=row.querySelector('[aria-selected="true"]');
            const pill=row.querySelector(':scope > :not([role="tab"])');
            window.phases=[];
            const center=e=>{const b=e.getBoundingClientRect();return b.x+b.width/2;};
            const sample=()=>{
              phases.push([innerWidth,Math.round(center(at)-center(pill))]);
              if (!window.end)requestAnimationFrame(sample);
            };sample()
        }''')
        await p.set_viewport_size(dict(width=568,height=320))
        await p.wait_for_timeout(950)
        frames=await p.evaluate('window.end=true;phases.filter(x=>x[0]===568).map(x=>x[1])')
        print(profile,'frames off-centre after rotation',sum(abs(v)>3 for v in frames),frames[:12])
        assert frames and abs(frames[-1])<=2
        if not a.before:
            # A short layout delay is OK. A spring across other tabs is not.
            assert all(abs(v)<4 or abs(v-frames[0])<3 for v in frames),frames
        await shot('wide')
        await tabs.nth(3).press('ArrowRight')
        await expect(tabs.first).to_have_attribute('aria-selected','true')
        await expect(tabs.first).to_be_focused()
        await p.set_viewport_size(dict(width=width,height=height))
        if labels:await dock.evaluate(SCALE)
        await p.wait_for_timeout(590)
        await shot('back')
        assert await p.evaluate('activeAudio===initial&&starts===count&&!activeAudio.paused')
        assert not err,err
        print('PASS',profile,'audio, geometry and next-tab focus')
    except Exception:
        await shot('failure')
        raise
    finally:await ctx.close()

async def main():
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--chromium',required=True)
    a=ap.parse_args()
    a.web=a.web.resolve()
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
            args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:
            for width,labels in ((390,True),(320,False),(320,True)):
                await run(browser,a,width,labels)
        finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
