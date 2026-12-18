"""R69 · additional black-box QA. Run from a patched app root:
python -B scripts/tests/mv_tail69_smoke.py WEB OUT --chromium BIN
Uses only generated recordings and local routes from the bundled tests."""
import argparse, asyncio, base64, hashlib, tempfile
from pathlib import Path
from mv_transfer69_smoke import Source, fixture, STUDIO, LIVE, AUDIO, OTHER, CHECK_BYTES, async_playwright, player, expect

def sha(data):return hashlib.sha256(data).hexdigest()
async def case(pw,args,folder,s,sibling):
    c,p=await s.launch(pw,args,folder)
    known=[360,OTHER,len(sibling),sha(sibling)]
    good=[480,AUDIO,len(s.small),sha(s.small)]
    async def assert_saved(record):
        old=await p.evaluate(CHECK_BYTES,LIVE)
        now=await p.evaluate(CHECK_BYTES,STUDIO)
        assert known==old,(known,old)
        assert now==record,now
        assert await p.evaluate("async()=>(await (await caches.open('holysic-mv-v1')).keys()).length")==(1 if not record else 2)
    async def shot(name):
        await p.screenshot(path=args.out/(name+'.png'),animations='disabled')
    try:
        await p.evaluate("""async ([encoded,id,owner])=>{
          const bytes=Uint8Array.from(atob(encoded),x=>x.charCodeAt(0));
          const key='/__holysic_mv__/mv-save-existing';
          await (await caches.open('holysic-mv-v1')).put(key,new Response(bytes,{headers:{'Content-Type':'video/mp4','Content-Length':String(bytes.length)}}));
          localStorage.setItem('@holysic/mv_saved_v1',JSON.stringify({[id]:{
            trackId:owner,videoId:id,file:key,artist:'Hà Đông',title:'Phố sau mưa (Live)',artworkUrl:'',
            label:'360p',height:360,savedAt:Date.now()-30000,bytes:bytes.length}}))
        }""",[base64.b64encode(sibling).decode(),LIVE,OTHER])
        await p.reload()
        await player(p,1080)
        await assert_saved(None)
        print('PASS preexisting Live 360p',known,flush=True)
        test=p.get_by_test_id
        await p.get_by_label('Hiện ảnh bìa',exact=True).last.hover()
        await p.mouse.down()
        try:await test('mv-options-panel').wait_for()
        finally:await p.mouse.up()
        await test('mv-save-button').tap()
        await asyncio.wait_for(s.half.wait(),15)
        await expect(test('mv-save-progress')).to_contain_text('50%')
        s.release.set()
        await asyncio.wait_for(s.done.wait(),15)
        await expect(test('mv-save-cancel')).to_be_hidden()
        await expect(test('mv-save-button')).to_be_visible()
        await expect(test('mv-save-button')).to_have_accessible_name('Thử lại')
        await expect(test('mv-options-panel')).to_contain_text('Chưa lưu được MV.')
        await assert_saved(None)
        assert len(s.requests)==1
        await shot('broken')
        print('PASS clipped 200 refused with other good MV unchanged, first URL',s.requests[0],flush=True)
        s.mode='cut' # stale prior URL will be denied; the next distinct URL returns a complete file
        await test('mv-save-button').tap()
        await p.wait_for_function("id=>index()[id]?.height===480",arg=STUDIO)
        await assert_saved(good)
        assert len(s.requests)==len(set(s.requests))==2,s.requests
        await shot('recovered')
        print('PASS explicit fresh 480p save',good,s.requests[1],flush=True)
        await c.close()
        s.remote.clear()
        c,p=await s.launch(pw,args,folder,offline=True)
        assert not await p.evaluate('navigator.onLine')
        await player(p,480)
        await assert_saved(good)
        assert await p.evaluate('tone()')==220
        box=await p.get_by_label('Tiến độ bài hát',exact=True).last.bounding_box()
        assert box and box['width']>150,box
        await p.touchscreen.tap(box['x']+box['width']*0.515,box['y']+box['height']/2)
        await p.wait_for_function("""()=>tunes[0].currentTime>60 &&
          [...document.querySelectorAll('video')].some(v=>v.videoHeight===480&&!v.paused&&v.currentSrc.startsWith('blob:')&&v.currentTime>60&&v.readyState>=2)""",timeout=6000)
        decoded=await p.evaluate("""async()=>{const v=[...document.querySelectorAll('video')].find(x=>x.videoHeight===480&&x.currentSrc.startsWith('blob:'));
          return new Promise((resolve,reject)=>{
           setTimeout(()=>reject(new Error('missing tail frame')),1600);
           v.requestVideoFrameCallback((_,m)=>resolve([m.mediaTime,v.duration,tunes[0].currentTime,m.presentedFrames,v.readyState,v.videoHeight]));
          });
        }""")
        await shot('seek')
        assert 60<decoded[0]<65 and 64.8<decoded[1]<65.2 and abs(decoded[2]-decoded[0])<.9 and decoded[3]>1 and decoded[4]>=2 and decoded[5]==480,decoded
        assert not s.errors and not s.remote,(s.errors,s.remote)
        print('PASS cold tail [mediaTime,duration,audioTime,presentedFrames,readyState,height]',decoded,'external media requests',len(s.remote),flush=True)
        await assert_saved(good)
        print('PASS unrelated 360p MV hash, index and file count unchanged after retry and offline seek',flush=True)
    except Exception:
        if not p.is_closed():
            print('TRACE',s.requests,s.remote,s.errors,await p.evaluate('[mediaStatus(),videos(),track(),Object.keys(index())]'),flush=True)
            print((await p.locator('body').inner_text())[-710:],flush=True)
            await shot('failed')
        raise
    finally:
        s.release.set()
        await c.close()
async def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('root',type=Path);parser.add_argument('out',type=Path);parser.add_argument('--chromium',type=Path)
    args=parser.parse_args();args.root=args.root.resolve();args.out.mkdir(parents=True)
    args.width=390
    s=Source(fixture('854x480'),fixture('1920x1080'),'clipped')
    sibling=fixture('640x360')
    async with async_playwright() as pw:
        server=await asyncio.start_server(s.respond,'127.0.0.1',0)
        s.host='http://127.0.0.1:'+str(server.sockets[0].getsockname()[1])
        with tempfile.TemporaryDirectory() as folder:
            async with server:
                await case(pw,args,folder,s,sibling)
                assert not s.errors
if __name__=='__main__':asyncio.run(main())
