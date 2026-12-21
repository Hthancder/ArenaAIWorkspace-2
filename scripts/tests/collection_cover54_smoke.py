"""R54: real Collection hero with local jackets, missing art, user theme, contrast and compact text."""
import argparse,asyncio,mimetypes,re
from pathlib import Path
from urllib.parse import unquote,urlsplit
from library_download_continuity_smoke import HOST,SEED,pcm,SCALE
from playwright.async_api import async_playwright,expect

TITLES=['Bên cửa nắng','Bờ sông muộn','Mây trắng','Chưa có bìa']
ART=['#b76437','#164e54','#f9ead8','']
SETUP="""async ([seed,width,policy])=>{
  const give=(k,v)=>localStorage.setItem('@holysic/'+k+'_v1',JSON.stringify(v));
  const db=JSON.parse(localStorage.getItem('@holysic/downloads_v1'));
  const names=['Bên cửa nắng','Bờ sông muộn','Mây trắng','Chưa có bìa'];
  const titles=['Bức thư cuối','Gió trong sân','Trời trong','Không tên'];
  const news=Object.values(db);
  const cache=await caches.open('holysic-offline-audio-v1');
  const sample=await cache.match('/__holysic_offline__/'+news[0].track.id);
  for(const [i,x] of news.entries()){
    const art=i===3?'':('data:image/png;base64,'+seed[i]);
    x.track=Object.assign(x.track,{title:titles[i],artist:'An Nhiên',artistId:'91',
      album:names[i],albumId:String(923+i),artworkUrl:art,
      albumPosition:{disc:1,number:1,total:5},releaseYear:2024});
    x.artworkLocalUri=art;
    await cache.put('/__holysic_offline__/'+x.track.id,sample.clone());
  }
  give('downloads',db);give('liked_tracks',[]);give('history',[]);give('playlists',[]);
  give('preferences',{onboarded:true,launchAnimation:'off',language:'vi',openPlayerOnPlay:false,
    themeMode:width===320?'light':'dark',musicColorMode:policy==='theme'?'theme':'blend',
    pureBlack:policy==='black',minimalHintSeen:true,homeLayout:{moods:false,insight:false,motion:false}});
  localStorage.removeItem('@holysic/playback_session_v1');
}"""

