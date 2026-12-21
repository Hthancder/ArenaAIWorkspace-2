"""R68 actual app: listening-room masthead and full-width writing surface.
python scripts/tests/dj_shell68_smoke.py WEB OUT --chromium PATH [--before]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_archive_actions_smoke import HOST, KEY, fixture
from dj_envelope67_smoke import TITLE, RECT, SCALE

FIRST='Chọn mấy bản thu guitar mộc.'
SECOND='Giữ giọng hát gần, chỉ một nhạc cụ. Tránh tiếng vỗ tay ở cuối bài.'
DRAFT=FIRST+'\n'+SECOND

async def case(browser,a,width):
    h=660 if width==320 else 844
    state=fixture(4)
    state['@holysic/preferences_v1'].update(onboarded=True,minimalHintSeen=True,launchAnimation='off',
        themeMode='dark' if width==320 else 'light')
    state['@holysic/app_meta_v1']=dict(schema=1,highestSchema=1,build='dev+dev',
        version='1.0.0-beta.1',firstSeenAt=1,lastLaunchAt=1,launches=1,log=[])
    state[KEY][0].update(title=TITLE,turns=[
        dict(role='user',text='Anh muốn nghe mấy bản guitar thùng cho buổi chiều.'),
        dict(role='assistant',text='Bắt đầu bằng bản ít nhạc cụ. Tiếng đàn thùng giữ được độ rung của dây khi người hát ngừng lấy hơi.',scopeVersion=1),
        dict(role='user',text='Anh muốn nghe thêm vài bản thu trong phòng nhỏ.'),
        dict(role='assistant',text='Vậy mình chọn một bản chỉ guitar và giọng hát trước. Chú ý đoạn cuối câu: tiếng đàn vẫn ngân thêm một nhịp, không cần thêm trống.',scopeVersion=1)])
    ctx=await browser.new_context(viewport={'width':width,'height':h},has_touch=True,
        service_workers='block',timezone_id='Asia/Ho_Chi_Minh',reduced_motion='no-preference' if a.motion else 'reduce')
    await ctx.add_init_script("for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v))")
    p=await ctx.new_page()
    p.set_default_timeout(18000)
    posts,errors=[],[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if r.request.method=='POST' or u.hostname=='dj.invalid':posts.append(u.hostname)
        if u.hostname=='holysic.test':
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    await ctx.route('**/*',route)
    by=lambda name:p.get_by_label(name,exact=True)
    tid=p.get_by_test_id
    menu=tid('dj-context-menu')
    field=by('Tin nhắn cho DJ')
    send=by('Gửi')
    header=tid('dj-header')
    async def shot(name):
        await p.wait_for_timeout(260)
        await p.screenshot(path=a.out/f'{name}-{width}.png',animations='disabled')
    async def controls(label):
        controls=await header.get_by_role('button').all()
        boxes=[await el.evaluate(RECT) for el in controls+[send]]
        print(width,label,boxes,flush=True)
        assert len(controls)==4,(label,boxes)
        for x,y,w,h,hit in boxes:
            assert min(w,h)>=44 and x>=0 and y>=0 and hit,(label,boxes)
            assert x+w<=p.viewport_size['width']+1 and y+h<=p.viewport_size['height']+1,(label,boxes)
    try:
        await p.goto(HOST)
        await by('Nói với AI DJ').tap()
        await by('Danh sách cuộc trò chuyện').tap()
        await tid('dj-history-row').first.tap()
        await expect(header).to_contain_text(TITLE)
        await expect(by('Danh sách cuộc trò chuyện')).to_have_accessible_description(TITLE)
        sleeve=tid('dj-room-miu-sleeve')
        if not a.before:
            await expect(sleeve).to_have_count(1)
            assert await sleeve.evaluate("e=>{const r=e.getBoundingClientRect();return r.width>=42 && r.width===r.height}")
        await shot('idle')
        normal=await field.evaluate(RECT)
        deck=tid('dj-composer').locator('xpath=..')
        timing=await deck.evaluate("e=>getComputedStyle(e).transitionDuration")
        if not a.before:
            if a.motion:
                assert timing=='0.18s',timing
                await deck.evaluate('''e=>{
                    const frames=[];window.shellFocusFrames=frames;
                    const from=performance.now();
                    const tick=t=>{
                        const style=getComputedStyle(e);
                        frames.push(style.backgroundColor+' / '+style.borderTopColor);
                        if(t-from<265)requestAnimationFrame(tick)
                    };
                    requestAnimationFrame(tick);
                }''')
                await field.focus()
                await p.wait_for_timeout(335)
                frames=await p.evaluate('shellFocusFrames')
                print(width,'focus color steps',len(set(frames)),'over',len(frames),'frames',flush=True)
                assert len(set(frames))>=4,frames
            else:
                assert timing=='0s',timing
        await field.fill(FIRST)
        await field.evaluate("el=>window.shell68Editor=el")
        await field.press('End')
        await field.press('Enter')
        await field.press_sequentially(SECOND,delay=12)
        await expect(field).to_have_value(DRAFT)
        assert await field.evaluate("el=>window.shell68Editor===el&&el.selectionEnd===el.value.length")
        expanded=await field.evaluate(RECT)
        button=await send.evaluate(RECT)
        print(width,'full writing width',normal,expanded,'send',button,flush=True)
        if not a.before:
            assert expanded[2]>=normal[2]+40,(normal,expanded)
            assert button[1]>=expanded[1]+expanded[3],(expanded,button)
            assert await tid('dj-composer').evaluate("e=>getComputedStyle(e).flexDirection==='column'")
        await controls('writing')
        await shot('writing')
        await p.set_viewport_size({'width':width,'height':432})
        await p.wait_for_timeout(120)
        assert await field.evaluate("el=>window.shell68Editor===el&&el.selectionEnd===el.value.length")
        await expect(field).to_have_value(DRAFT)
        writing=await tid('dj-composer').evaluate("e=>getComputedStyle(e).flexDirection")
        assert writing=='row',writing
        submit=await send.evaluate(RECT)
        inline=await field.evaluate(RECT)
        print(width,'keyboard keeps Send inline',inline,submit,flush=True)
        assert inline[1]<submit[1]+submit[3] and submit[0]>=inline[0]+inline[2],(inline,submit)
        await controls('short')
        await shot('short')
        await menu.press('Enter')
        scope=tid('dj-context-sources')
        await p.keyboard.press('Tab')
        await expect(scope).to_be_focused()
        await p.keyboard.press('Enter')
        note=by('Bỏ Ghi chú')
        await note.press('Space')
        await expect(note).to_be_checked()
        await p.keyboard.press('Escape')
        chip=tid('dj-context-exception')
        await expect(chip).to_contain_text('Bỏ 1 nguồn')
        await expect(field).to_have_value(DRAFT)
        await chip.press('Enter')
        await expect(scope).to_be_focused()
        await p.keyboard.press('Escape')
        await expect(chip).to_be_focused()
        await p.set_viewport_size({'width':568,'height':320})
        await p.evaluate(SCALE)
        await shot('wide-2x')
        await controls('landscape 2x')
        high=(await header.evaluate(RECT))[3]
        print(width,'short wide header height at 2x',high,flush=True)
        if not a.before:assert high<=74,high
        await expect(by('Danh sách cuộc trò chuyện')).to_have_accessible_description(TITLE)
        assert (await chip.evaluate(RECT))[3]>=44
        await field.press('Control+End')
        state=await field.evaluate("e=>({end:e.selectionEnd,content:e.value.length,room:e.clientHeight,hidden:e.scrollHeight-e.scrollTop})")
        assert state['end']==state['content'] and state['hidden']<=state['room']+2,state
        await shot('wide-tail-2x')
        await field.press('Control+Home')
        assert await field.evaluate('(e)=>e.selectionStart===0&&e.scrollTop===0')
        await p.set_viewport_size({'width':width,'height':h})
        await expect(field).to_have_value(DRAFT)
        await by('Danh sách cuộc trò chuyện').press('Enter')
        await by('Về hội thoại').press('Enter')
        await expect(by('Danh sách cuộc trò chuyện')).to_be_focused()
        await expect(field).to_have_value(DRAFT)
        await expect(chip).to_contain_text('Bỏ 1 nguồn')
        await menu.press('Enter')
        only=tid('dj-context-isolate')
        await only.press('Enter')
        await expect(chip).to_contain_text('Chỉ dùng tin này')
        for _ in range(3):
            await chip.press('Enter')
            if not a.before:await expect(only).to_be_focused()
            await p.keyboard.press('Escape')
            await expect(chip).to_be_focused()
        await chip.press('Enter')
        await only.press('Enter')
        await expect(chip).to_contain_text('Bỏ 1 nguồn')
        await expect(field).to_have_value(DRAFT)
        await by('Cuộc trò chuyện mới').tap()
        await expect(field).to_have_value('')
        await expect(chip).to_have_count(0)
        await shot('new-room')
        assert not posts and not errors,(posts,errors)
        print('PASS',width,'same textarea through Return and keyboard/rotation, scope and draft retained, control hit boxes, no provider requests',flush=True)
    finally:
        await ctx.close()

async def run(a):
    a.out.mkdir(parents=True,exist_ok=True)
    a.web=a.web.resolve()
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        try:
            for width in map(int,a.widths.split(',')):await case(b,a,width)
        finally:await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--widths',default='320,390');ap.add_argument('--before',action='store_true')
    ap.add_argument('--motion',action='store_true')
    asyncio.run(run(ap.parse_args()))
