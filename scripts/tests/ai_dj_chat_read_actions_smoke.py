"""Actual Chat at 320px. Local title/message search, safe navigation and clipboard; no provider requests."""
import argparse,asyncio,json,mimetypes,time
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY

async def run(root,chromium,lang):
    vi=lang=='vi'
    text=lambda a,b:a if vi else b
    fixture=seed()
    now=int(time.time()*1000);raw='**Đề xuất**: Đêm xanh 🎵\n- Nghe nhẹ'
    turns=[{'role':'user','text':'First line'}, {'role':'assistant','scopeVersion':1,'text':raw}]
    for i in range(11):turns.extend([{'role':'user','text':'Question '+str(i)},{'role':'assistant','scopeVersion':1,'text':'Ordinary response '+str(i)}])
    turns.extend([{'role':'assistant','scopeVersion':1,'privateScopes':['listening_history'],'privateRecipient':'https://dj.invalid/v1','text':'Confidential playback sentinel'},
                  {'role':'assistant','text':'Legacy playback sentinel'}])
    fixture[KEY]=[dict(id='work',title='Current thread',createdAt=now,updatedAt=now,turns=[dict(role='user',text='Own current note')]),
                   dict(id='archive',title='Old set',revision='v1',createdAt=now-1000,updatedAt=now-1000,turns=turns)]
    async with async_playwright() as p:
      browser=await p.chromium.launch(executable_path=chromium,args=['--disable-dev-shm-usage'])
      try:
        ctx=await browser.new_context(viewport={'width':320,'height':780},permissions=['clipboard-read','clipboard-write'],service_workers='block')
        await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(fixture)+"))localStorage.setItem(k,JSON.stringify(v))")
        await ctx.add_init_script("""window.readCounts={reads:0,writes:0};const c=navigator.clipboard;const read=c.readText.bind(c),write=c.writeText.bind(c);
           c.readText=()=>{window.readCounts.reads++;return read()};c.writeText=t=>{if(window.denyClipboard)throw new DOMException('Denied','NotAllowedError');window.readCounts.writes++;return write(t)};""")
        extra=[];errors=[]
        async def route(r):
          u=urlsplit(r.request.url)
          if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.fulfill(status=404,body='')
          extra.append((r.request.method,u.hostname));await r.abort()
        await ctx.route('**/*',route)
        page=await ctx.new_page();page.set_default_timeout(8000);page.on('pageerror',lambda e:errors.append(str(e)))
        await page.goto('https://holysic.test/');await page.get_by_text('Bỏ qua',exact=True).click()
        if not vi:
          await page.evaluate("""()=>{const k='@holysic/preferences_v1';localStorage.setItem(k,JSON.stringify({...JSON.parse(localStorage.getItem(k)||'{}'),language:'en'}));}""")
          await page.reload()
        await page.get_by_label(text('Nói với AI DJ','Talk to AI DJ'),exact=True).click()
        conv=page.get_by_label(text('Danh sách cuộc trò chuyện','Conversations'),exact=True)
        find=page.get_by_label(text('Tìm hội thoại','Search conversations'),exact=True)
        copy=page.get_by_label(text('Sao chép văn bản','Copy text'),exact=True)
        options=page.get_by_label(text('Tuỳ chọn tin nhắn','Message options'),exact=True)
        rlabel=text('Tuỳ chọn câu trả lời','Reply options')
        await conv.wait_for();await page.wait_for_load_state('networkidle');extra.clear()
        await conv.click()
        for q in ['Legacy playback','Confidential playback']:
          await find.fill(q);await page.get_by_text(text('Không tìm thấy cuộc trò chuyện.','No matching conversations.'),exact=True).wait_for()
          assert not await page.get_by_test_id('dj-search-snippet').count()
        await find.fill('dem xanh')
        hit=page.get_by_test_id('dj-search-snippet');await expect(hit).to_contain_text('Đêm xanh')
        await hit.click()
        match=page.get_by_test_id('dj-search-anchor')
        await expect(match).to_contain_text('Đêm xanh')
        await page.wait_for_function("""()=>{const a=document.querySelector('[data-testid=dj-search-anchor]')?.getBoundingClientRect(),s=document.querySelector('[data-testid=dj-transcript]')?.getBoundingClientRect();return a&&s&&a.top>=s.top-5&&a.top<s.top+s.height/2}""")
        assert not await page.get_by_label(text('Lưu câu này vào điều DJ nhớ','Keep this as a note'),exact=True).count()
        # Keyboard-only actions. Escape closes this menu, not the sheet, and restores its trigger.
        trigger=match.get_by_label(rlabel,exact=True)
        await trigger.focus();await page.keyboard.press('Enter');await copy.focus();await page.keyboard.press('Escape')
        await expect(copy).to_have_count(0);await expect(trigger).to_be_focused()
        await trigger.press('Enter');await copy.press('Enter')
        await page.get_by_text(text('Đã sao chép văn bản.','Text copied.'),exact=True).wait_for()
        assert await page.evaluate('window.readCounts.reads===0 && window.readCounts.writes===1')
        assert await page.evaluate('navigator.clipboard.readText()')==raw
        await page.evaluate('window.denyClipboard=true');await trigger.click();await copy.click()
        await page.get_by_text(text('Không thể sao chép. Hãy chọn văn bản để sao chép thủ công.','Could not copy. Select the text to copy it manually.'),exact=True).wait_for()
        assert await page.evaluate('window.readCounts.writes===1')
        await page.evaluate('window.denyClipboard=false')
        # Scoped and legacy prose have no Copy action. User has one menu for remember/edit/rewind/copy.
        assert await page.get_by_label(rlabel,exact=True).count()==12
        await options.first.click();await page.get_by_label(text('Lưu câu này vào điều DJ nhớ','Keep this as a note'),exact=True).wait_for()
        await page.get_by_text(text('Sửa và gửi lại','Edit and resend'),exact=True).wait_for();await page.keyboard.press('Escape')
        assert not await page.get_by_label(text('Lưu câu này vào điều DJ nhớ','Keep this as a note'),exact=True).count()
        # Even without a storage event, changing the primary snapshot must defeat a stale Copy press.
        await trigger.click();await page.evaluate("key=>{const a=JSON.parse(localStorage.getItem(key));a[1].turns[1].text='Sanitised';localStorage.setItem(key,JSON.stringify(a))}",KEY)
        await copy.click()
        await page.get_by_text(text('Tin nhắn đã thay đổi; không sao chép.','Message changed; nothing copied.'),exact=True).wait_for()
        assert await page.evaluate('window.readCounts.writes===1')
        # Restore the original for the independent stale-search-then-erase case.
        await page.evaluate("([key,v])=>localStorage.setItem(key,JSON.stringify(v))",[KEY,fixture[KEY]])
        await conv.click();await find.fill('dem xanh');await expect(hit).to_contain_text('Đêm xanh')
        await page.evaluate("key=>{const a=JSON.parse(localStorage.getItem(key));localStorage.setItem(key,JSON.stringify(a.slice(0,1)));}",KEY)
        await hit.click()
        await page.get_by_text(text('Kết quả đã thay đổi. Hãy tìm lại.','The result changed. Search again.'),exact=True).wait_for()
        await expect(hit).to_have_count(0)
        assert not [x for x in extra if x[1] in {'dj.invalid','itunes.apple.com'}],extra
        assert not errors,errors
        print('PASS',lang,'320px: actual folded search, matched row in viewport, raw Markdown Copy, private/legacy exclusion, Escape focus, stale Copy and erased match refused; no model/catalogue calls.')
      finally:await browser.close()
if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium',default='/usr/bin/chromium');a.add_argument('--lang',choices=['vi','en','both'],default='both');a=a.parse_args()
 for l in (['vi','en'] if a.lang=='both' else [a.lang]):asyncio.run(run(a.export.resolve(),a.chromium,l))
