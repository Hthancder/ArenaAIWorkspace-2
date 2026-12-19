"""R65 listening rails: actual app, offline WAV, real hit testing and gestures.
Pass --before to print R64 comparisons without the new geometry requirements.
CSS text stress is a layout probe, not a physical iPhone or system Dynamic Type.
"""
import argparse
import asyncio
import json
from pathlib import Path

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
from full_cover38_smoke import enter_cover
import player_fixture61 as fixture

SEED = fixture.SEED
MEASURE = """(d, full) => {
  const buttons = '[aria-label],[data-testid="passage-open"]';
  const r = el => el.getBoundingClientRect();
  const box = el => {
    if (!el) return null;
    const {left, top, width, height} = r(el);
    return [left,top,width,height].map(n=>Math.round(n*10)/10);
  }
  const hit = (el,x,y) => el.contains(document.elementFromPoint(x,y));
  const controls = [...d.querySelectorAll(buttons)].flatMap(el=>{
    const {left,top,width,height} = r(el);
    if(!width || !height || !hit(el,left+width/2,top+height/2)) return [];
    const label = el.getAttribute('aria-label');
    const name = label && label.split(',')[0];
    const grid = [.08,.5,.92].flatMap(x=>[.08,.5,.92].map(y=>hit(el,left+x*width,top+y*height)));
    return [[name, {box:box(el), grid:grid.filter(Boolean).length, role:el.getAttribute('role')}]];
  });
  const item = id => box(d.querySelector('[data-testid="'+id+'"]'));
  return {viewport:[innerWidth,innerHeight], art:item(full?'full-cover-art':'player-sleeve'),
    caption:item('player-track-title')||item('player-shallow-title'),
    controls:Object.fromEntries(controls)};
}"""


def seed(theme):
    fixture.SEED=SEED.replace("themeMode:'dark'", "themeMode:'"+theme+"'").replace(
        "  put('preferences',prefs);",
        "  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',"
        "firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});put('preferences',prefs);")


