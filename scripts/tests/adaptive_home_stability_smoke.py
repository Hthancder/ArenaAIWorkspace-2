"""Exercise real Home in the offline synthetic fixture, no catalogue or AI requests.
Usage: python scripts/tests/adaptive_home_stability_smoke.py <export> --chromium <binary> [--out <shots>]
"""
import argparse
from pathlib import Path
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright
from adaptive_quick_smoke import exercise, PREFS, HOST
from adaptive_local_session_smoke import audio


def setup(p, hidden=None, moods=False):
    p.set_default_timeout(12000)
    p.evaluate("""([key,hide,moods])=>{
      const v=JSON.parse(localStorage[key]);
      Object.assign(v.homeLayout,{habits:true,hidden:hide||v.homeLayout.hidden,moods});
      localStorage[key]=JSON.stringify(v);
    }""", [PREFS, hidden, moods])


def imports(ctx,p,width,shot,layout,picks):
    setup(p)
    p.goto(HOST+'/')
    label=lambda s:p.get_by_label(s,exact=True).last
    text=lambda s:p.get_by_text(s,exact=True).last
    tab=lambda s:p.get_by_role('tab',name=s,exact=True).first
    label('Bạn hay nghe buổi sáng').wait_for()
    tab('Thư viện').click()
    label('Nhạc trên máy').click()
    for rows in [['Mưa nhẹ','Đi qua phố','Mây xanh'],['Ngoài đợt']]:
        with p.expect_file_chooser() as chooser:
            (text('Chọn tệp…') if len(rows)>1 else label('Thêm bài từ Tệp')).click()
        chooser.value.set_files([{'name':name+'.wav','mimeType':'audio/wav','buffer':audio()} for name in rows])
        text(rows[-1]).wait_for()
    label('Quay lại').click()
    tab('Trang chủ').click()
    picks.get_by_text('Mây xanh',exact=True).first.wait_for()
    names=picks.inner_text()
    expected=['Tune A','Tune C','Tune D','Mây xanh','Tune B','Tune E']
    assert [names.index(t) for t in expected]==sorted(names.index(t) for t in expected),names
    label('Bạn hay nghe buổi sáng').click()
    text('Xem đợt nhập').wait_for()
    assert not p.get_by_label('Phát Đi qua phố',exact=False).count()
    text('Xem đợt nhập').click()
    for t in ['Mưa nhẹ','Đi qua phố','Mây xanh']:
        p.get_by_label('Phát '+t+' · ',exact=False).last.wait_for()
    assert not p.get_by_label('Phát Ngoài đợt · ',exact=False).count()
    play=p.get_by_label('Phát Đi qua phố · ',exact=False).last
    play.focus()
    shot('verified-batch')
    assert not p.evaluate('window.starts')
    p.keyboard.press('Enter')
    p.wait_for_function('window.starts > 0')
    p.wait_for_function("""()=>{const s=JSON.parse(localStorage.getItem('@holysic/playback_session_v1')||'{}');
        return s.queue?.[s.index]?.title==='Đi qua phố'}""")
    state=p.evaluate("JSON.parse(localStorage['@holysic/playback_session_v1'])")
    assert [t['title'] for t in state['queue']]==['Mây xanh','Đi qua phố','Mưa nhẹ'],state['index']
    assert state['queue'][state['index']]['localIdentity']
    print('PASS two real imports at identical time; one verified group, fourth slot and exact keyboard play',flush=True)


def january(ctx,p,width,shot,layout,picks):
    setup(p,['resume','charts','radio','explore'])
    p.clock.set_fixed_time(datetime(2027,1,1,1,tzinfo=timezone.utc))
    p.evaluate("""()=>localStorage.setItem('@holysic/spaces_v1',JSON.stringify({
      version:1,revision:1,items:[{id:'day',name:'Ban ngày',symbol:'sunny',visual:{tone:'ivory'}}],
      rules:[],shortcut:true,manual:{id:null}}))""")
    p.goto(HOST+'/')
    greeting,shortcut=p.get_by_test_id('annual-replay'),p.get_by_test_id('home-space')
    greeting.wait_for()
    shortcut.wait_for()
    shot('new-year')
    shortcut.click()
    p.get_by_test_id('space-panel').wait_for()
    p.get_by_role('button',name='Đóng',exact=True).last.click()
    p.get_by_label('Ẩn lời chúc năm mới',exact=True).click()
    greeting.wait_for(state='detached')
    assert shortcut.is_visible() and not p.evaluate('window.starts')
    print('PASS 1 Jan Replay and Spaces open/close/dismiss',flush=True)


