"""One real offline app session restoration. No external URLs used."""
import os,sys,asyncio
from pathlib import Path
from playwright.async_api import expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
from session_faults_smoke import async_playwright, route, args, INIT, BASE, RAW, SEED

EXACT="""(matching)=>{const book=shelf(),b=book.items[2],t=b.queue[0],n='@holysic/downloads_v1',d=JSON.parse(localStorage.getItem(n));
 const present=d[t.id], old=t.id;
 t.title='Mưa ngoài hiên';t.album='Thu · Bản 2024';t.albumId='album24';t.isrc='VNHSX2400100';
 if (matching) {t.savedAlbumAt=1697043520000;} t.source=matching?'itunes':'offline';
 present.track={...present.track,title:'Mưa ngoài hiên',album:matching?t.album:'Đêm · Bản 2012',albumId:matching?t.albumId:'album12',isrc:matching?t.isrc:'VNHSX1200100'};
 present.downloadedAt=matching?t.savedAlbumAt:1431600000000;
 b.name='Trở lại 2024';book.items=[b];
 localStorage.setItem(BOOK,JSON.stringify(book));localStorage.setItem(n,JSON.stringify(d));
 localStorage.setItem(PREF,JSON.stringify({language:'vi',onboarded:true,launchAnimation:'off',themeMode:'dark',
    resumeQueue:true,minimalHintSeen:true,playerStyle:'FLAGSHIP',aiDjEnabled:false,crossfadeSec:0,jukeboxMode:'off'}));
}"""
async def check(browser,case):
    c=await browser.new_context(viewport={'width':390,'height':820},has_touch=True,service_workers='block',locale='vi-VN')
    await c.add_init_script(INIT)
    await c.route('**/*',route)
    p=await c.new_page()
    p.set_default_timeout(9000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    t=p.get_by_test_id
    async def shot(label):
        out=os.getenv('SHOT_DIR')
        if out:
            Path(out).mkdir(parents=True,exist_ok=True)
            await p.wait_for_timeout(150)
            await p.screenshot(path=Path(out)/('session-'+case+'-'+label+'.png'))
    try:
        await p.goto(BASE+'/seed')
        await p.evaluate(SEED,{'raw':RAW})
        await p.evaluate(EXACT,case=='match')
        await p.goto(BASE)
        await t('mini-player').get_by_text('Nhạc A',exact=True).wait_for()
        await t('mini-player').get_by_label('Phát',exact=True).tap()
        await p.wait_for_function('played.length&& !played[0].paused && played[0].currentTime>156')
        await c.set_offline(True)
        await p.wait_for_timeout(400)
        await t('home-saved-audit-b').wait_for()
        shortcut=t('home-saved-play-audit-b')
        await p.wait_for_timeout(2400)
        await shot('home')
        if case in ('before','match'):
            if case=='before':
                await expect(shortcut).to_be_visible()
                await t('home-saved-audit-b').tap()
                await expect(t('session-play')).to_be_visible()
                await shot('detail')
                await t('session-play').tap()
            else: await shortcut.tap()
            await p.wait_for_function("now().cursor==='kB' && played.some(x=>x!==played[0]&&!x.paused)")
            snap=await p.evaluate("()=>({id:now().queue[now().index].id,label:now().queue[now().index].album,boundDownloaded:now().queue[now().index].savedAlbumAt, audible:played.at(-1).currentTime, wasPlaying:!played[0].paused})")
            print('WRONG_REPLACEMENT_PLAYED' if case=='before' else 'EXACT_OFFLINE_RESUME',snap, flush=True)
            assert 15<=snap['audible']<=18 and not snap['wasPlaying']
        else:
            await expect(shortcut).to_have_count(0)
            await t('home-saved-audit-b').tap()
            await p.get_by_text('Bản tải của lần nghe này không còn trên máy.',exact=True).wait_for()
            await shot('detail')
            print('DETAIL', (await p.locator('[role=dialog]').last.inner_text(timeout=3500))[-420:],flush=True)
            await expect(t('session-play')).to_have_count(0)
            await expect(t('session-open')).to_have_count(0)
            await p.wait_for_timeout(350)
            assert await p.evaluate("now().cursor==='x2'&& played.length===1 && !played[0].paused")
            print('EXACT_MISMATCH_KEEPS_EXISTING_AUDIO',flush=True)
        assert not errors,errors
    except Exception:
        await shot('error');raise
    finally:await c.close()

async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=args.chromium,args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        for k in args.only or ['mismatch','match']: await check(b,k)
        await b.close()
asyncio.run(main())
