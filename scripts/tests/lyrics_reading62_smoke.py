"""Actual HolySic lyrics search, reading place and playback. Offline local WAV.

One timed match is read without seeking; its normal row still seeks. An
explicit or hand-picked reading place survives the Queue, reflow and Player
close, but never crosses a recording/repeat occurrence. Instrumental resume
and 200% CSS stress use real DOM and audio; not an iOS test.
"""
import argparse
import asyncio
import re
from pathlib import Path

from playwright.async_api import async_playwright, expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as fixture

DEFAULT_SEED=fixture.SEED
CHORUS='Điệp khúc qua thành phố'


def seed(repeat):
    text=DEFAULT_SEED.replace('lines:2,fp:', 'lines:16,fp:', 1)
    if repeat:
        # Duplicate the *same exact recording*, not merely a same-title song.
        text=text.replace('  const track=queue[3], prefs=', '  queue[4]={...queue[3]};\n  const track=queue[3], prefs=',1)
    i=text.index("    lines:[{id:'line-open'")
    return text[:i]+"""
    lines:Array.from({length:16},(_,i)=>({
      id:'verse-'+i,text:[4,9,14].includes(i)?'Điệp khúc qua thành phố':
        ['Trên mái nhà','Cơn gió qua thềm','Nắng rơi trên phố','Qua con dốc'][i%4]+' · '+(i+1),
      startSec:0.6+i*7,endSec:i*7+5,endEstimated:false}))
  }));
}"""


