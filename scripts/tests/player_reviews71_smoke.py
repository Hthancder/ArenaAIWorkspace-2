"""Real R70/R71 player: reviewed Queue and active-vs-edited passage.
Use --before for the matched prior behavior. Audio/covers are generated locally.
"""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright, expect

import player_fixture61 as fixture
from library_download_continuity_smoke import SCALE

BASE = fixture.SEED
QUEUE = '@holysic/playback_session_v1'
HIT = """e=>{
 const r=e.getBoundingClientRect();const p=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),e.contains(p)];
}"""
POSE = """e=>{
 const r=new Range();r.selectNodeContents(e);const text=r.getBoundingClientRect(),b=e.getBoundingClientRect();
 return [e.textContent,e.clientWidth,e.scrollWidth,e.clientHeight,e.scrollHeight,text.height,b.height];
}"""
NATIVE_MEDIA = """window.commands={};
 const bind=MediaSession.prototype.setActionHandler;
 MediaSession.prototype.setActionHandler=function(k,h){commands[k]=h;return bind.call(this,k,h)};"""
SEEK_LOG = """()=>{
 window.audioAtStart=song;window.writes=[];window.playCalls=starts;
 const d=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
 Object.defineProperty(song,'currentTime',{configurable:true,
  get(){return d.get.call(this)},set(to){writes.push([d.get.call(this),to,performance.now()]);d.set.call(this,to)}});
}"""

async def player(b,a,width,editions=False):
    meta="""put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
      firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});"""
    edits="""
    [4,5,6].forEach((i,j)=>Object.assign(queue[i],{
      title:'Mưa trên hiên',artist:'An Nhiên',album:'Tuyển tập mùa mưa',
      releaseYear:[2012,2024,2024][j],durationSec:[111,119,119][j],
      ...(j===2?{durationEstimated:true}:{})
    }));
    """ if editions else ''
    fixture.SEED=BASE.replace("const track=queue[3], prefs=",edits+"\n const track=queue[3], prefs=") \
        .replace("put('preferences',prefs);",meta+"\n put('preferences',prefs);") \
        .replace("queue.slice(3,5)","queue.slice(3,10)") \
        .replace("await cache.put('/__holysic_offline__/'+localTrack.id,", """
          const audioCopy='hs2-player71-'+localTrack.id.split('-').at(-1)+'-fixtureaudio';
          await cache.put('/__holysic_offline__/v2/'+audioCopy,""") \
        .replace("{track:localTrack,localUri:", "{track:localTrack,audioCopy,localUri:") \
        .replace("themeMode:'dark'","themeMode:'light'" if width==320 else "themeMode:'dark'")
    try:
        ctx,p,errors=await fixture.player(b,a.web.resolve(),width,timeout=22000,online=True)
    finally:
        fixture.SEED=BASE
    if width==320:
        await p.emulate_media(reduced_motion='reduce')
    return ctx,p,errors

def tag(p):return p.get_by_test_id
def label(p,name):return p.get_by_label(name,exact=True).last

async def shot(p,a,name):
    await p.wait_for_timeout(300)
    await p.screenshot(path=a.out/(name+'.png'),animations='disabled')

async def order(p):
    return await p.evaluate("""k=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id)""",QUEUE)

async def keep_sound(p):
    await p.evaluate(SEEK_LOG)
    await p.evaluate('window.atOpen=song.currentTime')

async def same_sound(p):
    status=await p.evaluate('''()=>({same:song===audioAtStart, paused:song.paused, starts, playCalls,
        now:song.currentTime, atOpen, writes})''')
    assert status['same'] and not status['paused'] and status['starts']==status['playCalls'],status
    assert status['now']>status['atOpen'] and not status['writes'],status

