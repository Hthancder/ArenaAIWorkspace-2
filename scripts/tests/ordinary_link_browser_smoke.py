"""Real ordinary Search link UI with controlled native fetch responses; no external requests.
Run: python scripts/tests/ordinary_link_browser_smoke.py <Expo export directory> [--chromium binary]
"""
import argparse,asyncio,json,mimetypes,re
from pathlib import Path
from urllib.parse import parse_qs,urlsplit,unquote
from playwright.async_api import async_playwright
LIB='@holysic/playlists_v1';PREF='@holysic/preferences_v1';PLAYER='@holysic/playback_session_v1'
A,B,SONG='920401','920402','920403'
def link(id,kind='album'):return 'https://music.apple.com/vn/'+kind+'/public-fixture/'+id
async def test(root,exe):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=exe,args=['--disable-dev-shm-usage'])
        ctx=await b.new_context(viewport={'width':420,'height':900},service_workers='block')
        p=await ctx.new_page();p.set_default_timeout(10000);held=asyncio.Event();release=asyncio.Event();returned=asyncio.Event();calls=[];music_attempts=[]
        await p.add_init_script("""if(!localStorage.getItem('music-link-seeded')){
          localStorage.setItem('@holysic/preferences_v1',JSON.stringify({blacklist:{artists:[],tracks:[{id:'itunes-920403',title:'Blocked public song',artist:'Public Artist'}]}}));
          localStorage.setItem('@holysic/playlists_v1',JSON.stringify([]));localStorage.setItem('music-link-seeded','1')};
          window.musicPlayStarts=0;const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.musicPlayStarts++;return play.apply(this,arguments)};
          const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.denyPlaylist&&k==='@holysic/playlists_v1')throw new DOMException('Full','QuotaExceededError');return set.call(this,k,v)};""")
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname=='holysic.test':
                f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
                return await r.fulfill(status=404,body='')
            if u.hostname=='itunes.apple.com' and u.path=='/lookup':
                id=parse_qs(u.query).get('id',[''])[0]
                if id in (A,B,SONG):
                    calls.append(id)
                    if id==A:held.set();await release.wait()
                    title='Obsolete album' if id==A else 'Accepted album'
                    rows=[] if id==SONG else [dict(wrapperType='collection',collectionId=int(id),collectionName=title,artistName='Public Artist')]
                    for sid,name in ([(int(SONG),'Blocked public song')] if id==SONG else [(int(id)*10+i, title+' track '+str(i)) for i in (1,2)]):
                        rows.append(dict(wrapperType='track',kind='song',trackId=sid,trackName=name,artistName='Public Artist',trackTimeMillis=180000,
                            collectionName=title,previewUrl='https://media.invalid/should-never-play.m4a'))
                    await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'resultCount':len(rows),'results':rows})
                    if id==A:returned.set()
                    return
            if u.hostname=='media.invalid':music_attempts.append(r.request.url)
            await r.abort()
        await ctx.route('**/*',route)
        try:
            await p.goto('https://holysic.test/');await p.get_by_text('Bỏ qua',exact=True).click();await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
            inp=p.get_by_test_id('music-search-input');act=p.get_by_test_id('music-link-open')
            async def snapshot():return await p.evaluate("ks=>ks.map(k=>localStorage.getItem(k))",[LIB,PLAYER])
            before=await snapshot()
            await inp.fill(link(A));await act.click();await asyncio.wait_for(held.wait(),8)
            await inp.fill(link(B));release.set();await asyncio.wait_for(returned.wait(),8)
            # Let the actual resolver handle the response, then verify no navigation, player or write.
            await p.wait_for_timeout(300)
            assert await inp.input_value()==link(B) and await act.is_visible()
            assert await snapshot()==before and not await p.get_by_text('Obsolete album',exact=True).filter(visible=True).count()
            await inp.fill(link(SONG,'song'));await act.click()
            await p.get_by_text('Bài này đã bị chặn.',exact=True).wait_for()
            assert await inp.input_value()==link(SONG,'song') and await p.evaluate('window.musicPlayStarts')==0 and not music_attempts
            assert await snapshot()==before
            await p.evaluate('window.denyPlaylist=true');await inp.fill(link(B));await act.click()
            await p.get_by_text(re.compile('Chưa lưu được playlist|Không mở được liên kết')).wait_for()
            assert await inp.input_value()==link(B) and await act.is_visible() and await snapshot()==before
            await p.evaluate('window.denyPlaylist=false');await act.click()
            await p.wait_for_function("k=>JSON.parse(localStorage.getItem(k)||'[]').length===1",arg=LIB)
            # Navigation is allowed only for the successfully committed album.
            await p.get_by_text('Accepted album',exact=True).filter(visible=True).first.wait_for()
            # The collection's options sheet also handles albums and tags.
            await p.get_by_role('button',name=re.compile('^Tuỳ chọn( playlist)?$')).click()
            await p.get_by_label('Xoá playlist',exact=True).wait_for()
            saved=await p.evaluate('k=>JSON.parse(localStorage.getItem(k))',LIB);assert len(saved)==1 and saved[0]['name']=='Accepted album'
            assert saved[0]['trackIds']==['itunes-9204021','itunes-9204022']
            assert calls==[A,SONG,B,B] and not music_attempts and await p.evaluate('window.musicPlayStarts')==0,calls
            print('PASS real Search: replacing held Apple album link caused no stale player, navigation or playlist; blocked song never played; failed durable save retained input, explicit retry created one correctly ordered album and opened it.')
        finally:release.set();await ctx.close();await b.close()
if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('export',type=Path);ap.add_argument('--chromium');a=ap.parse_args();asyncio.run(test(a.export.resolve(),a.chromium))