def stress(ctx,p,width,shot,layout,picks):
    setup(p,['resume','charts','albums','radio','explore'],True)
    p.goto(HOST+'/')
    p.get_by_label('Bạn hay nghe buổi sáng',exact=True).wait_for()
    if width==320:
        # Include inline and RN atomic styles, except icon glyphs.
        p.evaluate("""()=>{
          const rules=[...document.styleSheets].flatMap(s=>[...s.cssRules])
            .filter(r=>r.selectorText?.startsWith('.')&&r.style.fontSize.endsWith('px'))
            .map(r=>r.selectorText+':not([style*="ionicons" i]){font-size:'+parseFloat(r.style.fontSize)*2+'px!important;line-height:1.23!important}');
          for(let n=8;n<=44;n+=.5)rules.push('[style*="font-size: '+n+'px"]:not([style*="ionicons" i]){font-size:'+n*2+'px!important;line-height:1.23!important}');
          const s=document.createElement('style');s.textContent=rules.join(' ');document.head.append(s);
        }""")
    p.wait_for_timeout(800)
    picks.evaluate("""b=>{
      let s=b;while(s&&!['scroll','auto'].includes(getComputedStyle(s).overflowY))s=s.parentElement;
      window.homeScroll=s;window.changes=0;window.moves=0;window.gaps=[];s.addEventListener("wheel",()=>gaps.push(performance.now()),{passive:true});
      addEventListener('online',()=>changes++);addEventListener('offline',()=>changes++);
      s.addEventListener('scroll',()=>moves++);s.scrollTop=Math.max(45,b.getBoundingClientRect().y-75);
    }""")
    p.wait_for_timeout(800)
    def sample():
        return picks.evaluate("""b=>{
          const y=window.homeScroll.scrollTop, r=b.getBoundingClientRect();
          const c=b.querySelector('[aria-label*=": Tune C"]');
          return {bottom:r.bottom+y,row:c?.getBoundingClientRect().top+y,
            focus:document.activeElement?.getAttribute('aria-label'),rows:b.innerText.match(/Tune [A-F]/g)};
        }""")
    initial,baseline=layout(),sample()
    assert baseline['rows'][:3]==['Tune A','Tune C','Tune D']
    picks.locator('[aria-label*=": Tune A"]').first.focus()
    p.mouse.move(12,235)
    p.mouse.wheel(0,6)
    p.wait_for_timeout(45)
    ctx.set_offline(True)
    p.get_by_label('Có sẵn trên máy',exact=True).first.wait_for()
    like=picks.locator('[aria-label*=": Tune C"]').first
    # Keep the scroller moving while network/clock control round-trips stall
    # on a loaded host. Both the wheel events and DOM scrolls are real.
    p.evaluate("""()=>{let step=1;window.coast=setInterval(()=>homeScroll.scrollTop+=(step=-step),100)}""")
    for n in range(30):
        delta=8 if n%10<5 else -8
        p.mouse.wheel(0,delta)
        p.clock.set_fixed_time(datetime(2026,12,13,(n%4)*6+1,tzinfo=timezone.utc))
        ctx.set_offline(n%2==1)
        like.evaluate('e=>e.click()')
        p.mouse.wheel(0,delta)
        p.wait_for_timeout(30)
        state=sample()
        assert state['focus']=='Có sẵn trên máy' and state['rows']==['Tune C','Tune D'],(n,state)
        assert all(abs(state[k]-baseline[k])<0.1 for k in ['row','bottom']),(n,baseline,state,p.evaluate("gaps.map((v,i)=>v-gaps[i-1])"))
        assert layout()==initial
    p.evaluate("clearInterval(coast)")
    p.wait_for_timeout(1200)
    settled=sample()
    assert sorted(settled['rows'])==['Tune C','Tune D'] and settled['bottom']<baseline['bottom']
    assert p.evaluate('changes>=30 && moves>=29 && !window.starts')
    assert layout()==initial
    shot('offline')
    print(width,'PASS 30 wheel/like/clock/network changes; stable anchor, restored focus, compact after gesture',flush=True)


