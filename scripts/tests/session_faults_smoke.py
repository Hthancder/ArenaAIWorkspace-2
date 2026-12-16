"""HolySic F: synthetic local WAV and real web UI. No remote services or real files.

Usage: python scripts/tests/session_faults_smoke.py <export> --chromium <executable>
The optional CDP Page.crash cases destroy only the synthetic tab's renderer.
No player state is written by the test between the crash and the next launch.
"""
import argparse, asyncio, base64, io, json, mimetypes, wave
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('export', type=Path)
parser.add_argument('--chromium', default='/tmp/chromium')
parser.add_argument('--only', nargs='+', help='Run only named scenarios')
args = parser.parse_args()
ROOT = args.export.resolve()
CHROMIUM = args.chromium
BASE = 'https://auditsynthetic.test'
DATA=io.BytesIO()
with wave.open(DATA,'wb') as w:
    w.setnchannels(1);w.setsampwidth(1);w.setframerate(8000);w.writeframes(bytes([128])*8000*240)
RAW=base64.b64encode(DATA.getvalue()).decode()
async def route(r):
    u=urlsplit(r.request.url)
    if u.hostname=='auditsynthetic.test':
        if u.path=='/seed':return await r.fulfill(body='fixture',content_type='text/html')
        f=(ROOT/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if f.is_relative_to(ROOT) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
    return await r.abort()
INIT="""(()=>{
const d=window, raw=Storage.prototype.setItem, play=HTMLMediaElement.prototype.play, pause=HTMLMediaElement.prototype.pause;
d.APP='@holysic/playback_session_v1';d.BOOK='@holysic/manual_sessions_v1';d.PREF='@holysic/preferences_v1';d.remote={};d.played=[];d.ev=[];
d.now=()=>JSON.parse(localStorage.getItem(APP)||'null');d.shelf=()=>JSON.parse(localStorage.getItem(BOOK)||'null');
d.snap=()=>({shelf:shelf()?.items?.map(x=>[x.id,x.name,x.cursor,x.queue.length]),owner:[now()?.phase,now()?.savedSessionId,now()?.cursor,now()?.positionSec],events:ev,players:played.map(x=>[x.paused,x.muted,x.currentTime])});
if(navigator.mediaSession){const original=navigator.mediaSession.setActionHandler;navigator.mediaSession.setActionHandler=function(k,fn){remote[k]=fn;return original.call(this,k,fn)}}
HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:')){played.push(this);ev.push(['play',this.muted,this.currentTime]);}return play.apply(this,arguments)};
HTMLMediaElement.prototype.pause=function(){if(this.src.startsWith('blob:'))ev.push(['pause',this.muted,this.currentTime]);return pause.apply(this,arguments)};
Storage.prototype.setItem=function(k,v){
 const tracked=k===APP||k===BOOK;
 const value=tracked?JSON.parse(v):{}, phase=k===BOOK?'shelf':(value?.phase||k);
 if(tracked){const item=[phase,value?.cursor||value?.items?.map(x=>x.cursor)];if(d.failPhase===phase){item.push('FAIL');ev.push(item);throw new DOMException('test storage full','QuotaExceededError')}ev.push(item)}
 const r=raw.call(this,k,v);
 if(d.stopPhase===phase){d.stopPhase=undefined;ev.push(['STOP',!!remote.stop]);remote.stop?.({action:'stop'});}
 if(d.killPhase===phase){d.killPhase=undefined;console.log('CUT_HERE_'+phase);const until=performance.now()+10000;while(performance.now()<until){}}
 return r;
};
})()"""
SEED="""async ({raw,n=4,i=2})=>{
 const bytes=Uint8Array.from(atob(raw),x=>x.charCodeAt(0)),cache=await caches.open('holysic-offline-audio-v1'),downloads={};
 const mk=(id,key,pl)=>({id:'itunes-audit-'+id,source:'itunes',title:'Nhạc '+id,artist:'Minh',artworkUrl:'',durationSec:240,_playerRow:{key,playlist:pl}});
 const a=n===4?[mk('A','x1','P'),mk('Y','y1','P'),mk('A','x2','Q'),mk('Z','z1','P')]:Array.from({length:n},(_,k)=>mk(k===0||k===i?'A':'Y','k'+k,k===i?'Q':'P'));
 const slot=(name,num)=>({id:'audit-'+name.toLowerCase(),name,updated:1700000000000+num,pinned:false,automatic:true,shuffle:false,repeat:'OFF',paused:true,stopAfterQueue:false,queue:[mk(name,'k'+name,'R')],index:0,cursor:'k'+name,positionSec:15+num});
 const book={version:1,revision:1,hidden:false,autoKeep:true,items:[slot('D',3),slot('C',2),slot('B',1)]};
 for(const t of [...a,...book.items.map(x=>x.queue[0])]){if(downloads[t.id])continue; downloads[t.id]={track:t,localUri:'blob:previous',sizeBytes:bytes.length,downloadedAt:Date.now()}; await cache.put('/__holysic_offline__/'+t.id,new Response(bytes,{headers:{'Content-Type':'audio/wav'}}))}
 localStorage.setItem('@holysic/downloads_v1',JSON.stringify(downloads));localStorage.setItem(BOOK,JSON.stringify(book));localStorage.setItem(APP,JSON.stringify({queue:a,index:i,positionSec:157,shuffle:true,repeat:'ONE',cursor:a[i]._playerRow.key}));
}"""
async def context(b,width=390,seed=True,n=4,i=2):
    c=await b.new_context(viewport={'width':width,'height':844 if width>320 else 568},service_workers='block',timezone_id='Asia/Ho_Chi_Minh')
    await c.add_init_script(INIT)
    await c.route('**/*',route)
    p=await c.new_page()
    p.set_default_timeout(12500)
    p.on('pageerror',lambda e:errors.append(str(e)))
    if seed:
        await p.goto(BASE+'/seed')
        await p.evaluate(SEED,{'raw':RAW,'n':n,'i':i})
    await p.goto(BASE)
    await p.get_by_text('Bỏ qua',exact=True).click()
    await p.get_by_test_id('mini-player').get_by_text('Nhạc A',exact=True).wait_for()
    return c,p
async def sw(p,mode):
    tid=p.get_by_test_id
    mini=tid('mini-player')
    if 'stop' in mode or 'live' in mode:
        await mini.get_by_label('Phát',exact=True).click()
        await p.wait_for_function('played.length && !played[0].paused && played[0].currentTime > 156')
    await tid('home-saved-audit-b').click()
    await tid('session-open').wait_for()
    who,_,when=mode.partition('-')
    if who in ('fail','stop','kill'):
        await p.evaluate('([k,v])=>{window[k+"Phase"]=v}',[who,when])
    if who=='kill':
        signal=asyncio.Event()
        p.on('console',lambda msg: signal.set() if msg.text.startswith('CUT_HERE_') else None)
        cdp=await p.context.new_cdp_session(p)
        clicked=asyncio.create_task(tid('session-play').click())
        await asyncio.wait_for(signal.wait(),12)
        crashed=asyncio.Event()
        p.on('crash',lambda _: crashed.set())
        crashreq=asyncio.create_task(cdp.send('Page.crash'))
        await asyncio.wait_for(crashed.wait(),7)
        nxt=await p.context.new_page()
        nxt.set_default_timeout(12500)
        await nxt.goto(BASE)
        await nxt.get_by_test_id('mini-player').wait_for()
        await nxt.wait_for_timeout(400)
        result=await nxt.evaluate('snap()');result['mini']=await nxt.get_by_test_id('mini-player').inner_text()
        await p.close()
        await asyncio.gather(clicked,crashreq,return_exceptions=True)
        return result
    await tid('session-play').click()
    await p.wait_for_function("""mode=>{
   const shot=snap();
   if(mode==='ok')return shot.owner[2]==='kB'&&shot.shelf.some(s=>s[2]==='x2');
   if(mode.startsWith('stop-'))return shot.events.some(e=>e[0]==='STOP')&&shot.players.every(e=>e[0])&&!shelf().pendingRotation;
   return shot.events.some(e=>e[2]==='FAIL')&&!shelf().pendingRotation&&shot.players.every(e=>e[0]);
  }""",arg=mode)
    await p.wait_for_timeout(400)
    result=await p.evaluate('snap()');result['mini']=await mini.inner_text()
    return result

async def latest(page, mode):
    # Hold the actual paused decoder, not the app's transfer or storage code.
    tid = page.get_by_test_id
    await tid('home-saved-audit-b').click()
    await tid('session-open').wait_for()
    await page.evaluate("""()=>{
      const Audio0 = window.Audio;
      window.Audio = function(...args) {
        window.Audio=Audio0;
        const el = new Audio0(...args);
        el.addEventListener('canplay',e=>{
          e.stopImmediatePropagation();
          window.releaseDecoder = ()=>el.oncanplay?.(e);
        },true);
        return el;
      }
    }""")
    await tid('session-open').click()
    await page.wait_for_function('!!window.releaseDecoder')
    await tid('session-choose-next').click()
    if mode=='switch-check':
        await tid('session-next-audit-c').click()
        await page.evaluate('releaseDecoder()')
        expected='C'
    else:
        # Click using the real rendered control during B's synchronous
        # durable commit. C is evicted by A's save, D stays eligible.
        next_id='audit-c' if mode=='switch-evicted' else 'audit-d'
        await tid('session-next-'+next_id).wait_for()
        await page.evaluate("""id=>{
          const write=Storage.prototype.setItem;
          Storage.prototype.setItem=function(k,v){
            const result=write.apply(this,arguments);
            if(k===APP && JSON.parse(v).phase==='committed'){
              Storage.prototype.setItem=write;
              document.querySelector('[data-testid="session-next-'+id+'"]').click();
              window.queued=true;
            }
            return result;
          };
          releaseDecoder();
        }""",next_id)
        await page.wait_for_function('window.queued')
        expected='B' if mode=='switch-evicted' else 'D'
    await page.wait_for_function("name=>now()?.cursor==='k'+name && !shelf()?.pendingRotation", arg=expected)
    await page.wait_for_timeout(350)
    result=await page.evaluate('snap()')
    commits=[event[1] for event in result['events'] if event[0]=='committed']
    assert commits==({'switch-check':['kC'],'switch-commit':['kB','kD'],'switch-evicted':['kB']}[mode]), result
    assert result['owner'][2]=='k'+expected and not result['players'], result
    assert 'Nhạc '+expected in await tid('mini-player').inner_text(), result
    assert not errors, errors

errors = []
modes = ['ok', 'fail-prepared', 'fail-shelf', 'fail-committed', 'stop-shelf', 'stop-committed',
         'kill-prepared', 'kill-shelf', 'kill-committed','switch-check','switch-commit','switch-evicted']

def verify(mode, result):
    expect_b = mode in ('ok', 'kill-committed')
    cursor = 'kB' if expect_b else 'x2'
    expected_shelf = ['x2','kD','kB'] if expect_b else ['kD','kC','kB']
    assert [item[2] for item in result['shelf']] == expected_shelf, result
    assert result['owner'][1] == ('audit-b' if expect_b else None), result
    assert result['owner'][2] == cursor, result
    assert abs(result['owner'][3] - (16 if expect_b else 157)) < 3, result
    assert ('Nhạc B' if expect_b else 'Nhạc A') in result['mini'], result
    if mode.startswith('kill-'):
        assert not result['players'], result
    if mode.startswith('fail-'):
        assert any(e[0] == mode[5:] and e[-1] == 'FAIL' for e in result['events']), result
    if mode.startswith('stop-'):
        assert ['STOP', True] in result['events'], result
    if mode == 'ok':
        assert any(not paused and not muted for paused, muted, _ in result['players']), result
    else:
        assert all(paused for paused, _, _ in result['players']), result
    assert not errors, errors

async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=CHROMIUM,
            args=['--autoplay-policy=no-user-gesture-required', '--disable-dev-shm-usage'])
        try:
            for mode in args.only or modes:
                assert mode in modes, mode
                ctx, page = await context(browser)
                try:
                    if mode.startswith('switch-'):
                        await latest(page,mode)
                    else:
                        result = await sw(page, mode)
                        verify(mode, result)
                    print('PASS', mode, flush=True)
                finally:
                    await ctx.close()
        finally:
            await browser.close()

if __name__ == '__main__':
    asyncio.run(main())
