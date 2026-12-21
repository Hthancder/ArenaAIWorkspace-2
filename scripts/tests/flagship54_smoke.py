"""Compare Flagship's actual artwork hierarchy and controls on exported builds."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player,TITLE

async def check(b,a,case,width):
    base='reduce' if case=='short' else case
    page,errors=await open_player(b,a.web.resolve(),a.out,width,base,
        sidecar='[00:00.50]Gió đi qua hiên nhà\n[00:20.00]Còn tiếng nước bên hồ',preferences={'onboarded':True,'playerStyle':'FLAGSHIP','themeMode':'dark'},has_touch=True,offline_fixture=True)
    try:
        dialog=page.get_by_role('dialog').last
        art=dialog.get_by_test_id('player-sleeve')
        next_=dialog.get_by_label('Bài tiếp',exact=True).last
        pause=dialog.get_by_label('Tạm dừng',exact=True).last
        lyrics=dialog.get_by_label('Lời nhạc',exact=True).last
        queue=dialog.get_by_label('Hàng chờ',exact=True).last
        title=dialog.get_by_role('button',name=TITLE+' · Ngân Hà',exact=True)
        await expect(art).to_be_visible()
        await expect(title).to_be_visible()
        photo=art.locator('img').first
        await photo.wait_for()
        await expect(photo).to_have_js_property('complete',True)
        assert await photo.evaluate('e=>e.naturalWidth>4')
        detail=await dialog.evaluate("""d=>{
          const bounds=e=>{const r=e?.getBoundingClientRect();return r?[r.x,r.y,r.width,r.height]:[]};
          const controls=['Bài trước','Tạm dừng','Bài tiếp','Lời nhạc','Hàng chờ'].map(n=>{
            const e=[...d.querySelectorAll('[aria-label]')].find(b=>b.getAttribute('aria-label')===n);
            const b=bounds(e),at=b.length&&document.elementFromPoint(b[0]+b[2]/2,b[1]+b[3]/2);
            return {n,b,hit:!!at&&e.contains(at)};
          });
          const art=d.querySelector('[data-testid="player-sleeve"]');
          const title=[...d.querySelectorAll('[aria-label]')].find(e=>e.getAttribute('aria-label')==='Giữa hai mùa · Ngân Hà');
          const gradients=[...d.querySelectorAll('*')].filter(e=>getComputedStyle(e).backgroundImage.includes('linear-gradient')).length;
          return {controls,art:bounds(art),title:bounds(title),gradients};
        }""")
        print(case,width,detail,flush=True)
        assert all(v['hit'] and min(v['b'][2:])>=43 for v in detail['controls']),detail
        assert detail['title'][1]>=detail['art'][1]+detail['art'][3],detail
        await page.screenshot(path=a.out/f'{case}-{width}.png')
        if case=='day' and not a.baseline:
            await queue.tap()
            await expect(page.get_by_role('heading',name='Hàng chờ phát',exact=True)).to_be_visible()
            await page.get_by_text('Xong',exact=True).last.tap()
            await lyrics.tap()
            await expect(page.get_by_test_id('lyrics-page')).to_be_visible()
        assert await page.evaluate('music===originalMusic && !music.paused && starts===startCount')
        assert not errors,errors
        print('PASS',case,width,'cover, title, actual controls and same audio',flush=True)
    finally:await page.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for name,w in [('day',390),('night',390),('short',320)]:
            if name in a.cases:await check(b,a,name,w)
        await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('web',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
 p.add_argument('--baseline',action='store_true')
 p.add_argument('--cases',nargs='+',choices=['day','night','short'],default=['day','night','short'])
 asyncio.run(main(p.parse_args()))
