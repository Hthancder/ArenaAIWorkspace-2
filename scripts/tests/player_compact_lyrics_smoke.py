"""Compact offline player → Write → recoverable save with real pointer/keyboard and a playing WAV.
python scripts/tests/player_compact_lyrics_smoke.py <Expo web export> --chromium /tmp/chromium
Text-only CSS scaling / shortened layout viewport simulate large type and a keyboard, not a native device.
"""
import argparse,asyncio,json,mimetypes,re
from pathlib import Path
from urllib.parse import unquote,unquote_plus,urlsplit
from playwright.async_api import async_playwright
from lyrics_editor_integrity_smoke import HOST,FILENAME,ART,TITLE,ID,wav
# Enlarge type and its leading, not containers or viewport. Installed on the actual player, once.
SCALE="""factor=>{let css='',n=0;for(const sheet of Array.from(document.styleSheets)){let rules;try{rules=sheet.cssRules}catch{continue}
for(const r of rules||[]){if(!r.selectorText||!r.style)continue;let decl='';for(const key of ['font-size','line-height']){
const v=r.style.getPropertyValue(key);if(/^[.0-9]+px$/.test(v))decl+=key+':'+(factor*parseFloat(v))+'px !important;'}
if(decl){css+=r.selectorText+'{'+decl+'}';n++}}}const s=document.createElement('style');s.textContent=css;document.head.appendChild(s);return n}"""
async def exercise(browser,root,lang,scale):
    vi=lang=='vi';t=lambda v,e:v if vi else e
    ctx=await browser.new_context(viewport={'width':320,'height':568},reduced_motion='reduce',service_workers='block')
    prefs=dict(language=lang,musicVideo=True,videoAutoPlay=True,mvLyrics=True,playerStyle='FLAGSHIP')
    await ctx.add_init_script("if(!localStorage.getItem('@holysic/preferences_v1'))localStorage.setItem('@holysic/preferences_v1',"+json.dumps(json.dumps(prefs))+");const play=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.music=this;return play.apply(this,arguments)}")
    page=await ctx.new_page();page.set_default_timeout(9000);attempts=[];errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    async def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        attempts.append(unquote_plus(r.request.url)+' '+(r.request.post_data or ''));await r.abort()
    await ctx.route('**/*',route)
    try:
        await page.goto(HOST);await page.get_by_text(t('Bỏ qua','Skip'),exact=True).click()
        await page.get_by_role('tab',name=t('Thư viện','Library'),exact=True).click();await page.get_by_label(t('Nhạc trên máy','Local Files'),exact=True).click()
        async with page.expect_file_chooser() as chosen:await page.get_by_text(t('Chọn tệp…','Pick files…'),exact=True).click()
        await (await chosen.value).set_files(dict(name=FILENAME,mimeType='audio/wav',buffer=wav()))
        await page.get_by_label(t('Quay lại','Back'),exact=True).click();await page.get_by_role('tab',name=t('Tìm kiếm','Search'),exact=True).click()
        await page.get_by_test_id('music-search-input').fill(FILENAME);await page.get_by_test_id('search-device-import').get_by_text(TITLE,exact=True).click()
        await page.wait_for_function('window.music&&!music.paused&&music.currentTime>0')
        if not await page.get_by_label(t('Thu nhỏ trình phát','Close the player'),exact=True).is_visible():await page.get_by_text(TITLE,exact=True).last.click()
        strip=page.get_by_text(t('Trên máy chưa có lời để hiển thị.','No lyrics available on this device.'),exact=True)
        await strip.wait_for();assert await page.evaluate(SCALE,scale)>30
        original=await page.evaluate('()=>{window.originalPlayer=music;return music.currentTime}');mark=len(attempts)
        await strip.click();action=page.get_by_role('button',name=re.compile(t('Soạn hoặc nhập lời','Write or import lyrics')))
        await action.wait_for()
        pane=page.get_by_test_id('player-empty-lyrics-scroll')
        if await pane.count():
            # A normal wheel gesture inside the pane (no programmatic scroll or click).
            await pane.hover();await page.mouse.wheel(0,320);await page.wait_for_timeout(180)
        await action.click()
        field=page.get_by_role('textbox',name=t('Lời bài hát','Lyrics text'),exact=True)
        await field.wait_for()
        # Real keyboard navigation also reaches Write when the short editor initially shows its toolbar.
        # Move from the last visible header tab, not by assigning DOM focus to the field.
        await page.get_by_role('tab',name=re.compile(t('Soạn lời','Write'))).click()
        for _ in range(24):
            if await field.evaluate('e=>e===document.activeElement'):break
            await page.keyboard.press('Tab')
        assert await field.evaluate('e=>e===document.activeElement'),'Write textbox unreachable by Tab'
        await page.set_viewport_size({'width':320,'height':302})
        raw='Xin chào, paper moon 🎵' if vi else 'Paper moon tonight 🎵'
        await page.keyboard.insert_text(raw);assert await field.input_value()==raw
        save=page.get_by_label(t('Lưu lời','Save lyrics'),exact=True)
        for _ in range(20):
            if await save.evaluate('e=>e===document.activeElement'):break
            await page.keyboard.press('Tab')
        assert await save.evaluate('e=>e===document.activeElement'),'Save unreachable by Tab'
        await page.keyboard.press('Enter')
        await page.wait_for_function("""([id,raw])=>{const row=JSON.parse(localStorage.getItem('@holysic/lyrics_index_v1')||'{}')[id];return row&&JSON.parse(localStorage.getItem('@holysic/lyrics_v1/'+row.bodyId)||'{}').editText===raw}""",arg=[ID,raw])
        await page.wait_for_function('n=>!originalPlayer.paused&&originalPlayer.currentTime>n',arg=original)
        assert not [u for u in attempts[mark:] if re.search('lyric|lrclib|kugou|netease',u,re.I) or TITLE in u or ART in u or raw in u]
        assert not errors,errors
        print(f'PASS {lang} {scale:.0%}: ordinary scroll/tap → Write, Tab/edit/Save at 302px, durable exact text, uninterrupted local WAV, no private request.',flush=True)
    finally:await ctx.close()
async def main(a):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--autoplay-policy=no-user-gesture-required','--disable-dev-shm-usage'])
        try:
            for lang in ([a.lang] if a.lang else ['vi','en']):
                for scale in ([a.scale] if a.scale else [1,1.5]):await exercise(b,a.export.resolve(),lang,scale)
        finally:await b.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');a.add_argument('--lang',choices=['vi','en']);a.add_argument('--scale',type=float,choices=[1,1.5]);asyncio.run(main(a.parse_args()))
