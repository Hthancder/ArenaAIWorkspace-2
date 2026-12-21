"""Receipt order, disclosure and no replay in real exported Chat; synthetic I/O only.
python -B scripts/tests/dj_receipt67_smoke.py WEB --chromium CHROME --out PROOF
Use the unchanged contract66 harness on R66 for the matching before images.
"""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from dj_contract66_smoke import scenario

SCALE="""root=>{
  for(const e of root.querySelectorAll('[dir=auto]')){
    if(e.dataset.stress||!e.textContent.trim()||e.style.fontFamily.toLowerCase().includes('ionicons'))continue;
    e.dataset.stress='1';
    const cs=getComputedStyle(e),f=parseFloat(cs.fontSize),l=parseFloat(cs.lineHeight);
    e.style.setProperty('font-size',2*f+'px','important');
    if(l)e.style.setProperty('line-height',2*l+'px','important');
  }
}"""
FOCUSABLE="""e=>{
  const r=e.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
  return r.height>=44 && r.width>=44 && r.left>=-.5 && r.right<=innerWidth+.5 && !!hit && e.contains(hit);
}"""
DRAFT='Soạn lượt mới với câu này'
CASE_MATRIX=(
    ('prefix',False),('write-cut',True),('one',True),('retry',False),
    ('reply-cut',True),('empty',True),('denied-source',False),
)

async def verify(page,mode,tag,wires,requests,shot):
    proto=tag.endswith('responses')
    lookup=page.get_by_test_id
    disclosure=lookup('dj-tool-receipt')
    await expect(disclosure).to_have_attribute('aria-expanded','false')
    old_label=await disclosure.get_attribute('aria-label')
    assert old_label and await disclosure.evaluate(FOCUSABLE),old_label
    text=await disclosure.inner_text()
    box=page.get_by_label('Tin nhắn cho DJ',exact=True)
    if mode in ('prefix','write-cut'):
        badge=lookup('dj-auto-memory-receipt')
        draft=page.get_by_role('button',name=DRAFT,exact=True)
        receipt=lookup('dj-reply-notice')
        assert await badge.get_by_text('Đã nhớ',exact=True).count()==1
        assert await page.get_by_text('Máy chủ AI không phản hồi đúng cách',exact=False).count()==0
        assert 'Phản hồi bị ngắt' in text
        a,b,c=[await e.bounding_box() for e in (badge,disclosure,draft)]
        assert a['y']+a['height']<=b['y']+1 and b['y']+b['height']<=c['y']+1
        assert await draft.evaluate(FOCUSABLE)
        await expect(receipt).to_have_count(0)
        if proto:
            await disclosure.focus()
            await disclosure.press('Enter')
        else:
            await disclosure.click()
        await expect(disclosure).to_have_attribute('aria-expanded','true')
        await expect(receipt).to_contain_text('HTTP 503')
        await expect(lookup('dj-activity-step-1')).to_contain_text('Kiểm tra đề nghị ghi nhớ')
        assert await disclosure.get_attribute('aria-label')==old_label
        await shot('verified-expanded')
        if proto:
            await lookup('dj-transcript').evaluate(SCALE)
            await disclosure.scroll_into_view_if_needed()
            assert await disclosure.evaluate(FOCUSABLE)
            assert await disclosure.evaluate('e=>document.activeElement===e')
            await shot('verified-expanded-2x')
            await disclosure.press('Space')
        else:
            await disclosure.click()
        await expect(receipt).to_have_count(0)
        await expect(disclosure).to_have_attribute('aria-expanded','false')
        if proto:
            await draft.scroll_into_view_if_needed()
            assert await draft.evaluate(FOCUSABLE)
            await draft.focus()
            await draft.press('Enter')
        else:
            await draft.click()
        assert 'màu xanh da trời' in await box.input_value()
        await expect(lookup('dj-stop-run')).to_have_count(0)
        assert await page.evaluate('window.commits')==1
        await shot('verified-compose-only')
        await box.fill('')
    elif mode in ('one','retry','reply-cut'):
        assert 'Xem 5 bài' in text
        if mode=='reply-cut':
            assert 'Lời đáp bị ngắt' in text
            next_text=page.get_by_test_id('dj-finish-search')
            assert (await disclosure.bounding_box())['y']<(await next_text.bounding_box())['y']
        if proto:
            await disclosure.focus()
            await disclosure.press('Enter')
        else:
            await disclosure.click()
        await expect(disclosure).to_have_attribute('aria-expanded','true')
        detail=lookup('dj-search-detail-1')
        for title in ('Mưa trên hiên','Ngõ nhỏ','Góc trời','Màu chiều','Vườn mây'):
            await expect(detail).to_contain_text(title)
        assert await disclosure.get_attribute('aria-label')==old_label
        await shot('verified-tracks')
        await disclosure.click()
        await expect(lookup('dj-search-detail-1')).to_have_count(0)
        if mode=='reply-cut':
            await page.reload()
            await page.get_by_label('Nói với AI DJ',exact=True).click()
            await expect(box).to_be_visible()
            if await disclosure.count():
                await disclosure.first.click()
                await expect(lookup('dj-counts-only')).to_be_visible()
            await expect(lookup('dj-search-detail-1')).to_have_count(0)
            assert not await page.evaluate('window.commits')
    else:
        assert ('Không có bài khớp' if mode=='empty' else 'Nguồn chưa sẵn sàng') in text
        await disclosure.click()
        await expect(lookup('dj-search-detail-1')).to_have_count(0)
        await expect(lookup('dj-activity-step-1')).to_be_visible()
    print('R67',tag,'disclosure and bounds OK',wires,'provider handoffs and',requests,'catalogue reads',flush=True)

async def main(args):
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as p:
        browser=await p.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode,responses in CASE_MATRIX:
                # The observer opens and closes UI only. Wire/storage assertions
                # also run after it returns, as part of the original contract.
                await scenario(browser,args.web.resolve(),args.out,mode,responses,False,verify)
        finally:
            await browser.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('web',type=Path)
    parser.add_argument('--chromium')
    parser.add_argument('--out',type=Path,required=True)
    asyncio.run(main(parser.parse_args()))