async def case_queue(b,a,width):
    ctx,p,errors=await player(b,a,width)
    t=tag(p);pick=lambda i:t('queue-pick-'+str(i))
    review=t('queue-selection-review');apply=t('queue-selection-apply')
    chooser=t('queue-select-upcoming');pane=t('queue-selection-pane')
    saved=await order(p)
    try:
        await keep_sound(p)
        await p.evaluate('song.playbackRate=.45')
        await label(p,'Hàng chờ').tap();await chooser.tap()
        await t('queue-selection-search').fill('mua qua pho')
        await expect(pick(5)).to_contain_text('Studio')
        await expect(pick(8)).to_contain_text('Mộc')
        # Opposite pick order, then verify a held Space toggles the exact row just once.
        await pick(8).focus()
        await p.keyboard.down('Space');await p.keyboard.down('Space');await p.keyboard.up('Space')
        checked=await pick(8).get_attribute('aria-checked')
        print('Space toggles exactly once',width,checked,flush=True)
        if a.before:
            assert checked=='false';await pick(8).tap()
        else:
            assert checked=='true'
        await pick(5).press('Enter')
        await expect(pick(5)).to_have_attribute('aria-checked','true')
        await review.press('Enter')
        await shot(p,a,f'queue-review-{width}')
        await p.set_viewport_size(dict(width=568,height=320));await p.wait_for_timeout(420)
        await shot(p,a,f'queue-split-{width}')
        await pane.evaluate(SCALE)
        await shot(p,a,f'queue-split-{width}-2x')
        list_y=(await t('queue-choices').bounding_box())['y']
        first_y=(await pick(5).bounding_box())['y']
        print('QUEUE_2X_LIST_GEOMETRY',width,round(list_y,1),round(first_y,1),flush=True)
        # The second row can be below the fold, but can scroll into view
        # without scrolling Cancel and Apply offscreen or truncating its edition.
        initial_box=await apply.evaluate(HIT)
        print('Apply split 2x',width,initial_box,flush=True)
        for i in [5,8]:
            row=pick(i)
            await row.scroll_into_view_if_needed()
            boxes=[await node.evaluate(POSE) for node in (
                row.get_by_text('Mưa qua phố',exact=True),row.get_by_text('Studio' if i==5 else 'Mộc',exact=False))]
            print('Recording text (client/scroll width and height)',width,i,boxes,flush=True)
            if not a.before:
                for _,w,sw,h,sh,_,_ in boxes:assert sw<=w+1 and sh<=h+1,boxes
                move=t('queue-down-5' if i==5 else 'queue-up-8')
                await move.scroll_into_view_if_needed()
                assert (await move.evaluate(HIT))[2:] == [44,44,True]
        assert await order(p)==saved
        await same_sound(p)
        if a.before:return

        cancel=label(p,'Huỷ')
        for control in (cancel,review,apply):
            x,y,w,h,hit=await control.evaluate(HIT)
            assert hit and min(w,h)>=44 and 0<=x<568 and 0<=y<=320-h,(x,y,w,h,hit)
        presets=[t('queue-order-'+x) for x in ('queue','picked')]
        await presets[0].focus();await p.keyboard.press('ArrowRight')
        await expect(presets[1]).to_be_focused()
        await expect(presets[1]).to_have_attribute('aria-checked','true')
        # Escape from a preset returns focus to the review toggle before it can
        # close selection, then restores the entrance without committing.
        await p.keyboard.press('Escape')
        await expect(t('queue-selection-search')).to_have_value('mua qua pho')
        await expect(review).to_be_focused()
        await p.keyboard.press('Escape')
        await expect(pane).to_have_count(0);await expect(chooser).to_be_focused()
        assert await order(p)==saved
        await same_sound(p)

        await p.set_viewport_size(dict(width=width,height=568 if width==320 else 844))
        await chooser.press('Enter')
        await t('queue-selection-search').fill('mua qua pho')
        await pick(8).press('Space')
        await pick(5).press('Space')
        await review.press('Enter')
        await t('queue-order-queue').press('ArrowRight')
        await expect(t('queue-order-picked')).to_have_attribute('aria-checked','true')
        await expect(t('queue-order-picked')).to_be_focused()
        await apply.focus()
        await p.keyboard.press('Enter')
        undo=t('queue-selection-undo');await expect(undo).to_be_focused()
        promoted=saved[:4]+[saved[8],saved[5]]+[value for i,value in enumerate(saved[4:],4) if i not in (5,8)]
        await p.wait_for_function("([k,row])=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id).join()===row.join()",arg=[QUEUE,promoted])
        await same_sound(p)
        await p.keyboard.press('Enter')
        await expect(undo).to_have_count(0);await expect(chooser).to_be_focused()
        await p.wait_for_function("([k,row])=>JSON.parse(localStorage.getItem(k)).queue.map(t=>t.id).join()===row.join()",arg=[QUEUE,saved])
        await same_sound(p)
        assert not errors,errors
    finally:await ctx.close()

