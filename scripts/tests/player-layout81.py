"""Player controls + cover palette on actual offline audio and Queue edge autoscroll."""
import argparse, asyncio, os, sys
from pathlib import Path
from playwright.async_api import async_playwright, expect
from player_fixture61 import player
import player_fixture61 as f

async def tap(node):await node.wait_for(state='visible');await node.tap()
async def run(browser,a,mode):
    f.SEED=BASE.replace("  put('preferences',prefs);","""
      const chosen=queue[3];
      if(modeTag==='layout'){
        prefs.pureBlack=true;
        prefs.playerBackground='COVER_GRADIENT';
        prefs.playerLyricsShortcut=false;
        prefs.playerSeekSpectrum='bars';
        chosen.artworkUrl=covers[2];
      }
      put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
        firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
      put('preferences',prefs);
    """.replace('modeTag',repr(mode)))
    before=f.TITLES
    if mode=='queue':f.TITLES=before+['Bản thu số '+str(i) for i in range(len(before),63)]
    class Wrapped:
        async def new_context(self,**options):
            c=await browser.new_context(**options)
            await c.add_init_script('''(() => {
                window.r81Media={};
                const m=navigator.mediaSession, orig=m?.setActionHandler;
                if(orig)m.setActionHandler=function(key,cb){window.r81Media[key]=cb;return orig.call(this,key,cb)}
            })()''')
            return c
    c,p,errors=await player(Wrapped(),a.web,390,online=False,timeout=18000)
    t=p.get_by_test_id
    try:
        await p.evaluate('window.currentBefore=song')
        if mode=='layout':
            b=t('player-backdrop')
            if a.before:
                await p.wait_for_timeout(240)
                await expect(t('hs-personal-deck-lyrics')).to_be_visible()
                await p.screenshot(path=a.out/'player-before.png',animations='disabled')
                return
            await expect(b).to_be_visible()
            colors=await b.evaluate('el=>getComputedStyle(el).backgroundImage')
            assert 'linear-gradient' in colors and 'rgb(5, 5, 8)' not in colors,colors
            print('OFFLINE_ALBUM_TINT_DESPITE_APP_PURE_BLACK',colors,flush=True)
            assert await t('hs-personal-deck-lyrics').count()==0
            await expect(t('seek-spectrum')).to_be_visible()
            await p.screenshot(path=a.out/'player-custom.png',animations='disabled')
            position=t('player-backdrop').get_by_role('slider').first
            await expect(position).to_be_visible()
            await position.focus();await p.keyboard.press('ArrowRight')
            await p.wait_for_function('song===currentBefore&&song.currentTime>9')
            await tap(p.get_by_role('button',name='Tuỳ chọn bài hát',exact=True).last)
            await tap(p.get_by_role('button',name='Lời nhạc',exact=True).last)
            await expect(p.get_by_text('Cơn gió qua thềm',exact=True).first).to_be_visible()
            print('HIDDEN_PLAYER_LYRICS_IN_OPTIONS_AND_KEYBOARD_SEEK_CONTINUE',flush=True)
            await p.emulate_media(reduced_motion='reduce')
            await expect(t('seek-spectrum')).to_have_count(0)
            await p.emulate_media(reduced_motion='no-preference')
            await tap(p.get_by_role('button',name='Thu nhỏ trình phát',exact=True).last)
            await tap(p.get_by_role('tab',name='HolySic',exact=True))
            await tap(t('setting-row-player'))
            settings=t('settings-player-rail')
            await expect(settings).to_be_visible()
            await p.screenshot(path=a.out/'player-settings.png',animations='disabled')
            await tap(settings.get_by_text('Dịu',exact=True))
            await tap(settings.get_by_text('Chỉ biểu tượng',exact=True))
            await tap(settings.get_by_role('switch',name='Hiện Lời nhạc trên thanh Player',exact=True))
            await p.wait_for_function('''()=>{
                const p=JSON.parse(localStorage.getItem('@holysic/preferences_v1'));
                return p.playerSeekSpectrum==='soft'&&p.playerToolbar==='icons'&&p.playerLyricsShortcut;
            }''')
            await tap(t('mini-player-open'))
            await expect(t('hs-personal-deck-lyrics')).to_be_visible()
            assert await p.evaluate('song===currentBefore&&!song.paused')
            print('ACTUAL_PLAYER_SETTINGS_WRITE_AND_REOPEN',flush=True)
        else:
            await tap(p.get_by_role('button',name='Hàng chờ',exact=True).last)
            list_=t('queue-tracks')
            await expect(list_).to_be_visible()
            x=await t('queue-grip-4').bounding_box(); bounds=await list_.bounding_box()
            assert x and bounds,(x,bounds)
            pointer=(x['x']+x['width']/2,x['y']+x['height']/2)
            end=round(bounds['y']+bounds['height']-15)
            # Genuine touch events to the grip, not JS that scrolls/reorders the list.
            session=await c.new_cdp_session(p)
            async def touch(tag,y=None):
                await session.send('Input.dispatchTouchEvent',{'type':tag,
                  'touchPoints':[] if y is None else [{'x':pointer[0],'y':y,'id':1}]})
            off=lambda: list_.evaluate('el=>el.scrollTop')
            initial=await off()
            await touch('touchStart',pointer[1])
            for dy in [12,23,37,56,82,115]:
                await touch('touchMove',min(end,pointer[1]+dy))
            await touch('touchMove',end)
            await p.wait_for_timeout(1250)
            low=await off()
            assert low>initial+160,(initial,low,bounds)
            top=round(bounds['y']+16)
            await touch('touchMove',top);await p.wait_for_timeout(530)
            high=await off()
            assert low-high>55,(low,high)
            await touch('touchEnd')
            await expect(t('queue-row-undo')).to_be_visible()
            await p.wait_for_function("""()=>{
              const rows=JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue;
              return rows.findIndex(q=>q.id==='itunes-nav61-4')!==4;
            }""")
            order=await p.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(q=>q.id)""")
            assert order.count('itunes-nav61-4')==1 and await p.evaluate('song===currentBefore&&!song.paused')
            print('TOUCH_SCROLL_TWO_EDGES_EXACT_EDITION',initial,low,high,order.index('itunes-nav61-4'),flush=True)
            await p.screenshot(path=a.out/'queue-reordered.png',animations='disabled')
            await tap(t('queue-row-undo'))
            await p.wait_for_function("""()=>JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue[4].id==='itunes-nav61-4'""")
            print('UNDO_RESTORES_EXACT_QUEUE_NO_AUDIO_SWAP',flush=True)
            # Use the real OS media callback while a second exact drag owns the finger.
            g=t('queue-grip-4');await g.scroll_into_view_if_needed()
            x=await g.bounding_box();bounds=await list_.bounding_box()
            pointer=(x['x']+x['width']/2,x['y']+x['height']/2)
            await touch('touchStart',pointer[1]);await touch('touchMove',pointer[1]-18)
            await touch('touchMove',bounds['y']+13);await p.wait_for_timeout(250)
            await p.evaluate("r81Media.nexttrack({action:'nexttrack'})")
            await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).index===4")
            await touch('touchEnd')
            await p.wait_for_timeout(450)
            rows=await p.evaluate("JSON.parse(localStorage.getItem('@holysic/playback_session_v1')).queue.map(q=>q.id)")
            assert rows==['itunes-nav61-'+str(i) for i in range(63)]
            print('HARDWARE_NEXT_RETIRES_THE_HELD_DRAG',flush=True)
        assert not errors,errors
    except Exception:
        print('DIAGNOSTICS',mode,(await p.locator('body').inner_text())[-1700:],errors,flush=True)
        await p.screenshot(path=a.out/(mode+'-error.png'),animations='disabled')
        raise
    finally:
        f.TITLES=before
        await c.close()

BASE=f.SEED
async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as api:
        b=await api.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for mode in a.modes.split(','):await run(b,a,mode)
        await b.close()

p=argparse.ArgumentParser()
p.add_argument('web',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
p.add_argument('--modes',default='layout,queue');p.add_argument('--before',action='store_true')
asyncio.run(main(p.parse_args()))
