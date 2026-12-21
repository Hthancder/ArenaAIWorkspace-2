"""Probe the exact production BrowserPicture renderer with HTML video, without the app shell."""
import argparse, json, subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

BUILD="""const fs=require('fs'),ts=require('typescript');
let s=fs.readFileSync(process.argv[1],'utf8');
s=s.slice(s.indexOf('type Layer'), s.indexOf('export function useMvPlayer'));
const js=ts.transpileModule('class EventEmitter { emit() {} }\\n'+s+'\\nwindow.Picture=BrowserPicture',{
 compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}
}).outputText;
process.stdout.write(js);
"""
HTML="""<!doctype html><meta charset="utf-8"><style>
body {margin:0;background:#161717;color:white;font:16px sans-serif}
body>div {position:absolute;overflow:hidden}
#ambient {inset:-18px;filter:blur(46px) brightness(.45)}
#stage {inset:17% 10%;border-radius:22px}
</style><div id="ambient"></div><div id="stage"></div>"""
JS="""window.logs=[];
const draw=CanvasRenderingContext2D.prototype.drawImage;
CanvasRenderingContext2D.prototype.drawImage=function(v,...args){
 if(v instanceof HTMLVideoElement)logs.push([performance.now(),this.canvas.width,this.canvas.height]);
 return draw.call(this,v,...args);
};
window.startPicture=async()=>{
  window.player=new Picture();
  player.attach({node:document.querySelector('#ambient'),layer:'ambient',fit:'cover'});
  window.drop=player.attach({node:document.querySelector('#stage'),layer:'stage',fit:'contain'});
  await player.replaceAsync({uri:'/data.webm'});
  return true;
};"""
def probe(browser,a,src):
    code=subprocess.check_output(['node','-e',BUILD,str(src.resolve())],text=True)
    p=browser.new_page(viewport={'width':640,'height':410})
    p.set_default_timeout(18000)
    files=a.fixture.resolve()
    p.route('https://render.invalid/**',
      lambda r: r.fulfill(path=files,content_type='video/webm') if r.request.url.endswith('.webm')
        else r.fulfill(body=HTML,content_type='text/html'))
    p.goto('https://render.invalid/',wait_until='domcontentloaded')
    p.add_script_tag(content=code+'\n'+JS)
    p.evaluate('startPicture()')
    p.wait_for_function("document.querySelector('video')?.readyState>=2")
    p.evaluate("window.mv=document.querySelector('video');player.play()")
    p.wait_for_function("!mv.paused&&mv.currentTime>.2&&logs.length>=2")
    measured=p.evaluate("""async()=>{
      const t=performance.now(),from=mv.currentTime,frames=mv.getVideoPlaybackQuality().totalVideoFrames;
      await new Promise(r=>setTimeout(r,1650));
      const past=logs.filter(x=>x[0]>=t);
      return {num:past.length,size:past[0]?.slice(1),pixels:past.reduce((n,x)=>n+x[1]*x[2],0),
        frame:mv.getVideoPlaybackQuality().totalVideoFrames-frames,progress:mv.currentTime-from,
        one:document.querySelectorAll('video').length,actual:[mv.videoWidth,mv.videoHeight]};
    }""")
    assert measured['actual']==[1920,1080] and measured['one']==1 and measured['progress']>.5 and measured['frame']>5,measured
    assert measured['size']==([1920,1080] if src==a.before else [256,144]),measured
    if src!=a.before:assert measured['num']<=24,measured
    print(('BEFORE' if src==a.before else 'AFTER'),json.dumps(measured),flush=True)
    if a.out:p.screenshot(path=a.out/('before.png' if src==a.before else 'after.png'))
    p.evaluate('player.pause()')
    p.wait_for_timeout(230)
    n=p.evaluate('logs.length')
    p.wait_for_timeout(240)
    assert p.evaluate('logs.length')==n
    p.evaluate('drop()')
    assert p.locator('canvas').count()==0 and p.evaluate('document.querySelector("video")===mv')
    p.evaluate('player.release()')
    assert p.locator('video').count()==0 and p.evaluate('!mv.hasAttribute("src")')
    p.close()
if __name__=='__main__':
 p=argparse.ArgumentParser()
 p.add_argument('before',type=Path);p.add_argument('after',type=Path)
 p.add_argument('--chromium',required=True);p.add_argument('--fixture',required=True,type=Path);p.add_argument('--out',type=Path)
 a=p.parse_args()
 if a.out:a.out.mkdir(parents=True,exist_ok=True)
 with sync_playwright() as w:
   b=w.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
   for src in (a.before,a.after):probe(b,a,src)
   b.close()
