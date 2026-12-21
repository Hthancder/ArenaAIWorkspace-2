"""Actual R44 compact Lyrics UI, keyboard, timing and fullscreen reading.
python scripts/tests/lyrics_tools44_smoke.py WEB_EXPORT OUT --chromium BIN [--cases compact width text]
"""
import argparse,asyncio
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player
from full_cover38_smoke import enter_cover

SIDE='[00:02]<00:02>Nắng bên thềm<00:07>\n[00:11]{agent:v1}<00:11>Mặt nước còn dịu<00:17.25>\n[00:12]{agent:v2}{bg}<00:12>Bóng mây trên đồi<00:21.40>'

async def exercise(b,a,case):
    width=500 if case=='width' else 390 if case=='phone' else 320
    p,errors=await open_player(b,a.root.resolve(),a.out,width,'day',sidecar=SIDE,has_touch=True,preferences={
        'playerStyle':'FLAGSHIP','fullCoverEffect':'both',
        'playerLooks':{'global':{'ending':True,'vocalTail':'curtain','coverEnd':'iris'}},
    })
    p.set_default_timeout(15000)
    t=p.get_by_test_id
    label=lambda x:p.get_by_label(x,exact=True).last
    lyrics=t('lyrics-page')
    find=t('lyrics-find-open')
    read=t('lyrics-reader-toggle')
    tools=t('lyrics-tools-toggle')
    tray=t('lyrics-tools-tray')
    style=t('lyrics-style-open')
    coda=t('lyrics-curtain')
    fullCoda=t('full-lyric-curtain')
    transport=label('Tạm dừng')
    async def at(sec):
        await p.evaluate('s=>music.currentTime=s',sec)
        await p.wait_for_timeout(460)
    async def shot(mark):
        assert not errors,errors
        await p.screenshot(path=a.out/f'{case}-{width}-{mark}.png',timeout=13000)
    async def faded_without_moving():
        assert await p.evaluate('!music.paused&&music===originalMusic&&starts===startCount')
    async def accessible_and_inside(loc):
        await expect(loc).to_be_visible()
        box=await loc.bounding_box()
        w=await p.evaluate('innerWidth')
        assert box and box['x']>=-1 and box['x']+box['width']<=w+1,box

    try:
      await label('Lời nhạc').click()
      await lyrics.wait_for()
      await p.evaluate('music.playbackRate=.25')
      await at(14)
      assert not await coda.count()
      if case=='width':
          # On a wide toolbar there is no mandatory extra tap for these controls.
          assert not await tools.count()
          await accessible_and_inside(label('Chỉnh lệch lời'))
          await accessible_and_inside(style)
          await accessible_and_inside(find)
          await shot('wide-original')
      else:
          await accessible_and_inside(tools)
          stable=await lyrics.bounding_box()
          player_y=(await transport.bounding_box())['y']
          async def unobscured():
              verse=await lyrics.bounding_box()
              panel=await tray.bounding_box()
              assert verse['height']>85 and verse['y']>=panel['y']+panel['height']-1,(verse,panel)
              assert abs(verse['y']+verse['height']-stable['y']-stable['height'])<1
              assert abs((await transport.bounding_box())['y']-player_y)<1
              if case!='text':assert panel['height']<=60,panel
          await tools.press('Enter')
          await expect(tools).to_have_attribute('aria-expanded','true')
          await accessible_and_inside(find)
          await accessible_and_inside(read)
          await accessible_and_inside(tray)
          await unobscured()
          await style.focus()
          if case=='text':
              # Scale real text only, not the entire viewport. This is not a
              # claim to have exercised iPhone Dynamic Type or VoiceOver.
              await tray.evaluate("""el=>{
                for (const n of el.querySelectorAll('[dir=auto]')){
                  if(n.children.length||!n.textContent.trim()||getComputedStyle(n).fontFamily.includes('Ionicons'))continue;
                  n.style.fontSize=parseFloat(getComputedStyle(n).fontSize)*2+'px';
                }
              }""")
          else:
              # Old R43 closes even with keyboard focus on a real option.
              await p.wait_for_timeout(6450)
          assert await style.evaluate('el=>document.activeElement===el')
          await accessible_and_inside(style)
          await accessible_and_inside(label('Chỉnh lệch lời'))
          await accessible_and_inside(transport)
          tb,controls=await tray.bounding_box(),await transport.bounding_box()
          assert tb['y']+tb['height']<=controls['y']-1,(tb,controls)
          await unobscured()
          await shot('disclosed')
          await style.press('Escape')
          await expect(tools).to_have_attribute('aria-expanded','false')
          assert await tools.evaluate('e=>document.activeElement===e')
          await expect(tray).to_have_count(0)
          assert await lyrics.bounding_box()==stable
          await tools.click()
          await label('Chỉnh lệch lời').click()
          await expect(tray).to_have_count(0)
          await expect(label('Đóng chỉnh lệch')).to_be_visible(timeout=6000)
          await label('Đóng chỉnh lệch').click()
          await tools.click()
          await find.click()
          await expect(tray).to_have_count(0)
          await label('Đóng tìm trong lời').click()
          await faded_without_moving()
      await at(26)
      await expect(coda).to_be_visible()
      await coda.tap()
      await expect(coda).to_have_count(0)
      await expect(lyrics).to_be_visible()
      await label('Lời nhạc').tap()
      await enter_cover(p)
      await t('full-subtitles').wait_for()
      await expect(fullCoda).to_have_count(0)
      await faded_without_moving()
      await expect(t('full-held-lyric')).to_have_text('Mặt nước còn dịu')
      await expect(t('full-subtitles').get_by_role('button',name='Câu cuối: Mặt nước còn dịu')).to_be_visible()
      await shot('after-restore')
      if case!='width':
          await p.set_viewport_size(dict(width=568,height=320))
          await expect(fullCoda).to_have_count(0)
          await faded_without_moving()
          await shot('landscape-read')
      await at(10)
      await expect(fullCoda).to_have_count(0)
      await at(26)
      await expect(fullCoda).to_be_visible()
      await fullCoda.tap()
      await expect(t('full-held-lyric')).to_be_visible()
      if case!='width':await p.set_viewport_size(dict(width=320,height=568))
      if not await label('Thu nhỏ').is_visible():
          await p.touchscreen.tap(width-8,90)
      await label('Thu nhỏ').tap()
      await expect(t('full-subtitles')).to_have_count(0)
      await label('Lời nhạc').tap()
      await expect(lyrics).to_be_visible()
      await expect(coda).to_have_count(0)
      await faded_without_moving()
      print('PASS',case,width,'accessible persistent tools, unobscured lyrics with stable transport, same audio and read choice across surfaces, seek resets',flush=True)
    except:
      await p.screenshot(path=a.out/f'{case}-{width}-failure.png',timeout=12000)
      print('FAIL',case,errors,(await p.locator('body').inner_text())[-900:],flush=True)
      raise
    finally:await p.close()

async def main(a):
    a.out.mkdir(parents=True,exist_ok=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-gpu','--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
        for case in a.cases:await exercise(b,a,case)
        await b.close()

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('root',type=Path);p.add_argument('out',type=Path);p.add_argument('--chromium',required=True)
    p.add_argument('--cases',nargs='+',default=['compact','phone','width','text'])
    asyncio.run(main(p.parse_args()))
