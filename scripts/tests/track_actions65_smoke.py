"""Track menu: reach the intended recording, keep playback intact."""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright, expect
from dock65_smoke import SCALE, setup, start_track

async def run(b,a,width,labels):
    ctx,p,dock,tabs,err,outside=await setup(b,a,width,labels)
    button=lambda text:p.get_by_role('button',name=text,exact=True).last
    async def shot(label):
        await p.screenshot(path=a.out/(f'{width}-'+label+'.png'))
    async def measure(label):
        rows=await p.locator('[role=dialog] [role=button]').evaluate_all("""bs=>bs.map(el=>{
            const r=el.getBoundingClientRect(),hit=el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            return [el.getAttribute('aria-label')||el.textContent.slice(-12),Math.round(r.top),Math.round(r.height),hit]
        })""")
        print(width,label,rows[:6],rows[-1:])
        await shot(label)
        return rows
    try:
        await start_track(p,tabs)
        opener=p.get_by_test_id('scene-library').get_by_role('button',name='Tuỳ chọn Vọng mưa',exact=True).first
        await opener.focus()
        await opener.press('Enter')
        await expect(button('Phát kế tiếp')).to_be_visible()
        if not a.before:
            await p.keyboard.press('Escape')
            await expect(button('Phát kế tiếp')).to_have_count(0)
            await expect(tabs.nth(2)).to_have_attribute('aria-selected','true')
            await opener.press('Enter')
        await p.wait_for_timeout(820)
        await measure('portrait')
        if not a.before:
            discover=p.get_by_test_id('track-discover')
            manage=p.get_by_test_id('track-manage')
            await expect(discover).to_have_attribute('aria-expanded','false')
            await expect(button('Xem album')).to_have_count(0)
            await discover.press('Enter')
            await expect(button('Xem album')).to_be_visible()
            await shot('discover')
            await button('Xem album').focus()
            await p.keyboard.press('Escape')
            await expect(discover).to_be_focused()
            await expect(button('Xem album')).to_have_count(0)
            await manage.press('Enter')
            await expect(button('Xoá bản tải')).to_be_visible()
            await shot('manage')
            await p.keyboard.press('Escape')
            await expect(manage).to_be_focused()
            await expect(button('Xoá bản tải')).to_have_count(0)
        await p.set_viewport_size(dict(width=568,height=320))
        await p.wait_for_timeout(310)
        await measure('wide')
        await p.locator('[role=dialog]').last.evaluate(SCALE)
        await p.wait_for_timeout(250)
        rows=await measure('wide-2x')
        quick=['Phát kế tiếp','Cuối hàng chờ','Đã thích','Playlist']
        reach=[label for label,y,h,hit in rows if hit and h>=44 and label in quick]
        print(width,'wide 2× within reach',len(reach),'of 4')
        if not a.before:
            assert reach==quick
            assert all(any(r[0]==name and r[2]>=44 and r[3] for r in rows)
              for name in ('Khám phá bài hát','Quản lý bài hát'))
            assert any(r[0]=='Đóng' and r[2:]==[44,True] for r in rows)
            await button('Playlist').tap()
        else:await button('Playlist').press('Enter')
        await expect(p.get_by_test_id('playlist-add-name')).to_be_visible()
        await measure('picker')
        await p.keyboard.press('Escape')
        await p.wait_for_timeout(380)
        print(width,'Escape picker →',await button('Phát kế tiếp').count())
        if not a.before:
            field=p.get_by_test_id('playlist-add-name')
            action=button('Playlist')
            await expect(action).to_be_focused()
            await action.press('Space')
            await expect(field).to_be_visible()
            await button('Về bài hát').tap()
            await expect(action).to_be_focused()
            # A misplaced tap on the destructive row must not silently drop a song.
            read_downloads="JSON.parse(localStorage.getItem('@holysic/downloads_v1'))"
            snapshot=await p.evaluate(read_downloads)
            prompts=[]
            async def cancel(d):
                prompts.append(d.message)
                await d.dismiss()
            p.once('dialog',cancel)
            await manage.press('Enter')
            drop=button('Xoá bản tải')
            await drop.press('Enter')
            await expect(action).to_be_visible()
            assert len(prompts)==1 and all(t in prompts[0] for t in ['Vọng mưa','An Nhiên','2012']),prompts
            assert snapshot==await p.evaluate(read_downloads)
            last=button('Không muốn nghe…')
            await last.focus()
            await last.press('Enter')
            await expect(last).to_have_attribute('aria-expanded','true')
            await p.wait_for_timeout(720)
            options=await measure('expanded')
            assert all(hit and h>=44 for name,y,h,hit in options[-2:]),options
            await last.press('Enter')
            await expect(last).to_have_attribute('aria-expanded','false')
            await action.focus()
            await action.press('Enter')
            await field.fill('Dưới hiên nhà')
            add=p.get_by_test_id('playlist-add-create')
            await add.tap()
            await expect(field).to_have_count(0)
            await expect(button('Phát kế tiếp')).to_have_count(0)
            await p.wait_for_function("""()=>{
              const a=JSON.parse(localStorage.getItem('@holysic/playlists_v1'));
              return a.length===3&&a[0].name==='Dưới hiên nhà'&&a[0].tracks.length===1
                  &&a[0].tracks[0].title==='Vọng mưa'&&a[0].tracks[0].id==='itunes-r20-2';
            }""")
            # A different song can be removed without affecting the playing copy.
            second=p.get_by_test_id('scene-library').get_by_role('button',name='Tuỳ chọn Con đường ven biển',exact=True).first
            await second.press('Enter')
            heading=p.get_by_test_id('track-info-disclosure')
            await heading.focus()
            await heading.press('Space')
            info=p.get_by_test_id('track-info-copy')
            await expect(info).to_be_visible()
            await expect(info).to_contain_text('Con đường ven biển')
            await expect(info).to_contain_text('2024')
            await expect(info).to_contain_text('2:00')
            await info.evaluate(SCALE)
            await p.wait_for_timeout(2400)  # let the playlist receipt leave the title area
            await shot('edition')
            await p.keyboard.press('Escape')
            await expect(heading).to_be_focused()
            await expect(info).to_have_count(0)
            async def accept(d):
                prompts.append(d.message)
                await d.accept()
            p.once('dialog',accept)
            await manage.press('Enter')
            await drop.press('Enter')
            await expect(drop).to_have_count(0)
            await p.wait_for_function('!('+read_downloads+')["itunes-r20-0"]')
            after=await p.evaluate(read_downloads)
            assert '2024' in prompts[1] and 'Con đường ven biển' in prompts[1],prompts
            assert set(snapshot)-set(after)=={'itunes-r20-0'}
            assert snapshot['itunes-r20-2']==after['itunes-r20-2']
            print('PASS',width,'nested Back, Escape, Space, reveal options, exact single add, cancel and remove one download')
        assert await p.evaluate('activeAudio===initial&&starts===count&&!activeAudio.paused')
        assert not err,err
    except Exception:
        await shot('failure')
        raise
    finally:await ctx.close()