async def verify(b,a,case):
    seed('light' if case=='day' else 'dark')
    width=320 if case in ('compact','tiny') else 390
    ctx,p,errors=await fixture.player(b,a.web.resolve(),width,timeout=30000)
    d=p.get_by_role('dialog').last
    t=p.get_by_test_id
    label=lambda s:d.get_by_label(s,exact=True).last

    async def capture(name,w,h,full=False,large=False):
        await p.set_viewport_size({'width':w,'height':h})
        await p.wait_for_timeout(540)
        if large:
            await d.evaluate(SCALE)
            await p.wait_for_timeout(340)
        data=await d.evaluate(MEASURE,full)
        controls=data['controls']
        required=(['Thu nhỏ','Phụ đề lời bài hát','Hiệu ứng bìa'] if full else [
            'Thu nhỏ trình phát','Đường phát · Bản tải về','Giao diện tối giản','Tuỳ chọn bài hát','Thích',
            'Nắng cuối ngày · Ngân Hà','Tìm đoạn nhạc','Hiện thời gian còn lại','Trộn bài','Lặp lại: Tắt',
            'Lời nhạc','Hàng chờ','Audio Lab','Hẹn giờ'])
        if not full and h>=350:
            required+=['Âm lượng','Mở cửa sổ nổi (PiP)']
        required+=['Tiến độ bài hát','Bài trước','Tạm dừng','Bài tiếp']
        undersize=[]
        for target in required:
            c=controls.get(target)
            if not c:
                undersize.append(target+':unreachable')
                continue
            x,y,bw,bh=c['box']
            if min(bw,bh)<43.5 or min(x,y)<-.5 or x+bw>w+.5 or y+bh>h+.5 or not c['role']:
                undersize.append([target,c])
        print(case,name,data['viewport'],'art',data['art'],'targets',len(required),
              'slider hits',controls.get('Tiến độ bài hát',{}).get('grid'),'exceptions',undersize,flush=True)
        (a.out/f'{case}-{name}.json').write_text(json.dumps(data,ensure_ascii=False,indent=2))
        await p.screenshot(path=a.out/f'{case}-{name}.png',animations='disabled')
        assert await p.evaluate('song===original&&starts===initialStarts&&!song.paused')
        if name=='stress':
            # Check actual drawn line boxes, not just the DOM's full text
            # behind a possible ellipsis.
            metadata=await d.evaluate("""d=>{
              const title=d.querySelector('[data-testid="player-track-title"]');
              if(!title)return [];
              return [title,title.nextElementSibling].filter(Boolean).map(el=>{
                const b=el.getBoundingClientRect(),range=document.createRange();
                const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
                let clipping=false,word;
                // A collapsed space at a line break may protrude; only
                // check the actual words and the block's scroll extents.
                while((word=walker.nextNode())){
                  for(const m of word.nodeValue.matchAll(/[^ ]+/g)){
                    range.setStart(word,m.index);range.setEnd(word,m.index+m[0].length);
                    const r=range.getBoundingClientRect();
                    if(r.right>b.right+.8||r.bottom>b.bottom+.8||r.left<b.left-.8||r.top<b.top-.8)clipping=true;
                  }
                }
                return [el.textContent,Math.round(b.width),el.scrollWidth,el.scrollHeight,
                  clipping||el.scrollHeight>el.clientHeight+1||el.scrollWidth>el.clientWidth+1];
              });
            }""")
            print(case,'CSS stress metadata',metadata,flush=True)
            if not a.before:
                assert len(metadata)==2 and all(not v[-1] for v in metadata),metadata
                assert metadata[1][0]=='Ngân Hà · Bên kia hồ',metadata
        if not a.before:
            assert not undersize,(name,undersize)
            assert controls['Tiến độ bài hát']['grid']==9,(name,controls['Tiến độ bài hát'])
            if name=='tablet':
                assert data['art'][2]>=510 and abs(data['art'][0]-data['caption'][0])<6,data
            if name=='medium':
                assert data['art'][2]>=275
            if name=='stress' and w>=350:
                labels=await t('hs-personal-deck').evaluate("""d=>[...d.querySelectorAll('[dir=auto]')].
                    filter(e=>['Lời nhạc','Hàng chờ','Audio Lab','Hẹn giờ'].includes(e.textContent))
                    .map(e=>[e.textContent,e.scrollWidth-e.clientWidth,e.scrollHeight-e.clientHeight])""")
                print('CSS stress labels',labels,flush=True)
                assert len(labels)==4 and all(w<=1 and h<=1 for _,w,h in labels),labels
        return data

    async def tab_probe():
        trail=[]
        await label('Thu nhỏ').focus()
        for _ in range(14):
            await p.keyboard.press('Tab')
            v=await p.evaluate("""()=>{
              const e=document.activeElement;
              const {x,y,width,height}=e.getBoundingClientRect();
              return [e.getAttribute('aria-label')||e.getAttribute('data-testid')||e.tagName,
                e.contains(document.elementFromPoint(x+width/2,y+height/2))];
            }""")
            trail.append(v)
        print(case,'Fullscreen Tab trail',trail,flush=True)
        if not a.before:
            assert all(hit for _,hit in trail),trail
            assert not any(label in ('Hiện / ẩn điều khiển','Thu nhỏ trình phát','Tuỳ chọn bài hát','Lời nhạc') for label,_ in trail)
            await label('Hiệu ứng bìa').press('Enter')
            tray=t('full-cover-effects')
            await expect(tray).to_be_visible()
            # Both ways over the last option: the tap-away surface must
            # never take keyboard focus (even as the modal wraps).
            for key in ('Tab', 'Shift+Tab'):
                seen=set()
                for _ in range(8):
                    await p.keyboard.press(key)
                    option=await tray.evaluate('''e=>{
                        const item=document.activeElement;
                        return e.contains(item) && (item.getAttribute('aria-label') || item.innerText);
                    }''')
                    assert option,(key,option)
                    seen.add(option)
                assert len(seen)>=6,(key,seen)
            await p.keyboard.press('Escape')
            await expect(tray).to_have_count(0)
            await expect(label('Hiệu ứng bìa')).to_be_focused()
            await expect(t('full-cover-art')).to_be_visible()
            await label('Hiệu ứng bìa').press('Enter')
            await expect(tray).to_be_visible()
            await p.touchscreen.tap(4, 10)
            await expect(tray).to_have_count(0)
            await expect(label('Hiệu ứng bìa')).to_be_focused()

    async def volume_probe():
        slider=label('Âm lượng')
        await slider.press('ArrowLeft')
        value=await slider.get_attribute('aria-valuenow')
        if not a.before:
            await expect(t('volume-reading')).to_have_text(value+'%')
        box=await slider.bounding_box()
        await p.mouse.move(box['x']+box['width']*.28,box['y']+box['height']/2)
        await p.mouse.down()
        await p.mouse.move(box['x']+box['width']*.61,box['y']+box['height']/2,steps=5)
        await p.wait_for_timeout(500)
        percent=await slider.get_attribute('aria-valuenow')
        print(case,'volume',percent,await p.evaluate('song.volume'),flush=True)
        await p.screenshot(path=a.out/f'{case}-volume.png')
        if not a.before:
            assert abs(int(percent)-61)<=1
            assert abs(100*await p.evaluate('song.volume')-int(percent))<=1
            await expect(t('volume-reading')).to_have_text(percent+'%')
            assert (await slider.bounding_box())==box
        await p.mouse.up()
        if not a.before:
            await expect(t('volume-reading')).to_have_count(0)
        await label('Hiện thời gian còn lại').tap()
        await label('Hiện tổng thời lượng').press('Enter')
        await t('passage-open').tap()
        await expect(t('lyrics-find-input')).to_be_visible()
        await p.keyboard.press('Escape')
        await expect(t('lyrics-find-input')).to_have_count(0)
        await p.wait_for_timeout(530)
        if not await p.get_by_label('Thu nhỏ trình phát',exact=True).count():
            print('Immediate Escape closed Player too',flush=True)
            assert a.before
            await t('mini-player-open').press('Enter')
            await expect(label('Thu nhỏ trình phát')).to_be_visible()
        assert await p.evaluate('song===original&&starts===initialStarts&&!song.paused')


    try:
        await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden')
        await p.evaluate('window.original=song;window.initialStarts=starts')
        await capture('upright',width,568 if width==320 else 844)
        if case=='compact':
            await capture('split',568,320)
            await capture('wide',844,390)
            await capture('medium',375,667)
            await p.set_viewport_size({'width':320,'height':568})
            await p.wait_for_timeout(500)
        if case=='day':
            await capture('tablet',768,1024)
            await p.set_viewport_size({'width':390,'height':844})
            await p.wait_for_timeout(500)
        if case in ('large','tiny'):
            await capture('stress',width,568 if width==320 else 844,large=True)
            if not a.before:
                # The existing title, not a new icon, is the route to the
                # full recording information and its song actions.
                await label('Nắng cuối ngày · Ngân Hà').tap()
                action=p.get_by_label('Phát kế tiếp',exact=True).last
                await expect(action).to_be_visible()
                await p.wait_for_timeout(500)
                await p.keyboard.press('Escape')
                await expect(action).to_have_count(0)
                assert await p.evaluate('song===original&&starts===initialStarts&&!song.paused')
                assert not errors,errors
            return
        await volume_probe()
        await enter_cover(p)
        await capture('full',width,568 if width==320 else 844,full=True)
        if case=='compact':
            await capture('full-split',568,320,full=True)
        await tab_probe()
        slider=label('Tiến độ bài hát')
        rail=t('full-transport').locator('..')
        box=await slider.bounding_box()
        x=box['x']+box['width']*.65
        y=box['y']+box['height']/2
        await p.mouse.move(x,y)
        await p.mouse.down()
        await p.wait_for_timeout(4050)
        print(case,'hold after 4050ms: hidden=',await rail.get_attribute('aria-hidden'),flush=True)
        await p.screenshot(path=a.out/f'{case}-hold.png')
        if not a.before:
            assert await rail.get_attribute('aria-hidden')!='true'
            assert await p.evaluate('song.currentTime<70')
        await p.mouse.up()
        await p.wait_for_timeout(500)
        released=await p.evaluate('song.currentTime')
        print(case,'time after release',released)
        assert abs(released-78)<1.65
        if await rail.get_attribute('aria-hidden')=='true':
            await p.touchscreen.tap(p.viewport_size['width']//2,132)
            await p.wait_for_timeout(430)
        await p.evaluate('song.currentTime=song.duration-1.65')
        await p.mouse.move(x,y)
        await p.mouse.down()
        await p.wait_for_function('song!==original&&!song.paused')
        await p.wait_for_timeout(150)
        await p.mouse.move(x+8,y,steps=3)
        await p.mouse.up()
        await p.wait_for_timeout(430)
        landed=await p.evaluate('song.currentTime')
        print(case,'B after A->B release',landed,flush=True)
        if not a.before:
            assert landed<3, landed
            # A slow test host can spend the entire idle interval between
            # sampling the media and tapping Pause. Tab must bring the
            # toolbar back without exposing the covered Player underneath.
            await p.keyboard.press('Tab')
            await expect(rail).not_to_have_attribute('aria-hidden','true')
            await label('Tạm dừng').tap()
            await p.wait_for_function('song.paused')
            await p.wait_for_timeout(390)
            paused=await p.evaluate('song.currentTime')
            # A cancelled touch is a preview, never a seek.
            cdp=await ctx.new_cdp_session(p)
            for kind,points in [('touchStart',[{'x':x,'y':y}]),('touchMove',[{'x':x-36,'y':y}]),('touchCancel',[])]:
                await cdp.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':points})
            await p.wait_for_timeout(420)
            assert abs(await p.evaluate('song.currentTime')-paused)<.04
            await slider.press('ArrowRight')
            await p.wait_for_function('paused=>song.paused&&Math.abs(song.currentTime-paused-10)<.2',arg=paused)
            await label('Thu nhỏ').press('Enter')
            await expect(t('full-cover-stage')).to_have_count(0)
            await expect(label('Tuỳ chọn bài hát')).to_be_focused()
            await label('Phát').tap()
            await p.wait_for_function('!song.paused')
            print('PASS',case,'layered Escape, cancel, fresh B +10 seconds and back to playing',flush=True)
        assert not errors,errors
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=[
            '--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in a.cases:
            await verify(b,a,case)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path)
    ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--before',action='store_true')
    ap.add_argument('--cases',nargs='+',choices=['day','compact','large','tiny'],default=['compact','day','large','tiny'])
    asyncio.run(main(ap.parse_args()))
