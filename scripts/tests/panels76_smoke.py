"""Portrait panel layout and navigation with an actual local WAV and synthetic lyrics."""
import asyncio,sys
from types import SimpleNamespace
from pathlib import Path
from playwright.async_api import async_playwright, expect
import player_reviews71_smoke as f
a=SimpleNamespace(web=Path(sys.argv[1]),out=Path(sys.argv[2]))
a.out.mkdir(parents=True,exist_ok=True)
f.BASE=f.BASE.replace("lines:2,fp","lines:24,fp").replace("""lines:[{id:'line-open',text:'Cơn gió qua thềm',startSec:1,endSec:11,endEstimated:false},
      {id:'line-close',text:'Nắng cuối ngày',startSec:12,endSec:19,endEstimated:false}]""","""lines:Array.from({length:24},(_,i)=>({id:'verse-'+i,text:['Cơn gió qua thềm','Mang theo mùa nắng cũ','Có con thuyền giấy','Ngủ quên ở bên hồ','Em cười nghiêng phố','Đèn chiều cũng lên theo'][i%6],startSec:i*5,endSec:i*5+5,endEstimated:false}))""")
async def run(b,w):
    c,p,e=await f.player(b,a,w,True)
    p.set_default_timeout(7000)
    await p.evaluate('song.playbackRate=.25')
    await f.keep_sound(p)
    t=p.get_by_test_id
    label=lambda name:f.label(p,name)
    async def go(name):await label(name).click()
    async def shot(name):await f.shot(p,a,name+str(w))
    async def hit(el):
        x,y,width,height,ok=await el.evaluate(f.HIT)
        assert ok and width>=44 and height>=44 and x>=0 and x+width<=w,(w,x,y,width,height,ok)
        return y
    async def close():
        await p.keyboard.press('Escape')
        await t('listening-sheet').wait_for(state='detached')
    try:
        await go('Lời nhạc')
        await t('lyrics-page').wait_for()
        await p.wait_for_timeout(320)
        lines=await t('lyrics-page').bounding_box()
        assert lines['height']>=(260 if w==320 else 530),lines
        for name in ['Bài trước','Bài tiếp','Tiến độ bài hát']:await hit(label(name))
        start=await hit(label('Tạm dừng'))
        await t('pane-controls').click()
        await t('pane-more').wait_for()
        for name in ['Thích','Trộn bài','Âm lượng']:await hit(label(name))
        assert start==await hit(label('Tạm dừng'))
        await shot('expanded')
        await p.keyboard.press('Escape')
        await t('pane-more').wait_for(state='detached')
        await t('lyrics-tools-toggle').click()
        await shot('text')
        await t('lyrics-tools-toggle').click()
        await go('Hẹn giờ')
        await go('Đóng')
        await hit(t('lyrics-reader-toggle'))
        await go('Hàng chờ')
        await p.wait_for_timeout(400)
        rows=await t('queue-tracks').bounding_box()
        assert rows['height']>=(210 if w==320 else 435),rows
        await t('queue-summary').click()
        await t('queue-time-details').wait_for()
        await shot('duration')
        await t('queue-summary').click()
        await t('queue-remove-4').click()
        await t('queue-row-undo').wait_for()
        await go('Hẹn giờ')
        await t('listening-sheet').wait_for()
        assert await t('queue-tracks').evaluate("e=>!!e.closest('[inert]')")
        await close()
        await hit(t('queue-row-undo'))
        await shot('undo')
        await t('queue-row-undo').click()
        await t('queue-row-4').wait_for()
        await go('Tìm trong hàng chờ')
        field=label('Tìm bài trong hàng chờ')
        await field.fill('mua tren hien')
        await go('Kết quả tiếp theo')
        await p.wait_for_timeout(400)
        detail=await t('queue-match-details').inner_text()
        assert '2024' in detail,detail
        await shot('find')
        for name in ('Tuỳ chọn bài hát','Đường phát · Bản tải về','Hẹn giờ'):
            await go(name)
            await t('listening-sheet').wait_for()
            await close()
            assert await field.input_value()=='mua tren hien'
            assert (await t('queue-match-details').inner_text())==detail
        await shot('restored')
        await go('Đóng tìm trong hàng chờ')
        await go('Xong')
        await hit(t('lyrics-reader-toggle'))
        await go('Lời nhạc')
        await go('Nắng cuối ngày · Ngân Hà')
        await t('track-shortcuts').wait_for()
        await p.wait_for_timeout(360)
        ys=[await hit(label(item)) for item in ['Phát kế tiếp','Cuối hàng chờ','Thích','Playlist']]
        assert len(set(ys))==1,ys
        await hit(t('track-manage'))
        await t('track-manage').click()
        await hit(label('Không muốn nghe…'))
        await p.keyboard.press('Escape')
        await expect(t('track-manage')).to_be_focused()
        await p.keyboard.press('Escape')
        await f.same_sound(p)
        assert not e,e
        print('PASS',w,'lyrics',lines['height'],'queue',rows['height'],'retained',detail, 'shortcut y',ys)
    except Exception:
        print(e,(await p.locator('body').inner_text())[-380:])
        await shot('error')
        raise
    finally:await c.close()
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=sys.argv[3] if len(sys.argv)>3 else '/tmp/chromium',args=['--disable-gpu'])
        for w in (320,390):await run(b,w)
        await b.close()
asyncio.run(main())