async def replaced_copy(b,a):
    ctx,p,_,tabs,err,_=await setup(b,a,390,True)
    try:
        await expect(tabs).to_have_count(4,timeout=32000)
        await p.evaluate("""()=>{
            const key='@holysic/liked_tracks_v1';
            const liked=JSON.parse(localStorage.getItem(key));
            const row=liked.find(t=>t.id==='itunes-r20-2');
            row.title='Vọng mưa (Live)'; row.albumId='old-concert';
            row.savedAlbumAt=128; row.releaseYear=1990;
            localStorage.setItem(key, JSON.stringify(liked));
        }""")
        await p.reload(wait_until='commit')
        await expect(tabs).to_have_count(4,timeout=32000)
        await tabs.nth(2).tap()
        opener=p.get_by_test_id('scene-library').get_by_role('button',name='Tuỳ chọn Vọng mưa (Live)',exact=True).first
        await opener.press('Enter')
        modal=p.get_by_role('dialog').last
        await expect(modal.get_by_text('Phát kế tiếp',exact=True)).to_be_visible()
        await expect(modal.get_by_text('Tải xuống để nghe offline',exact=True)).to_have_count(0)
        await modal.get_by_test_id('track-manage').press('Enter')
        await expect(modal.get_by_text('Xoá bản tải',exact=True)).to_have_count(0)
        await modal.get_by_test_id('track-info-disclosure').tap()
        await expect(modal.get_by_test_id('track-info-copy')).to_contain_text('1990')
        assert not err,err
        print('PASS a replaced edition offers neither Download nor Remove')
    except Exception:
        await p.screenshot(path=a.out/'failure-replaced.png')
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
            for width,labels in ((390,True),(320,True)):
                await run(browser,a,width,labels)
            if not a.before:await replaced_copy(browser,a)
        finally:await browser.close()
if __name__=='__main__':asyncio.run(main())
