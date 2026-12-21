"""Download integrity for a truncated v2 copy (not a legacy metadata mismatch).
All audio is synthetic MP3; every browser route is intercepted.
"""
import argparse,asyncio,base64,hashlib,mimetypes,re,sys
from pathlib import Path
from urllib.parse import unquote,urlsplit
from playwright.async_api import async_playwright,expect
import os
sys.path.insert(0,os.environ.get('HS80_FIXTURES',str(Path(__file__).parent)))
from download_offline_smoke import cover,fixture

HOST='https://integrity.holysic.test'
BAD='integrity-short'
GOOD='integrity-safe'
BROKEN='Mưa rơi hiên nắng'
HONEST='Chiều xanh'
OLD='hs2-r80aud-1-truncatedaudio'
KEPT='hs2-r80aud-2-originalbytes'
SLEEVE='hs2-r80aud-3-originalartwork'
SEED="""async ([data,ids,copies,labels,artBase,artId,onlyDownloads,noOther,unsupported])=>{
 const bytes=Uint8Array.from(atob(data),x=>x.charCodeAt(0)), [bad,good]=ids;
 const cache=await caches.open('holysic-offline-audio-v1');
 const put=(k,v)=>localStorage['@holysic/'+k+'_v1']=JSON.stringify(v);
 const tracks=[bad,good].map((id,i)=>({id,title:labels[i],artist:'An Vũ',durationSec:9,
     album:i?'Nhạc giữ lại':'Qua hiên',source:unsupported&&!i?'itunes':'audius',streamUrl:'https://media.invalid/'+id+'.mp3',artworkUrl:''}));
 const index={};
 for(let i=0;i<(noOther?1:2);i++){
   const t=tracks[i],copy=copies[i];
   const data=i?bytes:bytes.slice(0,Math.floor(bytes.length*.41));
   await cache.put('/__holysic_offline__/v2/'+copy,new Response(data,{headers:{'Content-Type':'audio/mpeg'}}));
   index[t.id]={track:t,localUri:'blob:old',audioCopy:copy,qualityLabel:'MP3',sizeBytes:bytes.length,downloadedAt:Date.now()-i};
 }
 const art=Uint8Array.from(atob(artBase),x=>x.charCodeAt(0));
 Object.assign(index[bad],{folder:'Mưa và nắng',artworkCopy:artId,artworkLocalUri:'blob:old-sleeve',artworkBytes:art.length,withLyrics:true,withMv:true});
 await (await caches.open('holysic-offline-art-v1')).put('/__holysic_offline_art__/v2/'+artId,
    new Response(art,{headers:{'Content-Type':'image/png'}}));
 put('downloads',index);
 if(!onlyDownloads)put('playlists',[{id:'integrity-pl',name:'Chiếc hộp nhạc',tracks,trackIds:ids,createdAt:1,updatedAt:1}]);
 put('app_meta',{schema:1,highestSchema:1,build:'dev+dev',version:'1.0.0-beta.1',
   firstSeenAt:1,lastLaunchAt:1,launches:1,log:[]});
 put('preferences',{onboarded:true,language:'vi',themeMode:'dark',launchAnimation:'off',minimalHintSeen:true,
    resumeQueue:false,musicVideo:false,downloadLyrics:false,downloadMv:false,aiDjEnabled:false,
    downloadIndicator:'off',crossfadeSec:0,jukeboxMode:'off',enabledModules:{audius:true}});
}"""
BOOT="""(()=>{
 window.reconnect=false;
 Object.defineProperty(navigator,'onLine',{get:()=>window.reconnect===true,configurable:true});
 window.playedObjects=[];const play=HTMLMediaElement.prototype.play;
 HTMLMediaElement.prototype.play=function(){
   if(this instanceof HTMLAudioElement&&this.src.startsWith('blob:')&&!playedObjects.includes(this)){
     playedObjects.push(this);window.currentAudio=this;
   }
   return play.apply(this,arguments);
 };
 window.downloadManifest=()=>JSON.parse(localStorage.getItem('@holysic/downloads_v1')||'{}');
})()"""
async def main(a):
    _,mp3=fixture()
    digest=hashlib.sha256(mp3).hexdigest()
    image=cover('#4a647c')
    imagehash=hashlib.sha256(image).hexdigest()
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        c=await b.new_context(viewport={'width':390,'height':844},service_workers='block',has_touch=True)
        requests=[];errors=[]
        async def route(r):
            u=urlsplit(r.request.url)
            if u.hostname==urlsplit(HOST).hostname:
                if u.path=='/seed':return await r.fulfill(body='<title>fixture</title>',content_type='text/html')
                f=(a.app/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
                if f.is_relative_to(a.app) and f.is_file():return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            if u.hostname=='media.invalid':
                requests.append(u.path)
                if u.path=='/'+BAD+'.mp3':return await r.fulfill(body=mp3,content_type='audio/mpeg',
                     headers={'Access-Control-Allow-Origin':'*','Cache-Control':'no-store','Content-Length':str(len(mp3))})
            return await r.abort()
        await c.add_init_script(BOOT)
        await c.route('**/*',route)
        p=await c.new_page();p.set_default_timeout(14000);p.on('pageerror',lambda e:errors.append(str(e)))
        t=p.get_by_test_id
        async def downloads():
            lib=p.get_by_role('tab',name='Thư viện',exact=True)
            if not await lib.get_attribute('aria-selected')=='true':await lib.tap()
            await p.get_by_role('button',name='Đã tải',exact=True).first.tap()
            return t('download-list')
        try:
            await p.goto(HOST+'/seed')
            await p.evaluate(SEED,[base64.b64encode(mp3).decode(),[BAD,GOOD],[OLD,KEPT],[BROKEN,HONEST],
                base64.b64encode(image).decode(),SLEEVE,a.only_downloads,a.empty_library,a.unsupported])
            await p.goto(HOST)
            shelf=await downloads()
            if not a.empty_library:await expect(shelf.get_by_text(HONEST,exact=True)).to_be_visible()
            index=await p.evaluate('downloadManifest()')
            assert index[BAD]['sizeBytes']==len(mp3) and index[BAD]['audioCopy']==OLD
            if a.before:
                await expect(shelf.get_by_text(BROKEN,exact=True)).to_be_visible()
                print('OLD_TRUNCATED_V2_MASQUERADES_AS_COMPLETE',len(mp3),int(len(mp3)*.41),flush=True)
                if a.shots:await p.screenshot(path=a.shots/'before.png',animations='disabled')
                return
            await expect(shelf.get_by_text(BROKEN,exact=True)).to_have_count(0)
            if a.only_downloads:
                await t('damaged-downloads').tap()
                row=t('repair-download-'+BAD)
                await expect(row).to_be_visible()
                assert not requests,requests
                if a.shots:await p.screenshot(path=a.shots/'after.png',animations='disabled')
                await t('damaged-downloads').tap()
            if not a.empty_library:
                await shelf.get_by_text(HONEST,exact=True).tap()
                await p.wait_for_function('playedObjects.length===1&&!currentAudio.paused&&currentAudio.currentTime>.16')
            assert not requests,requests
            await p.evaluate('window.firstObject=window.currentAudio;window.reconnect=true;dispatchEvent(new Event("online"))')
            if a.only_downloads:
                await t('damaged-downloads').tap()
                await t('repair-download-'+BAD).tap()
                actions=t('track-actions-list')
                await expect(actions).to_be_visible()
                await actions.get_by_text('Tải xuống để nghe offline',exact=True).tap()
            else:
                await p.get_by_role('button',name='Tất cả',exact=True).tap()
                await p.get_by_label(re.compile('^Chiếc hộp nhạc,')).first.tap()
                panel=t('collection-scroll')
                await expect(panel.get_by_text(BROKEN,exact=True)).to_be_visible()
                download=p.get_by_role('button',name=re.compile(r'^Tải [12]')).filter(visible=True).last
                await download.tap()
            await expect(p.get_by_text('Tải để nghe offline',exact=True)).to_be_visible()
            await p.get_by_text('Tải xuống',exact=True).filter(visible=True).last.tap()
            if a.unsupported:
                await expect(p.get_by_text('Chưa có nguồn đúng bản thu để tải lại.',exact=True)).to_be_visible()
                assert not requests,requests
                assert await p.evaluate("""([id,copy])=>downloadManifest()[id]?.audioCopy===copy&&
                    playedObjects.length===1&&currentAudio===firstObject&&!firstObject.paused""",[BAD,OLD])
                print('R80_REPAIR_UNSUPPORTED_NO_SUBSTITUTE_NO_FETCH_KEEPS_AUDIO',flush=True)
                return
            await p.wait_for_function("""([id,old,n])=>{const x=downloadManifest()[id];return x&&x.audioCopy!==old&&x.sizeBytes===n}""",
                arg=[BAD,OLD,len(mp3)],timeout=26000)
            manifest=await p.evaluate('downloadManifest()')
            assert (a.empty_library or manifest[GOOD]['audioCopy']==KEPT) and requests==['/'+BAD+'.mp3'],(manifest,requests)
            fixed=manifest[BAD]
            assert fixed['folder']=='Mưa và nắng' and fixed['artworkCopy']==SLEEVE and fixed['withLyrics'] and fixed['withMv'],manifest
            if a.only_downloads:await expect(t('damaged-downloads')).to_have_count(0)
            retained=await p.evaluate("""async id=>{
              const cache=await caches.open('holysic-offline-art-v1');
              const response=await cache.match('/__holysic_offline_art__/v2/'+id);
              const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer()));
              return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
            }""",SLEEVE)
            assert retained==imagehash,(retained,imagehash)
            if not a.empty_library:assert await p.evaluate('playedObjects.length===1&&currentAudio===firstObject&&!firstObject.paused')
            verified=await p.evaluate("""async id=>{
              const row=downloadManifest()[id],cache=await caches.open('holysic-offline-audio-v1');
              const response=await cache.match('/__holysic_offline__/v2/'+row.audioCopy);
              const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer()));
              return Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
            }""",BAD)
            assert verified==digest,(verified,digest)
            await p.reload()
            shelf=await downloads()
            await expect(shelf.get_by_text(BROKEN,exact=True)).to_be_visible()
            await shelf.get_by_text(BROKEN,exact=True).tap()
            await p.wait_for_function('playedObjects.length===1&&!currentAudio.paused&&currentAudio.currentTime>.16')
            assert requests==['/'+BAD+'.mp3'] and not errors,(requests,errors)
            print('R80_EXPLICIT_REDOWNLOAD_REPLACES_ONLY_CORRUPT_COPY_VERIFIED_SHA_AND_COLD_PLAY',len(mp3),flush=True)
        except:
            print('INTEGRITY_TRACE',requests,errors,(await p.locator('body').inner_text())[-1200:],flush=True)
            raise
        finally:await c.close();await b.close()

p=argparse.ArgumentParser()
p.add_argument('app',type=Path);p.add_argument('--shots',type=Path);p.add_argument('--empty-library',action='store_true');p.add_argument('--only-downloads',action='store_true');p.add_argument('--unsupported',action='store_true');p.add_argument('--chromium',required=True);p.add_argument('--before',action='store_true')
a=p.parse_args();a.app=a.app.resolve()
if a.shots:a.shots.mkdir(parents=True,exist_ok=True)
asyncio.run(main(a))
