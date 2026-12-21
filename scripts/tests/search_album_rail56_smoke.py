"""Search album shelf: two real pictured covers and one neutral on a mocked read-only catalogue."""
import argparse,asyncio,io,mimetypes,re
from pathlib import Path
from urllib.parse import urlsplit,parse_qs,unquote
from playwright.async_api import async_playwright,expect
from PIL import Image,ImageDraw
from library_download_continuity_smoke import SCALE

HOST='https://holysic.test'
QUERY='vi vung bien mau'
ALBUMS=[
    (88001,'Thành phố sau mưa','Ngân Hà',2024),
    (88002,'Vệt nắng trên mái thiếc','Huyền Sơn',2020),
    (88003,'Một đêm dưới hàng cây','Quỳnh Mi',2018),
]
def cover(index):
    palettes=[('#223b47','#79a7a6','#ebd4a5','#e27352','#112b36'),('#f2e5d1','#af7261','#efe5bb','#17675d','#d7a091')]
    bg,hill,sun,line,water=palettes[index]
    png=Image.new('RGB',(256,256),bg)
    d=ImageDraw.Draw(png)
    d.rectangle((12,12,244,244),outline=sun,width=1)
    d.ellipse((158,43,208,93),fill=sun)
    d.polygon([(13,162),(86,97),(120,136),(177,109),(242,153),(242,212),(13,217)],fill=hill)
    d.polygon([(14,190),(86,175),(139,187),(201,154),(242,176),(243,244),(14,242)],fill=water)
    for k in range(5):
        d.line((71+k*7,192+k*7,150+k*6,192+k*7),fill=line,width=2 if k==2 else 1)
    data=io.BytesIO();png.save(data,'PNG');return data.getvalue()
def item(data):
    id,name,author,year=data
    return dict(wrapperType='collection',collectionType='Album',collectionId=id,collectionName=name,
        artistId=id+120,artistName=author,releaseDate=f'{year}-03-10T00:00:00Z',
        artworkUrl100=f'https://is1-ssl.mzstatic.com/image/thumb/Music/test{id}/100x100bb.jpg' if id!=88003 else '',
        trackCount=5,country='VNM')
