"""R68 transcript geometry real app + simulated providers, not a mock layout.
  python -B scripts/tests/dj_thread68_smoke.py WEB --chromium CHROME --out DIR
R67 control screenshots: same modes 'one,prefix' from dj_contract66_smoke.
"""
import argparse
import asyncio
from pathlib import Path

from playwright.async_api import async_playwright, expect
from dj_agent31_audit import PREF
from dj_contract66_smoke import FOUND, scenario
from dj_receipt67_smoke import FOCUSABLE, SCALE

def theme(light):
    def configure(data):
        data[PREF]['themeMode']='light' if light else 'dark'
    return configure

async def hits(target):
    await target.scroll_into_view_if_needed()
    assert await target.evaluate(FOCUSABLE),await target.bounding_box()

async def check(page,mode,tag,posts,queries,shot):
    tid=page.get_by_test_id
    transcript=tid('dj-transcript')
    user=tid('dj-thread-user').first
    quote=user.get_by_test_id('dj-listener-prompt')
    author=user.get_by_test_id('dj-thread-author-self')
    more=user.get_by_label('Tuỳ chọn tin nhắn',exact=True)
    assert await author.inner_text()=='Bạn'
    await hits(more)
    assert await quote.evaluate("""e=>{
      const s=getComputedStyle(e),bg=s.backgroundColor;
      return parseFloat(s.borderLeftWidth)>0 && bg.startsWith('rgba(') && +bg.split(',').pop().trim().slice(0,-1)<.09;
    }""")

    if mode=='prefix':
        memory=user.get_by_test_id('dj-auto-memory-receipt')
        assert await memory.count()==1 and not await quote.get_by_test_id('dj-auto-memory-receipt').count()
        assert (await memory.bounding_box())['y']>(await quote.bounding_box())['y']
        await expect(user.get_by_test_id('dj-task-phase')).to_contain_text('Phản hồi bị ngắt')
        assert await page.evaluate('window.commits')==1
        await shot('memory-separate')
        return

    answer=tid('dj-thread-reply')
    byline=answer.get_by_test_id('dj-thread-author-miu')
    markdown=answer.get_by_test_id('dj-saved-markdown')
    options=answer.get_by_label('Tuỳ chọn câu trả lời',exact=True)
    await expect(markdown).to_contain_text(FOUND)
    await expect(byline).to_have_text('Miu')
    m,a,q=[await loc.bounding_box() for loc in (markdown,answer,quote)]
    assert abs(m['x']-a['x'])<2 and abs(q['x']-a['x'])<2 and m['width']>=a['width']-3,(m,a,q)
    assert (await byline.bounding_box())['y']+10<m['y']
    await hits(options)
    await options.focus()
    await options.press('Enter')
    actions=answer.get_by_test_id('dj-message-actions')
    await expect(actions.get_by_label('Sao chép văn bản',exact=True)).to_be_visible()
    await options.press('Escape')
    await expect(actions).to_have_count(0)
    assert await options.evaluate('e=>document.activeElement===e')
    await shot('plain')
    if tag.endswith('responses'):
        await transcript.evaluate(SCALE)
        await hits(options)
        await options.press('Space')
        await expect(actions.get_by_label('Sao chép văn bản',exact=True)).to_be_visible()
        await options.press('Escape')
        await hits(options)
        await shot('plain-2x')
    else:
        await page.set_viewport_size(dict(width=1080,height=860))
        await page.wait_for_timeout(400)
        m,a,q=[await loc.bounding_box() for loc in (markdown,answer,quote)]
        assert abs(m['x']-q['x'])<2 and m['x']>150 and 570<=m['width']<=655 and m['width']>=a['width']-3,(m,a,q)
        await shot('plain-desktop')
    print('R68 THREAD',tag,'prompt / full-width prose / focused menu / no mutation',posts,queries,flush=True)
    assert await page.evaluate('window.commits')==0

async def main(args):
    args.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            await scenario(browser,args.web.resolve(),args.out,'one',False,False,check,theme(False))
            await scenario(browser,args.web.resolve(),args.out,'one',True,False,check,theme(True))
            await scenario(browser,args.web.resolve(),args.out,'prefix',False,False,check,theme(False))
        finally:await browser.close()
    print('PASS R68 transcript, 390 dark, 320 light/2x, 1080 dark.')
if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path,required=True)
    asyncio.run(main(ap.parse_args()))
