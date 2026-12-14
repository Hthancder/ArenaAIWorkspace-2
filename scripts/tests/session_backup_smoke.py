"""Explicit F.4 session files at the actual library entry, with an isolated synthetic account.
Uses the CLI/fixture from session_faults_smoke.py: <web> --chromium <exe>.
"""
import asyncio
import json
from session_faults_smoke import context, args, errors, async_playwright


async def exercise(browser,width):
    ctx,p=await context(browser,width=width)
    tid=p.get_by_test_id
    async def open_files():
        await p.get_by_role('tab',name='Thư viện',exact=True).first.click()
        await p.get_by_text('Lịch sử nghe',exact=True).first.click()
        await tid('sessions-library').click()
        await tid('session-files').click()
        await tid('session-import').wait_for()
    async def add(raw):
        async with p.expect_file_chooser() as chooser:
            await tid('session-import').click()
        await (await chooser.value).set_files({'name':'HolySic.holysic-sessions.json',
            'mimeType':'application/json','buffer':raw})
    async def shelf():return await p.evaluate('shelf()')
    try:
        await p.evaluate("""()=>{
          const s=shelf(), item=structuredClone(s.items[0]);
          delete item.automatic;
          item.id='own-q';item.name='Đường về';item.cursor='x2';item.index=1;item.positionSec=157;
          item.queue=['x1','x2'].map(key=>({...item.queue[0],id:'lf:Hidden/X.wav',source:'local',
            localIdentity:'secret-123',title:'X',albumId:'lf:Hidden',_playerRow:{key,playlist:'Q'}}));
          s.items.unshift(item);s.revision++;localStorage.setItem(BOOK,JSON.stringify(s));
        }""")
        await p.reload()
        await open_files()
        before=await shelf()
        await tid('session-export').click()
        async with p.expect_download() as download:
            await tid('session-file-confirm').click()
        raw=(await (await download.value).path()).read_bytes()
        payload=json.loads(raw)
        assert len(payload['items'])==1 and payload['items'][0]['cursor']=='x2'
        for token in [b'Hidden',b'secret-123',b'blob:',b'streamUrl',b'autoKeep',b'localIdentity']:
            assert token not in raw
        assert await shelf()==before
        await add(raw.replace(b'"version":1',b'"version":9'))
        await p.get_by_text('Tệp không đúng định dạng hoặc có dữ liệu không thể chuyển.',exact=True).wait_for()
        assert await shelf()==before
        await add(raw)
        assert await tid('session-file-confirm').is_disabled()
        await tid('session-file-row-0').click()
        await tid('session-file-cancel').click()
        assert await shelf()==before
        await add(raw)
        await tid('session-file-row-0').click()
        await p.evaluate("window.failPhase='shelf'")
        await tid('session-file-confirm').click()
        await p.get_by_text('Chưa xác nhận được bản lưu. Kiểm tra dung lượng rồi thử lại.',exact=True).wait_for()
        assert await shelf()==before
        await p.evaluate("window.failPhase=null")
        await tid('session-file-confirm').click()
        await tid('session-files').wait_for()
        after=await shelf()
        assert len(after['items'])==5 and after['autoKeep']==before['autoKeep']
        assert all(item in after['items'] for item in before['items'])
        new=next(s for s in after['items'] if s['name']=='Đường về (2)')
        assert new['cursor']=='x2' and new['index']==1 and new['positionSec']==157
        assert not new.get('automatic') and new['queue'][1]['id']=='lf:portable-0'
        assert not await p.evaluate('played.length')
        await p.reload()
        await p.get_by_role('tab',name='Thư viện',exact=True).first.click()
        await p.get_by_text('Lịch sử nghe',exact=True).first.click()
        await tid('sessions-library').click()
        await tid('saved-'+new['id']).click()
        await p.get_by_text('Tìm lại tệp',exact=True).first.wait_for()
        assert not await tid('session-play').count()
        assert not await p.evaluate('played.length') and not errors, errors
        print('PASS F4 backup',width,flush=True)
    except Exception:
        print((await p.locator('body').inner_text())[-480:],errors,flush=True)
        raise
    finally:
        await ctx.close()


async def main():
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for width in [390,320]:
                await exercise(browser,width)
        finally:
            await browser.close()


if __name__=='__main__':
    asyncio.run(main())
