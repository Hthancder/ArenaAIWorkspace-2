"""Downloads folder editor: exact filtered folder, never changes the active recording."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
import player_fixture61 as f

BASE=f.SEED
FOLDER='Một buổi tối nghe nhạc trên chuyến tàu về phố'
RENAMED='Chuyến tàu về phố'
class Size:
    def __init__(self,b):self.b=b
    async def new_context(self,**kw):
        return await self.b.new_context(**{**kw,'viewport':{'width':568,'height':320},'reduced_motion':'reduce'})

async def run(b,a):
    import json
    new=BASE.replace("  put('preferences',prefs);",'''  prefs.downloadGrouping='folder';prefs.motionFx='off';
      put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
      put('preferences',prefs);''')
    f.SEED=new.replace("  put('downloads',downloaded);",f"""
      downloaded[queue[3].id].track.album='Bản phòng thu';
      downloaded[queue[3].id].track.releaseYear=2024;
      downloaded[queue[4].id].track.album='Sân khấu';
      downloaded[queue[4].id].track.releaseYear=2012;
      for(const d of Object.values(downloaded))d.folder={json.dumps(FOLDER)};
      put('downloads',downloaded);
    """)
    c,p,errors=await f.player(Size(b),a.web,568,timeout=15000)
    p.set_default_timeout(6000)
    tag=p.get_by_test_id
    dialog=p.get_by_role('dialog').last
    state="Object.values(JSON.parse(localStorage.getItem('@holysic/downloads_v1'))).map(d=>[d.track.id,d.track.album,d.folder,d.sizeBytes])"
    async def shot(label):
        await p.wait_for_timeout(180)
        await p.screenshot(path=a.out/f'{label}.png',animations='disabled')
    try:
        await p.evaluate('window.original=song;window.initialStarts=starts;')
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.press('Enter')
        await p.set_viewport_size({'width':390,'height':700})
        await p.get_by_role('tab',name='Thư viện',exact=True).tap()
        await tag('scene-library').wait_for()
        await tag('library-sections').tap()
        await tag('library-sections-sheet').get_by_role('button',name='Đã tải',exact=True).tap()
        await p.set_viewport_size({'width':568,'height':320})
        await tag('download-list').wait_for()
        s=tag('library-search')
        await s.fill('ban phong thu')
        opener=p.get_by_role('button',name='Tuỳ chọn thư mục',exact=True).first
        await opener.press('Enter')
        await expect(dialog).to_contain_text('2 bản tải')
        await shot('folder-options')
        rename=dialog.get_by_role('button',name='Đổi tên',exact=True)
        await rename.press('Enter')
        name=dialog.get_by_role('textbox',name='Tên thư mục',exact=True)
        await expect(name).to_have_value(FOLDER)
        await shot('folder-rename')
        raw=await p.evaluate(state)
        await name.fill(RENAMED)
        await p.keyboard.press('Escape')
        if a.before:
            await expect(dialog).to_have_count(0)
            assert await p.evaluate(state)==raw
            print('R94_FOLDER_ESCAPE_CLOSED_ALL',flush=True)
            return
        await expect(rename).to_be_focused()
        await expect(dialog).to_contain_text('2 bản tải')
        assert await p.evaluate(state)==raw
        await rename.press('Enter')
        await expect(name).to_have_value(FOLDER)
        save=dialog.get_by_role('button',name='Lưu',exact=True)
        await expect(save).to_be_disabled()
        await name.fill(RENAMED)
        await save.press('Enter')
        await expect(dialog).to_have_count(0)
        after=await p.evaluate(state)
        assert len(after)==2 and all(x[2]==RENAMED for x in after),after
        assert [[*x[:2],x[3]] for x in raw]==[[*x[:2],x[3]] for x in after],(raw,after)
        await expect(s).to_have_value('ban phong thu')
        await expect(opener).to_be_focused()
        assert await p.evaluate('song===original&&!song.paused&&starts===initialStarts') and not errors,errors
        print('R95_FOLDER_PASS two exact downloads in filtered scope; back held folder menu and draft reset; save retained WAV and labels',flush=True)
    finally:await c.close()

async def main():
    ap=argparse.ArgumentParser();ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',type=Path,required=True);ap.add_argument('--before',action='store_true')
    a=ap.parse_args();a.web=a.web.resolve();a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(a.chromium.resolve()),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
        try:await run(b,a)
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
