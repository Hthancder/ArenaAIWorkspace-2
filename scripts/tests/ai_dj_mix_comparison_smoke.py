"""Exercise the real A/B composer with local catalogue fixtures only. No real API, account or music."""
import argparse,asyncio,json,mimetypes,re
from pathlib import Path
from urllib.parse import urlsplit,parse_qs,unquote
from playwright.async_api import async_playwright

async def main(root,executable):
    root=root.resolve(); endpoint='https://dj.invalid/v1'; provider='custom-openai-compatible'
    cats=['prompt','catalogue_query','catalogue_result']; features=['ai-dj','ai-dj-search','ai-dj-agent']
    seed={'@holysic/ai/custom_provider_v1':dict(version=1,label='Fixture',baseUrl=endpoint,modelId='test',modelMode='manual',apiFormat='chat_completions',allowInsecureHttp=False,models=[],customHeaderNames=[]),
          '@holysic/ai/settings_v1':dict(version=1,masterEnabled=True,providerProfileId=provider,modelId='test',enabledFeatureIds=features,remoteDataCategories=cats,
                consents=[dict(providerId=provider,featureId=f,policyVersion='ai-dj-custom-endpoint-v4',grantedAt=1700000000000,categories=cats[:i+1]) for i,f in enumerate(features)])}
    requests=[];catalog=[];issues=[]
    async with async_playwright() as pw:
      browser=await pw.chromium.launch(executable_path=executable,args=['--disable-dev-shm-usage'])
      try:
        ctx=await browser.new_context(viewport={'width':320,'height':650},service_workers='block')
        await ctx.add_init_script('if(!localStorage.getItem("@holysic/ai/settings_v1"))for(const [k,v] of Object.entries('+json.dumps(seed)+'))localStorage.setItem(k,JSON.stringify(v));')
        async def route(r):
          u=urlsplit(r.request.url);h={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}
          if r.request.method=='OPTIONS':return await r.fulfill(status=204,headers=h)
          if u.hostname=='dj.invalid':
            body=r.request.post_data_json;requests.append(body)
            if body.get('tools'):
              args=json.loads(body['messages'][-1]['content']);msg={'tool_calls':[{'id':'compare','type':'function','function':{'name':'search-ai-dj-catalog','arguments':json.dumps(args)}}]};reason='tool_calls'
            else:
              msg={'content':json.dumps(dict(summary='Studio fixture',searchTerms=['fixture red','fixture blue','fixture green'],proposedExclusions=[],uncertainties=[],needsClarification=False,clarificationQuestion=None))};reason='stop'
            return await r.fulfill(headers=h,json={'choices':[{'finish_reason':reason,'message':msg}]})
          if u.hostname=='itunes.apple.com' and u.path=='/search':
            term=parse_qs(u.query).get('term',[''])[0]
            if term in ['fixture red','fixture blue','fixture green']:
              catalog.append(term);off=['fixture red','fixture blue','fixture green'].index(term)*10
              rows=[dict(wrapperType='track',kind='song',trackId=41000+i,trackName='Studio Song '+str(i),artistName='Studio Artist '+str(i%15),trackTimeMillis=180000) for i in range(off,off+10)]
              return await r.fulfill(headers=h,json={'resultCount':len(rows),'results':rows})
          if u.hostname=='holysic.test':
            path=(root/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
            if path.is_relative_to(root) and path.is_file():return await r.fulfill(path=path,content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream')
          return await r.abort()
        await ctx.route('**/*',route);p=await ctx.new_page();p.set_default_timeout(13000);p.on('pageerror',lambda e:issues.append(str(e)))
        await p.goto('https://holysic.test');await p.get_by_text('Bỏ qua',exact=True).click()
        await p.get_by_label('Nói với AI DJ',exact=True).click();await p.get_by_test_id("dj-context-menu").click(); await p.get_by_text('Soạn một bản mix',exact=True).click()
        await p.get_by_label('Mô tả mix, tối đa 500 ký tự').fill('fixture studio');await p.get_by_text('Tạo mix',exact=True).click()
        comp=p.get_by_role('button',name='So sánh hai bản mix A/B');await comp.wait_for()
        before=await p.evaluate("()=>[localStorage.getItem('@holysic/playlists_v1'),localStorage.getItem('@holysic/playback_session_v1')]")
        # Deliberately dropped tracks cannot be silently returned by B.
        drop=p.get_by_role('button',name=re.compile('^Bỏ khỏi preview:')).first
        dropped=(await drop.get_attribute('aria-label')).split(': ',1)[1]
        await drop.click()
        async def visible_names():
          rows=await p.locator('[data-testid^="mix-ab-row-"]').all_inner_texts()
          return [re.search(r'Studio Song [0-9]+',line).group() for line in rows]
        assert not await p.get_by_text('Bài mới với bạn',exact=True).count()
        await comp.click();original=await visible_names();assert len(original)>=4 and dropped not in original
        await p.get_by_test_id('mix-ab-lock-0').click();await p.get_by_test_id('mix-ab-lock-3').click();await p.get_by_test_id('mix-ab-generate').click()
        b=await visible_names();assert len(b)==len(original) and b!=original and dropped not in b and b[0]==original[0] and b[3]==original[3];assert len(set(b))==len(b)
        await p.get_by_test_id('mix-ab-view-a').click();assert await visible_names()==original
        await p.get_by_test_id('mix-ab-cancel').click();await comp.click();assert await visible_names()==original
        await p.get_by_test_id('mix-ab-lock-0').click();await p.get_by_test_id('mix-ab-lock-3').click();await p.get_by_test_id('mix-ab-generate').click();assert await visible_names()==b
        await p.get_by_test_id('mix-ab-use').click();await comp.wait_for()
        assert await p.evaluate("()=>[localStorage.getItem('@holysic/playlists_v1'),localStorage.getItem('@holysic/playback_session_v1')]")==before
        await p.get_by_label('Tên playlist đã chọn').fill('Studio B fixture');save=p.get_by_text('Lưu playlist',exact=True);await save.click()
        await p.get_by_text('Đã lưu playlist trên thiết bị.',exact=True).wait_for();await save.click()
        stored=await p.evaluate("""()=>JSON.parse(localStorage.getItem('@holysic/playlists_v1')||'[]').filter(x=>x.name==='Studio B fixture')""")
        assert len(stored)==1 and [t['title'] for t in stored[0]['tracks']]==b
        # Invalidate authority while a second comparison is open: local review cannot commit an old recipient's preview.
        await comp.click();await p.get_by_test_id('mix-ab-generate').click();await p.evaluate("""()=>{let k='@holysic/ai/custom_provider_v1',x=JSON.parse(localStorage.getItem(k));x.baseUrl='https://different.invalid/v1';localStorage.setItem(k,JSON.stringify(x));}""")
        await p.get_by_test_id('mix-ab-use').click();await p.get_by_text('Quyền hoặc endpoint đã đổi. Hãy tạo mix mới.',exact=True).wait_for()
        assert len(requests)==2 and len(catalog)==3 and not issues,(len(requests),catalog,issues)
        print('PASS real 320px Composer A/B: deliberate removal, two locked slots, true differences, A intact on cancel, B saved in exact order once, no music writes or new queries before confirmation; changed recipient refused.')
      finally:await browser.close()
if __name__=='__main__':
    a=argparse.ArgumentParser();a.add_argument('export',type=Path);a.add_argument('--chromium');o=a.parse_args();asyncio.run(main(o.export,o.chromium))
