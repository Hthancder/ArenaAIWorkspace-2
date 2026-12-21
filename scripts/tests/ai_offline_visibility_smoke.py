"""R26. Real Expo Web UI. Synthetic conversations, provider and WAV. Every request intercepted."""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed,SETTINGS,KEY
from listening_dj_smoke import fixture,state,ORIGIN,PREF

AI_SURFACES='[data-testid^="dj-"],[data-testid^="ai-settings"],[data-testid^="ai-dj"],[data-testid^="schedule-"],[data-testid^="listening-dj"],[data-testid^="queue-dj"],[data-testid^="miu-"]'
PROBE="""
window.sends=[];window.flashes=[];const fetchReal=window.fetch;
window.fetch=function(url,opts){
  if(!String(url).startsWith('https://dj.invalid/'))return fetchReal.apply(this,arguments);
  const entry={body:JSON.parse(opts.body??'{}'),aborted:false};sends.push(entry);
  // The server may still send an answer after the client cancelled. Deliver it deliberately.
  opts.signal?.addEventListener('abort',()=>entry.aborted=true);
  return new Promise(resolve=>{entry.answer=reply=>resolve(new Response(JSON.stringify({choices:[
    {finish_reason:'stop',message:{content:JSON.stringify({reply,searched:false,toolCallCount:0})}}
  ]}),{headers:{'Content-Type':'application/json'}}))});
};
new MutationObserver(()=>{if(!navigator.onLine && window.cold && document.body){
  const match=document.body.innerText.match(/Hỏi DJ|Talk to AI DJ|Nói với DJ|Ask DJ|AI & Privacy|AI & Quyền riêng tư|Lịch DJ/);
  if(match && flashes.length<2)flashes.push(match[0]);
}}).observe(document,{subtree:true,childList:true,characterData:true});
window.cold=!navigator.onLine;
"""

async def no_ai(p):
    rows=p.locator(AI_SURFACES).filter(visible=True)
    await rows.first.wait_for(state='hidden')
    assert not await rows.count(),await rows.evaluate_all("a=>a.map(x=>x.dataset.testid)")
    assert not await p.get_by_label('Nói với AI DJ',exact=True).count()
    assert not await p.get_by_label('Talk to AI DJ',exact=True).count()
    text=await p.locator('body').inner_text()
    for word in ['Hỏi DJ','Talk to AI DJ','Mô tả mix','Nói với DJ','Ask DJ','Describe a mix','AI & Privacy','AI & Quyền riêng tư','DJ canh hàng chờ','Lịch DJ']:
        assert word not in text,(word,text[-800:])

