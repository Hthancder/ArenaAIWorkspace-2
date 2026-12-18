"""Actual Home prepared-draft card and the shared schedule guard. Local fixtures only."""
import argparse
import asyncio
import datetime
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit,unquote

from playwright.async_api import async_playwright, expect
from schedule_runs28_smoke import HOST, KEY, PLAYER, LISTS, SEVEN, WALL, fixture

expect.set_options(timeout=15000)

async def main(a):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=a.chromium,headless=True,args=['--disable-dev-shm-usage'])
        ctx=await browser.new_context(viewport={'width':320,'height':740},timezone_id='Asia/Ho_Chi_Minh',
            service_workers='block',reduced_motion='reduce')
        posts=[]
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(a.root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(a.root) and f.is_file():
                    return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404)
            if r.request.method=='POST' or u.hostname=='dj.invalid':posts.append(u.path)
            await r.abort()
        await ctx.route('**/*',route)
        await ctx.add_init_script("if(!localStorage.getItem('home-guard61')){for(const[k,v]of Object.entries("+
            json.dumps(fixture('vi'))+"))localStorage.setItem(k,JSON.stringify(v));localStorage.setItem('home-guard61','1');}")
        p=await ctx.new_page()
        p.set_default_timeout(25000)
        p.set_default_navigation_timeout(100000)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        tid=p.get_by_test_id
        async def read():
            return await p.evaluate('keys=>keys.map(k=>JSON.parse(localStorage.getItem(k)))',[KEY,PLAYER,LISTS])
        async def shot(tag):
            if a.out:
                a.out.mkdir(parents=True,exist_ok=True)
                await p.screenshot(path=a.out/(tag+'.png'),animations='disabled')
        try:
            await p.clock.install(time=WALL-datetime.timedelta(minutes=4))
            await p.goto(HOST+'/',wait_until='commit')
            skip=p.get_by_text('Bỏ qua',exact=True)
            dj=p.get_by_label('Nói với AI DJ',exact=True)
            await skip.or_(dj).first.wait_for(timeout=70000)
            if await skip.is_visible():await skip.click()
            await dj.wait_for()
            await p.clock.fast_forward(await p.evaluate('ms=>ms-Date.now()',SEVEN+21000))
            result=tid('schedule-home-draft')
            await result.click()
            panel=tid('dj-schedules')
            await expect(panel).to_contain_text('Vườn mưa')
            original=await read()
            assert original[0][0]['receipt']['state']=='ready'
            await panel.get_by_role('button',name='Quản lý',exact=True).click()
            await panel.get_by_role('button',name='Sửa',exact=True).click()
            interval=panel.get_by_label('Khoảng phút',exact=True)
            await interval.fill('67')
            await p.get_by_role('button',name='Về lịch',exact=True).click()
            guard=tid('dj-schedule-discard-review')
            await expect(guard).to_be_visible()
            await shot('home-editor-guard-320')
            keep=guard.get_by_role('button',name='Tiếp tục sửa',exact=True)
            await expect(keep).to_be_focused()
            await keep.press('Enter')
            await expect(interval).to_have_value('67')
            await p.keyboard.press('Escape')
            await guard.get_by_role('button',name='Bỏ thay đổi',exact=True).click()
            await expect(panel).to_be_visible()
            assert await read()==original
            await tid('dj-tab-runs').click()
            await expect(tid('dj-run-open')).to_have_count(1)
            await p.get_by_role('button',name='Về lịch',exact=True).click()
            await expect(tid('dj-tab-runs')).to_be_focused()
            await p.get_by_role('button',name='Đóng',exact=True).click()
            await expect(panel).to_have_count(0)
            await expect(result).to_be_focused()
            await result.press('Enter')
            await expect(panel).to_contain_text('Vườn mưa')
            assert await read()==original and not posts and not errors,(posts,errors)
            print('PASS actual Home result: edit Back/Escape keeps input until explicit discard, returns to list and exact launcher; same ready draft and track/playlist state, zero provider POST.',flush=True)
        finally:await browser.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=lambda x:Path(x).resolve())
    p.add_argument('--chromium',required=True)
    p.add_argument('--out',type=Path)
    asyncio.run(main(p.parse_args()))
