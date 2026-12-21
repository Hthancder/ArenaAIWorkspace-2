"""Use the real offline lyrics settings and disposable synthetic storage; no provider requests."""
import argparse, asyncio, json
from pathlib import Path
from playwright.async_api import async_playwright,expect
from liquid_smoke import open_player

INDEX='@holysic/lyrics_index_v1'
PREFIX='@holysic/lyrics_v1/'
SIDECAR='[00:00.00]Mưa một chiều không xa\n[00:40.00]Bên kia hồ\n[01:15.00]Hẹn gặp nhau'
def record(kind,rev):
 return dict(kind=kind,provider='User' if kind=='override' else 'LRCLIB',synced=True,lines=1,fp='fixture||1',savedAt=rev,bodyId=f'probe/rev-{rev}')
SAVED={'fixture-saved':record('saved',101),'fixture-override':record('override',102),'fixture-no-lyrics':dict(record('none',103),bodyId=None)}
BODIES={PREFIX+r['bodyId']:json.dumps(dict(trackId=k,provider=r['provider'],synced=True,lines=[{'time':0,'text':('Tự chỉnh' if r['kind']=='override' else 'Bản tra ngoại tuyến')}])) for k,r in SAVED.items() if r['bodyId']}
SEED={INDEX:json.dumps(SAVED),**BODIES}
INIT=f"for(const [k,v] of Object.entries({json.dumps(SEED)})){{localStorage.setItem(k,v);}}"

