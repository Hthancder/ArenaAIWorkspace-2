"""Chromium/Expo streamed Chat reader; fake endpoint, no network or real history.
Usage: python scripts/tests/ai_dj_reader67_smoke.py WEB --chromium BIN --out DIR [--baseline]
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect
from dj_room31_smoke import fixture
from ai_dj_cross_tab_smoke import KEY

OPEN='Cách giữ nhịp swing'
POINT='Đừng đếm cho thật đều'
TAIL='Để chỗ cho nhịp thở'
FINAL='Nghe lại một lượt'
URL='https://music.example/guide'
FIRST=f'# {OPEN}\n\n> Nghe tiếng chổi trên mặt trống trước.\n\n- **Phách nhẹ** ở đầu ô nhịp, rồi thả vai.\n- Đừng ép mọi tiếng đàn rơi cùng một chỗ.\n\n## {POINT}\n\nNghe piano trước, rồi thử gõ tay theo tiếng bass.\n\n[Đọc ví dụ]({URL})\n\n'
MORE=f'## {TAIL}\n\nThử hai nhịp chỉ với một bàn tay. Phách sau không phải lúc nào cũng nặng hơn phách trước.\n\nĐừng vội chỉnh tốc độ. Hãy để tiếng bass đưa bạn sang ô nhịp tiếp theo.\n\n'

async def scenario(browser,args,width,height,large):
    ctx=await browser.new_context(viewport={'width':width,'height':height},service_workers='block',
        reduced_motion='reduce')
    fixture_data=fixture()
    # Exercise genuine Responses public-summary gate separately from raw non-public reasoning.
    cfg=fixture_data['@holysic/ai/custom_provider_v1']
    cfg.update(apiFormat='responses',requestPublicSummary=True)
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(KEY)+"))for(const [k,v] of Object.entries("+json.dumps(fixture_data)+"))localStorage.setItem(k,JSON.stringify(v))")
    await ctx.add_init_script(r"""
      window.readerRequests=[];const realFetch=window.fetch;
      window.fetch=async function(u,o){
        if(String(u)!=='https://dj.invalid/v1/responses')return realFetch.apply(this,arguments);
        const body=JSON.parse(o.body);
        if(body.stream!==true)throw Error('Not a streaming request');
        readerRequests.push(body);
        let text='';
        return new Response(new ReadableStream({start(c){
          const id='resp-reader'+readerRequests.length;
          const send=(type,v={})=>c.enqueue(new TextEncoder().encode('event: '+type+'\ndata: '+JSON.stringify({type,...v})+'\n\n'));
          send('response.created',{response:{id}});
          window.readerDelta=(content)=>{text+=content;send('response.output_text.delta',{delta:content,response_id:id});};
          window.readerSummary=()=>{
            const meta={item_id:'rs-reader',response_id:id,output_index:0,summary_index:0};
            send('response.output_item.added',{response_id:id,output_index:0,item:{type:'reasoning',id:meta.item_id}});
            send('response.reasoning_text.delta',{...meta,delta:'RAW_REASONING_SENTINEL'});
            send('response.reasoning_summary_part.added',{...meta,part:{type:'summary_text'}});
            send('response.reasoning_summary_text.delta',{...meta,delta:'Bắt đầu từ nhịp chổi, sau đó nghe cạnh phách.'});
          };
          window.readerDone=(content)=>{
            text+=content;
            send('response.completed',{response:{id,status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text}]}]}});
            c.close();
          };
          window.readerInterrupt=()=>c.close();
        }}),{headers:{'Content-Type':'text/event-stream'}});
      };""")
    async def route(r):
        url=urlsplit(r.request.url)
        f=(args.web/(unquote(url.path).lstrip('/') or 'index.html')).resolve()
        if url.hostname=='holysic.test' and f.is_relative_to(args.web) and f.is_file():
            return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(13000);errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    get=p.get_by_test_id
    label=lambda s:p.get_by_label(s,exact=True)
    tid=get('dj-transcript'); live=get('dj-stream-markdown')
    field=label('Tin nhắn cho DJ')
    mode=str(width)+('-2x' if large else '')
    async def shot(name):
        if args.out:
            args.out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=args.out/f'{mode}-{name}.png')
    async def bottom():
        await p.wait_for_function("""()=>{const n=document.querySelector('[data-testid=dj-transcript]');
          return n&&n.scrollHeight-n.clientHeight-n.scrollTop<=2}""")
    async def metrics():
        return await tid.evaluate("n=>({top:n.scrollTop,gap:n.scrollHeight-n.clientHeight-n.scrollTop,h:n.clientHeight})")
    async def hover_transcript():
        box=await tid.bounding_box()
        assert box['height']>=44,box
        await p.mouse.move(box['x']+box['width']/2,box['y']+box['height']/2)
    def escaped(s):return json.dumps(s,ensure_ascii=False)[1:-1]
    async def delta(s):await p.evaluate('s=>readerDelta(s)',s)
    async def send(s,count=1):
        await field.fill(s)
        await label('Gửi').click()
        await p.wait_for_function('n=>readerRequests.length===n && typeof readerDelta==="function"',arg=count)
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await label('Nói với AI DJ').click()
        await p.get_by_text('Ừ, mình giữ ba bản này thôi.',exact=True).wait_for()
        if large:
            await p.evaluate("""()=>{const t=document.querySelector('[data-testid=dj-transcript]');
                new MutationObserver(styleChat).observe(t,{childList:true,subtree:true});styleChat();
                function styleChat(){
                  for(const e of t.querySelectorAll('[dir=auto]')){
                    if(e.dataset.readerScaled||e.parentElement.closest('[dir=auto]'))continue;
                    e.dataset.readerScaled='1';
                    const s=getComputedStyle(e),fs=s.fontSize,lh=s.lineHeight;
                    e.style.fontSize=parseFloat(fs)*2+'px';
                    if(lh.endsWith('px'))e.style.lineHeight=parseFloat(lh)*2+'px';
                  }
                }}""")
        await send('Giải thích cách giữ nhịp swing.')
        await delta('{"reply":"'+escaped(FIRST))
        await live.get_by_role('link',name='Đọc ví dụ').wait_for()
        await bottom()
        at=await metrics()
        await hover_transcript()
        await p.mouse.wheel(0,-21)
        await p.wait_for_timeout(210)
        moved=await metrics()
        assert 14<=moved['gap']<=30,(mode,at,moved)
        if not args.baseline:
            # Jump-to-latest appearing must not change the locked editor's
            # height, nor shrink the transcript while the reader scrolls up.
            assert abs(at['h']-moved['h'])<=1,(mode,at,moved)
            for test_id in ('dj-latest','dj-stop-run'):
                target=await get(test_id).bounding_box()
                assert target and min(target['width'],target['height'])>=43.5,(mode,test_id,target)
        await shot('up-21-before-delta')
        await delta(escaped(MORE))
        await live.get_by_text(TAIL,exact=True).wait_for()
        await p.wait_for_timeout(450)
        after=await metrics()
        await shot('up-21-after-delta')
        jump=get('dj-latest')
        print(mode,'gentle wheel then live growth',at,moved,after,'jump',await jump.count(),flush=True)
        if args.baseline:
            assert after['top']-moved['top']>40 and after['gap']<=2,(mode,moved,after)
        else:
            assert abs(after['top']-moved['top'])<=2 and after['gap']>moved['gap']+40,(mode,moved,after)
            await expect(jump).to_be_visible()
        if not args.baseline:
            await hover_transcript()
            await p.mouse.wheel(0,after['gap']+50)
            await bottom()
            await expect(jump).to_have_count(0)
        await p.evaluate('()=>readerSummary()')
        receipt=get('dj-tool-receipt').last
        await receipt.wait_for()
        if await jump.is_visible():
            await jump.focus()
            await p.keyboard.press('Enter')
        await bottom()
        # Details open by keyboard. Expanding them alone must not promote the tail.
        await receipt.focus()
        focused=await metrics()
        await p.keyboard.press('Space')
        await p.get_by_text('Bắt đầu từ nhịp chổi, sau đó nghe cạnh phách.',exact=True).wait_for()
        await p.wait_for_timeout(300)
        detail=await metrics()
        await shot('expanded-activity')
        print(mode,'keyboard disclosure',focused,detail,flush=True)
        if not args.baseline:
            assert abs(detail['top']-focused['top'])<=2,(mode,focused,detail)
            await expect(receipt).to_be_focused()
        assert 'RAW_REASONING_SENTINEL' not in await p.locator('body').inner_text()
        await p.keyboard.press('Enter')
        await p.get_by_text('Bắt đầu từ nhịp chổi, sau đó nghe cạnh phách.',exact=True).wait_for(state='hidden')
        if await jump.is_visible():await jump.click()
        await bottom()
        # A keyboard reader activates an actual stream link using Tab. Appending
        # another block may not retake focus or pull it out of view.
        link=live.get_by_role('link',name='Đọc ví dụ')
        await receipt.focus()
        await p.keyboard.press('Shift+Tab')
        await expect(link).to_be_focused()
        link_at=await metrics()
        await delta(escaped(f'## {FINAL}\n\nRồi thử giữ một vòng thật nhẹ.'))
        await live.get_by_role('heading',name=FINAL).wait_for()
        await p.wait_for_timeout(250)
        link_after=await metrics()
        await expect(link).to_be_focused()
        if not args.baseline:assert abs(link_after['top']-link_at['top'])<=2,(mode,link_at,link_after)
        if not large:
            await p.set_viewport_size({'width':568,'height':320})
            await p.wait_for_timeout(260)
            await expect(link).to_be_focused()
            assert await tid.evaluate('n=>Math.abs(n.scrollWidth-n.clientWidth)<2')
            link_position=await link.evaluate("""n=>{
              const r=n.getBoundingClientRect(), pane=n.closest('[data-testid=dj-transcript]').getBoundingClientRect();
              return {top:r.top-pane.top,bottom:r.bottom-pane.top,room:pane.height};
            }""")
            print(mode,'keyboard link at 568x320',link_position,flush=True)
            if not args.baseline:assert 0<=link_position['top']<link_position['bottom']<=link_position['room'],link_position
            await shot('keyboard-read-landscape')
        before_final=await metrics()
        await p.evaluate('()=>readerDone(\'","searched":false,"toolCallCount":0}\')')
        await live.wait_for(state='hidden')
        saved=get('dj-saved-markdown').last
        await saved.get_by_role('heading',name=FINAL).wait_for()
        settled=await metrics()
        print(mode,'focused link and final',link_at,link_after,before_final,settled,flush=True)
        if not args.baseline:assert abs(settled['top']-before_final['top'])<=2,(mode,before_final,settled)
        await shot('settled')
        saved_link=saved.get_by_role('link',name='Đọc ví dụ')
        await saved_link.wait_for()
        if not args.baseline:
            await expect(saved_link).to_have_attribute('href',URL)
            await expect(saved_link).to_have_attribute('rel','noopener noreferrer')
            await ctx.route(URL,lambda route:route.fulfill(status=200,body='offline link target'))
            async with p.expect_popup() as popup:
                await saved_link.press('Enter')
            opened=await popup.value
            await opened.wait_for_url(URL)
            assert await opened.evaluate('window.opener===null')
            await opened.close()
        await expect(saved.get_by_test_id('dj-md-bold')).to_have_text('Phách nhẹ')
        if not args.baseline and not large:
            # The long fixture is trimmed. The same truthful note belongs in
            # the Chat menu, not in the space under the transcript.
            budget=get('dj-context-window-note')
            await expect(budget).to_have_count(0)
            await get('dj-context-menu').press('Enter')
            await expect(budget).to_contain_text('lượt cũ')
            await budget.scroll_into_view_if_needed()
            assert await budget.is_visible()
            await expect(label('Cài đặt AI & Quyền riêng tư')).to_have_accessible_description(await budget.inner_text())
            await p.keyboard.press('Escape')
            await expect(get('dj-context-menu')).to_be_focused()
            await expect(budget).to_have_count(0)
        assert await p.evaluate('readerRequests.length')==1
        await send('Giải thích thêm về tiếng chổi.',2)
        await delta('{"reply":"Bản nhạc dở dang, nhịp chổi vẫn còn')
        await live.get_by_text('Bản nhạc dở dang, nhịp chổi vẫn còn',exact=True).wait_for()
        await p.evaluate('()=>readerInterrupt()')
        interrupted=p.get_by_text('Lời đáp bị ngắt',exact=True).or_(
            p.get_by_text('Phản hồi bị ngắt · Chưa hoàn tất',exact=True))
        await expect(interrupted).to_have_count(1)
        await p.get_by_text('Bản nhạc dở dang, nhịp chổi vẫn còn',exact=True).wait_for()
        assert await p.evaluate('readerRequests.length')==2
        await p.reload()
        await label('Nói với AI DJ').click()
        await expect(interrupted).to_have_count(1)
        await p.get_by_text('Bản nhạc dở dang, nhịp chổi vẫn còn',exact=True).wait_for()
        assert await p.evaluate('readerRequests.length')==0
        if not large and not args.baseline:
            # An ordinary reading position should be left alone on rotation.
            # Align a known old message by a real wheel, with no focused
            # transcript control, and verify it remains in the viewport.
            await p.set_viewport_size({'width':320,'height':720})
            await p.wait_for_timeout(240)
            mark=tid.get_by_text('Một ngày mưa nhẹ, nghe gì nhỉ?',exact=True)
            await mark.wait_for()
            await hover_transcript()
            await p.mouse.wheel(0,-6000)
            await p.wait_for_timeout(280)
            await expect(jump).to_be_visible()
            assert not await tid.evaluate("n=>n.contains(document.activeElement)")
            before_rotate=await metrics()
            await p.set_viewport_size({'width':568,'height':320})
            await p.wait_for_timeout(240)
            after_rotate=await metrics()
            m=await mark.bounding_box();pane=await tid.bounding_box()
            assert before_rotate['top']<=2 and after_rotate['top']<=2,(before_rotate,after_rotate)
            assert m['y']>=pane['y'] and m['y']+m['height']<=pane['y']+pane['height'],(m,pane)
            print(mode,'ordinary reader anchor rotation',before_rotate,after_rotate,flush=True)
            await shot('history-anchor-landscape')
        assert not errors,errors
        print('PASS',mode,'same fixture, live Markdown + focused link, activity details, interrupted prefix without replay',flush=True)
    except Exception:
        await shot('error')
        raise
    finally:
        await ctx.close()

async def run(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            await scenario(browser,args,320,720,False)
            if not args.quick:await scenario(browser,args,390,844,True)
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path)
    ap.add_argument('--baseline',action='store_true')
    ap.add_argument('--quick',action='store_true')
    args=ap.parse_args();args.web=args.web.resolve()
    asyncio.run(run(args))