async def exercise(browser,a,width):
    fixture.SEED=seed(width==320)
    ctx,p,errors=await fixture.player(browser,a.web.resolve(),width,timeout=44000)
    p.set_default_timeout(18000)
    tag=p.get_by_test_id
    label=lambda name:p.get_by_label(name,exact=True).last
    lyric_page=tag('lyrics-page')
    size={'width':width,'height':568 if width==320 else 844}
    audio='window.song'
    initial_paused=width==390
    async def shot(s):
        await p.screenshot(path=a.out/(str(width)+'-'+s+'.png'),animations='disabled')
    async def same(seeks=None):
        assert await p.evaluate(f'{audio}===original && starts===originalStarts && song.paused==={str(initial_paused).lower()}')
        if seeks is not None:
            assert await p.evaluate('seekEvents')==seeks
        assert not errors,errors
    async def find(query='diep khuc'):
        await tag('lyrics-find-open').tap()
        field=tag('lyrics-find-input')
        await expect(p.get_by_role('dialog').filter(has=field)).to_be_visible()
        await field.tap()
        await field.fill(query)
        await expect(p.get_by_text('3 kết quả',exact=True)).to_be_visible()
        return field
    async def out_and_back():
        await label('Hàng chờ').tap()
        await expect(tag('queue-tracks')).to_be_visible()
        await p.get_by_text('Xong',exact=True).last.tap()
        await expect(lyric_page).to_be_visible()
    async def reading_at(hit):
        row=lyric_page.get_by_label(CHORUS,exact=True).nth(hit)
        await expect(row).to_have_attribute('data-testid','lyrics-reading-line')
        try:
            await expect(row).to_be_in_viewport(ratio=.60)
        except AssertionError:
            print(width,'reading geometry',await row.evaluate("""e=>{
              const p=e.closest('[data-testid="lyrics-page"]');
              const rect=o=>{const r=o.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
              return {row:rect(e),view:rect(p),parent:rect(e.parentElement),
                y:p.scrollTop,room:p.clientHeight,total:p.scrollHeight,at:e.offsetTop,
                focused:document.activeElement?.getAttribute('aria-label')};
            }"""),flush=True)
            raise
    async def hit(loc):
        await loc.scroll_into_view_if_needed()
        size=await loc.evaluate("""e=>{const r=e.getBoundingClientRect();
          const x=r.x+r.width/2,y=r.y+r.height/2;
          return [r.width,r.height,e.contains(document.elementFromPoint(x,y))];
        }""")
        assert min(size[:2])>=43.5 and size[2],size
    async def y():
        return await lyric_page.evaluate('e=>Math.round(e.scrollTop)')
    async def result_gone():
        await expect(tag('lyrics-find-input')).to_have_count(0)
        await expect(tag('lyrics-reading-line')).to_have_count(0)
        await expect(tag('lyrics-follow')).to_have_count(0)

    try:
        await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=17000)
        if initial_paused:
            await label('Tạm dừng').tap()
            await p.wait_for_function('song.paused')
        await p.evaluate("""window.original=song; window.originalStarts=starts; window.seekEvents=0;
          song.addEventListener('seeking',()=>{ seekEvents += 1; });""")
        track='itunes-nav61-3'
        await label('Lời nhạc').tap()
        await expect(lyric_page).to_be_visible()
        await find()
        read=tag('lyrics-read-hit-14')
        await expect(tag('lyrics-hit-14')).to_have_attribute('aria-label',re.compile('1:38'))
        await hit(read)
        await hit(tag('lyrics-hit-14'))
        await shot('search-choice-portrait')
        if width==320:
            dlg=p.get_by_role('dialog').last
            await dlg.evaluate(SCALE)
            await p.set_viewport_size({'width':568,'height':320})
            await dlg.evaluate(SCALE)
            await hit(tag('lyrics-hit-14'))
            await hit(read)
            await shot('search-2x-wide')
        await shot('search-choice')
        original_sec=await p.evaluate('song.currentTime')
        if initial_paused:
            await read.focus()
            await expect(read).to_be_focused()
            await read.press('Enter')
        else:
            await read.tap()
        await expect(tag('lyrics-find-input')).to_have_count(0)
        await reading_at(2)
        await same(0)
        delta=(await p.evaluate('song.currentTime'))-original_sec
        assert 0<=delta<18,delta
        print(width,'READ exact third chorus, same decoder, no seeking event',round(delta,2),flush=True)
        await shot('read-target')
        if width==320:
            follow=tag('lyrics-follow')
            await follow.evaluate(SCALE)
            await hit(follow)
            score_bottom=await lyric_page.evaluate('e=>e.getBoundingClientRect().bottom')
            follow_top=await follow.evaluate('e=>e.getBoundingClientRect().top')
            assert follow_top>=score_bottom-.5,(follow_top,score_bottom)
            await shot('follow-shelf-2x')

            # Simulated browser visibility, not a native background claim.
            # Request a reflow while hidden and let foreground layout restore.
            await p.evaluate("""()=>{
              Object.defineProperty(document,'visibilityState',{configurable:true,get:()=> 'hidden'});
              document.dispatchEvent(new Event('visibilitychange'));
            }""")
        await p.set_viewport_size(size)
        if width==320:
            await p.wait_for_timeout(250)
            await p.evaluate("""()=>{
              delete document.visibilityState;
              document.dispatchEvent(new Event('visibilitychange'));
            }""")
        await reading_at(2)
        await out_and_back()
        await reading_at(2)
        await label('Thu nhỏ trình phát').tap()
        # The mini tile can already exist *behind* an animating Player.
        # Reopen only after the actual previous Lyrics stage has detached.
        await expect(lyric_page).to_have_count(0)
        await tag('mini-player-open').tap()
        await reading_at(2)
        await same(0)
        print(width,'retained same target after rotate, Queue and minimize/reopen',flush=True)
        await shot('read-after-return')

        await find()
        await p.keyboard.press('Escape')
        await reading_at(2)
        await expect(tag('lyrics-find-open')).to_be_focused()
        print(width,'cancel restored focus to Find in lyrics',flush=True)
        follow=tag('lyrics-follow')
        await hit(follow)
        await follow.tap()
        await result_gone()
        await same(0)

        await find()
        await tag('lyrics-hit-9').tap()  # exactly the old text-row action
        await p.wait_for_function('song.currentTime>=63.5 && song.currentTime<69')
        await result_gone()
        assert await p.evaluate('seekEvents===1')
        await same()
        print(width,'one-tap timed seek retained, prior read-only anchor cleared',flush=True)

        if initial_paused:
            # A transport gesture must retire a deliberately chosen reading
            # position even if it doesn't change the current lyric immediately.
            await find()
            await tag('lyrics-read-hit-14').tap()
            await reading_at(2)
            await label('Tiến độ bài hát').press('ArrowLeft')
            await p.wait_for_function('song.currentTime>=53.4 && song.currentTime<54')
            await result_gone()
            await same(2)
            print(width,'keyboard transport seek retires the reading bookmark, stays paused',flush=True)

        if width==320:
            # Reset only the fixture clock. The following read location comes
            # from an actual wheel in the expanded Player, not injected scrollTop.
            await p.evaluate('song.currentTime=4')
            await p.wait_for_function('song.currentTime>=4 && song.currentTime<8')
            await tag('lyrics-reader-toggle').tap()
            await expect(label('Thu gọn lời bài hát')).to_be_visible()
            box=await lyric_page.bounding_box()
            assert box
            await p.mouse.move(box['x']+box['width']*.55,box['y']+box['height']*.55)
            await p.mouse.wheel(0,750)
            await expect(tag('lyrics-follow')).to_be_visible()
            manual=await y()
            assert manual>420,manual
            await label('Thu gọn lời bài hát').tap()
            await p.wait_for_timeout(380)
            kept=await y()
            assert kept>420 and abs(kept-manual)<110,(manual,kept)
            await out_and_back()
            returned=await y()
            assert abs(returned-kept)<80,(returned,kept)
            await same()
            await shot('manual-queue-back')
            print(width,'manual expanded-reader location retained',manual,kept,returned,flush=True)

        await find()
        # The next turn deliberately supersedes the open read result. Advance
        # via the actual decoder, not by mutating the stored Queue.
        if initial_paused:
            await tag('lyrics-read-hit-14').tap()
            await reading_at(2)
            await label('Bài tiếp').tap()
        else:
            await p.evaluate('song.currentTime=song.duration-.07')
        session="JSON.parse(localStorage.getItem('@holysic/playback_session_v1'))"
        await p.wait_for_function(session+'.index===4')
        await result_gone()
        if width==320:
            await p.wait_for_function("document.querySelector('[data-testid=lyrics-page]')?.scrollTop<160")
        ids=await p.evaluate(session+'.queue.slice(3,5).map(x=>x.id)')
        assert ids[0]==track and (ids[1]==track)==(width==320),ids
        assert not errors,errors
        print(width,'PASS stale coverage after', 'same recording repeat' if width==320 else 'same title, different recording',ids,flush=True)
        await shot('new-turn')
    except Exception:
        print(width,'FAIL',errors,(await p.locator('body').inner_text())[-500:],flush=True)
        await shot('failure')
        raise
    finally:
        await ctx.close()


async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,
            args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths: await exercise(b,a,width)
        await b.close()


if __name__=='__main__':
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--widths',nargs='+',type=int,choices=[320,390],default=[320,390])
    asyncio.run(main(ap.parse_args()))