async def exercise(b,a):
 p,errors=await open_player(b,a.web.resolve(),a.out,a.width,'reduce',sidecar=SIDECAR,
    preferences=dict(playerStyle='FLAGSHIP',onboarded=True,musicVideo=False,
                     themeMode='light' if a.width==320 else 'dark'),
    offline_fixture=True,init_script=INIT)
 p.set_default_timeout(7800)
 if a.landscape:await p.set_viewport_size({'width':568,'height':320})
 def t(s):return p.get_by_test_id(s)
 def by(s):return p.get_by_label(s,exact=True).last
 async def shot(name):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.get_by_text('Đã cập nhật HolySic',exact=False).first.wait_for(state='hidden',timeout=6000)
   await p.screenshot(path=a.out/f'{name}.png')
 async def top(e):
  return await e.evaluate('e=>{const f=e.closest(\'[data-testid="settings-scroll"]\');const r=e.getBoundingClientRect();return Math.round(r.top-(f?.getBoundingClientRect().top??0)+(f?.scrollTop??0));}')
 async def stored():
  return await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',INDEX)
 async def bodies():
  return await p.evaluate('keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)]))',list(BODIES))
 async def ye(key, name=None):
  await p.get_by_placeholder('Tìm cài đặt').fill(key)
  row=t('setting-row-lyrics')
  if name:await expect(row).to_contain_text(name)
  await row.press('Enter')
 async def same_audio():
  assert await p.evaluate('music===originalMusic&&!music.paused&&starts===startCount')
 try:
  await by('Thu nhỏ trình phát').click()
  await p.get_by_role('tab',name='HolySic',exact=True).click()
  await ye('lời')
  assert await stored()==SAVED
  if a.before:
   before=p.get_by_text('Tự lưu lời cho bài offline',exact=True)
   print('R90 fallback switches and offline row Y:',await p.get_by_role('switch').count(),await top(before))
   await before.scroll_into_view_if_needed()
   await shot('lyrics-offline-before')
   await p.get_by_text('Xoá',exact=True).last.click()
   await expect(p.get_by_text('Đã xoá lời offline của 1 bài',exact=True).last).to_be_visible()
   assert 'fixture-saved' not in await stored() and (await bodies())[PREFIX+'probe/rev-101'] is None
   assert not await p.get_by_role('dialog').count()
   await same_audio()
   print('R90 fallback reproduced: generic Xoá one tap deletes saved index/body immediately; no review')
   return

  source=t('settings-lyrics-sources')
  provider=p.get_by_label('LRCLib',exact=True)
  await expect(source).to_have_attribute('aria-expanded','false')
  await expect(provider).to_have_count(0)
  print('R90 revised switches and offline row Y:',await p.get_by_role('switch').count(),await top(t('settings-offline-lyrics-card')))
  action=t('settings-lyrics-clear-review')
  await action.press('Tab')
  await p.keyboard.press('Shift+Tab')
  await expect(action).to_be_focused()
  target=await action.bounding_box()
  dock=await t('app-bottom-dock').bounding_box()
  assert target['height']>=44 and target['y']+target['height']<=dock['y']+1,(target,dock)
  await shot('lyrics-offline-after')
  await action.press('Enter')
  dialog=p.get_by_role('dialog')
  await expect(dialog).to_be_visible()
  await expect(dialog.get_by_text('Dọn 1 bản lời tự lưu?',exact=True)).to_be_visible()
  assert await stored()==SAVED and await bodies()==BODIES
  await shot('lyrics-offline-review')
  await p.keyboard.press('Escape')
  await expect(dialog).to_have_count(0)
  await expect(action).to_be_focused()
  assert await stored()==SAVED and await bodies()==BODIES
  await action.press('Enter')
  await expect(dialog).to_be_visible()
  revised={**SAVED,'fixture-new':record('saved',104)}
  await p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[INDEX,revised])
  await t('settings-lyrics-clear-confirm').press('Enter')
  await expect(dialog.get_by_text('Lời tự lưu vừa thay đổi. Hãy xem lại số bản.',exact=True)).to_be_visible()
  assert await stored()==revised and await bodies()==BODIES
  await expect(dialog.get_by_text('Dọn 2 bản lời tự lưu?',exact=True)).to_be_visible()
  await t('settings-lyrics-clear-confirm').press('Enter')
  await expect(dialog).to_have_count(0)
  await expect(t('settings-offline-lyrics-card')).to_be_focused()
  assert await stored()=={k:v for k,v in SAVED.items() if v['kind']!='saved'}
  assert await bodies()=={**BODIES,PREFIX+'probe/rev-101':None}
  await same_audio()
  await t('settings-back').press('Enter')
  await ye('LRCLIB','Nguồn lời')
  await expect(source).to_have_attribute('aria-expanded','true')
  await expect(provider).to_be_checked()
  await provider.press('Space')
  await expect(provider).not_to_be_checked()
  await provider.press('Space')
  await expect(provider).to_be_checked()
  zing=p.get_by_label('Zing MP3',exact=True)
  await expect(p.get_by_text('Chỉ chạy trong bản cài. Lựa chọn này vẫn được lưu.',exact=True)).to_be_visible()
  await expect(zing).to_be_checked()
  await zing.press('Space')
  await expect(zing).not_to_be_checked()
  await p.wait_for_function("JSON.parse(localStorage.getItem('@holysic/preferences_v1')).lyricsSources.zing===false")
  await zing.press('Space')
  await expect(zing).to_be_checked()
  await t('mini-player').click()
  await by('Lời nhạc').click()
  await p.get_by_text('Mưa một chiều không xa',exact=False).last.wait_for()
  await same_audio()
  assert not errors,errors
  print('R90: fewer default source switches; search restores direct access; keyboard cancel/focus; stale review no write; confirms exact cache only; override, sidecar and same decoder preserved')
 finally:await p.context.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
  try:await exercise(b,a)
  finally:await b.close()
if __name__=='__main__':
 q=argparse.ArgumentParser()
 q.add_argument('web',type=Path);q.add_argument('--chromium',required=True)
 q.add_argument('--out',type=Path);q.add_argument('--before',action='store_true')
 q.add_argument('--width',type=int,default=320);q.add_argument('--landscape',action='store_true')
 asyncio.run(main(q.parse_args()))
