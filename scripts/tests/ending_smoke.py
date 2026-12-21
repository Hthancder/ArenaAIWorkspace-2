"""Expo export + Chromium. Import a real WAV with a timed LRC, then use the media clock."""
import asyncio,sys,mimetypes,json,os,re
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright
from lyrics_editor_integrity_smoke import HOST,FILENAME,TITLE,wav,ART
root=Path(sys.argv[1]).resolve()
async def run(browser,style,width=390,off=False,reduce=False):
    picker=style in ('PICKER','TINY','QUIET','SCOPES')
    multi=style in ('NEXT','SKIP','OVERLAP')
    copy=style in ('COPY_UNKNOWN','COPY_MEASURED')
    source_title='Sông trong đêm'
    source_file=ART+' - '+source_title+'.wav'
    if style=='TINY':width=320
    if style=='QUIET':reduce=True
    errors=[]
    p=await browser.new_page(viewport={'width':width,'height':844 if width>320 else 640},
        reduced_motion='reduce' if reduce else 'no-preference',service_workers='block')
    p.set_default_timeout(8500)
    p.on('pageerror',lambda e:errors.append(str(e)))
    prefs=dict(themeMode='dark',launchAnimation='off',musicVideo=False,language='vi',minimalHintSeen=True,autoPlaySimilar=False,
               playerStyle="CINEMATIC" if style in ("STUDIO","REPEAT","NEXT","SKIP","OVERLAP","SOLE") else 'TYPOGRAPHY' if style in ('STUDIO_LYRICS','NO_FFT','VERSE') else style,
               bitPerfect=style=='NO_FFT',playerLooks={'global':{'ending':not off}})
    on_lyrics=style in ('UNBOUNDED','UNCERTAIN','ONLY_FINALE','ONLY_LINE','SHORT','AUTODIM','DUAL','MARKER','EMPTY')
    if style in ('SOLE','OVERLAP'):prefs['crossfadeSec']=3
    if picker or on_lyrics or copy:
        prefs['playerStyle']='TYPOGRAPHY'
        prefs['playerLooks']['global'].update(vocalTail='reprise',coverEnd='iris')
        if style=='ONLY_FINALE':prefs['playerLooks']['global'].update(vocalTail='off')
        if style=='AUTODIM':prefs['playerLooks']['global'].update(coverEnd='auto',vocalTail='off')
        if style=='MARKER':prefs['lyricsOffsets']={'lf:'+FILENAME:300}
        if style=='ONLY_LINE':prefs['playerLooks']['global'].update(vocalTail='line',coverEnd='off')
    if copy:
        # Parsed-only offline data, no raw editText. Match the actual parser's
        # display fallback and a second control with a measured terminal tag.
        measured=style=='COPY_MEASURED'
        source_id='lf:'+source_file
        prefs['lyricsOffsets']={source_id:300,'lf:'+FILENAME:-100}
        src=dict(provider='LRCLIB',trackId=source_id,synced=True,wordSynced=True,lines=[
            dict(id='line-0-80.00',startSec=80,endSec=83 if measured else 86, endEstimated=not measured,
                text='Chờ anh',words=[dict(text='Chờ',startSec=80,endSec=81),dict(text='anh',startSec=81,endSec=83 if measured else 81.45)])])
        fixture={'@holysic/lyrics_index_v1':{source_id:dict(kind='saved',provider='LRCLIB',synced=True,lines=1,fp='test',savedAt=1)},
                 '@holysic/lyrics_v1/'+source_id:src}
        await p.add_init_script('for(const [k,v] of Object.entries('+json.dumps(fixture)+'))if(!localStorage.getItem(k))localStorage.setItem(k,JSON.stringify(v));')
    await p.add_init_script("if(!localStorage.getItem('@holysic/preferences_v1'))localStorage.setItem('@holysic/preferences_v1',"+json.dumps(json.dumps(prefs))+");const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(this.src.startsWith('blob:'))window.music=this;return play.apply(this,arguments)}")
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        await r.abort()
    async def shot(tag):
        if os.getenv('SHOT_DIR'):await p.screenshot(path=str(Path(os.environ['SHOT_DIR'])/(tag+'.png')))
    async def at(t):
        await p.evaluate('t=>music.currentTime=t',t)
        await p.wait_for_timeout(520)
    try:
        await p.route('**/*',route)
        await p.goto(HOST)
        await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_role('tab',name='Thư viện',exact=True).click()
        await p.get_by_label('Nhạc trên máy',exact=True).click()
        async with p.expect_file_chooser() as c:await p.get_by_text('Chọn tệp…',exact=True).click()
        lrc='[00:00]Một con sóng nhỏ\n[00:05]{agent:v1}<00:05>Đường <00:07>về<00:16>\n[00:08]{agent:v2}<00:08>Gió <00:09>lặng<00:11>'
        if style=='MARKER':lrc='[offset:500]\r\n[00:03]Lá rơi\r\n[00:10]Còn ngân'
        if style=='SHORT':lrc='[00:10]<00:10>Còn ngân<01:58.500>'
        if style in ('AUTODIM','UNBOUNDED'):lrc='[00:00]Câu đầu\n[00:05]Còn ngân'
        if style=='UNCERTAIN':lrc='[00:05]{agent:v1}Còn ngân\n[00:09]{agent:v2}<00:09>Gió lặng<00:12>\n[00:20]♪'
        if style=='VERSE':
            lrc='[00:00]Mở đầu\n[00:08]'+('Dòng cuối bài hát rất dài '*16)
        files=[dict(name=FILENAME,mimeType='audio/wav',buffer=wav())]
        if multi or copy:files.append(dict(name=source_file,mimeType='audio/wav',buffer=wav()))
        if not copy and style!='EMPTY':files.append(dict(name=FILENAME[:-4]+'.lrc',mimeType='text/plain',buffer=lrc.encode()))
        await (await c.value).set_files(files)
        await p.get_by_label('Quay lại',exact=True).click()
        await p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
        await p.get_by_test_id('music-search-input').fill(ART if multi else FILENAME)
        rows=p.get_by_test_id('search-device-import')
        if multi:
            await rows.nth(1).wait_for()
            first,second=(TITLE,source_title) if await rows.first.get_by_text(TITLE,exact=True).count() else (source_title,TITLE)
        else:first=TITLE
        await rows.get_by_text(first,exact=True).click()
        await p.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
        if not await p.get_by_label('Thu nhỏ trình phát',exact=True).is_visible():await p.get_by_text(first,exact=True).last.click()
        await p.get_by_label('Thu nhỏ trình phát',exact=True).wait_for()
        await p.wait_for_timeout(800)
        await p.evaluate('window.originalMusic=music;music.playbackRate=0.25')
        if picker:
            await p.wait_for_timeout(1600)
            get=p.get_by_test_id
            async def settings():
                await p.get_by_label('Giao diện tối giản',exact=True).click(delay=680)
                await p.get_by_label('Tùy chỉnh và mẫu',exact=True).click()
                await get('ending-open').click()
                await get('ending-editor').wait_for()
            async def saved():
                return await p.evaluate("()=>JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks")
            async def pick(key):
                await get('ending-'+key).click()
                assert await get('ending-'+key).get_attribute('aria-checked')=='true'
            async def apply():
                await p.get_by_text('Áp dụng · ',exact=False).last.click()
                await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
            initial=await saved()
            await settings()
            assert await get('ending-vocalTail-inherit').get_attribute('aria-checked')=='true'
            await pick('vocalTail-line')
            await get('ending-coverEnd').click()
            await pick('coverEnd-ripple')
            assert await saved()==initial
            await get('ending-cancel').click()
            assert await saved()==initial
            assert not await p.get_by_text('Áp dụng · ',exact=False).count()
            await get('ending-open').click()
            await pick('vocalTail-line')
            await p.wait_for_timeout(390)
            assert await get('reprise-line').count()
            assert not await get('ending-preview').count(), 'No replay button for an already visible static sample'
            assert not await get('reprise-spectrum').count()
            await shot('picker-lyric-'+style)
            await get('ending-coverEnd').click()
            await pick('coverEnd-fade')
            if reduce:
                assert not await get('ending-preview').count()
                assert not await get('ending-fade').count()
            else:
                await get('ending-preview').click()
                await get('ending-fade').wait_for()
                await p.wait_for_timeout(650)
            await shot('picker-cover-'+style)
            await pick('coverEnd-off')
            assert not await get('ending-preview').count()
            assert not await get('ending-fade').count()
            assert await saved()==initial
            if style=='SCOPES':
                await p.get_by_label('Áp dụng cho · ',exact=False).first.click()
                await p.get_by_label('Toàn ứng dụng',exact=True).last.click()
                await apply()
                changed=await saved()
                assert changed['global']==dict(ending=True,vocalTail='line',coverEnd='off')
                await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).click()
                await p.wait_for_timeout(320)
                assert await saved()==initial
            else:
                await apply()
                after=await saved()
                assert after['global']==initial['global']
                key=next(k for k in after if k.startswith('song:'))
                assert after[key]==dict(vocalTail='line',coverEnd='off'),after
                await p.get_by_label('Đóng',exact=True).last.click()
                await at(21)
                if reduce:
                    assert not await get('lyrics-reprise').count()
                else:
                    await get('lyrics-reprise').wait_for()
                    await get('reprise-line').wait_for()
                    assert not await get('reprise-spectrum').count()
                    await shot('line-'+style)
                await at(119.25)
                assert not await get('iris-top').count()
                await at(3)
                await settings()
                await pick('vocalTail-inherit')
                await get('ending-coverEnd').click()
                await pick('coverEnd-ripple')
                await apply()
                assert (await saved())[key]==dict(coverEnd='ripple')
                await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).click()
                await p.wait_for_timeout(300)
                assert (await saved())==after
            assert await p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        elif copy:
            await p.get_by_test_id('lyrics-copy-open').click()
            await p.get_by_text(source_title,exact=True).last.click()
            await p.get_by_text('Giữ thời gian',exact=True).click()
            await p.get_by_test_id('lyrics-copy-use').click()
            await p.get_by_label('Lưu lời',exact=True).click()
            raw=await p.evaluate("""id=>{const i=JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1'))[id];
                  return JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+(i.bodyId||id))).editText}""",'lf:'+FILENAME)
            assert await p.evaluate("id=>JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+id))",source_id)==src
            assert raw=='[offset:-400]\n[01:20.00]<01:20.00>Chờ <01:21.00>anh'+('<01:23.00>' if measured else ''),repr(raw)
            await p.get_by_text('Đóng',exact=True).last.click()
            await p.get_by_text('Chờ anh',exact=True).first.wait_for()
            card=p.get_by_test_id('lyrics-reprise')
            await at(83)
            assert not await card.count()
            await at(85)
            assert bool(await card.count())==measured
            await shot('copied-'+style)
        elif style=='OVERLAP':
            assert not await p.get_by_test_id('iris-top').count()
            await p.get_by_label('Giao diện tối giản',exact=True).click(delay=680)
            await p.get_by_label('Tùy chỉnh và mẫu',exact=True).click()
            await p.get_by_test_id('ending-open').click()
            status=p.get_by_test_id('ending-track-status')
            await status.wait_for()
            assert 'chồng âm' in await status.inner_text()
        elif multi:
            iris=p.get_by_test_id('iris-top')
            await iris.wait_for()
            y=(await iris.bounding_box())['y']
            await p.evaluate('music.currentTime=119.25')
            await p.wait_for_timeout(530)
            assert (await iris.bounding_box())['y']>y+20
            if style=='NEXT':await p.evaluate('music.playbackRate=1')
            else:await p.get_by_role('dialog').get_by_label('Bài tiếp',exact=True).click()
            await p.wait_for_function('music.currentTime<4&&!music.paused')
            await p.wait_for_timeout(450)
            await p.get_by_text(second,exact=True).last.wait_for()
            assert abs((await iris.bounding_box())['y']-y)<2
            assert not errors,errors
            print('PASS',style,'fresh cover and playing next track',flush=True)
            return
        elif on_lyrics:
            card=p.get_by_test_id('lyrics-reprise')
            iris=p.get_by_test_id('iris-top')
            if style=='MARKER':
                await p.evaluate('music.pause();music.currentTime=16')
                await p.wait_for_timeout(480)
                await p.get_by_label('Thu nhỏ trình phát',exact=True).click()
                await p.get_by_test_id('search-device-import').get_by_label('Tuỳ chọn '+TITLE,exact=True).first.click()
                await p.get_by_text('Lời bài hát…',exact=True).click()
                await p.get_by_role('tab',name=re.compile('Đồng bộ')).click()
                await p.get_by_label('Công cụ',exact=True).click()
                mark=p.get_by_text('Đánh dấu hết lời tại đây',exact=True)
                await mark.scroll_into_view_if_needed()
                await shot('mark-editor')
                await mark.click()
                await p.get_by_text('Đã đánh dấu hết lời',exact=False).last.wait_for()
                await p.get_by_label('Lưu lời',exact=True).click()
                raw=await p.evaluate('''id=>{const i=JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1'))[id];
                  return JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+(i.bodyId||id))).editText}''','lf:'+FILENAME)
                assert raw.replace('\r','')==lrc.replace('\r','')+'\n[00:16.20]♪',repr(raw)
                await p.get_by_text('Đóng',exact=True).last.click()
                await p.get_by_role('tab',name=re.compile('Đồng bộ')).wait_for(state='hidden')
                await p.evaluate('music.play()')
                await p.get_by_text(TITLE,exact=True).last.click()
                await p.get_by_label('Thu nhỏ trình phát',exact=True).wait_for()
                await at(15)
                assert not await card.count()
                await at(17.2)
                await card.wait_for()
            if style=='UNBOUNDED':
                await p.get_by_label('Giao diện tối giản',exact=True).click(delay=680)
                await p.get_by_label('Tùy chỉnh và mẫu',exact=True).click()
                await p.get_by_test_id('ending-open').click()
                status=p.get_by_test_id('ending-track-status')
                await status.wait_for()
                assert 'thiếu mốc' in await status.inner_text()
                await shot('unbounded-why')
                await p.get_by_test_id('ending-cancel').click()
                await p.get_by_label('Đóng',exact=True).last.click()
            await at(24)
            assert bool(await card.count())==(style in ('ONLY_LINE','DUAL','MARKER'))
            await shot('voice-'+style)
            has_iris=style not in ('ONLY_LINE','AUTODIM')
            if has_iris:
                await iris.wait_for()
                y=(await iris.bounding_box())['y']
            await at(119.42)
            await shot('final-'+style)
            assert bool(await iris.count())==has_iris
            if has_iris:
                assert (await iris.bounding_box())['y']>y+35, 'curtain mounted but not moving'
                await p.evaluate('music.pause()')
                await p.wait_for_timeout(400)
                assert abs((await iris.bounding_box())['y']-y)<2, 'close held across pause'
                await at(119.7)
                assert abs((await iris.bounding_box())['y']-y)<2, 'paused seek should stay open'
                await p.evaluate('music.currentTime=3;music.play()')
            if style=='AUTODIM':
                assert float(await p.get_by_test_id('lyrics-sheet').evaluate('x=>getComputedStyle(x).opacity'))<.95
            await at(3)
            assert not await card.count()
            if not await iris.count():assert not has_iris or style in ('DUAL','MARKER')
            else:assert abs((await iris.bounding_box())['y']-y)<2
        elif style=='REPEAT':
            await p.get_by_label('Lặp lại: Tắt',exact=True).click()
            if await p.get_by_label('Lặp lại: Tất cả',exact=True).count():
                await p.get_by_label('Lặp lại: Tất cả',exact=True).click()
            await p.get_by_label('Lặp lại: 1 bài',exact=True).wait_for()
            iris=p.get_by_test_id('iris-top')
            y=(await iris.bounding_box())['y']
            await p.evaluate('music.playbackRate=1;music.currentTime=118.5')
            await p.wait_for_function('music.currentTime>119')
            await p.wait_for_function('music.currentTime<3&&!music.paused')
            await p.wait_for_timeout(750)
            assert abs((await iris.bounding_box())['y']-y)<2
            assert not errors,errors
            print('PASS repeat one reopens with audio playing',flush=True)
            return
        elif style in ('STUDIO','STUDIO_LYRICS'):
            button=p.get_by_label('Giao diện tối giản',exact=True)
            await p.wait_for_timeout(1250)
            x=(await button.bounding_box())['x']
            await button.evaluate('e=>e.scrollIntoView({block:"nearest",inline:"center"})')
            assert abs((await button.bounding_box())['x']-x)<2, 'Player scrolled sideways on focus'
            await button.click(delay=680)
            await p.get_by_label('Tùy chỉnh và mẫu',exact=True).click()
            toggle=p.get_by_role('switch',name='Chuyển cảnh cuối bài')
            await toggle.scroll_into_view_if_needed()
            await shot('studio')
            await p.get_by_label('Xem thử chuyển cảnh',exact=True).click()
            await p.wait_for_timeout(900)
            assert await p.get_by_test_id('iris-top' if style=='STUDIO' else 'reprise-preview').count()==1
            await shot('sample')
            await toggle.click()
            await p.get_by_text('Áp dụng · ',exact=False).last.click()
            await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).wait_for()
            assert await p.evaluate("Object.values(JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks).some(x=>x.ending===false)")
            await p.get_by_text('Đã áp dụng · Hoàn tác',exact=True).click()
            await p.wait_for_function("Object.values(JSON.parse(localStorage.getItem('@holysic/preferences_v1')).playerLooks).every(x=>x.ending!==false)")
        elif style in ('NO_FFT','VERSE'):
            await at(21)
            card=p.get_by_test_id('lyrics-reprise')
            if style=='NO_FFT':
                await card.wait_for()
                assert not await card.get_by_test_id('reprise-spectrum').count()
                await card.press('Enter')
                await card.wait_for(state='hidden')
            else:
                assert not await card.count()
                assert await p.get_by_text('Dòng cuối bài hát',exact=False).count()
        elif style=='TYPOGRAPHY':
            card=p.get_by_test_id('lyrics-reprise')
            await at(13)
            assert not await card.count()
            await at(20)
            if not (off or reduce):
                await card.wait_for()
                await p.wait_for_timeout(960)
                await shot('rest'+str(width))
                assert await card.get_by_text('Gió',exact=True).count()==1
                assert not await card.locator('img').count()
                assert not await p.get_by_text('Xem lại lời',exact=True).count()
                assert await card.get_by_test_id('reprise-spectrum').count() == 1
                if width>320:
                    await card.click()
                else:
                    cd=await p.context.new_cdp_session(p)
                    for kind,y in [('touchStart',270),('touchMove',216),('touchEnd',0)]:
                        await cd.send('Input.dispatchTouchEvent',{'type':kind,'touchPoints':[{'x':152,'y':y}] if y else []})
                await card.wait_for(state='hidden')
                assert not await card.count()
                await at(6)
                await at(21)
                await card.wait_for()
                await p.evaluate("music.pause()")
                await p.wait_for_timeout(300)
                assert not await card.get_by_test_id('reprise-spectrum').count()
                assert await card.count()
                await p.evaluate("music.play()")
                await at(5)
                await card.wait_for(state='hidden')
            else:assert not await card.count()
        elif style in ('CINEMATIC','SOLE'):
            iris=p.get_by_test_id('iris-top')
            if off or reduce:assert not await iris.count()
            else:
                await iris.wait_for()
                async def pos():return (await iris.bounding_box())['y']
                y=await pos()
                await at(119.55)
                await shot('iris')
                assert await pos()>y+50
                await at(4)
                assert abs(await pos()-y)<2
                await p.evaluate('music.playbackRate=1;music.currentTime=118.5')
                await p.wait_for_function('music.ended')
                await p.wait_for_timeout(850)
                assert abs(await pos()-y)<2, 'curtain stayed closed at end of queue'
                assert not errors,errors
                print('PASS natural end, cover restored',flush=True)
                return
        else:
            await at(119.54)
            await shot(style)
            await at(4)
        assert await p.evaluate('music===originalMusic&&!music.paused')
        assert not errors,errors
        print('PASS',style,width,off,reduce,flush=True)
    except Exception:
        print(style,errors,(await p.locator('body').inner_text())[-400:],flush=True)
        await shot('failed'+style)
        raise
    finally:await p.close()
async def main():
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=sys.argv[2],args=['--no-sandbox'])
        for style in sys.argv[3:] or ['TYPOGRAPHY','CINEMATIC','GALLERY','LIQUID','FLAGSHIP','POSTER','STUDIO','REPEAT','STUDIO_LYRICS','NO_FFT','VERSE','PICKER','TINY','QUIET','SCOPES','UNBOUNDED','UNCERTAIN','ONLY_FINALE','ONLY_LINE','SHORT','AUTODIM','DUAL','MARKER','NEXT','SKIP','COPY_UNKNOWN','COPY_MEASURED','EMPTY','SOLE','OVERLAP']:
            await run(b,style)
        if len(sys.argv)==3:
            await run(b,'TYPOGRAPHY',320)
            await run(b,'CINEMATIC',320,True)
            await run(b,'TYPOGRAPHY',320,True)
            await run(b,'CINEMATIC',390,False,True)
            await run(b,'TYPOGRAPHY',390,False,True)
        await b.close()
if __name__=='__main__':asyncio.run(main())
