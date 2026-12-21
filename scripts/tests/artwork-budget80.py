"""Count real Web Search jacket requests before and after moving down the list."""
import argparse, asyncio, io, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright,expect
from PIL import Image,ImageDraw

HOST='https://jacket.holysic.test'
COVER='https://cover.fixture.invalid/covers/'
TITLE='Một bình minh'
QU='jacket sample'
def jacket(n):
    canvas=Image.new('RGB',(80,80),((35+n*13)%244,(44+n*29)%244,(78+n*19)%244))
    g=ImageDraw.Draw(canvas)
    g.ellipse((23,17,59,53),fill=(247,207,125))
    g.polygon([(0,67),(34,44),(51,60),(80,47),(80,80),(0,80)],fill=(32,40,51))
    b=io.BytesIO();canvas.save(b,'PNG');return b.getvalue()
async def trial(b,a,width):
    c=await b.new_context(viewport={'width':width,'height':844 if width==390 else 640},service_workers='block',
        has_touch=True,locale='vi-VN',reduced_motion='reduce')
    seen=set(); errors=[]
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
            f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.app) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        cors={'Access-Control-Allow-Origin':'*'}
        if u.hostname=='itunes.apple.com' and u.path=='/search':
            filters=parse_qs(u.query)
            q=filters.get('term',[''])[0]
            k=filters.get('entity',[''])[0]
            records=[{'trackId':913090+i,'wrapperType':'track','kind':'song',
                'trackName':f'{TITLE} {i:02}','artistName':'An Trầm','trackTimeMillis':132000,
                'collectionName':'Ánh sớm','artworkUrl100':f'{COVER}{i}.png'}
                for i in range(20)] if q==QU and k=='song' else []
            return await r.fulfill(headers=cors,json={'results':records})
        if u.hostname=='cover.fixture.invalid':
            seen.add(u.path)
            n=int(Path(u.path).stem)
            return await r.fulfill(headers=cors,body=jacket(n),content_type='image/png')
        return await r.abort()
    await c.route('**/*',route)
    p=await c.new_page();p.on('pageerror',lambda e:errors.append(str(e)));p.set_default_timeout(13000)
    t=p.get_by_test_id
    try:
        await p.goto(HOST+'/seed')
        await p.evaluate("""()=>{
          localStorage['@holysic/preferences_v1']=JSON.stringify({onboarded:true,language:'vi',themeMode:'dark',
            minimalHintSeen:true,enableBlur:false,launchAnimation:'off',aiDjEnabled:false,musicVideo:false});
          localStorage['@holysic/app_meta_v1']=JSON.stringify({schema:1,highestSchema:1,build:'dev+dev',
            version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
        }""")
        await p.goto(HOST)
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
        await t('search-scope-menu').tap();await t('search-source-itunes').tap();await t('search-apply').tap()
        field=t('music-search-input');await field.fill(QU);await field.press('Enter')
        results=t('search-results')
        first=results.get_by_text(TITLE+' 00',exact=True)
        last=results.get_by_text(TITLE+' 19',exact=True)
        await expect(first).to_be_visible()
        await p.wait_for_function('()=>[...document.images].some(i=>i.src.includes("/covers/0.png")&&i.naturalWidth===80)')
        await last.wait_for(state='attached')
        await p.wait_for_timeout(700)
        before=set(seen);print('INITIAL_JACKET_REQUESTS',width,len(before),sorted(before),flush=True)
        if a.before:assert len(before)==20,sorted(before)
        else:
            assert 1<=len(before)<18,sorted(before)
            assert '/covers/19.png' not in before
        await last.scroll_into_view_if_needed()
        await expect(last).to_be_in_viewport()
        for _ in range(30):
            if '/covers/19.png' in seen:break
            await p.wait_for_timeout(100)
        assert '/covers/19.png' in seen and not errors,(seen,errors)
        await p.wait_for_function('()=>[...document.images].some(i=>i.src.includes("/covers/19.png")&&i.naturalWidth===80)')
        await last.evaluate("""x=>x.closest('[tabindex="0"]').focus()""")
        assert await last.evaluate("""x=>x.closest('[tabindex="0"]')===document.activeElement""")
        print('LAST_EXACT_JACKET_DECODES_AND_ROW_STAYS_KEYBOARD_FOCUSABLE',width,len(seen),flush=True)
    finally:await c.close()

async def main(a):
    a.app=a.app.resolve()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for w in (390,320):await trial(b,a,w)
        await b.close()
p=argparse.ArgumentParser();p.add_argument('app',type=Path);p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
