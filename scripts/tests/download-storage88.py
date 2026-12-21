"""Restore the known-vs-unknown size breakdown, via the actual existing storage sheet.
Audio and cover are local synthetic fixture buffers. Codec labels stand in for stored
download receipts; this view is not codec detection and should not start media/network.
"""
import argparse,asyncio,re,mimetypes
from pathlib import Path
from playwright.async_api import async_playwright,expect
from urllib.parse import urlsplit,unquote
from queue_continuity45_smoke import audio
from library_download_continuity_smoke import HOST,SEED,SCALE

async def run(b,a,width):
    ctx=await b.new_context(viewport={'width':width,'height':568 if width==320 else 844},
      has_touch=True,locale='vi-VN',service_workers='block')
    await ctx.add_init_script("""window.starts=0;const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(){
        if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')){
          window.song=this;starts++;
        }
        return play.apply(this,arguments);
      };
      Object.defineProperty(navigator,'onLine',{get:()=>false});""")
    p=await ctx.new_page();p.set_default_timeout(12000)
    errors=[];p.on('pageerror',lambda event:errors.append(str(event)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            if u.path=='/seed':return await r.fulfill(body='<title>seed</title>',content_type='text/html')
            item=(a.web.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if item.is_relative_to(a.web.resolve()) and item.is_file():
                return await r.fulfill(path=item,content_type=mimetypes.guess_type(item)[0] or 'application/octet-stream')
        await r.abort()
    await ctx.route('**/*',route)
    try:
        await p.goto(HOST+'/seed')
        wav=audio();art=await p.evaluate(SEED,[4,wav])
        sizes=await p.evaluate("""async([wav,image])=>{
          const key='@holysic/downloads_v1',rows=Object.entries(JSON.parse(localStorage[key]));
          const raw=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
          const audio=raw(wav),labels=['FLAC · 16-bit / 44.1 kHz','Opus 160 kbps','M4A','AAC 320 kbps'];
          const cover=raw(image),pictures=await caches.open('holysic-offline-art-v1');
          await pictures.put('/__holysic_offline_art__/'+rows[0][0],new Response(cover,{headers:{'Content-Type':'image/png'}}));
          rows[0][1].artworkBytes=cover.byteLength;
          const music=await caches.open('holysic-offline-audio-v1');
          for(const [i,[id,m]] of rows.entries()){
            m.qualityLabel=labels[i];m.detailsPending=false;m.track.durationSec=37;m.sizeBytes=audio.byteLength;
            await music.put('/__holysic_offline__/'+id,new Response(audio,{headers:{'Content-Type':'audio/wav'}}));
          }
          const set=(k,v)=>localStorage['@holysic/'+k+'_v1']=JSON.stringify(v);
          set('downloads',Object.fromEntries(rows));
          set('playback_session',{queue:rows.map(([_,x])=>x.track),index:3,positionSec:0,shuffle:false,repeat:'OFF'});
          set('preferences',{onboarded:true,language:'vi',launchAnimation:'off',themeMode:innerWidth<350?'light':'dark',
            resumeQueue:true,autoPlaySimilar:false,playerStyle:'FLAGSHIP'});
          set('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
             firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
          return [audio.byteLength,audio.byteLength*2,audio.byteLength,cover.byteLength];
        }""",[wav,art[0]])
        await p.goto(HOST)
        t=p.get_by_test_id
        await t('mini-player-open').tap(timeout=25000)
        await p.get_by_label('Phát',exact=True).last.tap()
        await p.wait_for_function('song&&!song.paused&&song.currentTime>.1')
        await p.get_by_label('Thu nhỏ trình phát',exact=True).last.tap()
        await p.evaluate("""()=>{
           window.owner=song;window.playsBefore=starts;
           window.indexBefore=JSON.parse(localStorage['@holysic/downloads_v1']);
           window.queueBefore=JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(t=>t.id);
        }""")
        await p.get_by_role('tab',name='HolySic',exact=True).tap()
        field=p.get_by_placeholder('Tìm cài đặt')
        await field.fill('dung luong lossless')
        if a.before:
            await expect(t('setting-row-storage')).to_have_count(0)
            await field.fill('dung lượng')
            await t('setting-row-storage').tap()
            await p.get_by_role('button',name=re.compile(r'^Bài đã tải,')).tap()
            await p.get_by_role('link',name='Mở trong Thư viện',exact=True).wait_for()
            await expect(t('download-storage-mix')).to_have_count(0)
            await p.wait_for_timeout(500)
            await p.screenshot(path=a.out/f'{width}-storage.png',animations='disabled')
            b=await p.get_by_role('link',name='Mở trong Thư viện',exact=True).bounding_box()
            print('R88_DOWNLOAD_STORAGE_BEFORE_MISSING_FORMAT_BREAKDOWN',width,round(b['x']+b['width']),flush=True)
            return
        await t('setting-row-storage').press('Enter')
        mix=t('download-storage-mix')
        await expect(mix).to_be_visible()
        for (name,vi),value in zip([('lossless','Nhạc lossless'),('compressed','Nén có hao hụt'),('unlabelled','Chưa rõ định dạng'),('cover','Ảnh bìa')],sizes):
            row=t('download-storage-'+name)
            units=['B','KB','MB','GB','TB'];i=0;n=value
            while n>=1000 and i<4:n/=1000;i+=1
            if i==0:i=1;n=max(1,n/1000)
            precision=0 if n>=100 else 1 if n>=10 else 2
            label=(f'{n:.{precision}f}'.replace('.',',')+' '+units[i])
            await expect(row).to_have_text(re.compile(re.escape(vi)+r'\s*'+re.escape(label)))
        link=p.get_by_role('link',name='Mở trong Thư viện',exact=True)
        await expect(link).to_be_visible()
        dims=await link.evaluate("""e=>{const r=e.getBoundingClientRect();
          return [Math.round(r.width),Math.round(r.height),Math.round(innerWidth-r.right),e.scrollWidth===e.clientWidth];}""")
        assert dims[0]>=100 and dims[1]>=44 and dims[2]>=12 and dims[3],dims
        latest=p.get_by_role('radio',name='Mới nhất',exact=True)
        await latest.focus()
        await p.keyboard.press('Space')
        await expect(latest).to_have_attribute('aria-checked','true')
        print('R88_DOWNLOAD_STORAGE_CLEAR_LINK_AND_SORT',width,dims,flush=True)
        await p.screenshot(path=a.out/f'{width}-storage.png',animations='disabled')
        if width==320:
            await p.set_viewport_size({'width':568,'height':320})
            await mix.evaluate(SCALE)
            await t('download-storage-cover').scroll_into_view_if_needed()
            await expect(t('download-storage-cover')).to_be_in_viewport()
            await p.screenshot(path=a.out/'landscape-storage.png',animations='disabled')
        await p.get_by_role('button',name='Đóng',exact=True).last.press('Enter')
        await expect(mix).to_have_count(0)
        assert await p.evaluate("""()=>song===owner&&!song.paused&&starts===playsBefore&&
            JSON.stringify(JSON.parse(localStorage['@holysic/downloads_v1']))===JSON.stringify(indexBefore)&&
            JSON.stringify(JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(t=>t.id))===JSON.stringify(queueBefore)""")
        assert not errors,errors
        print('R88_DOWNLOAD_STORAGE_READ_ONLY_WAV_CONTINUES',width,sizes,flush=True)
    except BaseException:
        await p.screenshot(path=a.out/f'{width}-failed-storage.png')
        print((await p.locator('body').inner_text())[-2500:],flush=True)
        raise
    finally:await ctx.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as w:
        b=await w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in (390,320):await run(b,a,width)
        await b.close()
if __name__=='__main__':
    q=argparse.ArgumentParser()
    q.add_argument('web',type=Path);q.add_argument('out',type=Path);q.add_argument('--chromium',required=True)
    q.add_argument('--before',action='store_true')
    asyncio.run(main(q.parse_args()))