async def scenario(browser,root,out,width,vi):
    t=lambda a,b:a if vi else b
    ctx=await browser.new_context(viewport={'width':width,'height':820},locale=t('vi-VN','en-US'),timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    errors=[];escaped=[]
    async def serve(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            if u.path=='/seed':return await r.fulfill(body='seed',content_type='text/html')
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if r.request.method=='POST' or u.hostname=='dj.invalid':escaped.append(r.request.url)
        return await r.abort()
    await ctx.route('**/*',serve)
    await ctx.add_init_script(PROBE)
    p=await ctx.new_page()
    p.set_default_timeout(15000)
    p.on('pageerror',lambda e:errors.append(str(e)))
    await p.goto(ORIGIN+'/seed')
    d=seed()
    d[PREF]=dict(language=t('vi','en'),launchAnimation='off',themeMode='dark',profileName='Hạ',minimalHintSeen=True,
                 musicVideo=False,autoDownloadLyrics=False,autoPlaySimilar=False)
    d[SETTINGS]['listeningDj']=dict(enabled=True,interval=15,pauseUntil=0,history=False,revision=1)
    track=dict(id='itunes-101',title='Evening Wind',artist='Ocean',durationSec=180,source='itunes',artworkUrl='')
    d['@holysic/playlists_v1'][0].update(trackIds=[track['id']],tracks=[track])
    await p.evaluate("d=>{for(const [k,v] of Object.entries(d))localStorage.setItem(k,JSON.stringify(v))}",d)
    keys=[k for k in d if k not in [PREF]]
    snapshot=lambda:p.evaluate('ks=>ks.map(k=>localStorage.getItem(k))',keys)
    original=await snapshot()
    await ctx.set_offline(True)
    await p.goto(ORIGIN)
    skip=p.get_by_text(t('Bỏ qua','Skip'),exact=True).last
    tab=lambda name:p.get_by_role('tab',name=name,exact=True)
    home=tab(t('Trang chủ','Home'))
    ai=p.get_by_text(t('AI & Quyền riêng tư','AI & Privacy'),exact=True).last
    ask=p.get_by_label(t('Nói với AI DJ','Talk to AI DJ'),exact=True)
    msg=p.get_by_label(t('Tin nhắn cho DJ','Message to the DJ'),exact=True)
    send=p.get_by_label(t('Gửi','Send'),exact=True)
    wait=lambda ms:p.wait_for_timeout(ms)
    async def shot(name):
        if out and vi:
            await wait(380)
            await p.screenshot(path=out/(name+'.png'))
    try:
        await skip.or_(home).first.wait_for()
        if await skip.is_visible():await skip.click()
        await home.wait_for()
        await wait(460);await no_ai(p)
        assert await p.evaluate("!navigator.onLine && cold && !flashes.length"),await p.evaluate("flashes")
        await shot('cold-offline')
        await tab('HolySic').click()
        find=p.get_by_placeholder(t('Tìm cài đặt','Search settings'))
        await find.fill('AI DJ')
        await wait(280);await no_ai(p)
        assert not await ai.count()
        assert await p.evaluate('!flashes.length')
        await p.evaluate('cold=false')
        await ctx.set_offline(False)
        await ai.click()
        await p.get_by_test_id('ai-settings-door-connection').wait_for()
        await ctx.set_offline(True)
        await find.wait_for();await no_ai(p)
        assert await find.input_value()=='AI DJ'
        await ctx.set_offline(False);await ai.wait_for()
        assert not await p.get_by_test_id('ai-settings-door-connection').count()
        await tab(t('Thư viện','Library')).click()
        await p.get_by_label('My saved set,',exact=False).first.click()
        await p.get_by_label(t('Tuỳ chọn','Options'),exact=True).filter(visible=True).last.click()
        item=p.get_by_label(t('Hỏi DJ về playlist này','Ask DJ about this playlist'),exact=True)
        await item.wait_for()
        await ctx.set_offline(True);await item.wait_for(state='detached')
        await no_ai(p)
        await p.get_by_label(t('Đóng','Close'),exact=True).last.click()
        await p.get_by_text('Evening Wind',exact=True).last.wait_for()
        assert await snapshot()==original
        row=p.get_by_text('Evening Wind',exact=True).last
        await row.scroll_into_view_if_needed()
        box=await row.bounding_box();await p.mouse.move(box['x']+4,box['y']+6)
        await p.mouse.down();await wait(650);await p.mouse.up()
        assert not await p.get_by_text(t('Hỏi DJ về bài này','Ask DJ about this track'),exact=True).count()
        await p.reload();await home.wait_for();await no_ai(p)
        await ctx.set_offline(False)
        await ask.click();await msg.fill('Gợi ý một bản jazz cho chiều nay')
        await ctx.set_offline(True);await msg.wait_for(state='detached');await no_ai(p)
        await ctx.set_offline(False);await ask.wait_for()
        await wait(200)
        assert not await msg.count() and await p.evaluate('!sends.length')
        await ask.click()
        assert await msg.input_value()=='Gợi ý một bản jazz cho chiều nay'
        assert await snapshot()==original
        await send.click()
        await p.wait_for_function('sends.length===1')
        await ctx.set_offline(True)
        await msg.wait_for(state='detached');await no_ai(p)
        await p.wait_for_function('sends[0].aborted')
        await ctx.set_offline(False)
        await ask.wait_for()
        await p.evaluate("sends[0].answer('LATE_RESULT')")
        await wait(550)
        assert not await msg.count() and await p.evaluate('sends.length===1')
        assert await p.evaluate("key=>!localStorage.getItem(key).includes('LATE_RESULT')",KEY)
        await ask.click()
        await msg.fill('Một gợi ý khác')
        await send.click()
        await p.wait_for_function('sends.length===2')
        await p.evaluate("window.dispatchEvent(new Event('offline'));window.dispatchEvent(new Event('online'));sends[1].answer('RACE_RESULT');")
        await msg.wait_for(state='detached')
        await p.wait_for_function('sends[1].aborted')
        await ask.wait_for();await wait(300)
        assert not await msg.count() and await p.evaluate('sends.length===2')
        assert await p.evaluate("key=>!localStorage.getItem(key).includes('RACE_RESULT')",KEY)
        await ask.click();await msg.fill('Thử lại từ đầu')
        await send.click();await p.wait_for_function('sends.length===3')
        await p.evaluate("sends[2].answer('Phản hồi mới đã tới.')")
        await p.get_by_text('Phản hồi mới đã tới.',exact=True).last.wait_for()
        assert await p.evaluate("k=>!JSON.stringify(sends[2].body).includes('RACE_RESULT')&&!JSON.stringify(sends[2].body).includes('LATE_RESULT')&&localStorage.getItem(k).includes('Phản hồi mới')",KEY)
        assert await p.evaluate("key=>JSON.parse(localStorage.getItem(key)).masterEnabled",SETTINGS)
        await ctx.set_offline(True);await msg.wait_for(state='detached');await no_ai(p)
        await p.reload();await home.wait_for();await wait(440);await no_ai(p)
        assert await p.evaluate("key=>!flashes.length&&localStorage.getItem(key).includes('Phản hồi mới')&&!sends.length",KEY)
        await ctx.set_offline(False);await ask.wait_for();assert not await msg.count()
        await ask.click();await p.get_by_text('Phản hồi mới đã tới.',exact=True).last.wait_for()
        assert not escaped and not errors and await p.evaluate("!sends.length"),(escaped,errors)
        print('PASS',width,'cold launch/no flash; Settings+search, playlist menu, chat draft retained, active request abort, same-tick race, recovery, relaunch; no replay.')
    except Exception:
        print('ERROR',width,errors,escaped,(await p.locator('body').inner_text())[-520:],await p.evaluate('sends.map(r=>r.aborted)'))
        raise
    finally:await ctx.close()

async def music(browser,root,out):
    ctx,p,errors,attempts=await fixture(browser,root,upcoming=0,offline=False)
    try:
        mark=p.get_by_test_id('listening-dj-mark')
        await mark.wait_for(timeout=27000)
        await p.get_by_test_id('hs-personal-deck-queue').click()
        await p.get_by_test_id('listening-dj-open').click()
        await p.get_by_test_id('listening-dj-apply').wait_for()
        await p.wait_for_timeout(350)
        if out:await p.screenshot(path=out/'music-online.png')
        before=await state(p)
        await ctx.set_offline(True)
        await mark.wait_for(state='detached');await no_ai(p)
        await p.wait_for_timeout(500)
        if out:await p.screenshot(path=out/'music-offline.png')
        await p.wait_for_timeout(11000)
        after=await state(p);await no_ai(p)
        assert before['ids']==after['ids']==['device0'] and before['index']==after['index']==0
        assert after['count']==before['count']==1 and after['playing'] and after['time']>before['time']+7,(before,after)
        await ctx.set_offline(False)
        await p.wait_for_timeout(950)
        assert not await mark.count() and not await p.get_by_test_id('listening-dj-apply').count()
        assert await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).listeningDj.enabled",SETTINGS)
        assert not errors and not [x for x in attempts if not x.startswith('https://not-for-dj.invalid/')],(errors,attempts)
        print('PASS WAV continued on same audio instance, unchanged queue and saved setting; no stale suggestions on reconnect.',before,after)
    finally:await ctx.close()

async def main(args):
    root=Path(args.web).resolve()
    out=Path(args.out) if args.out else None
    if out:out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--autoplay-policy=no-user-gesture-required'])
        try:
            if args.case in ['vi','all']:await scenario(b,root,out,390,True)
            if args.case in ['en','all']:await scenario(b,root,out,320,False)
            if args.case in ['music','all']:await music(b,root,out)
        finally:await b.close()
if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('web')
    args.add_argument('--out')
    args.add_argument('--chromium')
    args.add_argument('--case',default='all')
    asyncio.run(main(args.parse_args()))