def fold(ctx,p,width,shot,layout,picks):
    setup(p)
    key='@holysic/home_fold_v1::quick'
    p.evaluate("""key=>localStorage.setItem(key,JSON.stringify({
      day:Date.UTC(2026,11,12)/86400000,bits:511,wait:0}))""",key)
    p.goto(HOST+'/')
    label=lambda s:p.get_by_label(s,exact=True).last
    label('Bạn hay nghe buổi sáng').wait_for()
    region=p.get_by_test_id('home-region-quick')
    def counter():return p.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
    region.scroll_into_view_if_needed()
    p.wait_for_timeout(2500)
    if not p.evaluate("'trackVisibility' in IntersectionObserver.prototype && 'isVisible' in IntersectionObserverEntry.prototype"):
        print('SKIP: browser cannot attest visibility; no inferred view')
        assert counter()['bits']==511
        return
    assert counter()['bits']==511
    buttons=region.locator('[tabindex="0"]')
    buttons.first.focus()
    p.keyboard.press('Tab')
    p.wait_for_timeout(370)
    p.mouse.move(12,365)
    p.mouse.wheel(0,36)
    p.wait_for_timeout(2400)
    assert counter()['bits']==511
    buttons.first.focus()
    p.keyboard.press('Tab')
    p.wait_for_timeout(2550)
    assert counter()['bits']==1023,(counter(),p.evaluate('document.activeElement.outerHTML.slice(0,160)'))
    assert 'quick' not in layout()['folded']
    label('Lối tắt và tuỳ chỉnh trang chủ').click()
    offer=p.get_by_test_id('home-fold-offer')
    offer.wait_for()
    offer.scroll_into_view_if_needed()
    shot('fold-offer')
    offer.get_by_text('Để nguyên',exact=True).click()
    offer.wait_for(state='detached')
    assert counter()['wait']==30 and 'quick' not in layout()['folded']
    p.get_by_text('Xong',exact=True).last.click()
    label('Lối tắt và tuỳ chỉnh trang chủ').click()
    label('Theo thói quen').scroll_into_view_if_needed()
    assert offer.count()==0
    label('Theo thói quen').click()
    p.get_by_text('Xong',exact=True).last.click()
    p.wait_for_function('k=>localStorage.getItem(k)===null',arg=key)
    print('PASS only real Tab + visibility, scroll cancellation, editor-only 30-day suppression and opt-out purge',flush=True)


def banner(ctx,p,width,shot,layout,picks):
    setup(p,['resume','charts','albums','radio','explore'])
    p.goto(HOST+'/')
    p.get_by_label('Bạn hay nghe buổi sáng',exact=True).wait_for()
    region=p.get_by_test_id('home-region-quick')
    region.evaluate("""e=>{
      let s=e;while(s&&!['scroll','auto'].includes(getComputedStyle(s).overflowY))s=s.parentElement;
      s.scrollTop=e.getBoundingClientRect().top-15;
    }""")
    p.wait_for_timeout(4300)  # past startup (live disconnect lasts 10 s)
    # A synthetic first launch can produce a migration toast above the pill.
    toast=p.get_by_text("Đã cập nhật HolySic",exact=False).last
    if toast.is_visible():toast.click()
    toast.wait_for(state='detached')
    ctx.set_offline(True)
    alert=p.get_by_text('Ngoại tuyến · nhạc trên máy vẫn phát',exact=True).first
    alert.wait_for()
    p.wait_for_timeout(940)
    assert alert.evaluate("""e=>{const r=e.getBoundingClientRect();
      return r.top>=0 && r.width>60 && r.height>0 && e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}""")
    controls=region.locator('[tabindex="0"]')
    controls.first.focus()
    p.keyboard.press('Tab')
    p.wait_for_timeout(2300)
    assert alert.is_visible()
    assert region.evaluate("""el=>{const a=document.querySelector('[role="alert"]');
      const q=el.getBoundingClientRect(),r=a.getBoundingClientRect();
      return q.top<r.bottom && q.bottom>r.top}""")
    assert not p.evaluate("localStorage.getItem('@holysic/home_fold_v1::quick')")
    shot('banner')
    # The pill remains visible and can be dismissed by touch. Underlying
    # buttons outside its own bounds are still real, unobstructed targets.
    reason=p.get_by_label('Có sẵn trên máy',exact=True).last
    reason.click(trial=True)
    alert.tap()
    alert.wait_for(state='detached')
    reason.tap()
    p.get_by_text('Tắt theo thói quen',exact=True).wait_for()
    assert not p.evaluate('window.starts')
    print('PASS actual offline banner blocks visibility proof, taps reach its surroundings and dismiss it',flush=True)

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('web',type=Path)
    cli.add_argument('--chromium',default='/usr/bin/chromium')
    cli.add_argument('--out',type=Path)
    cli.add_argument('--case',choices=['imports','january','stress','fold','banner','all'],default='all')
    a=cli.parse_args()
    if a.out:a.out.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for f,width in [(imports,390),(january,320),(stress,390),(stress,320),(fold,390),(banner,390)]:
            if a.case in [f.__name__,'all']:exercise(b,a.web.resolve(),width,a.out,probe=f,running_clock=f is banner)
        b.close()
