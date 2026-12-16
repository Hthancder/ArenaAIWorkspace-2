"""Open a local recall from Home chat. Verify evidence and cross-tab erasure."""
import argparse, asyncio, io, json, mimetypes, wave
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright
from ai_dj_cross_tab_smoke import seed, SETTINGS

async def run(root, chromium):
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=chromium, args=['--no-sandbox'])
        ctx = await browser.new_context(viewport={'width':320,'height':740},service_workers='block')
        requests, samples = [], []
        audio=io.BytesIO()
        with wave.open(audio,'wb') as wav:
            wav.setparams((1,2,8000,0,'NONE',''));wav.writeframes(bytes(96000))
        await ctx.add_init_script('''const orig=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.src.endsWith('/finder.m4a'))this.addEventListener('playing',()=>window.heard=this,{once:true});return orig.apply(this,arguments)};''')
        async def serve(route):
            u = urlsplit(route.request.url)
            if u.hostname == 'holysic.test':
                if u.path == '/seed':
                    return await route.fulfill(body='seed',content_type='text/html')
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            if u.hostname == 'audio.itunes.apple.com' and u.path=='/finder.m4a':
                samples.append(u.path)
                return await route.fulfill(content_type='audio/wav',body=audio.getvalue(),headers={'Access-Control-Allow-Origin':'*'})
            if u.hostname == 'dj.invalid': requests.append(u.path)
            await route.abort()
        await ctx.route('**/*',serve)
        other=await ctx.new_page();await other.goto('https://holysic.test/seed')
        await other.evaluate("""data=>{
          for(const [k,v] of Object.entries(data))localStorage.setItem(k,JSON.stringify(v));
          const t=new Date();t.setDate(t.getDate()-2);t.setHours(20,0,0,0);
          const rows=['Anchor One','Silver Sky','Anchor Two','Skipped','Wrong Match'].map((title,i)=>({
           id:'event'+i,playedAt:+t+i*180000,listenedSec:i===3?1:90,
           track:{id:'song'+i,title,artist:i===0||i===2?'Ngọt':'Artist',source:'itunes',durationSec:180,artworkUrl:''}}));
          rows[1].track.streamUrl='https://audio.itunes.apple.com/finder.m4a';
          localStorage.setItem('@holysic/history_v1',JSON.stringify(rows.reverse()));
        }""",seed())
        p=await ctx.new_page();await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click()
        await p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Hôm nọ mình nghe bài gì sau bài của Ngọt, hình như có giọng nữ?')
        await p.get_by_label('Tìm trên máy',exact=True).click()
        panel=p.get_by_test_id('listening-finder')
        await panel.get_by_label('Phát lại Silver Sky').wait_for()
        assert await panel.get_by_label('Bài hoặc nghệ sĩ làm mốc').input_value()=='Ngọt'
        assert not await panel.get_by_label('Phát lại Wrong Match').count()
        assert not await panel.get_by_label('Phát lại Skipped').count()
        assert not samples
        await panel.get_by_role('button',name='Nghe mẫu · Silver Sky').click()
        await p.wait_for_function('window.heard && !window.heard.paused')
        await panel.get_by_role('button',name='Sau bài mốc').click()
        await p.wait_for_function('window.heard.paused')
        assert samples
        await panel.get_by_text('trước Anchor Two',exact=False).wait_for()
        await other.evaluate("localStorage.removeItem('@holysic/history_v1')")
        await panel.get_by_text('Không thấy lượt nghe khớp trong lịch sử còn lưu.').wait_for()
        assert not await panel.get_by_label('Phát lại Silver Sky').count()
        assert not requests,requests
        await browser.close()
        print('PASS Home → Chat: qualified neighbours, editable direction, no invented vocal match, erased results withdrawn, zero provider calls.')
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium',default='/tmp/chromium')
    args=a.parse_args();asyncio.run(run(args.export.resolve(),args.chromium))
