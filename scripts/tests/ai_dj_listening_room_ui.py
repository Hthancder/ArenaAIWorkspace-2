"""Real exported app, synthetic history; no live providers. Optional screenshots are QA artifacts."""
import argparse,asyncio,json,mimetypes
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,KEY,SETTINGS

async def main(root,out,old,chromium):
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=chromium,args=['--no-sandbox'])
        for width,height,vi in [(390,844,True),(320,430,True),(1280,800,False),(320,740,False)]:
            if old and width!=390: continue
            t=lambda v,e: v if vi else e
            label=str(width)+'-'+t('vi','en')
            question=t('Gợi ý nhạc để đọc sách sáng nay.', 'What would you play for a quiet morning read?')
            first=t('Bắt đầu với nhịp chậm.', 'Start with a slow pulse.')
            reply='**'+first+'** '+t('Một bản piano ít lời sẽ hợp với buổi sáng đọc sách.',
                                    'A spare piano arrangement leaves room to follow the story.')
            ctx=await b.new_context(viewport={'width':width,'height':height},device_scale_factor=1,service_workers='block',
                reduced_motion='reduce' if height<540 else 'no-preference')
            raw=seed();raw[KEY]=[]; posts=[]; errors=[]
            raw['@holysic/preferences_v1']={'language':t('vi','en'),'themeMode':'light' if not vi else 'dark'}
            await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(raw)+"))localStorage.setItem(k,JSON.stringify(v))")
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='holysic.test':
                    f=(root/(unquote(u.path).lstrip('/')or'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                if u.hostname=='dj.invalid' and u.path.endswith('chat/completions'):
                    h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    posts.append(r.request.post_data_json)
                    return await r.fulfill(headers=h,json={'choices':[{'index':0,'finish_reason':'stop','message':{'role':'assistant','content':json.dumps({'reply':reply,'toolCallCount':0,'searched':False})}}]})
                await r.abort()
            await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(12000)
            p.on('pageerror',lambda error:errors.append(str(error)))
            await p.goto('https://holysic.test/')
            await p.get_by_text(t('Bỏ qua','Skip'),exact=True).click()
            await p.get_by_label(t('Nói với AI DJ','Talk to AI DJ'),exact=True).click()
            field=p.get_by_label(t('Tin nhắn cho DJ','Message to the DJ'),exact=True)
            history=p.get_by_label(t('Danh sách cuộc trò chuyện','Conversations'),exact=True)
            back=p.get_by_label(t('Về hội thoại','Back to conversation'),exact=True)
            menu=p.get_by_test_id('dj-context-menu')
            await p.get_by_test_id('dj-listening-room').wait_for()
            await field.wait_for()
            await p.wait_for_timeout(400)
            if out:await p.screenshot(path=out/('empty.png' if width==390 else label+'-empty.png'))
            if not old:
                assert not await p.get_by_label(t('Điều DJ nhớ','What the DJ remembers'),exact=True).count()
                assert not await p.get_by_test_id('dj-share-shortcut').count()
                assert not await p.get_by_label(t('Gửi cho DJ','Send to DJ'),exact=True).count()
                assert await p.get_by_test_id('dj-composer').get_by_role('button').count()==1
                stage=p.get_by_test_id('dj-listening-stage')
                heading=p.get_by_test_id('dj-listening-room').get_by_role('heading',name=t('Hôm nay nghe gì?','What shall we play?'))
                await expect(heading).to_be_visible()
                assert await stage.is_visible() == (height>=540)
                # Only one mascot occupies the empty view, in the large sleeve or compact header.
                miu=p.locator('[data-testid="dj-header"] [data-testid="dj-miu-idle"], [data-testid="dj-listening-room"] [data-testid="dj-miu-idle"]')
                assert await miu.count()==1, await miu.count()
                if height>=540:
                    art=await stage.bounding_box();inner=await heading.bounding_box()
                    assert art and inner and art['width']<=610
                    assert ((art['x']+art['width']<=inner['x']+1) if width>=700 else (art['y']+art['height']<=inner['y']+1)),(art,inner)
                for n in range(2):
                    starter=await p.get_by_test_id(f'dj-starter-{n}').bounding_box()
                    assert starter and starter['height']>=44 and starter['x']>=0 and starter['x']+starter['width']<=width+1,starter
                await p.get_by_test_id('dj-starter-0').press('Enter')
                await expect(field).to_be_focused()
                await expect(field).to_have_value(t('Nhạc không lời để tập trung','Instrumental music for focus'))
                await field.fill('A\nB\nC')
                assert (await field.bounding_box())['height'] >= 64
                assert not await p.get_by_test_id('dj-listening-stage').count()
                # No persistent counter; only near the actual native input limit.
                counter=p.get_by_test_id('dj-input-count')
                assert not await counter.count()
                await field.fill('đ'*2000)
                await expect(counter).to_have_text('2000 / 2000')
                await field.press('x')
                assert len(await field.input_value())==2000
                send=p.get_by_label(t('Gửi','Send'),exact=True)
                box=await send.bounding_box()
                assert box and box['height']>=44 and box['y']+box['height']<=height+1,box
                await field.fill('https://example.invalid/item')
                assert not await counter.count()
                assert not await p.get_by_test_id('dj-share-review').count() and not posts
                assert (await field.bounding_box())['height'] < 64
            await field.fill(question);await field.press('Control+Enter')
            await p.get_by_test_id('dj-saved-markdown').get_by_text(first).wait_for()
            await p.wait_for_timeout(140)
            if out:await p.screenshot(path=out/('conversation.png' if width==390 else label+'-conversation.png'))
            assert len(posts)==1
            if not old:
                assert await p.get_by_test_id('dj-header').count()==1
                assert not await p.get_by_test_id('dj-listening-room').count()
                assert (await field.bounding_box())['width']<=760
                await menu.press('Enter')
                assert not await p.get_by_test_id('dj-share-open').count()
                if width>650:
                    await p.get_by_text(t('Ctrl/⌘ + Enter để gửi','Ctrl/⌘ + Enter to send'),exact=True).wait_for()
                await p.get_by_test_id('dj-context-sources').click()
                await p.get_by_label(t('Bỏ Lịch sử nghe','Exclude Listening history'),exact=True).click()
                await menu.click()
                draft=t('Nháp chưa gửi','Unsent thought')
                await field.fill(draft)
                await menu.press('Enter')
                await p.get_by_label(t('Điều DJ nhớ','What the DJ remembers'),exact=True).press('Enter')
                await p.get_by_test_id('dj-memory-panel').get_by_text('Keep instrumental picks').wait_for()
                await back.press('Enter');await expect(menu).to_be_focused()
                await history.press('Enter')
                await p.get_by_test_id('dj-history-panel').wait_for()
                await p.keyboard.press('Escape');await expect(history).to_be_focused()
                assert await field.input_value()==draft
                assert await p.get_by_test_id('dj-context-exception').is_visible()
                if width==320:
                    # Simulated large type, not a claim about an actual iOS keyboard.
                    await p.evaluate("""() => document.querySelectorAll('[dir=auto],textarea').forEach(x=>{
                      const z=parseFloat(getComputedStyle(x).fontSize);x.style.fontSize=z*2+'px';x.style.lineHeight='1.3';})""")
                    await menu.press('Enter')
                    for control in (field,menu,history,p.get_by_label(t('Gửi','Send'),exact=True)):
                        box=await control.bounding_box()
                        assert box and box['x']>=0 and box['y']>=0 and box['x']+box['width']<=width+1 and box['y']+box['height']<=height+1,(width,height,box)
                    await p.keyboard.press('Escape')
                assert await p.evaluate('document.documentElement.scrollWidth <= innerWidth')
                assert len(posts)==1 and not errors,errors
                print('PASS',label,'empty, draft, plain URL, multiline, one send, keyboard, memory/history, layout, no extra calls')
            await ctx.close()
        await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('web',type=Path);a.add_argument('--out',type=Path);a.add_argument('--baseline',action='store_true');a.add_argument('--chromium',default='/tmp/chromium');args=a.parse_args()
    if args.out:args.out.mkdir(parents=True,exist_ok=True)
    asyncio.run(main(args.web.resolve(),args.out,args.baseline,args.chromium))
