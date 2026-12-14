"""Real routes and clicks. Local synthetic album art and listening records; never connects to a provider."""
from pathlib import Path
import argparse, datetime
from urllib.parse import urlsplit, unquote
from playwright.sync_api import sync_playwright
from lyrics_editor_integrity_smoke import HOST

PREF='@holysic/preferences_v1'
fixture="""
if(!localStorage.getItem('@holysic/preferences_v1')){
  const vi=lang==='vi';
  const names=vi?[['Lúc trời xanh','An Vũ'],['Mùa gió','Thảo Nguyên'],['Chạm vào mây','Bình An'],
    ['Phố bên sông','Uyên Trần'],['Bình minh','Minh Lam'],['Sau cơn mưa','Tháng Sáu']]:
    [['Skyline','Rae'],['Blue hour','Lumi'],['Slow river','Eli Lane'],['After the rain','Chime'],['Daylight','Elio'],['Wind','Waves']];
  const art=[['#2e4361','#fac8a0','#d6734a'],['#171923','#6e8295','#c1cad0'],['#513f5b','#f8dfcb','#a96067'],
    ['#18352c','#efe8ca','#789a8b'],['#38243b','#f5c4b1','#835063'],['#213653','#fea97e','#cc5444']];
  const track=names.map(([title,artist],i)=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=180;
    const ctx=canvas.getContext('2d');const [a,b,c]=art[i];const g=ctx.createLinearGradient(0,0,0,175);
    g.addColorStop(0,a);g.addColorStop(1,b);ctx.fillStyle=g;ctx.fillRect(0,0,180,180);
    ctx.fillStyle=b;ctx.beginPath();ctx.arc(119-i*10,73+i*3,31,0,Math.PI*2);ctx.fill();
    for(let j=0;j<4;j++){ctx.fillStyle=[c,b,a,a][j];ctx.beginPath();ctx.moveTo(0,180);
      for(let x=0;x<=180;x++)ctx.lineTo(x,107+j*17+Math.sin(x/41+i+j)*16);
      ctx.lineTo(180,180);ctx.closePath();ctx.fill()}
    return {id:'itunes-demo'+i,artist,title,source:'itunes',durationSec:184,artworkUrl:canvas.toDataURL()};
  });
  const history=[],add=(i,d,kind='full')=>history.push({id:'evt-'+history.length,track:track[i],
     listenedSec:101,playedAt:new Date(2026,11,d,8,15).getTime(),playbackKind:kind});
  for(let i=3;i<6;i++)for(let n=0;n<14;n++)add(i,12,'unknown');
  for(let d=9;d<=12;d++)add(0,d);
  add(2,10);add(2,11);for(let i=0;i<12;i++)add(1,12);
  localStorage.setItem('@holysic/history_v1',JSON.stringify(history));
  localStorage.setItem('@holysic/liked_tracks_v1',JSON.stringify(track.slice(0,3)));
  localStorage.setItem('@holysic/preferences_v1',JSON.stringify({profileName:'Minh',language:lang,
   onboarded:!setup,setupProgress:setup?'look,look,tour':'',themeMode:lang==='en'?'light':'dark',
   headingFont:'serif',fontStyle:'system',launchAnimation:'off',minimalHintSeen:true,haptics:'off',playerStyle:'GALLERY',
   homeLayout:{habits:true,doors:['local','liked'],order:['quick','resume','picks','library','mixes','memories','charts',
      'albums','radio','explore'],hidden:['resume','picks','library','mixes','memories','charts','albums','radio','explore'],
      folded:[],coverStyle:'vinyl',motion:false,moods:false,insight:false}}));
}
if(space){
  const k='@holysic/preferences_v1',a=JSON.parse(localStorage[k]);
  a.homeLayout.hidden=a.homeLayout.hidden.filter(x=>x!=='resume');
  a.homeLayout.order=['resume',...a.homeLayout.order.filter(x=>x!=='resume')];
  localStorage[k]=JSON.stringify(a);
  localStorage.setItem('@holysic/spaces_v1',JSON.stringify({version:1,revision:3,shortcut:true,rules:[],
    items:[{id:'mid',name:'Xanh đêm',symbol:'moon',visual:{signatureId:'midnight',homeCover:'editorial'}}],
    manual:{id:'mid'}}));
}
window.plays=0;HTMLMediaElement.prototype.play=async()=>{window.plays++};
"""
def check(browser,web,out,width,lang,setup=False,space=False):
    vi=lang=='vi';t=lambda a,b:a if vi else b
    p=browser.new_page(viewport={'width':width,'height':568 if width==320 else 844},has_touch=True,
        timezone_id='Asia/Ho_Chi_Minh',service_workers='block',reduced_motion='reduce')
    p.set_default_timeout(18000);p.set_default_navigation_timeout(60000)
    errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname==urlsplit(HOST).hostname:
            local=(web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if local.is_relative_to(web) and local.is_file():return r.fulfill(path=local)
        return r.abort()
    p.route('**/*',route)
    p.add_init_script('const space='+str(space).lower()+',lang="'+lang+'",setup='+str(setup).lower()+';'+fixture)
    p.clock.set_fixed_time(datetime.datetime(2026,12,13,1,35,tzinfo=datetime.timezone.utc))
    def btn(s):return p.get_by_role('button',name=s,exact=True).last
    def txt(s):return p.get_by_text(s,exact=True).last
    def shot(s):
        p.wait_for_timeout(290)
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        if out:p.screenshot(path=out/f'{width}-{lang}-{s}.png')
        print(width,lang,s,flush=True)
    def click(s):btn(s).click()
    def prefs():return p.evaluate('k=>JSON.parse(localStorage.getItem(k))',PREF)
    try:
        p.goto(HOST)
        if width==320:
            # Double both compiled RN-web classes and inline overrides, excluding the icon font.
            p.evaluate('''()=>{const extra = document.createElement('style');
                const scale = selector=>selector+':not([style*="ionicons" i])';
                const rules = Array.from(document.styleSheets).flatMap(x=>Array.from(x.cssRules))
                  .filter(r=>r.selectorText?.startsWith('.')&&r.style.fontSize.endsWith('px'))
                  .map(r=>scale(r.selectorText)+'{font-size:'+parseFloat(r.style.fontSize)*2+'px!important;line-height:1.23!important}');
                for(let n=8;n<=44;n+=.5)rules.push(scale('[style*="font-size: '+n+'px"]')+'{font-size:'+n*2+'px!important;line-height:1.23!important}');
                extra.textContent=rules.join(' ');document.head.appendChild(extra)}''')
        if space:
            label='Lối tắt và tuỳ chỉnh trang chủ'
            p.get_by_label(label,exact=True).last.wait_for()
            cover=p.get_by_test_id('hs-personal-home-'+('compact' if width==320 else 'editorial')).first
            cover.wait_for();shot('G-cover')
            p.get_by_label(label,exact=True).last.click()
            txt('Bạn đang sửa bản chung. Bìa hiện theo Xanh đêm.').wait_for()
            txt('Điện ảnh').click();shot('G-base')
            txt('Xong').click()
            txt('Bạn đang sửa bản chung. Bìa hiện theo Xanh đêm.').wait_for(state='detached')
            assert prefs()['homeLayout']['coverStyle']=='cinema'
            assert not prefs().get('signatureVisual')
            cover.wait_for()
            p.get_by_test_id('home-space').click()
            p.get_by_test_id('pick-common').click()
            p.wait_for_function("JSON.parse(localStorage['@holysic/spaces_v1']).manual.id===null")
            p.get_by_test_id('pick-common').wait_for(state='detached')
            p.get_by_test_id('hs-personal-home-'+('compact' if width==320 else 'cinema')).first.wait_for()
            assert prefs()['homeLayout']['coverStyle']=='cinema'
            assert not errors and not p.evaluate('plays')
            shot('G-common')
            return
        if setup:
            btn(t('Điện ảnh','Cinematic')).wait_for();shot('A-home')
            click(t('Điện ảnh','Cinematic'));click(t('Trình phát','Player'));shot('A-player')
            return
        reason=t('Bạn hay nghe buổi sáng','Your morning rotation')
        btn(reason).wait_for();p.wait_for_timeout(4900)
        shot('C-home')
        if width==320:
            btn(reason).evaluate("el=>el.scrollIntoView({block:'center'})")
        shot('C-list')
        title=t('Lúc trời xanh','Skyline')
        actions=[p.get_by_label(prefix+title,exact=True).first.bounding_box()
                 for prefix in (t('Bỏ thích: ','Unlike: '),t('Tuỳ chọn ','Options for '))]
        assert all(box and box['height']>=44 and box['width']>=44 for box in actions),actions
        assert actions[1]['x']>=actions[0]['x']+actions[0]['width'],actions
        click(reason);txt(t('Tắt theo thói quen','Turn off listening habits')).wait_for();shot('C-why')
        click(t('Đóng','Close'))
        p.get_by_label(t('Lối tắt và tuỳ chỉnh trang chủ','Shortcuts and Home options'),exact=True).last.click()
        row=p.get_by_label(t('Theo thói quen','Use listening habits'),exact=True).last
        row.scroll_into_view_if_needed();shot('C-editor')
        size=row.bounding_box()
        assert size['height']>=44 and size['width']>=44,size
        done=txt(t('Xong','Done'))
        ratio=done.evaluate('''el=>{
            function lum(rgb){
                const c=rgb.match(/[0-9]+/g).slice(0,3).map(x=>Number(x)/255)
                    .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
                return .05+.2126*c[0]+.7152*c[1]+.0722*c[2];
            }
            const ink=lum(getComputedStyle(el).color), bg=lum(getComputedStyle(el.closest('[role=button]')).backgroundColor);
            return Math.max(ink,bg)/Math.min(ink,bg)
        }''')
        assert ratio>=4.5,(lang,width,ratio)
        print('Home editor contrast',lang,width,round(ratio,2),flush=True)
        row.click();row.click()
        done.click()
        btn(reason).wait_for()
        p.get_by_role('tab',name='HolySic',exact=True).click()
        txt(t('Giao diện & màu sắc','Look & Colours')).click();click(t('Phong cách','Styles'))
        shot('D-default')
        assert not btn(t('Dùng phong cách này','Use this style')).count()
        assert not btn(t('Nhập tệp','Import file')).count()
        if width==320:
            assert btn(t('Có sẵn','Built in')).locator('[dir=auto]').last.evaluate('e=>parseFloat(getComputedStyle(e).fontSize)')>=30
        sample=t('Đổi bài xem thử','Another sample')
        click(sample)
        p.get_by_test_id('hs-personal-look-preview').get_by_text(t('Mùa gió','Blue hour'),exact=True).wait_for()
        click('Midnight Blue');shot('D-picks')
        click(t('Trình phát','Player'));shot('D-player')
        click(t('Lời','Lyrics'));shot('D-lyrics')
        click(t('Trang chủ','Home'))
        click(t('Của tôi','Mine'));shot('D-empty')
        click(t('Có sẵn','Built in'))
        click(t('Tinh chỉnh','Fine-tune'))
        click(t('Màu','Colour'))
        bg=p.get_by_label(t('Nền','Background'),exact=True).last
        def preview():return p.get_by_test_id('hs-personal-look-preview').evaluate('e=>getComputedStyle(e).backgroundColor')
        bg.fill('#4C203F')
        p.wait_for_timeout(230)
        chosen=preview()
        bg.fill('#')
        txt(t('Đang giữ bản xem thử gần nhất.','Showing the last valid preview.')).wait_for()
        assert preview()==chosen
        assert btn(t('Dùng phong cách này','Use this style')).is_disabled()
        click(t('Bỏ tinh chỉnh','Reset adjustments'))
        click(t('Tinh chỉnh','Fine-tune'))
        click(t('Màu','Colour'))
        assert bg.input_value()=='#0B1525'
        bg.fill('#EFF4FF')
        fix=t('Thử màu dễ đọc','Preview readable colours')
        btn(fix).scroll_into_view_if_needed();shot('D-warning')
        assert btn(t('Dùng phong cách này','Use this style')).is_disabled()
        click(fix)
        click(t('Lưu thành mẫu','Save as style'))
        name=p.get_by_label(t('Tên mẫu','Style name'),exact=True)
        name.fill(' ')
        assert btn(t('Lưu mẫu','Save style')).is_disabled()
        name.fill(t('Sóng xa','Tide'))
        shot('D-save')
        click(t('Lưu mẫu','Save style'))
        btn(t('Sóng xa','Tide')).wait_for()
        assert not prefs().get('signatureVisual') and not p.evaluate('plays') and not errors,errors
    except Exception:
        print('FAIL',width,lang,errors,p.locator('body').inner_text()[-680:],flush=True)
        shot('FAIL')
        raise
    finally:p.close()
if __name__=='__main__':
    cli=argparse.ArgumentParser();cli.add_argument('web',type=Path);cli.add_argument('--chromium',required=True)
    cli.add_argument('--out',type=Path);cli.add_argument('--lang',choices=['vi','en']);cli.add_argument('--setup',action='store_true')
    cli.add_argument('--space',action='store_true')
    a=cli.parse_args()
    if a.out:a.out.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage'])
        for lang in ['vi'] if a.space else [a.lang] if a.lang else ['vi','en']:
            for w in [390,320]:check(b,a.web.resolve(),a.out,w,lang,a.setup,a.space)
        b.close()
