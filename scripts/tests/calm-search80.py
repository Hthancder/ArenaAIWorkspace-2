"""Actual Search entry, 20 fixtures, app motion levels and system Reduce Motion.
Counts distinct inline transforms only on real catalogue result rows.
"""
import argparse,asyncio,mimetypes
from pathlib import Path
from urllib.parse import parse_qs,unquote,urlsplit
from playwright.async_api import async_playwright,expect

HOST='https://quiet-holysic.test'
TITLE='Xuân sớm 00'
FIRST='Xuân sớm'
PREF='@holysic/preferences_v1'
RECORD="""()=>{
 const painted=new Set();
 window.resultTransforms=()=>[...painted];
 const scan=()=>{
   const label=[...root.querySelectorAll('div')].find(n=>n.childNodes.length===1&&n.textContent==='Xuân sớm 00');
   for(let n=label,i=0;n&&i<14;n=n.parentElement,i++){
     const v=n.style.transform;
     if(v.includes('translateY')&&v!=='translateY(0px)')painted.add(v);
   }
 };
 window.cancelMotionAudit=new MutationObserver(scan);
 const root=document.querySelector('[data-testid="search-results"]');
 if(!root)throw Error('Missing results surface');
 window.cancelMotionAudit.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['style']});
}"""

async def trial(b,a,level,system):
    c=await b.new_context(viewport={'width':390,'height':844},locale='vi-VN',service_workers='block',
        has_touch=True,reduced_motion=system)
    errors=[]
    async def route(r):
        u=urlsplit(r.request.url)
        cors={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
            f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.app) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='itunes.apple.com' and u.path=='/search':
            kind=parse_qs(u.query).get('entity',[''])[0]
            items=[dict(trackId=87320+i,wrapperType='track',kind='song',trackName=f'Xuân sớm {i:02}',
                artistName='Quân',trackTimeMillis=126003,collectionName='Một buổi sáng') for i in range(20)]
            return await r.fulfill(headers=cors,json={'results':items if kind=='song' else []})
        return await r.abort()
    await c.route('**/*',route)
    p=await c.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
    p.set_default_timeout(15000)
    t=p.get_by_test_id
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate("""fx=>{
          localStorage['@holysic/preferences_v1']=JSON.stringify({onboarded:true,language:'vi',motionFx:fx,
            minimalHintSeen:true,enableBlur:false,themeMode:'dark',aiDjEnabled:false,launchAnimation:'off'});
          localStorage['@holysic/app_meta_v1']=JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',
            version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
        }""",level)
        await p.goto(HOST)
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
        await t('search-scope-menu').tap()
        await t('search-source-itunes').tap()
        await t('search-apply').tap()
        await p.evaluate(RECORD)
        inp=t('music-search-input');await inp.fill('Xuan som');await inp.press('Enter')
        head=t('search-results').get_by_text(TITLE,exact=True)
        await expect(head).to_be_visible()
        await p.wait_for_timeout(750)
        count=await p.evaluate('resultTransforms().length')
        last=t('search-results').get_by_text('Xuân sớm 19',exact=True)
        await last.scroll_into_view_if_needed()
        await expect(last).to_be_in_viewport()
        assert not errors,errors
        print('RESULT_TRANSFORM_SAMPLES',level,system,count,flush=True)
        if a.before:
            if system=='no-preference':assert count>=6,count
        elif level=='off' or system=='reduce':assert count==0,count
        else:assert count>=6,count
    finally:await c.close()

async def main(a):
    a.app=a.app.resolve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for level,system in [('off','no-preference'),('medium','no-preference'),('medium','reduce')]:
            await trial(b,a,level,system)
        await b.close()

p=argparse.ArgumentParser()
p.add_argument('app',type=Path);p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