async def case_year(b,a,width):
    ctx,p,errors=await player(b,a,width,editions=True)
    t=tag(p);saved=await order(p)
    try:
        await keep_sound(p)
        await label(p,'Hàng chờ').press('Enter')
        row=lambda i:t(f'queue-row-{i}')
        await row(4).wait_for()
        for i,y,secs in [(4,'2012','1:51'),(5,'2024','1:59')]:
            await row(i).scroll_into_view_if_needed()
            text=await row(i).inner_text();aria=await row(i).get_attribute('aria-label')
            print('Edition',width,i,text.replace('\n',' | '),aria,flush=True)
            if a.before:assert y not in text and secs not in text
            else:
                assert y in text and secs in text and y in aria and secs in aria
        await row(4).scroll_into_view_if_needed()
        await shot(p,a,f'edition-{width}')
        await label(p,'Tìm trong hàng chờ').press('Enter')
        field=label(p,'Tìm bài trong hàng chờ')
        await field.fill('2012')
        focused=t('queue-focused-match')
        if a.before:
            await expect(focused).to_have_count(0)
        else:await expect(focused).to_contain_text('2012 · 1:51')
        await shot(p,a,f'edition-find-{width}')
        if not a.before:
            await field.fill('2024 1:59')
            await expect(focused).to_contain_text('2024 · 1:59')
            await expect(t('queue-match-details')).to_contain_text('6. Mưa trên hiên')
            await t('queue-find-select').press('Enter')
            await expect(t('queue-pick-5')).to_be_visible()
            await expect(t('queue-pick-6')).to_have_count(0) # estimated timing cannot match
            await expect(t('queue-pick-5')).to_contain_text('1:59')
            await t('queue-pick-5').press('Space')
            await p.keyboard.press('Escape')
            await expect(t('queue-find-select')).to_be_focused()
            await expect(focused).to_contain_text('2024')
        assert await order(p)==saved
        await same_sound(p)
        assert not errors,errors
    finally:await ctx.close()

