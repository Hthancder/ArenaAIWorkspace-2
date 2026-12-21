"""Run: SHOT_DIR=out python scripts/tests/session_switch58_smoke.py WEB --chromium PATH [--only before direct manual].
Real player, generated fixtures in ephemeral local storage only. No third-party traffic.
"""
import asyncio, os
from pathlib import Path
from playwright.async_api import expect
from session_faults_smoke import async_playwright, route, args, INIT, BASE, RAW, SEED
from library_download_continuity_smoke import SEED as COVERS, SCALE

PLAYLIST = """async ([covers, auto])=>{
  const a=now();
  for(const [i,t] of a.queue.entries()) {
    t.title=['Nắng cuối ngày','Dọc bờ sông','Nắng cuối ngày','Gió mỏng'][i];
    t.artist='Ngân Hà';t.album='Chiều bên hồ';
  }
  const names=['Một thoáng','Cỏ non','Hạ sang','Chuyến tàu','Tán cây xưa','Vòm xanh','Ngõ nhỏ',
    'Ngày chưa xa','Gió trên đồi','Mưa qua phố','Mưa qua phố','Bên kia cầu','Đường về nhà',
    'Mùa xanh','Mây sớm','Gió lặng','Bài ca tháng Tư','Ngoài hiên'];
  const book=shelf(),b=book.items[2],model=b.queue[0];
  b.queue=names.map((title,i)=>({...model,id:'itunes-audit-S'+i,title,artist:i===9||i===10?'An Hạ':'Thảo',
      album:i===9?'Studio':i===10?'Mộc':'Qua mùa yên',_playerRow:{key:'s'+i,playlist:'R'}}));
  b.name='Nghỉ giữa giờ';b.index=1;b.cursor='s1';b.positionSec=66;delete b.automatic;
  book.items=[b];book.autoKeep=auto;
  const audio=await caches.open('holysic-offline-audio-v1');
  const art=await caches.open('holysic-offline-art-v1');
  const source=await audio.match('/__holysic_offline__/itunes-audit-B');
  const tracks={};
  for(const [i,t] of [...a.queue,...b.queue].entries()) {
    if(tracks[t.id])continue;
    const bytes=Uint8Array.from(atob(covers[i%5]),x=>x.charCodeAt(0));
    await audio.put('/__holysic_offline__/'+t.id,source.clone());
    await art.put('/__holysic_offline_art__/'+t.id,new Response(bytes,{headers:{'Content-Type':'image/png'}}));
    tracks[t.id]={track:t,localUri:'blob:previous',sizeBytes:1920044,downloadedAt:Date.now()};
  }
  localStorage.setItem('@holysic/downloads_v1',JSON.stringify(tracks));
  localStorage.setItem(BOOK,JSON.stringify(book));localStorage.setItem(APP,JSON.stringify(a));
  localStorage.setItem(PREF,JSON.stringify({language:'vi',onboarded:true,launchAnimation:'off',themeMode:'dark',
    resumeQueue:true,minimalHintSeen:true,playerStyle:'FLAGSHIP',aiDjEnabled:false,crossfadeSec:0,jukeboxMode:'off'}));
}"""

