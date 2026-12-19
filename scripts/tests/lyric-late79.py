"""An app-owned lyric result comes back while the time/lyric finder is open; no exterior web traffic."""
import argparse,asyncio,os,sys
from pathlib import Path
from urllib.parse import urlsplit
from playwright.async_api import async_playwright,expect
sys.path.insert(0,os.environ.get('HS79_FIXTURES',str(Path(__file__).parent)))
import player_reviews71_smoke as f
from full_cover38_smoke import enter_cover

class Window:
    def __init__(self,b):
        self.b=b;self.wait=asyncio.Event();self.release=asyncio.Event()
    async def new_context(self,**attrs):
        c=await self.b.new_context(**attrs)
        original=c.route
        async def hook(glob,handler):
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='lrclib.net':
                    self.wait.set()
                    await self.release.wait()
                    body=dict(id=29001,trackName='Nắng cuối ngày',artistName='Ngân Hà',albumName='Bên kia hồ',
                        duration=120,plainLyrics='Hoa qua sông\nLời đến nhẹ',syncedLyrics='[00:13.00]Hoa qua sông\n[00:17.80]Lời đến nhẹ')
                    try:await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json=body if u.path.endswith('/get') else [body])
                    except Exception:pass
                else:await handler(r)
            return await original(glob,route)
        c.route=hook
        return c

async def run(b,a):
    base=f.BASE
    f.BASE=base[:base.index("  put('lyrics_index'")]+ "}"
    f.BASE=f.BASE.replace("put('preferences',prefs);","""prefs.lyricsSources={lrclib:true,youlyplus:false,
        netease:false,kugou:false,zing:false,lyricsovh:false};put('preferences',prefs);""")
    box=Window(b)
    try:c,p,e=await f.player(box,a,390,False)
    finally:f.BASE=base
    try:
        await asyncio.wait_for(box.wait.wait(),5)
        if a.stage:await enter_cover(p)
        opener=p.get_by_test_id('fullscreen-passage-open' if a.stage else 'passage-open')
        await opener.tap()
        field=p.get_by_test_id('lyrics-find-input')
        await expect(field).to_be_visible()
        await f.keep_sound(p)
        await field.fill('0:16')
        await expect(field).to_have_value('0:16')
        box.release.set()
        if a.before:
            await expect(field).to_have_count(0,timeout=9000)
            print('R78_FINDER_CLOSES_ON_LATE_LYRICS',flush=True)
        else:
            await p.wait_for_timeout(850)
            await expect(field).to_have_value('0:16')
            await expect(p.get_by_test_id('passage-commit')).to_contain_text('0:16')
            await field.fill('Hoa qua song')
            await expect(p.get_by_text('Hoa qua sông',exact=True).last).to_be_visible()
            await f.same_sound(p)
            print('R79_KEEPS_FINDER_AND_TYPED_DESTINATION', 'fullscreen' if a.stage else 'player',flush=True)
        assert not e,e
    except Exception:
        await f.shot(p,a,'late-lyric-error');raise
    finally:box.release.set();await c.close()

async def main(a):
    async with async_playwright() as v:
        b=await v.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        await run(b,a);await b.close()
p=argparse.ArgumentParser();p.add_argument('web',type=Path);p.add_argument('out',type=Path)
p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true');p.add_argument('--stage',action='store_true')
a=p.parse_args();a.out.mkdir(parents=True,exist_ok=True);asyncio.run(main(a))
