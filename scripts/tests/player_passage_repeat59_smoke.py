"""Exercise the actual app on a generated local song. No remote media."""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player

async def run(browser,a,width):
    print('START',width,flush=True)
    lines=['Mùa qua dốc núi','Những ngày tháng năm','Một mình dưới mái hiên','Vệt mây qua sông',
           'Giữa hai mùa nắng','Bầu trời xanh đến thế','Một ngày gió mới','Mưa đầu tháng','Đường cong của nắng']
    lrc='\n'.join(f'[00:{i*4:02d}.00]'+line for i,line in enumerate(lines))
    opts=dict(playerStyle='FLAGSHIP',onboarded=True,themeMode='light' if width==320 else 'dark')
    p,errors=await open_player(browser,a.root.resolve(),a.out,width,'day' if width==390 else 'reduce',
       sidecar=lrc,preferences=opts,device_scale_factor=1,has_touch=True)
    p.set_default_timeout(39000)
    tid=p.get_by_test_id
    async def shot(name):
        await p.wait_for_timeout(400)
        await p.screenshot(path=a.out/f'{width}-{name}.png')
    async def click(name):await tid('passage-'+name).tap()
    async def restore(t):
        if not await p.evaluate('music.paused'):
            await p.get_by_role('dialog').get_by_label('Tạm dừng',exact=True).last.tap()
            await p.wait_for_function('music.paused')
        await click('open')
        await tid('lyrics-find-input').fill('0:%02d'%t)
        await click('commit')
        await p.wait_for_function('at=>music.paused&&Math.abs(music.currentTime-at)<.08',arg=t)
        await p.wait_for_timeout(250)
    async def off():
        await p.keyboard.press('Escape')
        await expect(tid('passage-editor')).to_have_count(0)
    async def clock():return await p.evaluate('music.currentTime')
    try:
        await p.context.set_offline(True)
        await restore(23)
        await click('open');await tid('passage-open-loop').wait_for()
        await shot('window')
        await click('replay')
        await p.wait_for_function('music.paused&&Math.abs(music.currentTime-8)<.3')
        await restore(23)
        await click('open');await click('open-loop')
        await expect(tid('passage-start')).to_contain_text('0:08')
        await expect(tid('passage-end')).to_contain_text('0:23')
        await shot('initial')
        print('opened',width,await tid('passage-editor').inner_text(),flush=True)
        await click('plus');await click('end')
        await p.get_by_label('Chỉnh điểm cuối',exact=True).press('Home')
        await expect(tid('passage-end')).to_contain_text('0:11')
        await click('plus')
        await expect(tid('passage-end')).to_contain_text('0:12')
        assert abs(await clock()-23)<.1
        await expect(tid('passage-save')).to_be_enabled()
        await click('save')
        mark='passage-saved-9-12'
        await expect(tid(mark)).to_be_visible()
        await shot('saved')
        assert abs(await clock()-23)<.1
        keys=await p.evaluate("""Object.keys(localStorage).filter(k=>k.startsWith('@holysic/passages_v1:'))""")
        assert len(keys)==1 and '.mp3' not in keys[0],keys
        raw=await p.evaluate("k=>localStorage.getItem(k)",keys[0])
        assert '{"start":9,"end":12}' in raw and '.mp3' not in raw and 'Mùa' not in raw,raw
        # Capture the command on the live media clock as well as seeked.
        # Under a loaded browser, JS can receive seeked hundreds of ms later.
        await p.evaluate("""()=>{
            window.positions=[];window.moves=[];
            const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'currentTime');
            Object.defineProperty(music,'currentTime',{configurable:true,
              get(){return descriptor.get.call(this)},
              set(t){
                const move=[this.currentTime,t,performance.now()];
                descriptor.set.call(this,t);
                moves.push([...move,descriptor.get.call(this)]);
              }
            });
            music.addEventListener('seeked',()=>positions.push([music.currentTime,performance.now()]));
        }""")
        await click('loop')
        await p.wait_for_function("!music.paused&&positions.length>0")
        await shot('loop')
        await p.wait_for_function("positions.length>=3",timeout=25000)
        events=await p.evaluate("positions.slice(0,3)")
        moves=await p.evaluate('moves.slice(0,3)')
        assert len(moves)==3 and all(m[1]==9 for m in moves),moves
        assert all(11.98<=m[0]<12.55 for m in moves[1:]),moves
        # Use actual currentTime at each assignment, not dispatch latencies:
        # stalling a decoder on CI must not pass as an overlong music loop.
        assert all(abs(m[3]-9)<.08 for m in moves),moves
        assert all(8.98<=t<12.55 and m[2]<=at for m,(t,at) in zip(moves,events)),(moves,events)
        assert all(events[i][1]<moves[i+1][2] for i in (0,1)),(moves,events)
        assert all(moves[i][2]-moves[i-1][2]>2550 for i in [1,2]),moves
        print('Real seek positions before / requested / ms / after:',moves,flush=True)
        assert await p.evaluate("originalMusic===music&&starts===startCount+1")
        await click('pause')
        await p.wait_for_function("music.paused")
        await p.wait_for_timeout(300)
        stopped=await clock()
        await p.wait_for_timeout(2600)
        assert abs(await clock()-stopped)<.1
        await off()
        await restore(23)
        await click('open');await click('open-loop')
        await expect(tid(mark)).to_have_count(1)
        await click('play-9-12');await p.wait_for_function('!music.paused&&music.currentTime>9')
        await expect(tid('passage-start')).to_contain_text('0:09')
        await expect(tid('passage-end')).to_contain_text('0:12')
        await expect(tid('passage-loop')).to_have_attribute('aria-label','Bỏ lặp')
        assert (await p.evaluate('moves.at(-1)[1]'))==9
        await off()
        await p.wait_for_function("!music.paused&&music.currentTime>13",timeout=11000)
        await restore(23)
        await click('open');await click('open-loop')
        await tid(mark).tap()
        assert abs(await clock()-23)<.1 and await p.evaluate('music.paused')
        if width==390:
            # A newer edit and a failed write must not produce a success receipt.
            await p.evaluate("""key=>{
                const v=JSON.parse(localStorage.getItem(key));v.revision++;
                localStorage.setItem(key,JSON.stringify(v))
            }""",keys[0])
            await click('save')
            await p.get_by_text('Danh sách đã đổi.',exact=False).wait_for()
            await expect(tid(mark)).to_have_count(1)
            await p.evaluate("""key=>{
                const native=Storage.prototype.setItem;let failures=2;
                Storage.prototype.setItem=function(k,v) {
                    if(k===key){if(!--failures)Storage.prototype.setItem=native;throw Error('storage full')}
                    return native.call(this,k,v)
                };
            }""",keys[0])
            await click('save')
            await p.get_by_text('Chưa lưu được thay đổi.',exact=False).wait_for()
            await expect(tid(mark)).to_have_count(1)
        await click('save')
        await expect(tid(mark)).to_have_count(0)
        assert await p.evaluate("k=>JSON.parse(localStorage.getItem(k)).items.length===0",keys[0])
        if width==320:
            await p.set_viewport_size({'width':568,'height':320})
            await shot('wide')
            await click('save')
            await expect(tid(mark)).to_have_count(1)
        assert not errors,errors
        print('PASS',width,'real local 15s jump, mark persistence, repeated media crossings',moves,'decoded',events,'no second player; pause, close, reopen and delete',flush=True)
    except Exception:
        print('FAIL',width,errors,(await p.locator('body').inner_text())[-870:],flush=True)
        await shot('failure')
        raise
    finally:await p.context.close()
async def main(a):
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for width in a.widths:await run(b,a,width)
        await b.close()
if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path);p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True);p.add_argument('--widths',type=int,nargs='*',default=[390,320])
    asyncio.run(main(p.parse_args()))