async def test(b, mode):
    before=mode=='before'
    auto=mode!='manual'
    width=320 if mode=='manual' else 390
    ctx=await b.new_context(viewport={'width':width,'height':568 if width==320 else 844},
        has_touch=True,service_workers='block',locale='vi-VN')
    await ctx.add_init_script(INIT)
    await ctx.route('**/*', route)
    p=await ctx.new_page()
    p.set_default_timeout(28000)
    p.set_default_navigation_timeout(60000)
    errors=[]
    p.on('pageerror',lambda err:errors.append(str(err)))
    tag=p.get_by_test_id
    label=lambda name:p.get_by_label(name,exact=True).last
    async def shot(name):
        path=os.getenv('SHOT_DIR')
        if not path:return
        dest=Path(path);dest.mkdir(exist_ok=True,parents=True)
        await p.wait_for_timeout(230)
        await p.screenshot(path=dest/f'{mode}-{name}.png')
    async def original():
        assert await p.evaluate('played.length===1 && !played[0].paused && played[0].currentTime>156')
    try:
        await p.goto(BASE+'/seed')
        covers=await p.evaluate(COVERS,[0,RAW])
        await p.evaluate(SEED,{'raw':RAW})
        await p.evaluate(PLAYLIST,[covers,auto])
        await p.goto(BASE)
        mini=tag('mini-player')
        await mini.get_by_text('Nắng cuối ngày',exact=True).wait_for(timeout=60000)
        await p.evaluate("""()=>{
          window.started=[];
          const play=HTMLMediaElement.prototype.play;
          HTMLMediaElement.prototype.play=function(){
            if(this.src.startsWith('blob:'))this.addEventListener('playing',()=>started.push(this.currentTime),{once:true});
            return play.apply(this,arguments);
          };
        }""")
        await mini.get_by_label('Phát',exact=True).tap()
        await p.wait_for_function('played.length && !played[0].paused && played[0].currentTime>156')
        await p.evaluate('played[0].playbackRate=.3')
        await tag('mini-player-open').tap()
        await label('Hàng chờ').tap()
        await tag('queue-options').tap()
        await tag('queue-extra-actions').wait_for()
        await shot('options')
        if before:
            await expect(tag('queue-switch-session')).to_have_count(0)
            await tag('queue-options').tap()
            await tag('sessions-queue').tap()
            await tag('session-save').wait_for()
            await label('Phiên đã cất').tap()
        else:
            await expect(tag('queue-switch-session')).to_be_in_viewport(ratio=.95)
            assert await tag('queue-switch-session').evaluate('''el=>{
                const r=el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
            }''')
            await tag('queue-switch-session').tap()
        await tag('saved-audit-b').wait_for()
        await shot('list')
        await tag('saved-audit-b').tap()
        await tag('session-choose').wait_for()
        await shot('detail')
        await tag('session-choose').tap()
        await tag('session-row-0').wait_for()
        await original()
        if before:
            await expect(tag('session-find')).to_have_count(0)
            await tag('session-row-10').evaluate("el=>el.scrollIntoView({block:'center'})")
            await expect(tag('session-row-10')).not_to_contain_text('Mộc')
            await shot('picker')
            await tag('session-row-10').tap()
            await tag('session-back').wait_for(state='detached')
            assert await p.evaluate("now().cursor==='s10' && played[0].paused && played.length===1")
            print('REPRO saved switch needs save form; no edition or search; picking #11 opens paused only.',flush=True)
            return
        find=tag('session-find')
        await find.fill('khong thay')
        await expect(p.get_by_text('Không có bài phù hợp trong phiên này.')).to_be_visible()
        await tag('session-find-clear').tap()
        await expect(find).to_be_focused()
        await find.fill('ten sai')
        await find.press('Escape')
        await expect(find).to_have_value('')
        await expect(find).to_be_focused()
        await find.fill('mua pho')
        await expect(tag('session-row-9')).to_contain_text('Studio')
        await expect(tag('session-row-10')).to_contain_text('Mộc')
        await expect(tag('session-row-8')).to_have_count(0)
        await expect(tag('session-listen-10')).to_have_accessible_name('Phát · Mưa qua phố · An Hạ · Mộc · #11')
        await p.wait_for_function("""()=>['9','10'].every(id=>{
          const el=document.querySelector('[data-testid="session-row-'+id+'"] img');
          return el?.src.startsWith('blob:') && el.naturalWidth===128;
        })""")
        await shot('picker')
        await find.fill('moc pho')
        await expect(tag('session-row-9')).to_have_count(0)
        await original()
        if not auto:
            await tag('session-tracks').evaluate(SCALE)
            await shot('large')
            await tag('session-row-10').tap()
            await tag('session-discard').wait_for()
            await shot('review')
            await original()
            await label('Hủy').tap()
            await original()
            await tag('session-open').tap()
            await tag('session-discard').tap()
            await tag('session-back').wait_for(state='detached')
            assert await p.evaluate("""now().cursor==='s10' && now().positionSec===0 && played[0].paused &&
                played.length===1 && shelf().items.length===1 && shelf().items[0].cursor==='s1'""")
            assert not errors,errors
            print('PASS 320 2× text, cancel keeps A, explicit paused #11 only and original checkpoint.',flush=True)
            return
        await tag('session-listen-10').tap()
        await tag('session-back').wait_for(state='detached')
        await p.wait_for_function("""()=>now().cursor==='s10' && now().index===10 && played[0].paused &&
          played.length===2 && !played[1].muted && !played[1].paused && played[1].currentTime>.2""")
        await shot('playing-b')
        item=await p.evaluate("shelf().items.find(s=>s.automatic)")
        assert item['cursor']=='x2' and item['index']==2 and item['shuffle'] and item['repeat']=='ONE',item
        assert item['queue'][2]['_playerRow']['playlist']=='Q'
        assert 156<item['positionSec']<238
        await tag('queue-options').tap()
        await tag('queue-switch-session').tap()
        await tag('saved-play-'+item['id']).wait_for()
        await expect(tag('saved-'+item['id'])).to_contain_text('Ngân Hà · Chiều bên hồ')
        await shot('return')
        await tag('saved-play-'+item['id']).tap()
        await tag('session-back').wait_for(state='detached')
        await p.wait_for_function("""()=>now().cursor==='x2' && played.length===3 && played[1].paused &&
          !played[2].muted && !played[2].paused && played[2].currentTime>156""")
        now=await p.evaluate('now()')
        assert now['index']==2 and now['shuffle'] and now['repeat']=='ONE',now
        assert [r['_playerRow']['key'] for r in now['queue']]==['x1','y1','x2','z1']
        assert now['queue'][2]['_playerRow']['playlist']=='Q'
        assert abs(now['positionSec']-item['positionSec'])<2,(now['positionSec'],item['positionSec'])
        await p.wait_for_function('started.length===3')
        starts=await p.evaluate('started')
        assert starts[1]<1.2 and abs(starts[2]-item['positionSec'])<1.2,starts
        await shot('playing-a')
        assert not errors,errors
        print('PASS 390 A x2→B Mộc #11→A x2, Q/order/repeat/shuffle; saved and resumed',item['positionSec'],now['positionSec'],'actual starts',starts,flush=True)
    except Exception:
        await shot('failure')
        print('FAIL',mode,errors,(await p.locator('body').inner_text())[-520:],await p.evaluate('snap()'),flush=True)
        raise
    finally:
        await ctx.close()

async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,
            args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for mode in args.only or ['direct','manual']:
            await test(b,mode)
        await b.close()

if __name__=='__main__':asyncio.run(main())