async def run(a):
  async with async_playwright() as pw:
    b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--autoplay-policy=no-user-gesture-required'])
    c=await b.new_context(viewport={'width':a.width,'height':710 if a.width==320 else 844},has_touch=True,
      service_workers='block',reduced_motion='reduce' if a.width==320 else 'no-preference',
      forced_colors='active' if a.forced else 'none')
    p=await c.new_page();p.set_default_timeout(50000);p.set_default_navigation_timeout(45000)
    expect.set_options(timeout=15000)
    requests=[];errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    await c.add_init_script("Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true});")
    async def route(r):
      u=urlsplit(r.request.url)
      if u.hostname=='listen.invalid':
        if u.path=='/seed':return await r.fulfill(body='<title>local only</title>',content_type='text/html')
        f=(a.root.resolve()/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if f.is_relative_to(a.root.resolve()) and f.is_file():
          return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        return await r.fulfill(status=404)
      requests.append(u.hostname);return await r.abort()
    await c.route('**/*',route)
    await p.goto(HOST+'/seed');await p.evaluate(SEED,[4,pcm()])
    covers=await p.evaluate("""colors=>colors.map((color,i)=>{
      const cv=document.createElement('canvas');cv.width=256;cv.height=i===2?216:256;
      const d=cv.getContext('2d');d.fillStyle=color||'#777';d.fillRect(0,0,256,256);
      d.fillStyle=['#d39462','#568a83','#a98d69','#ddd'][i];d.beginPath();
      d.moveTo(0,175);d.lineTo(72,103);d.lineTo(138,151);d.lineTo(256,59);d.lineTo(256,256);d.lineTo(0,256);d.closePath();d.fill();
      d.fillStyle=['#f7c68c','#d0e5da','#fffdf2','#fff'][i];d.beginPath();d.arc(172,63,27,0,Math.PI*2);d.fill();
      d.strokeStyle=['#f6c392','#739991','#b97f51','#eee'][i];d.lineWidth=4;d.strokeRect(17,17,222,cv.height-34);
      return cv.toDataURL().split(',')[1];
    })""",ART)
    await p.evaluate(SETUP,[covers,a.width,a.policy]);await p.goto(HOST,wait_until='domcontentloaded')
    tab=p.get_by_role('tab',name='Thư viện',exact=True);await tab.wait_for();await tab.evaluate('el=>el.click()')
    search=p.get_by_label('Tìm trong thư viện',exact=True)
    await p.get_by_role('button',name='Xem tất cả: Đã tải',exact=True).wait_for()
    detail=p.get_by_test_id('collection-scroll')
    for index in map(int,a.cases.split(',')):
      title=TITLES[index];await search.fill(title)
      button=p.get_by_role('button',name=re.compile('^Album, '+title+','))
      await button.tap();await expect(detail.get_by_role('heading',name=title,exact=True)).to_be_visible()
      await expect(detail.get_by_test_id('play-collection')).to_be_visible()
      hero=detail.get_by_test_id('collection-hero')
      await expect(hero).to_be_visible()
      sleeve=hero.get_by_test_id('collection-sleeve')
      if index<3:
        await expect(sleeve).to_be_visible()
        dims=await sleeve.bounding_box()
        assert dims and abs(dims['width']-dims['height'])<=1,(index,dims)
      else:await expect(sleeve).to_have_count(0)
      gradient_expression="""n=>[n,...n.querySelectorAll('*')].map(e=>getComputedStyle(e).backgroundImage)
        .find(x=>x.includes('linear-gradient'))||''"""
      if index<3 and a.policy=='art' and not a.forced:
        await p.wait_for_function(r"""()=>{
          const n=document.querySelector('[data-testid=collection-hero]');
          const g=n&&[n,...n.querySelectorAll('*')].map(e=>getComputedStyle(e).backgroundImage)
            .find(x=>x.includes('linear-gradient'));
          const colors=g&&g.match(/rgb\([^)]*\)/g);
          return colors?.length===2&&colors[0]!==colors[1];
        }""")
      if a.width==320 and a.scale:
        await detail.evaluate(SCALE)
        field=detail.get_by_label('Lọc bài trong danh sách',exact=True)
        await field.evaluate("""e=>{const size=parseFloat(getComputedStyle(e).fontSize);
          e.style.setProperty('font-size',2*size+'px','important');
        }""")
        await expect(field).to_be_visible()
        await p.wait_for_timeout(240)
        assert await detail.evaluate('n=>n.scrollWidth<=n.clientWidth+1')
      primary=detail.get_by_test_id('play-collection')
      box=await primary.bounding_box()
      assert box and box['height']>=44 and box['x']>=0 and box['x']+box['width']<=a.width,box
      await expect(primary).to_have_attribute('aria-label','Phát 1 bài')
      assert box['width']<=a.width*.79,box
      gradient=await hero.evaluate(gradient_expression)
      colors=re.findall(r'rgb\(([^)]*)\)',gradient)
      if a.forced or a.policy!='art' or index==3:
        assert not colors or colors[0]==colors[-1],(index,gradient)
      elif index in (0,1):
        rgb=[int(x.strip()) for x in colors[0].split(',')]
        assert (rgb[0]>rgb[2] if index==0 else rgb[1]>rgb[0]),(index,colors)
      print('HERO',a.width,index,round(box['width']),gradient,flush=True)
      if a.proof:
        a.proof.mkdir(parents=True,exist_ok=True);await p.screenshot(path=a.proof/f'cover-{index}-{a.width}.png')
      await p.get_by_label('Quay lại',exact=True).filter(visible=True).last.tap()
      await expect(search).to_have_value(title)
    assert not requests and not errors,(requests,errors)
    await c.close();await b.close()
if __name__=='__main__':
  p=argparse.ArgumentParser();p.add_argument('root',type=Path);p.add_argument('--chromium')
  p.add_argument('--width',type=int,default=390);p.add_argument('--cases',default='0,1,2,3')
  p.add_argument('--scale',action='store_true');p.add_argument('--forced',action='store_true')
  p.add_argument('--policy',choices=['art','theme','black'],default='art')
  p.add_argument('--proof',type=Path);asyncio.run(run(p.parse_args()))
