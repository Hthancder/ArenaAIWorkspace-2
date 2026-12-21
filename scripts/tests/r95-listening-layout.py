"""R95 focused app journeys: real local WAV and exact stored listening identity."""
import argparse,asyncio,json,re
from pathlib import Path
from playwright.async_api import async_playwright,expect
from library_download_continuity_smoke import SCALE
import player_fixture61 as f

BASE=f.SEED
ID='r95-list-0'
NAME='Một tối nhiều gió'
EXTRA="""
  prefs.themeMode=THEME;prefs.motionFx='off';prefs.musicVideo=false;
  queue[3].album='Bản phòng thu';queue[3].releaseYear=2024;
  queue[4].album='Sân khấu';queue[4].releaseYear=2012;
  if(AMBIGUOUS){prefs.showMiniLyricsTicker=true;queue[4].artist=queue[3].artist;queue[4].artworkUrl=queue[3].artworkUrl;}

  put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
      firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
  put('playlists',Array.from({length:12},(_,i)=>({
    id:'r95-list-'+i,name:i===0?'Một tối nhiều gió':'Những đêm không ngủ dành cho những ngày về muộn · '+(i===1?'Phòng thu':i===2?'Sân khấu':'Bản '+i),
    creator:'Ngân Hà',createdAt:Date.now()-i*1000,updatedAt:Date.now()-i*1000,
    description:'Một chỗ để quay lại những đoạn nghe đáng nhớ.',tracks:i===0?queue.slice(3):[],
    trackIds:i===0?queue.slice(3).map(t=>t.id):[],
  })));
  put('preferences',prefs);
"""
class Size:
 def __init__(self,b,w,h):self.b=b;self.w=w;self.h=h
 async def new_context(self,**kw):
  return await self.b.new_context(**{**kw,'viewport':{'width':self.w,'height':self.h},'reduced_motion':'reduce'})

