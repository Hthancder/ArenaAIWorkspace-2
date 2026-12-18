"""Chromium • real Expo UI, local synthetic SSE and archive. All external requests intercepted."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from ai_dj_recipes_recovery_smoke import Fixture
from ai_dj_cross_tab_smoke import KEY
SSE=r"""window.calls=[];const oldFetch=window.fetch;
window.fetch=async function(url,opts){
 if(!String(url).includes('dj.invalid'))return oldFetch.apply(this,arguments);
 const request=JSON.parse(opts.body);calls.push(request);
 return new Response(new ReadableStream({start(c){
   opts.signal.addEventListener('abort',()=>c.error(new DOMException('cancelled','AbortError')));
   window.chunk=(content,done=false)=>{const item={choices:[{delta:{content},finish_reason:done?'stop':null}]};
       c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(item)+'\n\n'));if(done)c.close()};
   window.drop=()=>c.error(new TypeError('network'));
 }}),{headers:{'Content-Type':'text/event-stream'}})}"""
ask='Gợi ý cách nghe một bản jazz cho người mới bắt đầu.'
intro='Hãy bắt đầu bằng tiếng contrabass. Thử gõ nhịp cùng tiếng đàn, rồi để ý khi piano đổi hợp âm.'
async def run(pw,root,out,width,binary):
 b=await pw.chromium.launch(executable_path=binary,args=['--disable-gpu'])
 ctx=await b.new_context(viewport={'width':width,'height':844 if width>320 else 568},service_workers='block')
 fix=Fixture(root.resolve(),ctx);await fix.start()
 await ctx.add_init_script(SSE)
 p=await fix.home()
 p.set_default_timeout(22000)
 errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
 async def shot(s):
    await p.wait_for_timeout(500);await p.screenshot(path=out/f'{s}-{width}.png')
 door=p.get_by_label('Nói với AI DJ',exact=True)
 box=p.get_by_label('Tin nhắn cho DJ',exact=True)
 send=p.get_by_label('Gửi',exact=True)
 async def disk():return await p.evaluate("k=>JSON.parse(localStorage.getItem(k))",KEY)
 try:
    await p.evaluate("""k=>localStorage.setItem(k,JSON.stringify([{id:'n1',title:'Jazz cho buổi tối',createdAt:1,updatedAt:3,turns:[{role:'user',scopeVersion:1,text:'Tối nay mình muốn nghe gì đó nhẹ nhàng.'},{role:'assistant',scopeVersion:1,text:'Thử một bản jazz chậm với piano và contrabass nhé.'}]}]))""",KEY)
    await door.click();await box.fill(ask);await send.click()
    await p.wait_for_function('calls.length===1')
    await p.evaluate("s=>chunk(s)",'{"reply":"'+intro)
    await p.get_by_test_id('dj-stream-markdown').get_by_text(intro,exact=True).wait_for()

    t=p.get_by_test_id
    await ctx.set_offline(True);await door.wait_for(state='hidden')
    await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k))[0].turns.at(-1).interrupted',arg=KEY)
    saved=(await disk())[0]['turns']
    assert saved[-1]['text']==intro and len(saved)==4 and await p.evaluate('calls.length')==1
    await ctx.set_offline(False);await door.click()
    await t('dj-continue-text').wait_for();await shot('offline')
    await p.reload();await door.click()
    await t('dj-continue-text').wait_for()
    assert await p.evaluate('calls.length')==0
    await t('dj-continue-text').click()
    await p.wait_for_function('calls.length===1')
    req=await p.evaluate('calls[0]')
    assert not req.get('tools') and any(intro in m['content'] for m in req['messages'])
    assert any(ask in m['content'] for m in req['messages'])
    await p.evaluate('''()=>chunk('{"reply":"Sau đó, lắng nghe tiếng chổi trên mặt trống.","searched":false,"toolCallCount":0}',true)''')
    await t('dj-stop-run').wait_for(state='detached')
    await p.get_by_text('Sau đó, lắng nghe tiếng chổi trên mặt trống.',exact=True).wait_for()
    print('PASS offline, reopen, reload, manual continuation with the exact pair and no tools',width,flush=True)
    await box.fill('Tin dừng chủ động');await send.click()
    await p.wait_for_function('calls.length===2')
    await p.evaluate('''()=>chunk('{"reply":"Đoạn không giữ khi dừng')''')
    await t('dj-stream-markdown').get_by_text('Đoạn không giữ khi dừng',exact=True).wait_for()
    await t('dj-stop-run').click();await t('dj-stop-run').wait_for(state='detached')
    assert 'Đoạn không giữ' not in str(await disk())
    await p.evaluate('''key=>{
      const turns=[];
      for(let i=0;i<512;i++){
        turns.push({role:'user',text:i===1?'Có bản jazz nào hợp với Đà Lạt mùa mưa?':i===510?'Jazz cho chuyến đi Đà Lạt nhé.':'Gợi ý thứ '+(i+1),scopeVersion:1});
        turns.push({role:'assistant',text:i===1?'Thử nghe piano khi trời Đà Lạt vừa mưa xong.':i===510?'Để mình chọn vài bản acoustic cho Đà Lạt.':i===511?'Kết thúc bằng một bản ballad thật nhẹ.':'Nhạc cho buổi tối số '+(i+1),scopeVersion:1});
      }
      localStorage.setItem(key,JSON.stringify([{id:'n2',title:'Những đêm nghe jazz',createdAt:10,updatedAt:15,turns}]));
    }''',KEY)
    await p.reload();await door.click()
    await p.get_by_text('Kết thúc bằng một bản ballad thật nhẹ.',exact=True).wait_for()
    original=(await disk())[0]
    await box.fill('Nháp của tôi')
    async def find():
       await t('dj-context-menu').click();await t('dj-find-thread').click()
       await p.get_by_label('Tìm trong cuộc trò chuyện',exact=True).fill('da lat')
       await expect(t('dj-thread-hit')).to_have_count(4)
    await find();await shot('find')
    await t('dj-filter-user').click();await expect(t('dj-thread-hit')).to_have_count(2)
    await t('dj-thread-hit').last.click();await expect(t('dj-search-anchor')).to_contain_text('Đà Lạt mùa mưa')
    await shot('anchor')
    assert await t('dj-search-anchor').evaluate('''n=>{const r=n.getBoundingClientRect();return r.top>0 && r.bottom<innerHeight}''')
    await expect(box).to_have_value('Nháp của tôi')
    assert await p.evaluate('calls.length')==0 and (await disk())[0]==original
    await box.fill('')
    await t('dj-search-anchor').get_by_label('Tuỳ chọn tin nhắn',exact=True).click()
    await p.get_by_text('Sửa và gửi lại',exact=True).click();await t('dj-confirm-cut').wait_for()
    await p.get_by_text('Huỷ',exact=True).last.click()
    assert (await disk())[0]==original
    await t('dj-search-anchor').get_by_label('Tuỳ chọn tin nhắn',exact=True).click()
    await t('dj-fork').evaluate('(e)=>{e.click();e.click()}')
    await expect(box).to_have_value(original['turns'][2]['text'])
    branch,base=await disk()
    assert base==original and branch['turns']==original['turns'][:2] and await p.evaluate('calls.length')==0
    await shot('fork')
    await box.fill('Chọn một bản có saxophone cho buổi sáng.')
    await p.get_by_label('Gửi bản sửa',exact=True).click()
    await p.wait_for_function('calls.length===1')
    req=await p.evaluate('calls[0]')
    assert 'Đà Lạt' not in str(req) and 'saxophone' in str(req)
    await p.evaluate('''()=>chunk('{"reply":"Nghe thử một bản bossa nova nhé.","searched":false,"toolCallCount":0}',true)''')
    await p.get_by_text('Nghe thử một bản bossa nova nhé.',exact=True).wait_for()
    assert (await disk())[1]==original
    await p.get_by_label('Tuỳ chọn tin nhắn',exact=True).first.click()
    await t('dj-fork').wait_for();await shot('menu')
    await p.get_by_text('Quay lại trước tin nhắn',exact=True).click()
    await t('dj-confirm-cut').wait_for();await shot('confirm')
    await p.get_by_text('Huỷ',exact=True).last.click()
    await p.get_by_label('Tuỳ chọn câu trả lời',exact=True).first.click()
    await t('dj-fork').click()
    await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).length===3',arg=KEY)
    assert (await disk())[0]['turns']==original['turns'][:2] and await p.evaluate('calls.length')==1
    # Failed save must leave the original and all other sessions intact.
    await p.get_by_label('Tuỳ chọn câu trả lời',exact=True).first.click()
    before=await disk()
    await p.evaluate("k=>window.failKey=k",KEY)
    await t('dj-fork').click()
    await p.get_by_text('Chưa tạo được cuộc mới.',exact=False).wait_for()
    assert await disk()==before
    await p.evaluate("window.failKey=null")
    await p.get_by_label('Tuỳ chọn câu trả lời',exact=True).first.click()
    # Change the primary without a storage event, retaining ID and revision.
    await p.evaluate('''k=>{const a=JSON.parse(localStorage.getItem(k));a[0].turns[1].text='Hội thoại mới hơn';localStorage.setItem(k,JSON.stringify(a))}''',KEY)
    await t('dj-fork').click()
    await p.get_by_text('Hội thoại mới hơn',exact=True).wait_for()
    assert len(await disk())==3 and await p.evaluate('calls.length')==1
    print('PASS full disk and stale fork blocked',width,flush=True)
    assert not errors and not fix.errors,(errors,fix.errors)
    print('PASS Stop, search 1024, filter, jump, preserve draft, cancel cut, double fork, edit send and reply fork',width,flush=True)
 except Exception:
    print((await p.locator('body').inner_text())[-500:],errors);await shot('error');raise
 finally:await b.close()
async def main():
 ap=argparse.ArgumentParser()
 ap.add_argument('root',type=Path);ap.add_argument('out',type=Path)
 ap.add_argument('--widths',type=int,nargs='+',default=[390,320]);ap.add_argument('--chromium',required=True)
 a=ap.parse_args();a.out.mkdir(exist_ok=True,parents=True)
 async with async_playwright() as pw:
    for width in a.widths:await run(pw,a.root,a.out,width,a.chromium)
if __name__=='__main__':asyncio.run(main())
