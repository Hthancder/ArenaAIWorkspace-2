"""Real Chat, fake transport. Verify a one-message question and what later turns actually send."""
import argparse, asyncio, json,mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import KEY,SETTINGS,OLDER,seed

NOTE='I prefer bluegrass lanterns'
SECRET='For another listener, explain night jazz'
PRIVATE_REPLY='A separate music explanation'
BAD='The interrupted separate request'
APP='@holysic/preferences_v1'
PREF='@holysic/ai/ai_dj_memory_v1'

async def exercise(browser,root,vi):
    def t(v,e):return v if vi else e
    data=seed()
    cfg=data[SETTINGS]
    cats=['prompt','catalogue_query','catalogue_result','playback_context','memory','library','listening_history']
    cfg.update(remoteDataCategories=cats,localPersonalization='allowed',memory={'useLocally':True,'shareWithProvider':True,'inferredPreferences':'review'})
    for grant in cfg['consents']:
        if grant['featureId']=='ai-dj-agent':grant['categories']=cats
        elif grant['featureId']=='ai-dj':grant['categories']=['prompt','memory']
    data[PREF][0]['text']=NOTE
    context=await browser.new_context(viewport={'width':320,'height':700},service_workers='block')
    await context.add_init_script("if(!localStorage.getItem('fixture.isolate')){localStorage.setItem('fixture.isolate','1');for(const[k,v]of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));}")
    await context.add_init_script("""window.wire=[];window.fail=false;
      const original=window.fetch;window.fetch=async function(url,options){
        if(String(url)!=='https://dj.invalid/v1/chat/completions')return original.apply(this,arguments);
        const b=JSON.parse(options.body);window.wire.push(b);if(window.fail)return new Response('',{status:429});
        const q=b.messages.filter(x=>x.role==='user').at(-1).content;
        return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:q==='For another listener, explain night jazz'?'A separate music explanation':'Reply for '+q,searched:false,toolCallCount:0})}}]}),{headers:{'Content-Type':'application/json'}});
      };""")
    extra=[];fatal=[];tracking=False
    async def route(r):
        url=urlsplit(r.request.url)
        if url.hostname=='holysic.test':
            f=(root/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if tracking and (r.request.method=='POST' or url.hostname=='itunes.apple.com'):extra.append((r.request.method,url.hostname))
        await r.abort()
    await context.route('**/*',route)
    p=await context.new_page();p.set_default_timeout(15000);p.on('pageerror',lambda e:fatal.append(str(e)))
    trigger=p.get_by_test_id('dj-context-menu');check=p.get_by_test_id('dj-context-isolate')
    composer=p.get_by_label(t('Tin nhắn cho DJ','Message to the DJ'),exact=True)
    async def chat():
        nonlocal tracking
        await p.get_by_label(t('Nói với AI DJ','Talk to AI DJ'),exact=True).click()
        await expect(composer).to_be_visible();await expect(trigger).to_be_visible()
        await p.get_by_role('dialog').filter(has=trigger).wait_for()
        # The music Home feed makes its own unrelated catalogue requests on cold page load.
        await p.wait_for_load_state('networkidle');tracking=True
    async def submit(q):
        await composer.fill(q);await composer.press('Control+Enter')
    async def choose():
        await trigger.press('Enter');await check.press('Space');await expect(trigger).to_be_focused()
        await expect(p.get_by_test_id('dj-context-exception')).to_contain_text(t('Chỉ dùng tin này','This message only'))
    def isolated(b,q):
        assert [x['content'] for x in b['messages'] if x['role']!='system']==[q],b
        assert {x['function']['name'] for x in b['tools']}=={'dj-search-catalogue','dj-propose-queue'}
        assert NOTE not in json.dumps(b) and OLDER not in json.dumps(b)
    try:
        await p.goto('https://holysic.test/')
        skip=p.get_by_text('Bỏ qua',exact=True);home=p.get_by_label('Nói với AI DJ',exact=True);await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.wait_for()
        if not vi:
            await p.evaluate("k=>{const v=JSON.parse(localStorage.getItem(k)||'{}');v.language='en';localStorage.setItem(k,JSON.stringify(v))}",APP);await p.reload()
        await chat()
        before=await p.evaluate("([s,n,h])=>[localStorage.getItem(s),localStorage.getItem(n),localStorage.getItem(h)]",[SETTINGS,PREF,KEY])
        await trigger.click();await check.focus();await p.keyboard.press('Escape');await expect(trigger).to_be_focused()
        await choose();await expect(composer).to_be_visible()
        assert not await p.evaluate('window.wire.length') and before==await p.evaluate("([s,n,h])=>[localStorage.getItem(s),localStorage.getItem(n),localStorage.getItem(h)]",[SETTINGS,PREF,KEY])
        await submit(SECRET);await p.get_by_text(PRIVATE_REPLY,exact=True).wait_for()
        isolated(await p.evaluate('window.wire[0]'),SECRET)
        await expect(p.get_by_test_id('dj-context-exception')).to_have_count(0)
        tracking=False;await p.reload();await chat()
        await p.get_by_text(PRIVATE_REPLY,exact=True).wait_for()
        # Shared notes are relevant-filtered, not auto-filled from recency.
        # Give the ordinary turn a real relationship to the already approved note.
        ordinary='Can you explain bluegrass lanterns again?'
        await submit(ordinary);await p.get_by_text('Reply for '+ordinary,exact=True).wait_for()
        b=await p.evaluate('window.wire[0]');encoded=json.dumps(b)
        assert NOTE in encoded and OLDER in encoded and SECRET not in encoded and PRIVATE_REPLY not in encoded,encoded
        assert any(x['function']['name']=='dj-read-queue' for x in b['tools'])
        await trigger.click()
        await p.get_by_test_id('dj-context-sources').click()
        for label in (t('Bỏ Lịch sử Chat','Exclude Chat history'),t('Bỏ Ghi chú','Exclude Notes'),t('Bỏ Đang phát và hàng chờ','Exclude Player and queue')):
            await p.get_by_role('checkbox',name=label,exact=True).click()
        await trigger.click()
        await submit('Sources limited for one turn')
        await p.get_by_text('Reply for Sources limited for one turn',exact=True).wait_for()
        limited=await p.evaluate('window.wire.at(-1)')
        assert NOTE not in json.dumps(limited) and OLDER not in json.dumps(limited)
        assert all(x['function']['name']!='dj-read-queue' for x in limited['tools'])
        await expect(p.get_by_test_id('dj-context-exception')).to_have_count(0)
        rows=await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).find(x=>x.id==='main').turns",KEY)
        assert [r['text'] for r in rows if r.get('messageOnly')]==[SECRET,PRIVATE_REPLY]
        await choose();await p.evaluate('window.fail=true');await submit(BAD)
        await p.get_by_test_id('dj-retry-failed').wait_for();await expect(composer).to_have_value(BAD)
        await p.evaluate('window.fail=false');await p.get_by_test_id('dj-retry-failed').click()
        await p.get_by_text('Reply for '+BAD,exact=True).wait_for()
        failed,retry=await p.evaluate('window.wire.slice(-2)');isolated(failed,BAD);isolated(retry,BAD)
        # Edit the last scoped question; the text returns, but it cannot regain personal context.
        await p.get_by_label(t('Tuỳ chọn tin nhắn','Message options'),exact=True).last.click()
        await p.get_by_text(t('Sửa và gửi lại','Edit and resend'),exact=True).click()
        await p.get_by_test_id('dj-confirm-cut').click()
        await expect(composer).to_have_value(BAD);await expect(p.get_by_test_id('dj-context-exception')).to_contain_text(t('Chỉ dùng tin này','This message only'))
        await submit('Revised standalone question');await p.get_by_text('Reply for Revised standalone question',exact=True).wait_for()
        isolated(await p.evaluate('window.wire.at(-1)'),'Revised standalone question')
        # Rewind a subsequent ordinary turn; the surviving isolated question remains isolated.
        await submit('Remove this suffix');await p.get_by_text('Reply for Remove this suffix',exact=True).wait_for()
        n=await p.evaluate('window.wire.length')
        await p.get_by_label(t('Tuỳ chọn tin nhắn','Message options'),exact=True).last.click()
        await p.get_by_text(t('Quay lại trước tin nhắn','Rewind before message'),exact=True).click()
        await p.get_by_test_id('dj-confirm-cut').click()
        # An isolated turn remains on the phone. Rewind must not
        # send it automatically once the ordinary suffix is removed.
        await expect(p.get_by_text('Remove this suffix',exact=True)).to_have_count(0)
        await expect(p.get_by_text('Revised standalone question',exact=True)).to_be_visible()
        await expect(composer).to_be_editable()
        await p.wait_for_timeout(350)
        assert await p.evaluate('window.wire.length')==n
        await submit('Continue with a new ordinary question')
        await p.get_by_text('Reply for Continue with a new ordinary question',exact=True).wait_for()
        next_wire=json.dumps(await p.evaluate('window.wire.at(-1)'))
        assert 'Revised standalone question' not in next_wire and 'Remove this suffix' not in next_wire
        assert before[:2]==await p.evaluate("([s,n])=>[localStorage.getItem(s),localStorage.getItem(n)]",[SETTINGS,PREF])
        assert not extra and not fatal,(extra,fatal)
        print('PASS',('VI' if vi else 'EN'),'320px; actual keyboard selection, scoped wire and scoped retry, ordinary context restored after reload; no settings/music writes or public requests',flush=True)
    finally:await context.close()

async def main(root,exe):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=exe,args=['--no-sandbox'])
        try:
            for vi in (True,False):await exercise(b,root.resolve(),vi)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');v=a.parse_args();asyncio.run(main(v.export,v.chromium))
