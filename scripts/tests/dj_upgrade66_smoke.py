"""Two isolated Chromium launches, same persistent local profile. Synthetic account, all HTTP intercepted."""
import argparse
import asyncio
import json
import mimetypes
from pathlib import Path
import tempfile
from urllib.parse import unquote,urlsplit

from playwright.async_api import async_playwright,expect
from ai_dj_cross_tab_smoke import seed,LAST,KEY,SETTINGS
from ai_dj_queue_lookup_smoke import PREF

MEM='@holysic/ai/ai_dj_memory_v1'
PLAYLISTS='@holysic/playlists_v1'
PROVIDER='@holysic/ai/custom_provider_v1'
ORIGIN='https://holysic.test'
NOTE='Chỉ ghi trên máy: mình nghe cello khi vẽ'
OLD='Nhạc cụ nào chơi được nhịp ba phần tư?'
ANSWER='Cello chơi được nhịp 3/4.'
DRAFT='Chưa gửi: Anh thử đổi bài ngày mai'
NEW='Giải thích lại nhịp ba phần tư theo cách thật ngắn.'
NEW_ANSWER='Đếm đều một, hai, ba.'
KEEP=[KEY,MEM,PLAYLISTS,PROVIDER,SETTINGS]


async def check(args):
    async with async_playwright() as pw, profile() as location:
        base_data=seed()
        base_data[MEM][0].update(text=NOTE,autoLocalOnly=True)
        base_data[SETTINGS]['memory']=dict(useLocally=True,shareWithProvider=False,
                                        inferredPreferences='off', explicitRequests='automatic')
        base_data[PREF]=dict(language='vi',launchAnimation='off',minimalHintSeen=True)
        offline_reads=[]
        errors=[]
        posts=[]

        async def launch(root,first):
            ctx=await pw.chromium.launch_persistent_context(location,executable_path=args.chromium,
                    args=['--disable-dev-shm-usage'],viewport={'width':390,'height':844},service_workers='block')
            await ctx.set_offline(not first)
            p=ctx.pages[0];p.set_default_timeout(12000)
            p.on('pageerror',lambda e:errors.append(str(e)))
            if first:
                await ctx.add_init_script('if(!localStorage.getItem("R66_CHECK")){localStorage.setItem("R66_CHECK","1");'
                    'for(const [k,v] of Object.entries('+json.dumps(base_data)+'))localStorage.setItem(k,JSON.stringify(v))}')
            async def route(r):
                u=urlsplit(r.request.url)
                if u.hostname=='holysic.test':
                    f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                    if f.is_relative_to(root) and f.is_file():
                        return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                if not first and await p.evaluate('!navigator.onLine'):
                    offline_reads.append(u.hostname)
                if u.hostname=='dj.invalid':
                    h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
                    if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
                    posts.append(r.request.post_data_json)
                    response=ANSWER if first else NEW_ANSWER
                    answer=dict(reply=response,searched=False,toolCallCount=0)
                    return await r.fulfill(headers=h,json=dict(choices=[
                        dict(finish_reason='stop',message=dict(content=json.dumps(answer,ensure_ascii=False)))]))
                return await r.abort()
            await ctx.route('**/*',route)
            await p.goto(ORIGIN+'/',wait_until='domcontentloaded')
            return ctx,p

        async def open_chat(p):
            await p.get_by_label('Nói với AI DJ',exact=True).click()
            await p.get_by_label('Tin nhắn cho DJ',exact=True).wait_for()

        async def send(p,text):
            box=p.get_by_label('Tin nhắn cho DJ',exact=True)
            await box.fill(text)
            await p.get_by_label('Gửi',exact=True).click()

        def safe():
            s=json.dumps(posts,ensure_ascii=False)
            assert NOTE not in s and DRAFT not in s

        async def state(p):
            return await p.evaluate('(keys)=>keys.map(k=>JSON.parse(localStorage.getItem(k)))',KEEP)

        async def screenshot(p,name):
            if args.out:
                args.out.mkdir(parents=True,exist_ok=True)
                await p.screenshot(path=args.out/f'{name}.png',animations='disabled')

        old,p=await launch(args.before.resolve(),True)
        try:
            door=p.get_by_label('Nói với AI DJ',exact=True)
            skip=p.get_by_text('Bỏ qua',exact=True)
            await door.or_(skip).first.wait_for()
            if await skip.is_visible():await skip.click()
            await open_chat(p)
            await p.get_by_text('Answer: '+LAST,exact=True).wait_for()
            await send(p,OLD)
            await p.get_by_text(ANSWER,exact=True).wait_for()
            await p.wait_for_function('([k,t])=>JSON.parse(localStorage.getItem(k)).some(s=>s.turns.some(m=>m.text===t))',arg=[KEY,ANSWER])
            await p.get_by_label('Tin nhắn cho DJ',exact=True).fill(DRAFT)
            await expect(p.get_by_label('Tin nhắn cho DJ',exact=True)).to_have_value(DRAFT)
            saved=await state(p)
            assert len(posts)==1 and len(saved[0])==2 and saved[1][0]['text']==NOTE
            safe()
            assert DRAFT not in json.dumps(saved,ensure_ascii=False)
        finally:await old.close()

        upgraded,p=await launch(args.app.resolve(),False)
        try:
            await p.wait_for_function('localStorage.getItem("R66_CHECK")==="1"&&!navigator.onLine')
            await p.get_by_text('Trang chủ',exact=True).first.wait_for()
            assert await state(p)==saved
            assert len(posts)==1 and 'dj.invalid' not in offline_reads
            await expect(p.get_by_label('Nói với AI DJ',exact=True)).to_have_count(0)
            await upgraded.set_offline(False)
            await open_chat(p)
            await p.get_by_text(ANSWER,exact=True).wait_for()
            await expect(p.get_by_label('Tin nhắn cho DJ',exact=True)).to_have_value('')
            assert len(posts)==1
            await send(p,NEW)
            await p.get_by_text(NEW_ANSWER,exact=True).wait_for()
            await p.wait_for_function('([k,t])=>JSON.parse(localStorage.getItem(k)).some(s=>s.turns.some(m=>m.text===t))',arg=[KEY,NEW_ANSWER])
            now=await state(p);safe()
            assert len(posts)==2
            user=[m['content'] for m in posts[1]['messages'] if m['role']=='user']
            assert len(user)>=2 and user[-2:]==[OLD,NEW],user
            assert now[1:]==saved[1:] and len(now[0])==2
            await screenshot(p,'upgrade-return')
            assert not errors,errors
            print('PASS same-profile R65→R66 offline/reconnect: 2 chats + private note + playlist + provider unchanged. Reconnect never sends automatically; current thread continues, unsent RAM draft and private note off wire.')
        finally:await upgraded.close()


class profile:
    async def __aenter__(self):
        self.env=tempfile.TemporaryDirectory()
        return self.env.name

    async def __aexit__(self,*_):
        self.env.cleanup()


if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('app',type=Path)
    p.add_argument('--before',type=Path,required=True)
    p.add_argument('--chromium',required=True)
    p.add_argument('--out',type=Path)
    asyncio.run(check(p.parse_args()))