async def case_loop(b,a,width):
    ctx,p,errors=await player(b,a,width)
    t=tag(p)
    try:
        # Record the app's genuine OS/media-session next handler on reload.
        await p.add_init_script(NATIVE_MEDIA)
        await p.reload(wait_until='domcontentloaded')
        await t('mini-player-open').press('Enter')
        await label(p,'Phát').press('Enter')
        await p.wait_for_function('window.song&&!song.paused&&song.currentTime>.3&&typeof commands.nexttrack==="function"')
        await label(p,'Tạm dừng').press('Enter')
        await p.wait_for_function('song.paused')
        await t('passage-open').tap()
        await t('lyrics-find-input').fill('0:23')
        await t('passage-commit').tap()
        await p.wait_for_function('song.paused&&Math.abs(song.currentTime-23)<.12')
        await t('passage-open').tap();await t('passage-open-loop').tap()
        await t('passage-plus').tap()
        await t('passage-end').tap()
        await label(p,'Chỉnh điểm cuối').press('Home')
        await t('passage-plus').tap()
        await expect(t('passage-start')).to_contain_text('0:09')
        await expect(t('passage-end')).to_contain_text('0:12')
        await t('passage-save').tap()
        await expect(t('passage-saved-9-12')).to_be_visible()
        await p.evaluate(SEEK_LOG)
        await t('passage-loop').press('Enter')
        await p.wait_for_function('!song.paused&&song.currentTime>9.15&&song.currentTime<12')
        await p.evaluate('window.playCalls=starts')
        await t('passage-plus').tap() # unarmed end 12 -> 13
        await t('passage-start').tap();await t('passage-plus').tap() # unarmed start 9 -> 10
        await expect(t('passage-end')).to_contain_text('0:13')
        await expect(t('passage-start')).to_contain_text('0:10')
        await shot(p,a,f'loop-edited-{width}')
        if a.before:
            await expect(t('passage-loop')).to_have_attribute('aria-label','Nghe lặp')
            await p.wait_for_function('song.currentTime>12.55')
            assert (await p.evaluate('writes.map(w=>w[1])'))==[9]
            print('Prior loop dropped by edit',width,await p.evaluate('song.currentTime'),flush=True)
            return

        await expect(t('passage-playing-range')).to_contain_text('0:09 – 0:12')
        await expect(t('passage-loop')).to_have_attribute('aria-label','Lặp đoạn mới')
        await p.wait_for_function('writes.some(([from,to])=>from>11.95&&from<12.5&&to===9)')
        await t('passage-save').tap()
        await expect(t('passage-saved-10-13')).to_be_visible()
        await t('passage-saved-9-12').tap()
        await expect(t('passage-loop')).to_have_attribute('aria-label','Bỏ lặp')
        await t('passage-saved-10-13').tap()
        await expect(t('passage-loop')).to_have_attribute('aria-label','Lặp đoạn mới')
        assert await p.evaluate('writes.every(w=>w[1]===9)&&song===audioAtStart&&starts===playCalls&&!song.paused')
        if width==320:
            await p.set_viewport_size(dict(width=568,height=320))
            await t('passage-loop').scroll_into_view_if_needed()
            await shot(p,a,'loop-split')
            await p.set_viewport_size(dict(width=320,height=568))
        await t('passage-loop').evaluate('e=>{e.click();e.click()}')
        await expect(t('passage-loop')).to_have_attribute('aria-label','Bỏ lặp')
        assert await p.evaluate('writes.filter(w=>w[1]===10).length===1')
        await p.wait_for_function('writes.some(([from,to])=>from>12.95&&from<13.5&&to===10)')
        await t('passage-start').tap();await t('passage-plus').tap()
        stop=t('passage-stop-range')
        await expect(t('passage-playing-range')).to_contain_text('0:10 – 0:13')
        await stop.scroll_into_view_if_needed()
        assert (await stop.evaluate(HIT))[2:] == [44,44,True]
        await stop.focus();await p.keyboard.press('Enter')
        await expect(t('passage-playing-range')).to_have_count(0)
        await expect(t('passage-loop')).to_be_focused()
        await p.wait_for_function('song.currentTime>13.5&&!song.paused&&song===audioAtStart')
        # Closing the loop editor preserves playback but releases the observer.
        await t('passage-play-9-12').tap()
        await expect(t('passage-loop')).to_have_attribute('aria-label','Bỏ lặp')
        await t('passage-loop').focus();await p.keyboard.press('Escape')
        await expect(t('passage-editor')).to_have_count(0)
        await p.wait_for_function('song.currentTime>12.6&&!song.paused&&song===audioAtStart')
        # Do not carry the loop to the next occurrence, even with same title.
        await t('passage-open').tap();await t('passage-open-loop').tap()
        await t('passage-play-9-12').tap()
        await expect(t('passage-loop')).to_have_attribute('aria-label','Bỏ lặp')
        await p.evaluate('commands.nexttrack()')
        await p.wait_for_function('song!==audioAtStart&&!song.paused&&song.currentTime>.4&&song.currentTime<3')
        await expect(t('passage-editor')).to_have_count(0)
        assert await p.evaluate('starts===playCalls+1')
        assert not errors,errors
        print('Guarded seek commands / next occurrence',width,await p.evaluate('writes'),flush=True)
    finally:await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=str(Path(a.chromium).resolve()),
            args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        try:
            for name in a.cases:
                for width in a.widths:
                    await {'queue':case_queue,'year':case_year,'loop':case_loop}[name](b,a,width)
                    print('PASS',name,width,('R70 reference' if a.before else 'R71'),flush=True)
        finally:await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True);ap.add_argument('--before',action='store_true')
    ap.add_argument('--cases',nargs='+',choices=['queue','year','loop'],default=['queue','year','loop'])
    ap.add_argument('--widths',nargs='+',type=int,choices=[320,390],default=[320,390])
    asyncio.run(main(ap.parse_args()))
