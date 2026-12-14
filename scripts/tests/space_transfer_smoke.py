"""G.4: move backed-up spaces without copying playback, styles or activation.
python scripts/tests/space_transfer_smoke.py <web-export> --chromium <executable>
"""
import asyncio, json, os
from pathlib import Path
from session_faults_smoke import BASE, args, context, errors, async_playwright

KEY='@holysic/spaces_v1'
BOOK={'version':1,'revision':7,'items':[
  {'id':'PRIVATE_SPACE','symbol':'moon','name':'Đêm khuya','visual':{'signatureId':'bordeaux','lyricFamily':'serif','quiet':True,'playerStyle':'CINEMATIC'},'offerSleep':True,'stopAfterQueue':True},
  {'id':'dawn','symbol':'sunny','name':'Đón bình minh','visual':{'tone':'ivory','homeCover':'vinyl'}},
], 'rules':[
  {'id':'bluetooth','target':'PRIVATE_SPACE','days':list(range(7)),'start':1320,'end':360,'all':False,'port':'AirPlay','enabled':True},
  {'id':'rise','target':'dawn','days':[1,2,3,4,5],'start':390,'end':540,'all':False,'enabled':True},
], 'manual':{'id':'dawn'},'shortcut':True}

async def run(browser,lang,width):
    c,p=await context(browser,width)
    vi=lang=='vi'
    tid=p.get_by_test_id
    def b(a,en):return p.get_by_role('button',name=a if vi else en,exact=True).last
    async def book():return await p.evaluate("k=>JSON.parse(localStorage[k]||'null')",KEY)
    async def capture(name):
        await p.wait_for_timeout(400)
        if width==320:
            await p.evaluate("""()=>{
              for(const el of document.querySelectorAll('[dir="auto"]')){
                if(!el.dataset.stress&&!el.childElementCount&&el.textContent.trim()&&!getComputedStyle(el).fontFamily.toLowerCase().includes('icon')){
                  el.dataset.stress='1';el.style.fontSize=parseFloat(getComputedStyle(el).fontSize)*2+'px';el.style.lineHeight='1.3'
                }
              }
            }""")
            await p.wait_for_timeout(150)
        if os.getenv('SHOT_DIR'):
            await p.screenshot(path=str(Path(os.environ['SHOT_DIR'])/(name+'-'+lang+str(width)+'.png')))
    async def tap(target):
        await target.scroll_into_view_if_needed()
        box=await target.bounding_box()
        assert box and box['x']>=-1 and box['x']+box['width']<=width+1 and box['height']>=43,(box,await target.inner_text())
        await target.click()
    async def pick(raw):
        async with p.expect_file_chooser() as fc:
            await tap(tid('spaces-import'))
        await (await fc.value).set_files({'name':'t.holysic-spaces.json','mimeType':'application/json','buffer':raw})
    async def settings():
        await p.get_by_role('tab',name='HolySic',exact=True).first.click()
        await p.get_by_text('Giao diện & màu sắc' if vi else 'Look & Colours',exact=True).first.click()
        await tid('space-entry').click()
        await tap(tid('spaces-transfer'))
    try:
        await p.goto(BASE+'/seed')
        await p.evaluate("""([lang,key,book])=>{
          const p=JSON.parse(localStorage[PREF]||'{}');
          Object.assign(p,{language:lang,onboarded:true,profileName:'PRIVATE_PROFILE',launchAnimation:'off',
            resumeQueue:true,minimalHintSeen:true,themeMode:lang==='vi'?'dark':'light'});
          localStorage.setItem(PREF,JSON.stringify(p));localStorage.setItem(key,JSON.stringify(book))
        }""",[lang,KEY,BOOK])
        await p.goto(BASE)
        await tid('mini-player').wait_for()
        await settings()
        await capture('exchange')
        async with p.expect_download() as download:await tap(tid('spaces-export'))
        data=(await (await download.value).path()).read_bytes()
        assert b'PRIVATE' not in data and b'enabled' not in data and b'offerSleep' not in data and b'stopAfterQueue' not in data
        assert await book()==BOOK
        await pick(data.replace(b'"slot":0',b'"slot":10'))
        await p.get_by_text('Không đọc hoặc lưu được tệp.' if vi else 'Could not read or save this file.').wait_for()
        assert await book()==BOOK
        await pick(data)
        await tid('spaces-review').wait_for()
        await capture('review')
        assert 'Đêm khuya (2)' in await tid('spaces-review').inner_text()
        assert 'AirPlay' in await tid('spaces-review').inner_text()
        assert await tid('spaces-import-add').is_disabled()
        await tap(tid('spaces-import-cancel'))
        assert await book()==BOOK
        await pick(data)
        await tid('spaces-review').wait_for()
        toggle=p.get_by_label('Cho phép dùng phông hệ thống' if vi else 'Allow system font fallback',exact=True)
        await toggle.click()
        await tap(tid('spaces-import-add'))
        await tid('new-space').wait_for()
        await capture('added')
        result=await book()
        assert len(result['items'])==4 and len(result['rules'])==4
        assert result['manual']==BOOK['manual'] and result['rules'][:2]==BOOK['rules'] and result['items'][:2]==BOOK['items']
        imported=result['items'][2]
        assert 'signatureId' not in imported['visual'] and imported['visual']['signatureSnapshot']['accent']=='#F5B6A3'
        assert not result['rules'][2]['enabled'] and not result['rules'][3]['enabled'] and result['rules'][2]['target']==imported['id']
        assert await p.evaluate("!played.length&&now().cursor==='x2'&&now().positionSec===157")
        if lang=='vi':
            # A CSS text-size override changes row height on an already-mounted
            # panel. Drag within slot #2, then restore with the accessible arrow.
            await tap(tid('space-rules'))
            await capture('priority')
            first=tid('rule-0')
            await first.evaluate('el=>el.scrollIntoView({block:"start",behavior:"instant"})')
            await p.wait_for_timeout(250)
            box=await first.bounding_box()
            assert box and box['height']>=100,box
            x=box['x']-22;y=box['y']+16
            await p.mouse.move(x,y)
            await p.mouse.down()
            await p.mouse.move(x,y+(box['height']*1.24),steps=12)
            await p.mouse.up()
            await p.wait_for_function("k=>JSON.parse(localStorage[k]).revision>8",arg=KEY)
            after=await book()
            assert after['rules']==[result['rules'][1],result['rules'][0],*result['rules'][2:]],after
            await b('Đưa lên Đêm khuya','Move up Đêm khuya').click()
            await p.wait_for_function("k=>JSON.parse(localStorage[k]).revision>9",arg=KEY)
            assert (await book())['rules']==result['rules']
        await p.reload()
        await tid('home-space').click()
        await b('Quản lý','Manage').click()
        await b('Sửa Đêm khuya (2)','Edit Đêm khuya (2)').click()
        await tid('space-field-signatureId').wait_for()
        assert ('Bản chụp đã nhập' if vi else 'Imported snapshot') in await tid('space-field-signatureId').inner_text()
        await tid('space-field-signatureId').click()
        await b('Kế thừa','Inherit').click()
        await tid('space-save').click()
        await tid('new-space').wait_for()
        updated=await book()
        assert 'signatureSnapshot' not in updated['items'][2]['visual']
        assert updated['manual']==BOOK['manual']
        await tap(tid('spaces-transfer'));await pick(data)
        await tid('spaces-review').wait_for()
        await toggle.click()
        changed={**updated,'revision':updated['revision']+1,'shortcut':False}
        await p.evaluate("([k,v])=>localStorage.setItem(k,JSON.stringify(v))",[KEY,changed])
        await tap(tid('spaces-import-add'))
        await b('Đọc lại','Reload').wait_for()
        assert await book()==changed
        # A blank destination must retain its defaults, not the source selection.
        await p.goto(BASE+'/seed')
        await p.evaluate("k=>localStorage.removeItem(k)",KEY)
        await p.goto(BASE)
        await tid('mini-player').wait_for()
        await settings()
        assert await tid('spaces-export').count()==0
        await pick(data)
        await tid('spaces-review').wait_for()
        await toggle.click()
        await tap(tid('spaces-import-add'))
        await tid('new-space').wait_for()
        fresh=await book()
        assert fresh['manual']=={'id':None} and not fresh['shortcut']
        assert len(fresh['rules'])==2 and not any(row['enabled'] for row in fresh['rules'])
        assert fresh['items'][0]['name']=='Đêm khuya' and fresh['rules'][0]['port']=='AirPlay'
        assert fresh['rules'][0]['target']==fresh['items'][0]['id']!='PRIVATE_SPACE'
        await tap(tid('space-rules'))
        await capture('rules')
        if width==320:
            for row in [tid('rule-0'),tid('rule-1')]:
                texts=await row.evaluate("""r=>Array.from(r.querySelectorAll('[dir="auto"]'),n=>[n.clientHeight,n.scrollHeight,n.innerText])""")
                assert len(texts)>=3 and all(h+1>=sh for h,sh,_ in texts),texts
        await p.reload()
        await tid('mini-player').wait_for()
        assert await book()==fresh and not await tid('home-space').count()
        assert await p.evaluate("!played.length&&now().cursor==='x2'&&now().positionSec===157")
        assert not errors, errors
        print('PASS G7 export, validation, review, copy, reload, stale import, no playback',lang,width,flush=True)
    except Exception:
        await capture('failure')
        print((await p.locator('body').inner_text())[-780:],errors,flush=True)
        raise
    finally:await c.close()
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for code in args.only or ['vi390','vi320','en390','en320']:
                await run(b,code[:2],int(code[2:]))
        finally:await b.close()
if __name__=='__main__':asyncio.run(main())
