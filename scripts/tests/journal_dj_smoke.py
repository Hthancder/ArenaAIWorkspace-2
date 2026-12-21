"""E5/E6. Browser-only, HTTPS app + scripted provider; all egress intercepted.
1. Normal build (must have neither entry, even with master enabled and full consent):
   python scripts/tests/journal_dj_smoke.py <regular-export> --release [--chromium path/to/chromium]
2. In a separate disposable copy of the source with synthetic fixtures only, change the
   single literal 'const reviewBuild=false;' in src/services/ai-dj/journalDj.ts to true.
   Export WEB to a fresh local directory. Never publish that test build or copy it back.
   python scripts/tests/journal_dj_smoke.py <review-export> [--chromium path/to/chromium]
"""
import argparse, json, mimetypes
from datetime import date,timedelta
from pathlib import Path
from urllib.parse import urlsplit,unquote
from playwright.sync_api import expect, sync_playwright

from ai_dj_day_replay_handoff_smoke import fixture, HISTORY, KEY, PROVIDER, QUEUE, SETTINGS
from journal_media_smoke import image_data, DRAFT, PRIVATE, PREFIX

SITE='https://holysic.test/'
EXIF='HS_EXIF_21.0285N_105.8542E'
ANSWER='PRIVATE-REPLY'
CASES=['keyboard','locked','day','chat','cancel','off','revoke','provider','history','draft','wipe','receipt','partial','responses','offline','unsafe','guest']
def scenario(browser,root,mode,shots):
    state,day=fixture()
    prev=(date.fromisoformat(day)-timedelta(days=1)).isoformat()
    state[PREFIX+prev]=dict(schema=1,day=prev,version=1,draft=None,saved=dict(
        text='Về nhà qua mưa',version=1,mood=None,photos=[],updatedAt=state[HISTORY][0]['playedAt']-86400000))
    if mode=='day':del state[PREFIX+day]
    if mode=='responses':state[PROVIDER]['apiFormat']='responses'
    if mode=='partial':
        state[SETTINGS]['remoteDataCategories'].remove('listening_history')
        state[SETTINGS]['consents'][-1]['categories'].remove('listening_history')
    if mode=='unsafe':state[PROVIDER].update(baseUrl='http://dj.invalid/v1',allowInsecureHttp=True)
    width=320 if mode in ('chat','off','responses','keyboard') else 390
    ctx=browser.new_context(viewport={'width':width,'height':568 if width==320 else 844},
        timezone_id='Asia/Ho_Chi_Minh',service_workers='block')
    ctx.add_init_script("""
        // Rotate an authority or day revision at final request serialization, after the
        // review and credential reads. No storage event reaches this same window.
        const stringify=JSON.stringify;
        JSON.stringify=function(x,...args){
          const s=stringify(x,...args);
          if(window.rotate && x?.model==='test' && (x?.messages || x?.input)){
            const [k,v]=window.rotate;window.rotate=null;window.fired=true;
            if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v);
          }
          return s;
        };

        window.traces=[];
        const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){
          if(!k.startsWith('@holysic/journal_v1:'))window.traces.push(String(v));
          return set.call(this,k,v);
        };
    """)
    calls=[]; errors=[]; logs=[]; egress=[]; held=[]
    def route(r):
        u=urlsplit(r.request.url)
        if u.hostname=='holysic.test':
            f=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if f.is_relative_to(root) and f.is_file():return r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
            return r.fulfill(status=200,content_type='text/html',body='<html></html>')
        if u.hostname=='dj.invalid' and u.path in ('/v1/chat/completions','/v1/responses'):
            h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*','Access-Control-Allow-Methods':'POST'}
            if r.request.method=='OPTIONS':return r.fulfill(status=204,headers=h)
            b=r.request.post_data_json;calls.append(b)
            if mode=='cancel':held.append(r);return
            if mode=='offline':return r.fulfill(status=503,headers=h,json={'error':'unavailable'})
            journal='No external search, tools' in json.dumps(b)
            reply=ANSWER+' '+PRIVATE if journal and PRIVATE in json.dumps(b) else 'Gợi ý theo ngày đã chọn.' if journal else 'Ordinary answer'
            result=json.dumps(dict(reply=reply,searched=False,toolCallCount=0))
            if u.path=='/v1/responses':
                return r.fulfill(headers=h,json={'status':'completed','output':[{'type':'message','role':'assistant',
                    'content':[{'type':'output_text','text':result}]}]})
            return r.fulfill(headers=h,json={'choices':[{'finish_reason':'stop','message':{'content':result}}]})
        egress.append(r.request.url+' '+str(r.request.post_data));r.abort()
    ctx.route('**/*',route)
    p=ctx.new_page();p.set_default_timeout(12000)
    p.on('pageerror',lambda e:errors.append(str(e)));p.on('console',lambda m:logs.append(m.text))
    p.goto(SITE+'seed')
    p.evaluate('state=>{for(const [k,v] of Object.entries(state))localStorage.setItem(k,JSON.stringify(v))}',state)
    tid=p.get_by_test_id
    def boot():
        p.goto(SITE)
        if not p.evaluate("localStorage.getItem('@holysic/preferences_v1')"):
            p.get_by_text('Bỏ qua',exact=True).click()
        p.get_by_role('tab',name='Thư viện',exact=True).wait_for()
    def library(initial=True):
        p.get_by_role('tab',name='Thư viện',exact=True).click()
        p.get_by_text('Lịch sử nghe',exact=True).last.click();tid('library-day-replay').click()
        if initial:tid('journal-previous').click()
        tid('journal-stats').wait_for()
    def read(k):return p.evaluate('k=>JSON.parse(localStorage.getItem(k))',k)
    def capture(name):
        if shots:
            p.wait_for_timeout(200);p.screenshot(path=shots/(name+'.png'))
    def quiet():
        content=json.dumps([logs,egress,p.evaluate("window.traces"),p.evaluate(
            "()=>Object.entries(localStorage).filter(([k])=>!k.startsWith('@holysic/journal_v1:'))")])
        assert not any(s in content for s in [PRIVATE,DRAFT,EXIF,ANSWER])
        assert not errors,errors
        assert not any(s in json.dumps(calls) for s in [DRAFT,EXIF,'PRIVATE-EVENT-','itunes-private-','data:image/','@holysic/','/9j/'])
    def submit():
        tid('journal-dj-send').click()
        p.locator('[data-testid=journal-dj-answer],[data-testid=journal-dj-error]').first.wait_for()
        assert not tid('journal-dj-error').count(),tid('journal-dj-panel').inner_text()
    def wire():
        b=calls[-1];assert not b.get('tools') and b.get('store') is False
        msgs=b.get('messages') or b['input']
        content=next(m['content'] for m in msgs if m['role']=='user')
        if isinstance(content,list):content=content[0]['text']
        return json.loads(content)['days']
    def regular():
        p.get_by_label('Tin nhắn cho DJ',exact=True).fill('Explain swing again.')
        p.get_by_label('Gửi',exact=True).click();p.get_by_text('Ordinary answer',exact=True).last.wait_for()
        assert PRIVATE not in json.dumps(calls[-1]) and ANSWER not in json.dumps(calls[-1])
        quiet()
    try:
        boot()
        if mode=='release':
            library()
            tid('journal-tools').click();tid('journal-export').wait_for()
            expect(tid('journal-dj')).to_have_count(0)
            p.get_by_role('tab',name='Trang chủ',exact=True).click();p.get_by_label('Nói với AI DJ',exact=True).click()
            p.get_by_label('Tin nhắn cho DJ',exact=True).wait_for()
            tid('dj-context-menu').click();tid('dj-open-memory').wait_for()
            expect(tid('dj-open-journal')).to_have_count(0)
            assert not calls
        elif mode=='chat':
            p.get_by_label('Nói với AI DJ',exact=True).click()
            draft=p.get_by_label('Tin nhắn cho DJ',exact=True)
            draft.fill('Keep my draft')
            tid('dj-context-menu').click();tid('dj-open-journal').click()
            tid('journal-dj-allow').wait_for();capture('chat-range')
            tid('journal-dj-from').fill('29/02/2025');tid('journal-dj-allow').click()
            tid('journal-dj-error').wait_for()
            tid('journal-dj-from').fill(prev);tid('journal-dj-through').fill(day)
            tid('journal-dj-query').fill('HS_DRAFT_E5');tid('journal-dj-allow').click()
            tid('journal-dj-new').wait_for();expect(tid('journal-dj-day-'+day)).to_have_count(0)
            tid('journal-dj-new').click();tid('journal-dj-query').fill('ve nha qua mua')
            tid('journal-dj-allow').click();tid('journal-dj-day-'+prev).wait_for()
            expect(tid('journal-dj-day-'+day)).to_have_count(0)
            tid('journal-dj-new').click();tid('journal-dj-query').fill('')
            tid('journal-dj-allow').click();tid('journal-dj-day-'+day).click();tid('journal-dj-day-'+prev).click()
            assert PRIVATE not in tid('journal-dj-panel').inner_text() and 'Về nhà' not in tid('journal-dj-panel').inner_text()
            capture('chat-days');tid('journal-dj-select').click();tid('journal-dj-review').wait_for()
            tid('journal-dj-note-'+prev).click();capture('chat-preview')
            assert not calls and PRIVATE not in tid('journal-dj-panel').inner_text()
            submit()
            rows=wire();assert len(rows)==2 and rows[1]==dict(day=prev,note='Về nhà qua mưa') and set(rows[0])=={'summary','day'}
            tid('journal-dj-again').click();tid('journal-dj-allow').wait_for()
            p.get_by_label('Về hội thoại',exact=True).last.click()
            expect(draft).to_have_value('Keep my draft')
            regular()
        else:
            library()
            if mode=='day':
                tid('journal-write').click();tid('journal-note').fill(PRIVATE)
                with p.expect_file_chooser() as chooser:tid('journal-add-photo').click()
                chooser.value.set_files(dict(name='test.jpg',mimeType='image/jpeg',buffer=image_data()))
                tid('journal-photo-0').wait_for();expect(tid('journal-status')).to_have_text('Đã lưu nháp')
                tid('journal-save').click();tid('journal-saved').wait_for()
                tid('journal-write').click();tid('journal-note').fill(DRAFT)
                expect(tid('journal-status')).to_have_text('Đã lưu nháp');tid('journal-editor-back').click()
                contents=read(PREFIX+day)
                assert contents['saved']['photos'] and contents['draft']['text']==DRAFT
                tid('journal-tools').click();tid('journal-export').click()
                tid('journal-export-preview').click();tid('journal-file-preview').wait_for()
                assert all(s not in tid('journal-file-preview').inner_text() for s in [PRIVATE,DRAFT,EXIF])
                tid('journal-tools-back').click();tid('journal-tools-back').click()
            else:tid('journal-tools').click()
            tid('journal-dj').wait_for();tid('journal-dj').click()
            tid('journal-dj-panel').wait_for()
            if mode=='unsafe':
                tid('journal-dj-error').wait_for();expect(tid('journal-dj-send')).to_have_count(0)
                assert not calls
            else:
                assert not tid('journal-dj-error').count(),tid('journal-dj-error').inner_text()
                note=tid('journal-dj-note-'+day);stats=tid('journal-dj-stats-'+day)
                expect(note).to_have_attribute('aria-checked','false')
                assert PRIVATE not in tid('journal-dj-panel').inner_text() and not calls
                if mode=='partial':
                    expect(stats).to_have_count(0);expect(tid('journal-dj-send')).to_be_disabled()
                else:expect(stats).to_have_attribute('aria-checked','true')
                if mode=='day':
                    capture('day-review')
                    submit();assert len(calls)==1 and set(wire()[0])=={'summary','day'} and PRIVATE not in json.dumps(calls)
                    tid('journal-dj-again').click()
                note.click();expect(tid('journal-dj-text-'+day)).to_have_text(PRIVATE)
                if mode=='keyboard':
                    p.evaluate("""()=>{
                      const css=[...document.styleSheets].flatMap(s=>[...s.cssRules])
                        .filter(r=>r.selectorText?.startsWith('.')&&r.style.fontSize.endsWith('px'))
                        .map(r=>r.selectorText+':not([style*="ionicons" i]){font-size:'+parseFloat(r.style.fontSize)*2+'px!important;line-height:1.23!important}');
                      for(let n=8;n<=44;n+=.5)css.push('[style*="font-size: '+n+'px"]:not([style*="ionicons" i]){font-size:'+n*2+'px!important;line-height:1.23!important}');
                      const s=document.createElement('style');s.textContent=css.join(' ');document.head.append(s)
                    }""")
                    stats.evaluate("e=>{e.focus();e.scrollIntoView({block:'start'})}")
                    for key in ['note-'+day,'question','send']:
                        p.keyboard.press('Tab');p.wait_for_timeout(175)
                        pos=tid('journal-dj-'+key).evaluate("""e=>{
                          const r=e.getBoundingClientRect();
                          return [e===document.activeElement,r.width>=44&&r.height>=44,
                            [r.top+3,r.top+r.height/2,r.bottom-3].every(y=>e.contains(document.elementFromPoint(r.x+r.width/2,y)))]
                        }""")
                        capture('keyboard-'+key)
                        assert all(pos),(key,pos)
                    assert not calls
                elif mode=='locked':
                    other=ctx.new_page();other.goto(SITE+'seed')
                    other.evaluate("""()=>{navigator.locks.request('holysic-listening-v1',async()=>{
                      window.held=true; await new Promise(r=>window.release=r)
                    })}""")
                    other.wait_for_function('window.held')
                    tid('journal-dj-send').click();tid('journal-dj-error').wait_for()
                    other.evaluate('window.release()');assert not calls
                elif mode in ('day','partial','responses'):
                    if mode!='partial':stats.click()
                    submit();assert wire()==[dict(day=day,note=PRIVATE)]
                    assert len(calls)==(2 if mode=='day' else 1)
                    expect(tid('journal-dj-answer')).to_contain_text(ANSWER)
                    tid('journal-dj-again').click();expect(note).to_have_attribute('aria-checked','false')
                    if mode=='day':
                        assert read(KEY) is None
                        queue=read(QUEUE)
                        assert [song['id'] for song in queue['queue']]==['itunes-private-70']
                        tid('journal-tools-back').click()
                        p.get_by_role('tab',name='Tìm kiếm',exact=True).click()
                        tid('music-search-input').fill('Repeated melody')
                        p.wait_for_timeout(700)
                        visible=p.locator('body').inner_text()
                        assert not any(x in visible for x in (PRIVATE,DRAFT,EXIF,ANSWER)) and len(calls)==2
                        p.get_by_role('tab',name='Trang chủ',exact=True).click()
                        p.get_by_label('Nói với AI DJ',exact=True).click();regular()
                elif mode=='off':
                    other=ctx.new_page();other.goto(SITE+'seed')
                    other.evaluate("k=>{const s=JSON.parse(localStorage.getItem(k));s.masterEnabled=false;localStorage.setItem(k,JSON.stringify(s))}",SETTINGS)
                    tid('journal-dj-panel').wait_for(state='detached');expect(tid('journal-dj')).to_have_count(0)
                    tid('journal-tools-back').click();tid('journal-saved').wait_for()
                    boot();library(False);tid('journal-saved').wait_for();tid('journal-tools').click()
                    tid('journal-export').wait_for();expect(tid('journal-dj')).to_have_count(0)
                    tid('journal-tools-back').click();tid('journal-resume').click()
                    tid('journal-note').fill('Mưa đã tạnh');tid('journal-save').click()
                    expect(tid('journal-saved')).to_contain_text('Mưa đã tạnh')
                    assert not calls
                elif mode=='cancel':
                    tid('journal-dj-send').click();p.wait_for_timeout(200)
                    assert held
                    assert p.evaluate("async()=>!(await navigator.locks.query()).held.some(x=>x.name==='holysic-listening-v1')")
                    tid('journal-dj-stop').click()
                    held[0].fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'choices':[{'finish_reason':'stop','message':{'content':ANSWER}}]})
                    p.wait_for_timeout(300)
                    expect(tid('journal-dj-answer')).to_have_count(0);assert len(calls)==1
                elif mode=='offline':
                    tid('journal-dj-send').click();tid('journal-dj-error').wait_for()
                    p.wait_for_timeout(600);assert len(calls)==1
                    tid('journal-dj-again').click();expect(note).to_have_attribute('aria-checked','false')
                else:
                    if mode=='revoke':
                        submit();assert len(calls)==1 and wire()[0]['note']==PRIVATE
                        tid('journal-dj-again').click()
                        expect(note).to_have_attribute('aria-checked','false');note.click()
                    if mode=='draft':
                        modified=read(PREFIX+day);modified['version']+=1;modified['draft']['version']+=1
                        k,v=PREFIX+day,modified
                    elif mode=='history':k,v=HISTORY,None
                    elif mode=='wipe':k,v='@holysic/journal_clear_v1','cleared'
                    elif mode=='provider':k,v=PROVIDER,{**read(PROVIDER),'baseUrl':'https://different.invalid/v1'}
                    elif mode=='guest':
                        k='@holysic/preferences_v1'
                        v={**(read(k) or {}),'guestMode':True}
                    elif mode=='receipt':k,v=SETTINGS,{**read(SETTINGS),'masterEnabled':False}
                    else:k,v=SETTINGS,{**read(SETTINGS),'consents':[]}
                    p.evaluate('x=>{window.rotate=x}',[k,None if v is None else json.dumps(v)])
                    n=len(calls);tid('journal-dj-send').click();tid('journal-dj-error').wait_for()
                    assert p.evaluate('window.fired') and len(calls)==n and not any('different.invalid' in e for e in egress)
                    assert PRIVATE not in tid('journal-dj-panel').inner_text()
        quiet()
        print('PASS',mode,len(calls),'scripted requests',flush=True)
    except Exception:
        print('FAIL',mode,'requests',len(calls),'errors',errors,flush=True)
        capture('fail-'+mode)
        raise
    finally:ctx.close()

if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium')
    a.add_argument('--release',action='store_true');a.add_argument('--case',choices=CASES,action='append');a.add_argument('--shots',type=Path)
    v=a.parse_args()
    if v.shots:v.shots.mkdir(parents=True,exist_ok=True)
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=v.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in (['release'] if v.release else (v.case or CASES)):scenario(b,v.export.resolve(),mode,v.shots)
        finally:b.close()
