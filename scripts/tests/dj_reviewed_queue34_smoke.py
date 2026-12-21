"""Listener-visible, intercepted offline probes against an exported HolySic app.
Reuse the real Chat → public preview → Add path. No provider traffic escapes.
"""
import argparse,asyncio,json
from pathlib import Path
from ai_dj_picker_crossflow_smoke import main as open_mix
from ai_dj_cross_tab_smoke import KEY
from ai_dj_queue_lookup_smoke import PREF,QUEUE,tr

class Checks:
    def __init__(self,mode,out):self.mode,self.out=mode,out
    def prepare(self,data):
        data[PREF]=dict(language='vi',minimalHintSeen=True,launchAnimation='off',resumeQueue=self.mode!='off')
        if self.mode=='capacity':
            data[QUEUE]=dict(index=0,queue=[tr(i,f'Giữ bài {i}','Bàn Xoay','Một Hai') for i in range(298)],
                positionSec=0,shuffle=False,repeat='OFF')
    async def exercise(self,p,add):
        mode=self.mode
        p.set_default_timeout(7200)
        async def shot(suffix):
            if self.out:
                self.out.mkdir(exist_ok=True,parents=True)
                await p.wait_for_timeout(300)
                await p.screenshot(path=self.out/f'append-{mode}-{suffix}.png')
        async def disk():
            return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',QUEUE)
        async def receipt():
            return await p.evaluate("k=>JSON.parse(localStorage.getItem(k))[0].turns.at(-1)?.queueReceipt",KEY)
        if mode=='stale':
            # Simulate a withheld storage event. The active queue in this
            # tab still looks empty, but the actual primary belongs to a peer.
            await p.evaluate("([k,t])=>localStorage.setItem(k,JSON.stringify({queue:[t],index:0}))",
                [QUEUE,tr(31,'Giữ bài này','Bàn Xoay','Một Hai')])
        before=await disk()
        await p.evaluate("""([mode,chat,queue])=>{
            const origin=Storage.prototype.setItem;
            window.observed={appends:0,dropped:0};
            Storage.prototype.setItem=function(k,v){
                if(k===queue){
                  observed.appends++;
                  if(mode==='drop')return;
                  if(mode==='full')throw new DOMException('Disk full','QuotaExceededError');
                }
                if(k===chat&&['recover','edited','reset'].includes(mode)&&
                    JSON.parse(v)[0]?.turns.at(-1)?.queueReceipt?.status==='applied'){
                  observed.dropped++;
                  return;
                }
                return origin.call(this,k,v);
            };
        }""",[mode,KEY,QUEUE])
        try:
            await add.click()
            banner=p.get_by_test_id('dj-queue-receipt')
            applied=banner.get_by_text('Đã thêm 3 bài vào hàng chờ.',exact=True)
            unknown=banner.get_by_text('Chưa xác nhận đã xếp.',exact=True)
            check=banner.get_by_role('button',name='Kiểm tra lại',exact=True)
            await banner.wait_for()
            if mode in ('stale','capacity'):
                await banner.get_by_text('Chưa thêm bài.',exact=False).wait_for()
                assert before==await disk() and len(before['queue'])==(1 if mode=='stale' else 298)
                assert (await receipt())['status']=='not_applied'
                assert await p.evaluate('observed.appends===0')
            elif mode=='off':
                await applied.wait_for()
                assert before==await disk() and await p.evaluate('observed.appends===0')
                await p.get_by_test_id('mini-player').get_by_text('Track A',exact=True).wait_for(state='attached')
            elif mode in ('drop','full'):
                await p.wait_for_function('()=>observed.appends>0')
                await p.wait_for_timeout(1200)
                assert before==await disk() and (await receipt())['status']=='unknown'
                assert await add.is_disabled() and 'Đã thêm' not in await add.inner_text()
                await unknown.wait_for()
                n=await p.evaluate('observed.appends')
                await check.click();await p.wait_for_timeout(450)
                assert not await applied.count() and before==await disk() and await p.evaluate('observed.appends')==n
            else:
                await p.wait_for_function('()=>observed.dropped>0')
                await p.wait_for_timeout(450)
                stale=await receipt();assert stale['status']=='unknown'
                saved=await disk();assert [t['id'] for t in saved['queue']]==['itunes-200','itunes-201','itunes-202']
                assert stale['id'] not in json.dumps(saved)
                if mode=='edited':
                    saved['queue'][1]['album']='Other edition'
                    await p.evaluate('([k,row])=>localStorage.setItem(k,JSON.stringify(row))',[QUEUE,saved])
                if mode=='reset':
                    await p.evaluate('k=>localStorage.removeItem(k)',QUEUE)
                    saved={'queue':[]}
                await p.reload();await p.get_by_label('Nói với AI DJ',exact=True).click()
                await unknown.wait_for()
                assert (await disk() or {}).get('queue',[])==saved['queue'],'A stale pagehide overwrote a newer edition'
                await shot('before')
                await check.click()
                if mode=='recover':
                    await applied.wait_for()
                    assert (await receipt())['status']=='applied'
                else:
                    await p.wait_for_timeout(600)
                    assert await unknown.count() and (await receipt())['status']=='unknown'
                assert (await disk() or {}).get('queue',[])==saved['queue']
            await shot('after')
            print('PASS',mode,'receipt', (await receipt())['status'],'queue',len((await disk() or {}).get('queue',[])),flush=True)
        except Exception:
            await shot('failure')
            print('FAIL',mode,(await p.locator('body').inner_text())[-850:],flush=True)
            raise

async def run(a):
    for mode in a.modes.split(','):
        await open_mix(a.web.resolve(),a.chromium,True,Checks(mode,a.out))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path);ap.add_argument('--chromium');ap.add_argument('--out',type=Path)
    ap.add_argument('--modes',default='drop,recover,edited,reset,full,off,stale,capacity')
    asyncio.run(run(ap.parse_args()))