async def trial(b,a,width):
    ctx=await b.new_context(viewport={'width':width,'height':764 if width==320 else 844},has_touch=True,service_workers='block',
        reduced_motion='reduce' if width==320 else 'no-preference')
    p=await ctx.new_page();p.set_default_timeout(58000)
    errors=[];calls=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url);args=parse_qs(u.query)
        cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
        if u.hostname=='holysic.test':
            if u.path=='/seed':return await r.fulfill(body='<title>Fixture</title>',content_type='text/html')
            f=(a.web.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web.resolve()) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404)
        if u.hostname=='itunes.apple.com':
            if u.path=='/search':
                term=args.get('term',[''])[0];entity=args.get('entity',[''])[0]
                calls.append((term,entity))
                if term.casefold()==QUERY and entity=='album':
                    rows=[item(x) for x in ALBUMS]
                    return await r.fulfill(json={'resultCount':len(rows),'results':rows},headers=cors)
                return await r.fulfill(json={'resultCount':0,'results':[]},headers=cors)
            if u.path=='/lookup':
                target=args.get('id',[''])[0]
                data=next((album for album in ALBUMS if str(album[0])==target),None)
                if data:
                    album=item(data)
                    song=dict(album,wrapperType='track',kind='song',trackId=album['collectionId']+200,
                      trackName='Đoạn nhạc phố xa',trackTimeMillis=45000,trackNumber=1,discNumber=1,
                      previewUrl='https://audio-ssl.itunes.apple.com/unused.mp3')
                    return await r.fulfill(json={'resultCount':2,'results':[album,song]},headers=cors)
        if u.hostname=='is1-ssl.mzstatic.com':
            i=next((i for i,d in enumerate(ALBUMS[:2]) if f'test{d[0]}' in u.path),None)
            if i is not None:return await r.fulfill(body=cover(i),content_type='image/png',headers=cors)
        return await r.abort()
    a.out.mkdir(parents=True,exist_ok=True)
    await ctx.route('**/*',route)
    await p.goto(HOST+'/seed',wait_until='domcontentloaded')
    await p.evaluate("""w=>{localStorage.setItem('@holysic/preferences_v1',JSON.stringify({
      onboarded:true,language:'vi',launchAnimation:'off',openPlayerOnPlay:false,
      themeMode:w===320?'light':'dark',minimalHintSeen:true}));}""",width)
    await p.goto(HOST,wait_until='commit')
    try:
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).tap()
        await p.get_by_test_id('search-scope-menu').tap()
        await p.get_by_test_id('search-source-itunes').tap()
        await p.get_by_test_id('search-apply').tap()
        search=p.get_by_test_id('music-search-input')
        await search.fill(QUERY);await search.press('Enter')
        await p.get_by_text(ALBUMS[0][1],exact=True).filter(visible=True).first.wait_for()
        await search.blur()
        await p.get_by_text('Đã cập nhật HolySic',exact=False).filter(visible=True).first.wait_for(state='hidden')
        if a.before:
            assert await p.get_by_text('Albums',exact=True).is_visible()
            assert not await p.get_by_test_id('search-album-rail').filter(visible=True).count()
            await p.wait_for_timeout(250)
            await p.screenshot(path=a.out/f'before-{width}.png')
            print('BASELINE',width,'English Albums label and arched artwork in Vietnamese Search',flush=True)
            return
        rail=p.get_by_test_id('search-album-rail').filter(visible=True)
        await expect(rail).to_be_visible()
        await expect(rail.get_by_role('heading',name='Album tìm thấy',exact=True)).to_be_visible()
        cards=rail.get_by_test_id('search-catalogue-album')
        await expect(cards).to_have_count(3)
        decoded=rail.get_by_test_id('search-catalogue-jacket').first.locator('img').first
        await expect(decoded).to_have_js_property('complete',True)
        assert await decoded.evaluate('img=>img.naturalWidth')==256
        rects=[await j.bounding_box() for j in await rail.get_by_test_id('search-catalogue-jacket').all()]
        assert all(d and abs(d['height']-d['width'])<.5 and d['height']>=100 for d in rects),rects
        missing=cards.nth(2)
        assert not await missing.locator('img').count()
        assert await missing.evaluate("n=>!Array.from(n.querySelectorAll('*')).some(c=>getComputedStyle(c).backgroundImage.includes('gradient'))")
        await p.screenshot(path=a.out/f'after-{width}.png')
        first=rail.get_by_role('button',name='Album, Thành phố sau mưa, Ngân Hà · 2024',exact=True)
        if width==320:
            await rail.evaluate(SCALE)
            await expect(first).to_be_visible()
            await p.screenshot(path=a.out/'after-320-2x.png')
        await first.focus();await p.keyboard.press('Enter')
        detail=p.get_by_test_id('collection-scroll')
        await expect(detail).to_contain_text('Thành phố sau mưa',timeout=22000)
        await expect(detail).to_contain_text('Đoạn nhạc phố xa',timeout=22000)
        back=p.get_by_label('Quay lại',exact=True).filter(visible=True).last
        await back.tap();await back.wait_for(state='hidden')
        await expect(first).to_be_focused()
        await expect(search).to_have_value(QUERY)
        assert (QUERY,'album') in calls and not errors,(calls,errors)
        print('PASS',width,'decoded exact square jackets, localized shelf, neutral missing art, keyboard opens and returns to exact album',flush=True)
    except Exception:
        print('FAIL',width,errors,calls,(await p.locator('body').inner_text())[-1400:],flush=True)
        raise
    finally:await ctx.close()
async def main(a):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for width in map(int,a.sizes.split(',')):await trial(b,a,width)
        await b.close()
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('web',type=Path);cli.add_argument('out',type=Path);cli.add_argument('--chromium',required=True)
    cli.add_argument('--sizes',default='390,320');cli.add_argument('--before',action='store_true')
    asyncio.run(main(cli.parse_args()))
