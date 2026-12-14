"""D.4 local profile via the Settings header and system file chooser, no network."""
import argparse
import asyncio
import base64
import json
import mimetypes
import struct
import zlib
from pathlib import Path
from urllib.parse import urlsplit, unquote
from playwright.async_api import async_playwright

PREF='@holysic/preferences_v1'
PROFILE='@holysic/listener_profile_v1'
MARK='HS_PRIVATE_D3'
NAME='Minh 🐾'
SIGN='Mưa chiều 🎧 · Cà phê và nhạc jazz'
FIXTURE={'onboarded':True, 'language':'vi', 'profileName':NAME, 'themeMode':'dark', 'motionFx':'off'}

def synthetic_photo(centre=b'\x30\x86\xbd'):
    def chunk(tag, data):
        return struct.pack('>I',len(data))+tag+data+struct.pack('>I',zlib.crc32(tag+data))
    header=struct.pack('>2I5B',1200,800,8,2,0,0,0)
    pixels=b'\x00'+b'\xba\x4d\x40'*200+centre*800+b'\xf1\xda\x67'*200
    return (b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',header)+chunk(b'tEXt',b'Comment\x00'+MARK.encode())+
            chunk(b'IDAT',zlib.compress(pixels*800))+chunk(b'IEND',b''))

