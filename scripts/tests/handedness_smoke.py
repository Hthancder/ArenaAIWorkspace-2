"""Offline entry-point checks for HolySic controls. Chromium is not a VoiceOver/iPhone run."""
import argparse
import asyncio
import mimetypes
from pathlib import Path
from urllib.parse import unquote, urlsplit
from playwright.async_api import async_playwright, expect

PREFS = '@holysic/preferences_v1'
BOOK = '@holysic/handedness_v1'
QUEUE = '@holysic/playback_session_v1'
LIB = '@holysic/playlists_v1'
TOOLS = ['lyrics', 'queue', 'audioLab', 'sleep']
RIGHT = ['lyrics', 'audioLab', 'sleep', 'queue']
LEFT = ['queue', 'lyrics', 'audioLab', 'sleep']
STYLES = ['FLAGSHIP', 'TURNTABLE', 'POSTER', 'IPOD', 'BEDSIDE', 'GALLERY', 'CINEMATIC', 'LIQUID', 'TYPOGRAPHY']


async def exercise(args):
    root = args.export.resolve()
    async with async_playwright() as playwright:
        browser = await playwright.chromium.launch(executable_path=args.chromium, args=['--disable-dev-shm-usage'])
        context = await browser.new_context(viewport={'width':390,'height':844}, has_touch=True, service_workers='block')
        p = await context.new_page()
        p.set_default_timeout(24000)
        errors = []
        p.on('pageerror', lambda e: errors.append(str(e)))

        async def route(r):
            url = urlsplit(r.request.url)
            f = (root / (unquote(url.path).lstrip('/') or 'index.html')).resolve()
            if url.hostname == 'listen.invalid' and f.is_relative_to(root) and f.is_file():
                return await r.fulfill(path=f, content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return await r.abort()

        await context.route('**/*', route)
        await p.add_init_script("""(() => {
          const track = (title,id) => ({id, title, artist:'Ngân Hà', album:'Đường xa', source:'itunes',
                                      durationSec:180, artworkUrl:'', previewUrl:''});
          const x=track('Dư âm','itunes-111'), y=track('An yên','itunes-222');
          const tracks=[x,y,x], k='@holysic/playlists_v1', hand='@holysic/handedness_v1';
          if(!localStorage.getItem(k)){
            localStorage.setItem(k,JSON.stringify([{name:'Mở nắng',id:'a',createdAt:11,updatedAt:22,
                tracks,trackIds:tracks.map(t=>t.id)}]));
            localStorage.setItem('@holysic/preferences_v1',JSON.stringify({language:'vi',launchAnimation:'off',
              minimalHintSeen:true,downloadAsk:false,minimalShow:{queue:false,lyrics:true,audioLab:true,sleep:true}}));
            const queue=tracks.map((t,i)=>({...t,_playerRow:{key:'o'+i,playlist:'a'}}));
            localStorage.setItem('@holysic/playback_session_v1',JSON.stringify({queue,index:2,positionSec:37,shuffle:true,repeat:'ONE'}));
          }
          const play=HTMLMediaElement.prototype.play,set=Storage.prototype.setItem;
          window.starts=0;window.attempted=[];window.writes=0;
          HTMLMediaElement.prototype.play=function(){window.attempted.push([this.tagName,this.src.slice(0,60),this.muted]);if(this.tagName==='AUDIO'||this.src||!this.muted)window.starts++;return play.apply(this,arguments)};
          Storage.prototype.setItem=function(key,v){
            if(key===hand){window.writes++;if(window.fail)throw new DOMException('full','QuotaExceededError');}
            return set.call(this,key,v);
          };
        })()""")
        await p.goto('https://listen.invalid/')
        tid=lambda x:p.get_by_test_id('hs-personal-'+x)
        label=lambda s:p.get_by_label(s,exact=True).last
        text=lambda s:p.get_by_text(s,exact=True).last
        read=lambda key:p.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
        mini=p.get_by_test_id('mini-player')
        close_player=label('Thu nhỏ trình phát')

        async def ready():
            await text('Bỏ qua').or_(mini).first.wait_for()
            if await text('Bỏ qua').is_visible():
                await text('Bỏ qua').click()
            await mini.wait_for()

        async def shot(tag):
            if args.shots:
                await p.wait_for_timeout(350)
                await p.screenshot(path=str(args.shots / ('hand-'+tag+'.png')))

        async def verify_deck(order):
            await tid('deck').wait_for()
            buttons=tid('deck').locator('[data-testid^="hs-personal-deck-"]')
            await expect(buttons).to_have_count(len(order))
            await p.wait_for_timeout(250)
            actual=await buttons.evaluate_all("""els=>els.map(e=>{
                const r=e.getBoundingClientRect();
                return [e.dataset.testid.split('-').pop(),e.getAttribute('aria-label'),r.x,r.y,r.width,r.height];
            })""")
            assert [r[0] for r in actual]==order,actual
            assert [r[2] for r in actual]==sorted(r[2] for r in actual),actual
            for _,name,x,y,w,h in actual:
                assert name and w>=43.9 and h>=43.9 and x>=0 and y>=0 and x+w<=p.viewport_size['width']+1 and y+h<=p.viewport_size['height']+1,actual

        async def return_mini():
            await close_player.click()
            await close_player.wait_for(state='hidden')
            await mini.get_by_text('Dư âm',exact=True).wait_for()
            assert not await p.evaluate('window.starts')
            state=await read(QUEUE)
            assert state['index']==2 and state['positionSec']==37 and state['repeat']=='ONE' and state['shuffle'],state

        async def controls():
            await p.get_by_role('tab', name='HolySic').click()
            if not await tid('hand').count():
                await text('Điều khiển & tiện ích').click()
            await tid('hand').click()
            await tid('strip').wait_for()

        async def save():
            await tid('save').click()
            await tid('save').wait_for(state='detached')

        async def styles():
            # Independent storage event represents an actual setting saved in another tab.
            for style in STYLES:
                await p.evaluate("""style=>{
                  const k='@holysic/preferences_v1',prefs=JSON.parse(localStorage.getItem(k));
                  Object.assign(prefs,{playerStyle:style,playerMinimal:false});
                  localStorage.setItem(k,JSON.stringify(prefs));
                  localStorage.removeItem('@holysic/handedness_v1');
                }""",style)
                await p.reload()
                await ready()
                await mini.get_by_text('Dư âm',exact=True).click()
                await verify_deck(TOOLS)
                assert (await read(PREFS))['playerStyle']==style
                for i,(hand,order) in enumerate([('left',LEFT),('right',RIGHT)]):
                    await p.evaluate("""({hand,order,i})=>{
                      const key='@holysic/handedness_v1',v={version:1,revision:i+1,
                        toolbar:{order,hand,priority:'queue',lower:true,custom:false},
                        slots:['like','download','next','last'],double:'queue',hold:'like'};
                      localStorage.setItem(key,JSON.stringify(v));window.dispatchEvent(new StorageEvent('storage',{key}));
                    }""",dict(hand=hand,order=order,i=i))
                    await tid('deck-'+order[0]).wait_for()
                    await verify_deck(order)
                    assert bool(await tid('cover').count())==(style in ['FLAGSHIP','TURNTABLE','POSTER','LIQUID']),style
                    for w,h in [(844,390),(390,844)]:
                        await p.set_viewport_size({'width':w,'height':h})
                        await p.wait_for_timeout(220)
                        await verify_deck(order)
                        prev=label('Bài trước')
                        nxt=label('Bài tiếp')
                        if await prev.count() and await nxt.count():
                            assert (await prev.bounding_box())['x']<(await nxt.bounding_box())['x']
                await return_mini()
                print('B1',style,'standard, left/right, rotate, mini: PASS')

        async def editor():
            await mini.get_by_text('Dư âm',exact=True).click()
            await verify_deck(TOOLS)
            await label('Giao diện tối giản').click()
            await verify_deck(['lyrics','sleep','audioLab'])
            await label('Giao diện tối giản').click()
            await return_mini()
            await p.get_by_role('tab', name='HolySic').click()
            await label('Tìm cài đặt').fill('tay trai')
            await text('Điều khiển & tiện ích').click()
            await tid('hand').click()
            await tid('hand-right').click()
            await tid('toolbar').click()
            await shot('preview')
            await label('Hàng chờ · Dịch trái').click()
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 3 trên 4')
            await tid('hand-left').click()
            await text('Giữ cách xếp của tôi').click()
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 3 trên 4')
            await tid('hand-right').click()
            await text('Dùng cách xếp này').click()
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 2 trên 4')
            await tid('preview-queue').click()
            await tid('preview-lyrics').click()
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 4 trên 4')
            assert not await read(BOOK)
            await tid('preview-queue').drag_to(tid('preview-audioLab'), steps=16)
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 3 trên 4')
            await label('Đóng').click()
            await text('Tiếp tục sửa').click()
            await label('Đóng').click()
            await text('Bỏ thay đổi').click()
            assert not await read(BOOK)
            await tid('hand').click()
            await tid('hand-right').click()
            await tid('gestures').click()
            await tid('slot-0').click()
            await tid('command-next').click()
            await text('Đổi chỗ').click()
            await tid('double').click()
            await tid('cover-queue').click()
            await tid('hold').click()
            await tid('cover-menu').click()
            await tid('cover-test').dblclick()
            await text('Chạm hai lần · Hàng chờ').wait_for()
            assert not await p.get_by_test_id('sessions-queue').count()
            assert not await read(BOOK) and not await p.evaluate('window.starts')
            await shot('trial')
            await p.evaluate('window.fail=true')
            await tid('save').click()
            await p.get_by_text('Chưa lưu được.',exact=False).wait_for()
            await shot('storage-error')
            assert not await read(BOOK)
            await p.evaluate('window.fail=false')
            await save()
            saved=await read(BOOK)
            assert saved['toolbar']['order']==RIGHT and saved['slots']==['next','download','like','last']
            await p.reload()
            await ready()
            await mini.get_by_text('Dư âm',exact=True).click()
            await verify_deck(RIGHT)
            await tid('cover').dblclick()
            await p.get_by_test_id('sessions-queue').wait_for()
            await tid('deck-queue').click()
            await label('Giao diện tối giản').click()
            await verify_deck(['lyrics','audioLab','sleep'])
            await label('Giao diện tối giản').click()
            await verify_deck(RIGHT)
            await return_mini()
            print('B1/B2/B3 custom order, proposals, drag, buttons, draft, no writes, storage retry, double tap: PASS')
            await p.set_viewport_size({'width':320,'height':568})
            await controls()
            await tid('toolbar').click()
            await shot('small')
            await tid('preview-queue').focus()
            await p.keyboard.press('Enter')
            await tid('preview-lyrics').focus()
            await p.keyboard.press('Enter')
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 1 trên 4')
            await label('Đóng').click()
            await text('Bỏ thay đổi').click()
            await mini.get_by_text('Dư âm',exact=True).click()
            await verify_deck(RIGHT)
            await shot('small-player')
            await return_mini()
            await controls()
            await tid('toolbar').click()
            await text('Đặt lại dãy công cụ').click()
            await save()
            state=await read(BOOK)
            assert state['slots']==saved['slots'] and state['double']=='queue' and state['hold']=='menu'
            assert state['toolbar']['order'] is None
            await p.reload()
            await ready()
            await controls()
            await tid('gestures').click()
            await text('Đặt lại thao tác vuốt').click()
            await save()
            await p.reload()
            await ready()
            state=await read(BOOK)
            assert state['slots']==['like','download','next','last'] and state['double']=='queue' and state['hold']=='menu'
            assert state['toolbar']['order'] is None
            await mini.get_by_text('Dư âm',exact=True).click()
            await verify_deck(TOOLS)
            await return_mini()
            print('B5 isolated resets survive reload, queue unchanged: PASS')

        async def swipes():
            await p.get_by_role('tab',name='Thư viện').click()
            await text('Danh sách phát').click()
            await text('Mở nắng').click()
            remove=p.get_by_label('Gỡ khỏi playlist: Dư âm',exact=True)
            await expect(remove).to_have_count(2)
            await p.wait_for_timeout(450)
            before=(await read(LIB))[0]['trackIds']
            assert before==['itunes-111','itunes-222','itunes-111']
            row=remove.nth(1)

            async def pull(start,end,release=True):
                await row.scroll_into_view_if_needed()
                r=await row.bounding_box()
                y=r['y']+r['height']/2
                await p.mouse.move(start,y)
                await p.mouse.down()
                await p.mouse.move(end,y,steps=17)
                if release:
                    await p.mouse.up()
                    await p.wait_for_timeout(490)

            await pull(276,12)
            await p.get_by_role('button',name='Phát kế',exact=True).last.wait_for()
            assert (await read(LIB))[0]['trackIds']==before
            await shot('reveal')
            await label('Đóng thao tác').click()
            await p.wait_for_timeout(480)
            assert not await p.evaluate('window.starts')
            await row.click()
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].trackIds.length===2",arg=LIB)
            assert (await read(LIB))[0]['trackIds']==before[:2]
            await text('Hoàn tác').click()
            await expect(remove).to_have_count(2)
            assert (await read(LIB))[0]['trackIds']==before
            notice=text('Danh sách đã thay đổi')
            # A real keyboard action still targets the second X, not the first.
            await row.press('Enter')
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].trackIds.length===2",arg=LIB)
            assert (await read(LIB))[0]['trackIds']==before[:2]
            await text('Hoàn tác').click()
            await expect(remove).to_have_count(2)
            assert (await read(LIB))[0]['trackIds']==before and not await notice.count()
            # Filtering and leaving the page also unmount an open row but do
            # not replace the source playlist. Neither should raise an alarm.
            await pull(276,12)
            await label('Đóng thao tác').wait_for()
            query=label('Lọc bài trong danh sách')
            await query.fill('an yen')
            await expect(remove).to_have_count(0)
            await p.wait_for_timeout(250)
            assert not await notice.count()
            await query.fill('')
            await expect(remove).to_have_count(2)
            await pull(276,12)
            await label('Đóng thao tác').wait_for()
            await p.locator('#collection-back').press('Enter')
            await expect(remove).to_have_count(0)
            await p.wait_for_timeout(510)
            assert not await notice.count() and not await p.evaluate('window.starts')
            await text('Mở nắng').click()
            await expect(remove).to_have_count(2)
            await p.wait_for_timeout(510)
            await pull(94,362)
            await p.get_by_role('button',name='Mở tải xuống',exact=True).click()
            await text('Tải để nghe offline').wait_for()
            assert not await p.evaluate('window.starts')
            await label('Huỷ').click()
            await p.wait_for_timeout(510)
            assert not await read('@holysic/downloads_v1')
            print('B3 full swipe: no auto-remove, one duplicate removed, exact undo; no auto-download with downloadAsk off: PASS')


            # Selection is also per occurrence, including under a filter.
            await label('Chọn bài').click()
            await label('Lọc bài trong danh sách').fill('du am')
            await p.get_by_role('checkbox',name='Dư âm · Ngân Hà').last.click()
            await p.get_by_role('dialog').get_by_text('Xoá',exact=True).click()
            await text('Hoàn tác').wait_for()
            assert (await read(LIB))[0]['trackIds']==before[:2]
            await text('Hoàn tác').click()
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k))[0].trackIds.length===3",arg=LIB)
            assert (await read(LIB))[0]['trackIds']==before
            print('B3 selected only the second X with an active filter and restored exact original order: PASS')
            await p.reload()
            await ready()
            await p.get_by_role('tab',name='Thư viện').click()
            await text('Danh sách phát').click()
            await text('Mở nắng').click()
            await expect(remove).to_have_count(2)
            await p.wait_for_timeout(450)
            # The system edge cannot open or run the row swipe action.
            await pull(10,180)
            await expect(p.get_by_role('button',name='Mở tải xuống',exact=True)).to_have_count(0)
            await expect(remove).to_have_count(0)
            assert (await read(LIB))[0]['trackIds']==before and not await p.evaluate('window.starts')
            await text('Mở nắng').click()
            await expect(remove).to_have_count(2)
            other=await context.new_page()
            await other.goto('https://listen.invalid/')
            await p.bring_to_front()
            await p.wait_for_timeout(450)
            # Replacing the actual occurrence unmounts the touched row; a
            # changed neighbour, below, leaves the touched row mounted.
            original_queue=await read(QUEUE)
            await pull(276,12,release=False)
            await other.evaluate("""k=>{
              const a=JSON.parse(localStorage.getItem(k)),l=a[0];
              l.tracks[2]={...l.tracks[2],id:'itunes-444',title:'Tháng tư'};
              l.trackIds[2]='itunes-444';l.updatedAt++;localStorage.setItem(k,JSON.stringify(a));
            }""",LIB)
            await text('Tháng tư').wait_for()
            await p.mouse.up()
            await expect(notice).to_be_visible()
            await shot('stale-replaced')
            await expect(p.get_by_role('button',name='Phát kế',exact=True)).to_have_count(0)
            assert (await read(LIB))[0]['trackIds']==before[:2]+['itunes-444']
            assert await read(QUEUE)==original_queue and not await p.evaluate('window.starts')
            await expect(notice).to_have_count(0,timeout=8000)
            await other.evaluate("""k=>{
              const a=JSON.parse(localStorage.getItem(k)),l=a[0];
              l.tracks[2]=l.tracks[0];l.trackIds[2]=l.trackIds[0];l.updatedAt++;localStorage.setItem(k,JSON.stringify(a));
            }""",LIB)
            await expect(remove).to_have_count(2)
            assert not await notice.count()
            print('B3 keyboard, ordinary unmount, replaced occurrence notice + unchanged queue: PASS')
            await pull(276,12,False)
            await other.evaluate("""k=>{
              const a=JSON.parse(localStorage.getItem(k)),l=a[0];
              l.tracks[1]={...l.tracks[1],id:'itunes-333',title:'Rừng chiều'};
              l.trackIds[1]='itunes-333'; l.updatedAt++; localStorage.setItem(k,JSON.stringify(a));
            }""",LIB)
            await text('Rừng chiều').wait_for()
            await p.mouse.up()
            await expect(p.get_by_role('button',name='Phát kế',exact=True)).to_have_count(0)
            assert (await read(LIB))[0]['trackIds']==['itunes-111','itunes-333','itunes-111']
            assert not await p.evaluate('window.starts')
            await other.close()
            print('B3 protected edge + external playlist edit mid-swipe cancels stale actions: PASS')

        async def devices():
            # Verify that saving a draft is one checked commit even on a double tap.
            await p.evaluate("""key=>localStorage.setItem(key,JSON.stringify({
              version:1,revision:10,toolbar:{hand:'standard',order:null,priority:'queue',custom:false,lower:false},
              slots:['like','download','next','last'],double:'none',hold:'none'}))""",BOOK)
            await p.reload()
            await ready()
            other=await context.new_page()
            other.set_default_timeout(10000)
            await other.goto('https://listen.invalid/')
            await other.get_by_test_id('mini-player').wait_for()
            rt=lambda x:other.get_by_test_id('hs-personal-'+x)
            async def both():
                await controls()
                await other.get_by_role('tab', name='HolySic').click()
                if not await rt('hand').count():
                    await other.get_by_text('Điều khiển & tiện ích',exact=True).click()
                await rt('hand').click()
                await rt('strip').wait_for()
            async def save_other():
                await rt('save').click()
                await rt('save').wait_for(state='detached')
            await both()
            await tid('hand-left').click()
            await rt('toolbar').click()
            await other.get_by_label('Tầm với thấp',exact=True).click()
            await save_other()
            assert (await read(BOOK))['revision']==11
            await tid('save').evaluate('e=>{e.click();e.click()}')
            await tid('save').wait_for(state='detached')
            v=await read(BOOK)
            assert v['revision']==12 and v['toolbar']['order']==LEFT and v['toolbar']['lower'],v
            assert await p.evaluate('window.writes')==1
            await both()
            await tid('hand-right').click()
            await tid('gestures').click()
            await tid('double').click()
            await tid('cover-queue').click()
            await rt('hand-standard').click()
            await rt('gestures').click()
            await rt('double').click()
            await rt('cover-like').click()
            await save_other()
            assert (await read(BOOK))['revision']==13
            await tid('save').click()
            await text('Cài đặt vừa thay đổi ở nơi khác').wait_for()
            await shot('conflict')
            assert (await read(BOOK))['revision']==13
            await p.get_by_text('Giữ phần tôi sửa',exact=True).first.click()
            await p.get_by_text('Dùng bản đã lưu',exact=True).click()
            await save()
            v=await read(BOOK)
            assert v['revision']==14 and v['toolbar']['order']==RIGHT and v['toolbar']['lower'] and v['double']=='like',v
            await p.reload()
            await ready()
            assert await read(BOOK)==v
            await other.close()
            print('B5 two real tabs: rev10→11→12 independent edits, one write on double save, conflicts/field decisions and reload: PASS')

        async def inflate():
            await p.evaluate("""() => {
              for(const e of document.querySelectorAll('[dir="auto"]')){
                if(e.dataset.bStress||!e.textContent.trim()||e.childElementCount>0)continue;
                const f=+parseFloat(getComputedStyle(e).fontSize);
                const icon=getComputedStyle(e).fontFamily.toLowerCase().includes('icon');
                if(icon)continue;
                e.dataset.bStress='1';
                e.style.setProperty('font-size',f*2+'px','important');
                e.style.setProperty('line-height','1.28','important');
              }
            }""")
            await p.wait_for_timeout(230)

        async def quality(lang,width):
            # Match the real cover to the app's *effective* look, not its global setting.
            tr=lambda vi,en:vi if lang=='vi' else en
            tag=lang+'-'+str(width)
            await p.set_viewport_size({'width':width,'height':568 if width==320 else 844})
            await p.evaluate("""([key,book,lang])=>{
              const prefs=JSON.parse(localStorage.getItem(key));
              const scope=lang==='en'?'list:a':'song:itunes-111';
              Object.assign(prefs,{language:lang,playerStyle:'FLAGSHIP',themeMode:lang==='vi'?'dark':'light',
                playerLooks:{[scope]:{style:'GALLERY'}}});
              localStorage.setItem(key,JSON.stringify(prefs));localStorage.removeItem(book);
            }""",[PREFS,BOOK,lang])
            await p.reload()
            await mini.wait_for()
            async def check_text():
                if width==320:
                    await inflate()
                clipped=await p.get_by_role('dialog').last.evaluate("""d=>[...d.querySelectorAll('[dir=auto]')]
                    .filter(e=>e.textContent&&e.clientHeight&&e.scrollWidth>e.clientWidth+3).map(e=>e.textContent)""")
                assert not clipped,clipped
            await p.get_by_role('tab',name='HolySic').click()
            await p.get_by_role('textbox').first.fill(tr('tay trai','left hand'))
            await text(tr('Điều khiển & tiện ích','Controls & Extras')).click()
            await tid('hand').wait_for()
            if width==320:
                await inflate()
            await tid('hand').click()
            await tid('strip').wait_for()
            await expect(p.get_by_role('heading',name=tr('Thuận tay','Handedness')).last).to_be_focused()
            await tid('hand-right').click()
            await tid('toolbar').click()
            await check_text()
            await tid('strip').scroll_into_view_if_needed()
            await shot(tag+'-toolbar')
            await tid('preview-queue').click()
            await text(tr('Hàng chờ · Chọn vị trí mới','Queue · Pick a new spot')).wait_for()
            await tid('preview-lyrics').click()
            await expect(tid('preview-queue')).to_have_attribute('aria-label',tr('Hàng chờ, vị trí 1 trên 4','Queue, position 1 of 4'))
            await tid('gestures').click()
            await check_text()
            await expect(tid('cover-style')).to_have_text(tr('Gallery · Riêng bài này','Gallery · This playlist'))
            await p.get_by_text(tr('Không dùng trên bố cục này','Not used on this layout')).wait_for()
            assert not await tid('cover-test').count()
            if width==320:
                liked='@holysic/liked_tracks_v1'
                before=await read(liked)
                swipe=tid('swipe-test')
                await swipe.scroll_into_view_if_needed()
                r=await swipe.bounding_box()
                y=r['y']+r['height']/2
                await p.mouse.move(50,y)
                await p.mouse.down()
                await p.mouse.move(289,y,steps=17)
                await p.mouse.up()
                await p.wait_for_timeout(480)
                await p.get_by_role('button',name=tr('Yêu thích','Like'),exact=True).last.click()
                await text(tr('Thử: Yêu thích','Preview: Like')).wait_for()
                assert before==await read(liked) and not await read(BOOK)
            else:
                for index in range(4):
                    await tid('slot-'+str(index)).click()
                    await tid('command-null').click()
                assert not await tid('swipe-test').count()
                await p.get_by_text('Đã tắt thao tác vuốt.').wait_for()
                await text('Đặt lại thao tác vuốt').click()
                await tid('swipe-test').wait_for()
            await tid('double').click()
            await tid('cover-queue').click()
            await check_text()
            await tid('cover-test').dblclick()
            await text(tr('Chạm hai lần · Hàng chờ','Double tap · Queue')).wait_for()
            await check_text()
            await tid('cover-style').scroll_into_view_if_needed()
            if width==390:
                await p.mouse.wheel(0,150)
                await shot(tag+'-trial')
            assert not await read(BOOK) and not await p.evaluate('window.starts')
            assert not await p.get_by_test_id('sessions-queue').count()
            await p.evaluate('window.fail=true')
            await tid('save').click()
            await p.get_by_text(tr('Chưa lưu được.','Not saved.')).wait_for()
            await expect(tid('save')).to_be_focused()
            assert not await read(BOOK)
            await p.evaluate('window.fail=false')
            await p.keyboard.press('Enter')
            await tid('save').wait_for(state='detached')
            await expect(tid('hand')).to_be_focused()
            saved=await read(BOOK)
            assert saved['double']=='queue' and saved['toolbar']['order']==['queue','audioLab','sleep','lyrics'],saved
            await mini.get_by_text('Dư âm',exact=True).click()
            details=label(tr('Xem thông tin bản thu','Recording details'))
            await details.wait_for()
            if width==320:
                await inflate()
            assert not await tid('cover').count()
            await details.click()
            await label(tr('Trở về bìa','Show cover')).wait_for()
            assert not await p.get_by_test_id('sessions-queue').count()
            await label(tr('Thu nhỏ trình phát','Close the player')).click()
            await mini.get_by_text('Dư âm',exact=True).wait_for()
            state=await read(QUEUE)
            assert state['index']==2 and state['positionSec']==37 and state['repeat']=='ONE' and state['shuffle'],state
            assert not await p.evaluate('window.starts')
            print('B1–B3',tag,'CSS 2×' if width==320 else '1×','· focus, order, gestures, Gallery scope, retry, flip, playback: PASS')

        async def large():
            await p.set_viewport_size({'width':320,'height':568})
            await controls()
            await tid('toolbar').click()
            await inflate()
            assert await p.locator('[data-b-stress]').count()>10
            await shot('large')
            await tid('preview-queue').focus()
            await p.keyboard.press('Enter')
            await tid('preview-lyrics').focus()
            await p.keyboard.press('Enter')
            await expect(tid('preview-queue')).to_have_attribute('aria-label','Hàng chờ, vị trí 1 trên 4')
            await tid('gestures').click()
            await inflate()
            await tid('hold').click()
            await tid('cover-menu').click()
            await inflate()
            await shot('large-gestures')
            save_bounds=await tid('save').bounding_box()
            assert save_bounds['x']+save_bounds['width']<=320 and save_bounds['height']>=44 and save_bounds['width']>=44,save_bounds
            await save()
            await mini.get_by_text('Dư âm',exact=True).click()
            await tid('deck').wait_for()
            await inflate()
            await p.wait_for_timeout(1650)
            await verify_deck(['queue','lyrics','audioLab','sleep'])
            await shot('large-player')
            await return_mini()
            print('B2 320px CSS 2× text in modals (not iOS scaling): keyboard swap, save + Player deck: PASS')

        async def gestures():
            await p.evaluate("""key=>localStorage.setItem(key,JSON.stringify({
              version:1,revision:1,toolbar:{hand:'standard',order:null,priority:'queue',custom:false,lower:false},
              slots:['like','download','next','last'],double:'like',hold:'queue'}))""",BOOK)
            await p.reload()
            await ready()
            await mini.get_by_text('Dư âm',exact=True).click()
            cover=tid('cover')
            await cover.wait_for()
            await p.wait_for_timeout(350)
            queue=p.get_by_test_id('sessions-queue')
            liked='@holysic/liked_tracks_v1'
            before=await read(liked)

            async def touch_cover():
                rect=await cover.bounding_box()
                x=rect['x']+rect['width']/2
                y=rect['y']+rect['height']/2
                await p.mouse.move(x,y)
                await p.mouse.down()
                return x,y

            # Movement past the threshold cancels even if the pointer returns.
            x,y=await touch_cover()
            await p.mouse.move(x+16,y,steps=3)
            await p.mouse.move(x,y,steps=3)
            await p.wait_for_timeout(530)
            await p.mouse.up()
            await p.wait_for_timeout(470)
            assert not await queue.count() and before==await read(liked)
            await touch_cover()
            await p.wait_for_timeout(525)
            await p.mouse.up()
            await queue.wait_for()
            await tid('deck-queue').click()
            await cover.wait_for()
            assert before==await read(liked)
            x,y=await touch_cover()
            await p.mouse.move(x,y+185,steps=12)
            await p.mouse.up()
            await close_player.wait_for(state='detached')
            assert not await queue.count() and before==await read(liked)
            await mini.get_by_text('Dư âm',exact=True).click()
            await cover.wait_for()
            assert not await queue.count()
            await touch_cover()
            # A new mapping invalidates the action already in flight.
            await p.evaluate("""key=>{
              const v=JSON.parse(localStorage.getItem(key));v.revision++;v.hold='like';
              localStorage.setItem(key,JSON.stringify(v));window.dispatchEvent(new StorageEvent('storage',{key}));
            }""",BOOK)
            await p.wait_for_timeout(550)
            await p.mouse.up()
            await p.wait_for_timeout(300)
            assert not await queue.count() and before==await read(liked)
            meter=label('Tiến độ bài hát')
            r=await meter.bounding_box()
            await p.mouse.move(r['x']+r['width']*.2,r['y']+r['height']/2)
            await p.mouse.down()
            await p.mouse.move(r['x']+r['width']*.65,r['y']+r['height']/2,steps=15)
            await p.wait_for_timeout(180)
            percent=int(await meter.get_attribute('aria-valuenow'))
            await p.mouse.up()
            assert 60<=percent<=70,percent
            assert not await queue.count() and before==await read(liked)
            assert not await p.evaluate('window.starts')
            await close_player.click()
            await close_player.wait_for(state='detached')
            assert (await read(QUEUE))['index']==2
            print('B3 hold→Queue, movement cancellation, drag dismiss, changed action cancellation, real seek preview toward 65%: PASS')

        await ready()
        try:
            if args.case=='quality':
                for lang,width in [('vi',390),('vi',320),('en',320)]:
                    await quality(lang,width)
            if args.case=='styles':
                await styles()
            if args.case=='editor':
                await editor()
            if args.case=='swipes':
                await swipes()
            if args.case=='devices':
                await devices()
            if args.case=='large':
                await large()
            if args.case=='gestures':
                await gestures()
            assert not errors,errors
        except Exception:
            print('Failure:',args.case,errors,await p.evaluate('window.attempted'))
            await shot('failure-'+args.case)
            raise
        finally:
            await browser.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('export',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--shots',type=Path)
    parser.add_argument('--case',choices=['styles','editor','swipes','devices','large','gestures','quality'],default='styles')
    asyncio.run(exercise(parser.parse_args()))