BOX="""e=>{
 const r=e.getBoundingClientRect(),a=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
 return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height),e.contains(a)];
}"""
async def test(b,a):
 x=EXTRA.replace('THEME',repr(a.theme)).replace('AMBIGUOUS','true' if a.case=='mini' else 'false')
 f.SEED=BASE.replace("  put('preferences',prefs);",x)
 ctx,p,errors=await f.player(Size(b,a.width,a.height),a.web,a.width,timeout=23000)
 p.set_default_timeout(9500)
 def tag(s):return p.get_by_test_id(s)
 def named(s):return p.get_by_role('button',name=s,exact=True).filter(visible=True).last
 def by(s):return p.get_by_label(s,exact=True).filter(visible=True).last
 async def shot(s):
  if a.out:
   a.out.mkdir(parents=True,exist_ok=True)
   await p.wait_for_timeout(210)
   await p.screenshot(path=a.out/f'{s}.png',animations='disabled')
 async def measure(label,**elements):
  obj={k:await v.evaluate(BOX) for k,v in elements.items() if await v.count()}
  print('R95_GEOM',label,json.dumps(obj),flush=True)
  return obj
 async def same(order=True):
  assert await p.evaluate('original===song&&!song.paused&&starts===count')
  if order:assert await p.evaluate("JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(x=>x.id).join(',')===queueAtStart")
  assert not errors,errors
 await p.evaluate("""()=>{
  window.original=song;window.count=starts;
  window.queueAtStart=JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(x=>x.id).join(',');
 }""")
 try:
  if a.case=='mini':
   await by('Thu nhỏ trình phát').press('Enter')
   mini=tag('mini-player')
   await expect(tag('mini-caption')).to_contain_text('Cơn gió qua thềm')
   await shot('mini-studio')
   expected=tag('mini-edition')
   if a.before:await expect(expected).to_have_count(0)
   else:await expect(expected).to_have_text('2024')
   await mini.get_by_role('button',name='Bài tiếp',exact=True).tap()
   await p.wait_for_function('song!==original&&!song.paused')
   await expect(tag('mini-caption')).not_to_contain_text('Cơn gió qua thềm')
   if not a.before:await expect(expected).to_have_text('2012')
   await shot('mini-live')
   await tag('mini-player-open').press('Enter')
   await by('Thu nhỏ trình phát').wait_for()
   if not a.before:await expect(tag('player-current-edition')).to_contain_text('2012')
   assert await p.evaluate("JSON.parse(localStorage['@holysic/playback_session_v1']).index===4")
   assert not errors,errors
   print('R95_PASS mini',a.width,a.height,a.theme,a.before,flush=True)
   return
  if a.case=='jukebox':
   await by('Hàng chờ').tap()
   await tag('queue-options').tap()
   await tag('queue-jukebox').tap()
   pane=tag('jb-pane')
   await expect(pane).to_be_visible()
   await shot('jukebox')
   first=tag('jb-choose-first')
   second=tag('jb-choose-second')
   settings=tag('jb-settings-toggle')
   g=await measure('jukebox',first=first,second=second,settings=settings)
   if not a.before and a.width>=500:assert g['first'][1]<140,g
   await first.tap()
   await tag('jb-source-downloads').tap()
   await expect(tag('jb-source-row-0')).to_be_visible()
   await shot('jukebox-choices')
   await measure('jukebox-choices',row=tag('jb-source-row-0'))
   if a.before:
    await same()
    return
   await p.get_by_role('button',name=re.compile(r'^Nắng cuối ngày.*Bản phòng thu')).last.press('Enter')
   await expect(pane).to_be_visible()
   await second.tap()
   await tag('jb-source-playlists').press('Enter')
   await by('Tìm playlist').fill('mot toi')
   opener=tag('jb-source-row-0')
   await opener.press('Enter')
   await expect(tag('jb-current-playlist')).to_contain_text(NAME)
   await p.keyboard.press('Escape')
   await expect(tag('jb-current-playlist')).to_have_count(0)
   await expect(by('Tìm playlist')).to_have_value('mot toi')
   await expect(opener).to_be_focused()
   await opener.press('Enter')
   await p.get_by_role('button',name=re.compile(r'^Nắng cuối ngày.*Sân khấu')).last.press('Enter')
   await expect(pane).to_be_visible()
   await same()
   await tag('jb-quiet').press('Enter',timeout=16000)
   await p.wait_for_function('original.paused')
   await tag('jb-preview').press('Enter')
   await tag('jb-stop').wait_for()
   await p.wait_for_function('song!==original&&!song.paused',timeout=12000)
   await shot('jukebox-audition')
   await tag('jb-stop').press('Enter')
   await tag('jb-resume-original').press('Enter')
   await p.wait_for_function('song===original&&!original.paused')
   assert await p.evaluate("JSON.parse(localStorage['@holysic/playback_session_v1']).queue.map(t=>t.id).join(',')===queueAtStart")
   assert not errors,errors
   print('R95_PASS jukebox',a.width,a.height,a.theme,a.large,flush=True)
   return
  if a.case=='lyrics':
   await by('Tuỳ chọn bài hát').tap()
   await named('Bài hát…').tap()
   await named('Lời bài hát…').tap()
   tab=p.get_by_role('tab',name='Tìm lời',exact=True)
   text=p.get_by_role('textbox',name='Tìm lời',exact=True)
   await expect(tab).to_be_visible()
   await shot('lyrics-find')
   d=await measure('lyrics-find',tab=tab,field=text,find=tag('lyrics-online-search'),
     manage=tag('lyrics-manage'),offline=tag('lyrics-find-offline'))
   if a.before:
    await p.get_by_role('tab',name='Soạn lời',exact=True).tap()
    await shot('lyrics-write')
    await same()
    return
   if a.width>=500:assert d['tab'][1]<120 and d['tab'][3]>=44 and d['offline'][-1],d
   await expect(tag('lyrics-current-source')).to_contain_text('Đã lưu trên máy')
   await expect(tag('lyrics-current-source')).not_to_contain_text('()')
   await expect(tag('lyrics-online-search')).to_have_count(0)
   before=await p.evaluate("localStorage['@holysic/lyrics_v1/itunes-nav61-3']")
   door=tag('lyrics-manage')
   await door.press('Enter')
   await expect(tag('lyrics-manage-actions')).to_be_visible()
   await shot('lyrics-manage')
   dialogs=[]
   async def cancel(d):dialogs.append(d.message);await d.dismiss()
   p.on('dialog',cancel)
   await tag('lyrics-restore-auto').press('Enter')
   assert dialogs and 'đúng bản thu' in dialogs[-1],dialogs
   assert await p.evaluate("localStorage['@holysic/lyrics_v1/itunes-nav61-3']")==before
   await p.keyboard.press('Escape')
   await expect(door).to_be_focused()
   await expect(tag('lyrics-manage-actions')).to_have_count(0)
   await tab.press('ArrowRight')
   await expect(tag('lyrics-mode-write')).to_be_focused()
   await expect(tag('lyrics-mode-write')).to_have_attribute('aria-selected','true')
   await shot('lyrics-write')
   await tag('lyrics-mode-write').press('ArrowRight')
   await expect(tag('lyrics-mode-sync')).to_have_attribute('aria-selected','true')
   await same()
   print('R95_PASS lyrics',a.width,a.height,a.theme,a.large,flush=True)
   return
  if a.case=='playlist':
   await by('Thu nhỏ trình phát').press('Enter')
   await p.get_by_role('tab',name='Thư viện',exact=True).tap()
   await named('Danh sách phát').tap()
   await by('Tuỳ chọn: '+NAME).tap()
   await by('Sửa playlist…').tap()
   name=by('Tên playlist')
   await expect(name).to_have_value(NAME)
   save=by('Lưu playlist')
   grip=p.get_by_label('Kéo để sắp xếp',exact=True).first
   await shot('editor')
   await measure('editor',name=name,save=save,first=grip)
   if a.before:
    await grip.scroll_into_view_if_needed()
    await shot('editor-order')
    await same()
    return
   info=tag('playlist-editor-tab-info');songs=tag('playlist-editor-tab-songs')
   await expect(info).to_have_attribute('aria-selected','true')
   await expect(grip).to_have_count(0)
   await name.fill(NAME+' · Mới')
   await by('Mô tả').fill('Giữ nháp xuyên hai phần.')
   await info.press('ArrowRight')
   await expect(songs).to_be_focused()
   await expect(name).to_have_count(0)
   await expect(grip).to_be_visible()
   await shot('editor-order')
   bounds=await measure('editor-order',first=grip,save=save)
   if a.width>=500 and not a.large:
    assert bounds['first'][-1] and bounds['first'][1]<a.height-64,bounds
   await grip.press('ArrowDown')
   await expect(p.get_by_label('Kéo để sắp xếp',exact=True).nth(1)).to_be_focused()
   await tag('playlist-editor-tab-songs').press('ArrowLeft')
   await expect(info).to_be_focused()
   await expect(name).to_have_value(NAME+' · Mới')
   await expect(by('Mô tả')).to_have_value('Giữ nháp xuyên hai phần.')
   raw="JSON.parse(localStorage['@holysic/playlists_v1']).find(p=>p.id==='r95-list-0')"
   assert await p.evaluate(raw+'.name')==NAME
   if a.large:
    await tag('playlist-editor-sheet').evaluate(SCALE)
    await shot('editor-info-large')
   await name.press('Escape')
   await expect(named('Bỏ thay đổi?')).to_be_visible()
   await p.keyboard.press('Escape')
   await expect(name).to_be_focused()
   await save.press('Enter')
   await expect(tag('playlist-editor-sheet')).to_have_count(0)
   picked=await p.evaluate(raw)
   assert picked['name']==NAME+' · Mới' and picked['description']=='Giữ nháp xuyên hai phần.'
   assert picked['trackIds'][:2]==['itunes-nav61-4','itunes-nav61-3'],picked['trackIds']
   await same()
   print('R95_PASS playlist',a.width,a.height,a.theme,a.large,flush=True)
   return
  if a.case=='picker':
   await by('Tuỳ chọn bài hát').tap()
   await named('Bài hát…').tap()
   await tag('track-shortcuts').get_by_role('button',name='Playlist',exact=True).tap()
   field=tag('playlist-add-name')
   await expect(field).to_be_visible()
   await shot('picker')
   d=await measure('picker',field=field,create=tag('playlist-add-create'),first=tag('playlist-add-row-'+ID),
     fourth=tag('playlist-add-row-r95-list-3'))
   if a.before:
    await field.fill('san khau')
    await expect(tag('playlist-add-row-r95-list-2')).to_be_visible()
    await shot('picker-filtered')
    await same()
    return
   await expect(tag('playlist-add-track-facts')).to_contain_text('2024')
   await expect(tag('playlist-add-qualifier-r95-list-2')).to_contain_text('Sân khấu')
   if a.width>=500:assert d['first'][1]<110,d
   await field.fill('san khau')
   await field.press('Enter')
   await expect(tag('playlist-add-row-r95-list-2')).to_be_visible()
   await expect(tag('playlist-add-row-r95-list-1')).to_have_count(0)
   key="JSON.parse(localStorage['@holysic/playlists_v1'])"
   assert await p.evaluate(key+'.length')==12
   await shot('picker-filtered')
   await tag('playlist-add-row-r95-list-2').press('Enter')
   await expect(field).to_have_count(0)
   setlist=await p.evaluate(key)
   assert [x for x in setlist if x['id']=='r95-list-2'][0]['trackIds']==['itunes-nav61-3']
   assert [x for x in setlist if x['id']=='r95-list-1'][0]['trackIds']==[]
   await same()
   print('R95_PASS picker',a.width,a.height,a.theme,a.large,flush=True)
   return
  if a.case=='queue':
   await by('Hàng chờ').tap()
   await tag('queue-tracks').wait_for()
   first=tag('queue-grip-4')
   await first.scroll_into_view_if_needed()
   await first.press('Enter')
   panel=tag('queue-move-menu')
   await expect(panel).to_be_visible()
   await shot('queue-move')
   d=await measure('queue-move',panel=panel,main=tag('queue-move-up'),tracks=tag('queue-tracks'))
   if a.before:
    await p.keyboard.press('Escape')
    await by('Tìm trong hàng chờ').press('Enter')
    await by('Tìm bài trong hàng chờ').fill('nang cuoi ngay')
    await shot('queue-find')
    await measure('queue-find',result=tag('queue-focused-match'),tracks=tag('queue-tracks'))
    await same()
    return
   if a.width>=500 and not a.large:
    assert d['tracks'][2]>260 and d['panel'][3]<104,d
   await tag('queue-move-down').press('Enter')
   await expect(tag('queue-row-5')).to_contain_text('Sân khấu')
   await same(order=False)
   await expect(panel).to_have_count(0)
   await tag('queue-row-undo').press('Enter')
   await expect(tag('queue-row-4')).to_contain_text('Sân khấu')
   await same()
   await by('Tìm trong hàng chờ').press('Enter')
   await by('Tìm bài trong hàng chờ').fill('nang cuoi ngay')
   await by('Kết quả tiếp theo').press('Enter')
   await expect(tag('queue-match-details')).to_contain_text('Sân khấu')
   await shot('queue-find')
   await measure('queue-find',result=tag('queue-focused-match'),tracks=tag('queue-tracks'))
   await by('Đóng tìm trong hàng chờ').press('Enter')
   await expect(by('Tìm trong hàng chờ')).to_be_focused()
   sw=p.get_by_role('switch',name='Trộn bài',exact=True).filter(visible=True).last
   await sw.press('Space')
   opener=tag('queue-show-order')
   await opener.press('Enter')
   await expect(tag('queue-play-order')).to_be_visible()
   await p.keyboard.press('Escape')
   await expect(opener).to_be_focused()
   await same()
   print('R95_PASS queue',a.width,a.height,a.theme,a.large,flush=True)
   return
 finally:await ctx.close()

async def main(a):
 async with async_playwright() as pw:
  b=await pw.chromium.launch(executable_path=str(a.chromium.resolve()),args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
  try:await test(b,a)
  finally:await b.close()
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('web',type=Path)
 p.add_argument('--chromium',type=Path,required=True)
 p.add_argument('--out',type=Path)
 p.add_argument('--case',required=True,choices=['playlist','picker','queue','lyrics','jukebox','mini'])
 p.add_argument('--width',type=int,default=568)
 p.add_argument('--height',type=int,default=320)
 p.add_argument('--theme',choices=['light','dark'],default='dark')
 p.add_argument('--before',action='store_true')
 p.add_argument('--large',action='store_true')
 a=p.parse_args();a.web=a.web.resolve()
 asyncio.run(main(a))