async def run(root, chromium, shots, before):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=chromium)
        page=await browser.new_page(viewport={'width':390,'height':844},service_workers='block')
        page.set_default_timeout(20000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        async def handle(route):
            u=urlsplit(route.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():
                    return await route.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            await route.abort()
        await page.route('**/*',handle)
        await page.add_init_script("""
          if (!sessionStorage.seeded) {
            localStorage.setItem('"""+PREF+"""',JSON.stringify("""+json.dumps(FIXTURE)+"""));
            sessionStorage.seeded='yes';
          }
          window.photoWrites=0;
          const orig=Storage.prototype.setItem;
          Storage.prototype.setItem=function(k,v) {
             if(k==='"""+PROFILE+"""') {
               if(window.reject) throw Error('Fixture write rejected');
               photoWrites++;
             }
             return orig.call(this,k,v);
          };
          window.artFiles=new Set();
          const create=URL.createObjectURL, release=URL.revokeObjectURL;
          URL.createObjectURL=function(data) {
            const uri=create.call(this,data);
            if(data.type?.startsWith('image/')) artFiles.add(uri);
            return uri;
          }
          URL.revokeObjectURL=function(uri){artFiles.delete(uri);return release.call(this,uri)}
        """)
        async def shot(name):
            if shots:
                shots.mkdir(exist_ok=True,parents=True)
                await page.wait_for_timeout(350)
                await page.screenshot(path=shots/(name+'.png'))
        async def read(key=PROFILE): return await page.evaluate('k=>JSON.parse(localStorage.getItem(k))',key)
        def button(name): return page.get_by_role('button',name=name,exact=True).last
        async def tap(name): await button(name).click()
        async def tab(name): await page.get_by_role('tab',name=name,exact=True).click()
        async def edit():
            await tap('Chỉnh hồ sơ')
            await page.get_by_label('Chữ ký',exact=True).wait_for()
        async def commit(name='Lưu'):
            await tap(name)
            await page.get_by_label('Chữ ký',exact=True).wait_for(state='hidden')
        async def pick(name, data):
            async with page.expect_file_chooser() as chooser:
                await tap(name)
            await (await chooser.value).set_files({'name':MARK+'.png','mimeType':'image/png','buffer':data})
        async def fill(text): await page.get_by_label('Chữ ký',exact=True).fill(text)
        try:
            await page.goto('https://holysic.test/')
            await tab('HolySic')
            await button('Thiết lập ban đầu').wait_for()
            if shots: await page.wait_for_timeout(5200)
            await shot('D4-header')
            if before: return
            await edit()
            await shot('D4-edit')
            assert await read() is None
            await fill('👨‍👩‍👧‍👦'*61)
            assert await button('Lưu').is_disabled()
            await fill('👨‍👩‍👧‍👦'*60)
            assert await button('Lưu').is_enabled()
            await fill(SIGN)
            await pick('Chọn ảnh',synthetic_photo())
            await button('Đổi ảnh').wait_for()
            assert await page.evaluate('artFiles.size===0')
            await page.set_viewport_size({'width':320,'height':568})
            await shot('D4-small')
            portrait=await page.get_by_test_id('hs-personal-portrait').last.bounding_box()
            for node in [portrait,await page.get_by_text(NAME,exact=True).last.bounding_box()]:
                assert node and abs(node['x']+node['width']/2-160)<2,node
            await page.set_viewport_size({'width':844,'height':390})
            assert await page.get_by_label('Chữ ký',exact=True).input_value()==SIGN
            await shot('D4-landscape')
            await page.set_viewport_size({'width':390,'height':844})
            await page.evaluate('window.reject=true')
            await tap('Lưu')
            await button('Thử lại').wait_for()
            assert await read() is None
            await shot('D4-failure')
            await page.evaluate('window.reject=false')
            await commit('Thử lại')
            await page.get_by_test_id('hs-personal-settings-signature').wait_for()
            record=await read()
            assert record['revision']==1 and not record['showHome'] and record['signature']==SIGN
            assert await page.evaluate('photoWrites===1')
            assert MARK.encode() not in base64.b64decode(record['photo'].split(',')[1])
            size=await page.evaluate("""async uri=>{const im=new Image();im.src=uri;await im.decode();
                const c=document.createElement('canvas'); c.width=im.width; c.height=im.height;
                const ctx=c.getContext('2d'); ctx.drawImage(im,0,0);
                return [im.width,im.height,ctx.getImageData(3,100,1,1).data[2],ctx.getImageData(im.width-3,100,1,1).data[2]]}""",record['photo'])
            assert size[:2]==[512,512] and min(size[2:])>170,size  # retained centre only
            assert MARK not in json.dumps(record)
            assert SIGN not in json.dumps(await read(PREF),ensure_ascii=False)
            assert (await read(PREF))['profileName']==NAME
            await shot('D4-saved')
            await tab('Trang chủ')
            assert not await page.get_by_test_id('hs-personal-home-signature').count()
            print('PASS D.4 crop 1200×800→512², remove metadata/temp URLs, 60 graphemes, reject and retry, Settings-only',flush=True)

            await page.reload()
            await tab('HolySic')
            await edit()
            await pick('Đổi ảnh',synthetic_photo(b'\xe8\x6a\x48'))
            await button('Đổi ảnh').wait_for()
            await commit()
            assert (await read())['photo']!=record['photo'] and (await read())['signature']==SIGN
            record=await read()
            await edit()
            await pick('Đổi ảnh',b'not-an-image')
            await page.get_by_text('Không dùng được ảnh này. Hãy chọn ảnh khác.',exact=True).wait_for()
            assert (await read())==record and await page.evaluate('artFiles.size===0')
            await page.get_by_role('checkbox',name='Hiện ở lời chào Trang chủ',exact=True).click()
            await commit()
            await tab('Trang chủ')
            await page.get_by_test_id('hs-personal-home-signature').wait_for()
            await shot('D4-home')
            assert (await read())['showHome']
            await page.reload()
            await page.get_by_test_id('hs-personal-home-signature').wait_for()
            await tab('HolySic')
            await edit()
            await tap('Xóa ảnh')
            await tap('Đóng')
            await tap('Tiếp tục sửa')
            await tap('Đóng')
            await tap('Bỏ thay đổi')
            assert (await read())['photo']==record['photo']
            await edit()
            await tap('Xóa ảnh')
            await commit()
            await page.reload()
            p=await read()
            assert p['signature']==SIGN and p['photo']=='' and p['showHome']
            assert (await read(PREF))['profileName']==NAME
            await page.get_by_test_id('hs-personal-home-signature').wait_for()
            await tab('HolySic')
            await edit()
            await fill('')
            await commit()
            await tab('Trang chủ')
            assert not await page.get_by_test_id('hs-personal-home-signature').count()
            assert not (await read())['showHome']
            print('PASS D.4 invalid image keeps old photo, Home explicit opt-in, discard/restore, photo-only delete, empty signature',flush=True)

            # Conflict with a second editor: retain the fresh photo and do not
            # silently publish an older signature. This draft may still be chosen.
            await tab('HolySic')
            await edit()
            await fill('Bản nháp')
            external={**await read(),'signature':'Bản khác','revision':99}
            await page.evaluate('([k,p])=>localStorage.setItem(k,JSON.stringify(p))',[PROFILE,external])
            await tap('Lưu')
            await page.get_by_text('Hồ sơ vừa thay đổi. Giữ bản nào?',exact=True).wait_for()
            assert await read()==external
            await page.get_by_text('Bản đang sửa',exact=True).click()
            await commit()
            assert (await read())['signature']=='Bản nháp'
            await page.wait_for_timeout(500)
            assert await button('Chỉnh hồ sơ').evaluate('e=>document.activeElement===e'),await page.evaluate('document.activeElement.outerHTML.slice(0,150)')
            print('PASS D.4 concurrent editor, same-field conflict, explicit choice, focus restored',flush=True)
            # Keyboard controls, English light mode, long name, large text and
            # a short viewport while the field is focused. This is not an OS keyboard.
            prefs={**(await read(PREF)),'themeMode':'light','language':'en','profileName':'A'*24,'motionFx':'off'}
            await page.evaluate('([k,p])=>localStorage.setItem(k,JSON.stringify(p))',[PREF,prefs])
            await page.set_viewport_size({'width':320,'height':568})
            await page.reload()
            await tab('HolySic')
            await button('Edit profile').focus()
            await page.keyboard.press('Enter')
            field=page.get_by_label('Signature',exact=True)
            await field.wait_for()
            await field.fill('Music on my mind.')
            # RN Web uses absolute px sizes. Double visible text without zooming
            # the shell or icons, and check actual control bounds, not CSS props.
            await page.evaluate("""() => {
              const nodes = [...document.querySelectorAll('textarea, div, span')]
                .filter(e=>[...e.childNodes].some(c=>c.nodeType===3 && c.data.trim() && !/^[\ue000-\uf8ff]+$/u.test(c.data)) || e.tagName==='TEXTAREA')
                .map(e=>[e,parseFloat(getComputedStyle(e).fontSize)]);
              nodes.forEach(([e,px])=>{e.style.fontSize=(px*2)+'px'; e.style.lineHeight='1.24';});
            }""")
            async def save_fits():
                box=await button('Save').bounding_box()
                assert box and box['x']>=0 and box['x']+box['width']<=page.viewport_size['width'] and box['y']>=0 and box['y']+box['height']<=page.viewport_size['height'],box
                assert await button('Save').evaluate('e=>e.scrollWidth<=e.clientWidth+1')
            await save_fits()
            for node in [button('Choose photo'), page.get_by_text('A'*24,exact=True).last]:
                b=await node.bounding_box()
                assert b and b['x']>=0 and b['x']+b['width']<=320,b
            await shot('D4-large')
            await field.focus()
            await page.set_viewport_size({'width':568,'height':240})
            await field.focus()
            await save_fits()
            await shot('D4-rotate')
            b=await field.bounding_box()
            assert b and b['y']<page.viewport_size['height'] and b['y']+b['height']>45,b
            await button('Save').focus()
            await page.keyboard.press('Enter')
            await field.wait_for(state='hidden')
            assert (await read())['signature']=='Music on my mind.'
            print('PASS D.4 light, EN, 320 wide, 2× CSS, focus/keyboard activation, rotate to 568×240',flush=True)
            assert not errors,errors
        except Exception:
            print(errors,(await page.locator('body').inner_text())[-700:])
            await shot('D4-error')
            raise
        finally:
            await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('root',type=Path)
    parser.add_argument('--chromium',required=True)
    parser.add_argument('--shots',type=Path)
    parser.add_argument('--before',action='store_true')
    args=parser.parse_args()
    asyncio.run(run(args.root.resolve(),args.chromium,args.shots,args.before))
