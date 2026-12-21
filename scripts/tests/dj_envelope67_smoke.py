"""Real exported Miu: envelope and per-message scope, no provider.
python scripts/tests/dj_envelope67_smoke.py WEB PROOF --chromium BIN [--before]
"""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_archive_actions_smoke import HOST, KEY, fixture

TITLE='Những bản guitar thùng cho chiều ngồi một mình'
EDGE_DRAFT='Bản Live và Studio khác nhau thế nào?\nEm muốn nghe kỹ hơn.'
DRAFT='Tìm thêm nhạc mộc cho tối nay. Ưu tiên bài ít nhạc cụ, giọng gần và không có tiếng vỗ tay.'
SCALE="""()=>document.querySelectorAll('[data-testid="dj-header"] [dir=auto],[data-testid="dj-chat-options"] [dir=auto], [data-testid="dj-context-exception"] [dir=auto], textarea,[data-testid="dj-composer"] [dir=auto]').forEach(e=>{
  if(e.dataset.large||e.childElementCount)return;
  const s=getComputedStyle(e),f=parseFloat(s.fontSize);
  if(!f||/ionicons/i.test(s.fontFamily))return;
  e.style.setProperty('font-size',f*2+'px','important');
  e.style.setProperty('line-height','1.22','important');
  e.dataset.large='1';
})"""
RECT="""ele=>{
 const b=ele.getBoundingClientRect();
 return [Math.round(b.left),Math.round(b.top),Math.round(b.width),Math.round(b.height),
 ele.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))];
}"""
async def case(browser,a,width):
    state=fixture(4)
    state['@holysic/preferences_v1'].update(onboarded=True,minimalHintSeen=True,launchAnimation='off',
        themeMode='dark' if width==320 else 'light')
    state['@holysic/app_meta_v1']=dict(schema=1,highestSchema=1,build='dev+dev',
        version='1.0.0-beta.1',firstSeenAt=1,lastLaunchAt=1,launches=1,log=[])
    state[KEY][0].update(title=TITLE,turns=[
        dict(role='user',text='Anh muốn nghe mấy bản guitar thùng cho buổi chiều.'),
        dict(role='assistant',text='Thử những bản thu tiếng đàn mộc, nhịp chậm và giọng hát gần. Không cần vội chọn cả đĩa; nghe từng bài một.',scopeVersion=1),
        dict(role='user',text='Chọn giúp anh vài bài thu trong phòng nhỏ.'),
        dict(role='assistant',text='Tiếng đàn rõ mà không phô trương. Bắt đầu với hai bản acoustic, sau đó thử một bản chỉ có guitar và giọng hát.',scopeVersion=1)])
    ctx=await browser.new_context(viewport={'width':width,'height':660 if width==320 else 844},
        service_workers='block',has_touch=True,reduced_motion='reduce',timezone_id='Asia/Ho_Chi_Minh')
    await ctx.add_init_script("for(const [k,v] of Object.entries("+json.dumps(state)+"))localStorage.setItem(k,JSON.stringify(v))")
    p=await ctx.new_page()
    p.set_default_timeout(12000)
    err,posts=[],[]
    p.on('pageerror',lambda e:err.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if r.request.method=='POST' or u.hostname=='dj.invalid':posts.append(u.hostname)
        if u.hostname=='holysic.test':
            f=(a.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(a.web) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    await ctx.route('**/*',route)
    tid=p.get_by_test_id
    by=lambda s:p.get_by_label(s,exact=True)
    async def shot(s):
        await p.wait_for_timeout(310)
        await p.screenshot(path=a.out/f'{s}-{width}.png',animations='disabled')
    async def metric(s,el,check=False):
        stats=await el.evaluate(RECT)
        print(width,s,stats,flush=True)
        if check and not a.before:
            x,y,w,h,hit=stats
            dim=p.viewport_size
            assert hit and w>=44 and h>=44 and x>=0 and y>=0 and x+w<=dim['width']+1 and y+h<=dim['height']+1,stats
        return stats
    await p.goto(HOST)
    await by('Nói với AI DJ').tap()
    await by('Danh sách cuộc trò chuyện').tap()
    await tid('dj-history-row').first.tap()
    await expect(tid('dj-header')).to_contain_text(TITLE)
    if not a.before:await expect(by('Danh sách cuộc trò chuyện')).to_have_accessible_description(TITLE)
    field=by('Tin nhắn cho DJ')
    menu=tid('dj-context-menu');options=tid('dj-chat-options')
    await shot('chat')
    # Match the short keyboard window that reproduced a correctly moved
    # caret hidden inside a clamped Chromium textarea. Do not type to reveal it.
    await field.fill(EDGE_DRAFT)
    await p.set_viewport_size({'width':width,'height':475})
    css=await p.add_style_tag(content='[data-testid=dj-composer] textarea{font-size:30px!important;line-height:35px!important;}')
    await field.evaluate('e=>{e.scrollTop=0}')
    info='e=>({start:e.selectionStart,end:e.selectionEnd,length:e.value.length,top:e.scrollTop,limit:e.scrollHeight-e.clientHeight})'
    initially=await field.evaluate(info)
    assert initially['start']==initially['end']==initially['length'] and initially['top']==0,initially
    await field.press('Control+End')
    tail=await field.evaluate(info)
    print(width,'no typing End at 475/2x',tail,flush=True)
    assert tail['start']==tail['end']==tail['length'] and tail['limit']>2,tail
    if not a.before:assert tail['limit']-tail['top']<=2,tail
    await expect(field).to_have_value(EDGE_DRAFT)
    await shot('caret-end-475')
    await field.press('Control+Home')
    head=await field.evaluate(info)
    print(width,'no typing Home at 475/2x',head,flush=True)
    if not a.before:assert head['start']==head['end']==head['top']==0,head
    await expect(field).to_have_value(EDGE_DRAFT)
    await shot('caret-start-475')
    await css.evaluate('e=>e.remove()')
    await field.fill(DRAFT)
    await p.set_viewport_size({'width':width,'height':430})
    await shot('composer')
    await metric('header 430',tid('dj-header'))
    await metric('draft 430',field,True)
    await menu.press('Enter')
    await shot('options')
    await metric('options open',options)
    await metric('first privacy row',tid('dj-context-sources'),True)
    if a.before:await tid('dj-context-sources').press('Enter')
    else:
        await p.keyboard.press('Tab')
        await expect(tid('dj-context-sources')).to_be_focused()
        await p.keyboard.press('Enter')
    await p.keyboard.press('Tab')
    off=by('Bỏ Lịch sử nghe')
    await off.focus()
    await p.keyboard.down('Space');await p.keyboard.down('Space');await p.keyboard.up('Space')
    marked=await off.get_attribute('aria-checked')
    print(width,'Space excluded history source',marked,flush=True)
    if a.before and marked!='true':await off.press('Enter')
    if a.before:
        assert '☑' in await off.inner_text()
    else:await expect(off).to_be_checked()
    await shot('source-list')
    await metric('selected scope',off,True)
    await p.keyboard.press('Escape')
    await expect(options).to_have_count(0)
    await expect(field).to_have_value(DRAFT)
    exception=tid('dj-context-exception')
    await expect(exception).to_have_accessible_name('Bỏ 1 nguồn cho tin này')
    await shot('excluded')
    await metric('summary',exception,True)
    await exception.press('Enter')
    await expect(tid('dj-context-sources')).to_be_focused()
    await p.keyboard.press('Escape')
    await expect(exception).to_be_focused()
    await p.set_viewport_size({'width':width,'height':338})
    await p.evaluate(SCALE)
    await shot('text-2x')
    await metric('header 2x',tid('dj-header'))
    await metric('summary 2x',exception,True)
    await metric('draft 2x',field,True)
    send=by('Gửi')
    await metric('send 2x',send,True)
    # Opening the inspector didn't mutate the draft. At 2x the real
    # textarea scrolls to its final line, without scrolling the sheet.
    assert await field.input_value()==DRAFT
    await field.press('Control+End')
    await field.press_sequentially('!')
    await expect(field).to_have_value(DRAFT+'!')
    can_scroll=await field.evaluate('e=>e.scrollTop>0&&e.scrollHeight-e.scrollTop<=e.clientHeight+2')
    print(width,'textarea caret at end',can_scroll,flush=True)
    if not a.before:assert can_scroll
    await shot('draft-end-2x')
    await field.press('Backspace')
    await expect(field).to_have_value(DRAFT)
    await exception.press('Enter')
    await p.evaluate(SCALE)
    await shot('scope-2x')
    if a.before:await off.press('Enter')
    else:
        for source in ('Tên gọi và kiểu trình phát','Lịch sử Chat','Ghi chú','Đang phát và hàng chờ','Thư viện','Lịch sử nghe'):
            await p.keyboard.press('Tab')
            choice=by('Bỏ '+source)
            await expect(choice).to_be_focused()
            await metric('reachable at 2x: '+source,choice,True)
        await p.keyboard.press('Space')
    if a.before:assert '☐' in await off.inner_text()
    else:await expect(off).not_to_be_checked()
    await p.keyboard.press('Escape')
    await expect(exception).to_have_count(0)
    if not a.before:await expect(menu).to_be_focused()
    await expect(field).to_have_value(DRAFT)

    await p.set_viewport_size({'width':568,'height':320})
    await p.evaluate(SCALE)
    await metric('draft landscape',field,True)
    await metric('send landscape',send,True)
    await shot('landscape')
    await menu.press('Enter')
    await p.evaluate(SCALE)
    await shot('landscape-options')
    xy=await metric('scope landscape',tid('dj-context-sources'),True)
    if not a.before:
        x,y,w,h,_=xy
        await p.touchscreen.tap(x+w/2,y+h/2)
        await expect(tid('dj-context-sources')).to_have_attribute('aria-expanded','true')
    await p.keyboard.press('Escape')
    await expect(options).to_have_count(0)
    await p.set_viewport_size({'width':width,'height':660})
    await menu.press('Enter')
    await tid('dj-context-isolate').press('Enter')
    await expect(exception).to_contain_text('Chỉ dùng tin này')
    await exception.press('Enter')
    await expect(tid('dj-context-isolate')).to_be_focused()
    await tid('dj-context-isolate').press('Enter')
    await expect(exception).to_have_count(0)
    await expect(field).to_have_value(DRAFT)
    await by('Danh sách cuộc trò chuyện').press('Enter')
    await by('Về hội thoại').press('Enter')
    await expect(by('Danh sách cuộc trò chuyện')).to_be_focused()
    await expect(field).to_have_value(DRAFT)
    assert not err and not posts,(err,posts)
    print('PASS',width,'no POST, draft intact, private source switch isolated, History returns focus.',flush=True)
    await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    a.web=a.web.resolve()
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage'])
        try:
            for width in map(int,a.widths.split(',')): await case(b,a,width)
        finally:await b.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('out',type=Path);ap.add_argument('--chromium',required=True)
    ap.add_argument('--widths',default='320,390');ap.add_argument('--before',action='store_true')
    asyncio.run(main(ap.parse_args()))
