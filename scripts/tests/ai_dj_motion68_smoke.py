"""Real Expo/Chromium Miu stage and React commit measurements. All music/providers mocked.
python scripts/tests/ai_dj_motion68_smoke.py WEB --chromium BIN --out DIR [--baseline]
"""
import argparse, asyncio, json, mimetypes
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from playwright.async_api import async_playwright, expect
from ai_dj_cross_tab_smoke import seed, SETTINGS, KEY
from dj_context22_smoke import END

HEADING='Bản nghe thử · Phách nhẹ'
QUESTION='Chỉ anh nghe nhịp jazz nhẹ trong bản phối này.'
FIRST=f'# {HEADING}\n\n> Lắng nghe tiếng chổi trên mặt trống.\n\n- **Phách nhẹ** rồi đến tiếng bass.\n- Chừa một khoảng nhỏ cho tiếng piano.\n\n[Nghe ví dụ](https://music.example/guide)\n\n'
LINES=[f'### Ô nhịp {i:02d}\n\nMột nhịp thở; nghe phần bass {i:02d}' for i in range(1,23)]
TAIL='## Nghe lại thật khẽ\n\nTiếng đàn thả xuống ở cuối câu.'

INSTRUMENT=r"""
  // The production React renderer feeds committed roots to the standard
  // DevTools hook. Count actual host fibers under the Markdown surface that
  // received new props, not all DOM descendants or refresh-rate samples.
  window.chatWork={commits:0,existingHostProps:0,createdHosts:0,statusHostUpdates:0,updatedByCommit:[]};
  let measureChat=false,lastText='',latestRoot,seenProps=new WeakMap();
  function take(root,prime=false){
    if(!root)return;
    const stack=[root];let markdown=null,receipt=null;
    while(stack.length){
      const f=stack.pop();if(!f)continue;
      const id=f.stateNode?.getAttribute?.('data-testid');
      if(id==='dj-stream-markdown')markdown=f;
      if(id==='dj-run-status')receipt=f;
      if(markdown&&receipt)break;
      if(f.sibling)stack.push(f.sibling);
      if(f.child)stack.push(f.child);
    }
    if(!markdown)return;
    const text=markdown.stateNode.textContent;
    if(!prime&&text===lastText)return;
    lastText=text;
    let existing=0,created=0;
    const nodes=[markdown.child];
    while(nodes.length){
      const f=nodes.pop();if(!f)continue;
      if(typeof f.type==='string'&&f.stateNode instanceof Element){
        const old=seenProps.get(f.stateNode);
        if(!old)created++;
        else if(f.memoizedProps!==old)existing++;
        seenProps.set(f.stateNode,f.memoizedProps);
      }
      if(f.sibling)nodes.push(f.sibling);
      if(f.child)nodes.push(f.child);
    }
    if(receipt?.stateNode){
      if(!prime&&seenProps.get(receipt.stateNode)!==receipt.memoizedProps)chatWork.statusHostUpdates++;
      seenProps.set(receipt.stateNode,receipt.memoizedProps);
    }
    if(!prime){
      chatWork.commits++;chatWork.existingHostProps+=existing;chatWork.createdHosts+=created;
      chatWork.updatedByCommit.push(existing);
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__={
    supportsFiber:true,renderers:new Map(),inject(impl){const i=this.renderers.size+1;this.renderers.set(i,impl);return i;},
    onCommitFiberUnmount(){},
    onCommitFiberRoot(_,root){latestRoot=root.current;if(measureChat)take(latestRoot);}
  };
  window.startChatTrace=()=>{take(latestRoot,true);measureChat=true;};
  window.endChatTrace=()=>{measureChat=false;};
  window.readerRequests=[];const oldFetch=window.fetch;
  window.fetch=function(url,options){
    if(!String(url).startsWith('https://dj.invalid/v1/')||options?.method!=='POST')return oldFetch.apply(this,arguments);
    const body=JSON.parse(options.body),responses=String(url).endsWith('/responses');
    if(!body.stream)throw Error('Streaming fixture expected');
    const n=readerRequests.push(body),id='res-miu-'+n;
    let text='';
    return Promise.resolve(new Response(new ReadableStream({start(c){
      const emit=(name,payload)=>c.enqueue(new TextEncoder().encode(
        (responses?'event: '+name+'\n':'')+'data: '+JSON.stringify(responses?{type:name,...payload}:payload)+'\n\n'
      ));
      if(responses){
        emit('response.created',{response:{id}});
        emit('response.reasoning_text.delta',{response_id:id,delta:'RAW_REASONING_SENTINEL'});
      }
      window.pushMiu=(delta,last=false)=>{
        text+=delta;
        if(responses){
          if(last)emit('response.completed',{response:{id,status:'completed',output:[{
            type:'message',role:'assistant',content:[{type:'output_text',text}]}]}});
          else emit('response.output_text.delta',{delta,response_id:id});
        } else emit('',{choices:[{delta:{content:delta,reasoning_content:'RAW_REASONING_SENTINEL'},finish_reason:last?'stop':null}]});
        if(last)c.close();
      };
      window.stopMiu=()=>c.close();
      window.toolMiu=()=>{
        if(responses)throw Error('Tool fixture uses Chat Completions');
        emit('',{choices:[{index:0,delta:{tool_calls:[{index:0,id:'tool1',type:'function',
          function:{name:'dj-search-catalogue',arguments:JSON.stringify({queries:['swing piano']})}}]},finish_reason:'tool_calls'}]});
        c.close();
      };
    }}),{headers:{'Content-Type':'text/event-stream'}}));
  };
  window.animationSample=(node,ms)=>new Promise(resolve=>{
    const start=performance.now(),poses=new Set(),jaw=new Set();
    let frames=0,style=0,svg=0;
    const count=records=>{
      for(const m of records){
        if(m.type==='attributes'&&m.attributeName==='style')style++;
        if(m.target.closest?.('svg'))svg++;
      }
    };
    const obs=new MutationObserver(count);
    obs.observe(node,{attributes:true,childList:true,subtree:true});
    const r=()=>{
      const h=node.querySelector('[data-testid=miu-head]'),j=node.querySelector('[data-testid=miu-jaw]');
      if(h){const f=getComputedStyle(h);poses.add(f.transform+f.translate+f.rotate);}
      if(j){const f=getComputedStyle(j);jaw.add(f.transform+f.scale+f.opacity);}
      if(++frames<10||performance.now()-start<ms)return requestAnimationFrame(r);
      count(obs.takeRecords());obs.disconnect();
      resolve({frames,poses:poses.size,jaw:jaw.size,style,svg,ms:Math.round(performance.now()-start),
        running:node.getAnimations({subtree:true}).filter(a=>a.playState==='running').length});
    };
    requestAnimationFrame(r);
  });
"""

async def exercise(browser,args,mode):
    cc=mode in ('cc','tool','visibility','fallback-cc')
    fallback=mode.startswith('fallback-')
    ctx=await browser.new_context(viewport={'width':320 if mode=='reduced' else 390,'height':840},
        reduced_motion='reduce' if mode=='reduced' else 'no-preference',service_workers='block')
    data=seed()
    # Both exports share the exact same Vietnamese listening-room transcript.
    session=data[KEY][0];session['title']='Nghe jazz bên cửa sổ'
    studio=[
        ('Tối nay nghe jazz nhẹ được không?', 'Bắt đầu bằng tiếng piano mộc, rồi nghe cách tiếng bass đi vòng quanh giai điệu.'),
        ('Anh hay lỡ mất phách nhẹ.', 'Thử để ý tiếng chổi trên mặt trống. Nó đến rất khẽ, ngay sau tiếng bass.'),
        ('Giữ nhịp chậm nhé.', 'Ừ. Lần đầu cứ nghe, rồi hãy thử gõ theo ở lượt thứ hai.'),
    ]
    session['turns']=[dict(role=role,text=value,scopeVersion=1) for pair in studio for role,value in zip(['user','assistant'],pair)]
    data[END].update(streamingEnabled=True,apiFormat='chat_completions' if cc else 'responses')
    data['@holysic/dj_appearance_v1']={'mascot':True,'reveal':False}
    await ctx.add_init_script("if(!localStorage.getItem("+json.dumps(SETTINGS)+"))for(const [k,v] of Object.entries("+json.dumps(data)+"))localStorage.setItem(k,JSON.stringify(v));")
    await ctx.add_init_script(INSTRUMENT)
    if fallback:
        # A partially supported drawing engine can throw despite exposing
        # Element.animate. Do not let optional motion crash the actual Chat.
        await ctx.add_init_script(r'''(()=>{
          const original=Element.prototype.animate;
          window.rejectedRoomFX={miu:0,text:0};
          Element.prototype.animate=function(frames,options){
            const miu=(this.getAttribute('data-testid')||'').startsWith('miu-');
            const text=Array.isArray(frames)&&frames[0]?.transform==='translateY(3px)';
            if(miu||text){
              window.rejectedRoomFX[miu?'miu':'text']++;
              throw new DOMException('Animation parameters unavailable in this renderer','NotSupportedError');
            }
            return original.call(this,frames,options);
          };
        })();''')
    tool_started=asyncio.Event();tool_release=asyncio.Event()
    async def route(r):
        u=urlsplit(r.request.url)
        f=(args.web/(unquote(u.path).lstrip('/') or 'index.html')).resolve()
        if u.hostname=='holysic.test' and f.is_relative_to(args.web) and f.is_file():
            return await r.fulfill(path=f,content_type=mimetypes.guess_type(f)[0] or 'application/octet-stream')
        if u.hostname=='itunes.apple.com' and mode=='tool' and u.path=='/search' and parse_qs(u.query).get('term')==['swing piano']:
            tool_started.set();await tool_release.wait()
            return await r.fulfill(headers={'Access-Control-Allow-Origin':'*'},json={'resultCount':1,'results':[
                dict(trackId=91002,trackName='Nhịp nhẹ',artistName='Hiên',collectionName='Khung cửa',
                  trackTimeMillis=175000,previewUrl='https://music.example/test.mp3')
            ]})
        return await r.abort()
    await ctx.route('**/*',route)
    p=await ctx.new_page();p.set_default_timeout(13000);errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    get=p.get_by_test_id
    label=lambda n:p.get_by_label(n,exact=True)
    live=get('dj-stream-markdown');view=get('dj-transcript')
    async def shot(name):
        if args.out:
            args.out.mkdir(exist_ok=True,parents=True)
            await p.screenshot(path=args.out/f'{mode}-{name}.png')
    async def push(s,done=False):
        await p.evaluate('([s,done])=>pushMiu(s,done)',[s,done])
    def escape(s):return json.dumps(s,ensure_ascii=False)[1:-1]
    async def send(q,n):
        await p.evaluate('''()=>new Promise(ready=>{navigator.locks.request('holysic.ai.conversations.v1',
            ()=>new Promise(release=>{window.unlockMiu=release;ready()}))})''')
        await label('Tin nhắn cho DJ').fill(q)
        await label('Gửi').click()
        await get('dj-miu-preparing').wait_for()
        assert await p.evaluate('readerRequests.length')==n-1
        if mode!='reduced' and not fallback:
            preparing=await sample('preparing',390)
            print(mode,'preflight cue',preparing,flush=True)
            if not args.baseline:assert preparing['poses']>3 and not preparing['style'],preparing
        await p.evaluate('unlockMiu()')
        await p.wait_for_function('n=>readerRequests.length===n&&typeof pushMiu==="function"',arg=n)
    async def sample(phase,t):
        return await get('dj-miu-'+phase).evaluate('(e,t)=>animationSample(e,t)',t)
    async def bottom():
        await p.wait_for_function("""()=>{const n=document.querySelector('[data-testid=dj-transcript]');
          return n&&n.scrollHeight-n.clientHeight-n.scrollTop<=3}""")
    try:
        await p.goto('https://holysic.test/')
        await p.get_by_text('Bỏ qua',exact=True).click()
        await label('Nói với AI DJ').click()
        await get('dj-miu-idle').wait_for()
        await p.wait_for_timeout(1000)
        rest=await sample('idle',620)
        print(mode,'settled idle',rest,flush=True)
        if not args.baseline:assert rest['style']==0 and rest['poses']==1 and not rest['running'],rest
        await send('Tìm giúp mình một bản swing piano để nghe.' if mode=='tool' else QUESTION,1)
        await get('dj-miu-waiting').wait_for()
        if fallback:
            await push('{"reply":"'+escape(FIRST))
            await live.get_by_role('link',name='Nghe ví dụ').wait_for()
            await get('dj-miu-speaking').wait_for()
            await push(escape(TAIL)+'","searched":false,"toolCallCount":0}',True)
            await get('dj-saved-markdown').get_by_text('Tiếng đàn thả xuống ở cuối câu.',exact=True).wait_for()
            attempts=await p.evaluate('window.rejectedRoomFX')
            assert attempts['miu']>=1 and attempts['text']>=1,attempts
            assert not errors and await p.evaluate('readerRequests.length')==1,(errors,attempts)
            print('COSMETIC_FAILURE_SAFE',mode,attempts,'1 POST, Markdown and saved reply intact',flush=True)
            return
        if mode=='tool':
            await p.evaluate('()=>toolMiu()')
            await asyncio.wait_for(tool_started.wait(),10)
            await get('dj-miu-search').wait_for()
            await shot('tool')
            entering=await sample('search',430)
            await p.wait_for_timeout(450)
            settled=await sample('search',530)
            print('tool',entering,settled,flush=True)
            if not args.baseline:
                assert entering['poses']>3 and not entering['style'],entering
                assert settled['poses']==1 and not settled['style'] and not settled['running'],settled
            tool_release.set()
            await p.wait_for_function('readerRequests.length===2')
        else:
            entering=await sample('waiting',440)
            await p.wait_for_timeout(510)
            settled=await sample('waiting',630)
            await shot('waiting')
            print(mode,'wait cue & settle',entering,settled,flush=True)
            if mode=='reduced':
                assert entering['poses']==settled['poses']==1 and not settled['style'],(entering,settled)
            elif not args.baseline:
                assert entering['poses']>=5 and not entering['style'],entering
                assert settled['poses']==1 and not settled['style'] and not settled['running'],settled
        await push('{"reply":"'+escape(FIRST))
        await live.get_by_role('link',name='Nghe ví dụ').wait_for()
        await get('dj-miu-speaking').wait_for()
        await bottom()
        await p.wait_for_timeout(520)
        beat_sample=asyncio.create_task(sample('speaking',410))
        await p.wait_for_timeout(50)
        await push(escape('Lắng tai nghe'))
        await live.get_by_text('Lắng tai nghe',exact=True).wait_for()
        articulation=await beat_sample
        print(mode,'visible syllable',articulation,flush=True)
        if mode!='reduced':assert articulation['jaw']>=5,articulation
        else:assert articulation['jaw']==1 and not articulation['running'],articulation
        await shot('writing')
        await p.wait_for_timeout(330)
        held=await sample('speaking',540)
        print(mode,'stalled writing',held,flush=True)
        if not args.baseline:assert held['jaw']<=1 and not held['style'] and not held['running'],held
        if mode=='reduced':
            await push(escape('\n\n'+TAIL)+'","searched":false,"toolCallCount":0}',True)
            await get('dj-saved-markdown').get_by_text('Tiếng đàn thả xuống ở cuối câu.',exact=True).wait_for()
            return
        if mode=='visibility':
            speaking=get('dj-miu-speaking')
            if not args.baseline:
                await push(escape(' nhịp bass'))
                await p.wait_for_function('''()=>document.querySelector('[data-testid=dj-miu-speaking]').getAnimations({subtree:true}).some(a=>a.playState==='running')''')
            await p.evaluate('''()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});
              document.dispatchEvent(new Event('visibilitychange'));}''')
            await p.wait_for_timeout(120)
            hidden=await sample('speaking',320)
            assert hidden['poses']==1 and hidden['jaw']==1 and not hidden['style'] and not hidden['running'],hidden
            await p.evaluate('''()=>{Object.defineProperty(document,'hidden',{configurable:true,value:false});
              document.dispatchEvent(new Event('visibilitychange'));}''')
            shown=await sample('speaking',340)
            if not args.baseline:assert shown['poses']==1 and shown['jaw']==1 and not shown['running'],shown
            await push(escape(' ngân lên'))
            if not args.baseline:
                await p.wait_for_function('''()=>{const n=document.querySelector('[data-testid=dj-miu-speaking]');
                  const clips=n.getAnimations({subtree:true}).filter(a=>a.playState==='running');
                  if(!clips.length)return false;window.oldClips=clips;return true;}''')
            close=await label('Đóng').bounding_box()
            await p.mouse.click(close['x']+close['width']/2,close['y']+close['height']/2)
            await p.wait_for_timeout(280)
            if not args.baseline:assert await p.evaluate("oldClips.every(a=>a.playState==='idle' || a.playState==='finished')")
            await label('Nói với AI DJ').click()
            await speaking.wait_for()
            reopened=await sample('speaking',260)
            if not args.baseline:assert reopened['jaw']==1 and not reopened['running'],reopened
            assert await p.evaluate('readerRequests.length')==1
            print('visibility: cancelled hidden/closed speech, no same-syllable replay or new POST',hidden,shown,reopened,flush=True)
            return
        if mode=='tool':
            await p.evaluate('()=>stopMiu()')
            await get('dj-miu-interrupted').wait_for()
            await get('dj-task-phase').filter(has_text='Lời đáp bị ngắt').wait_for()
            await get('dj-saved-markdown').get_by_text('Lắng tai nghe',exact=True).wait_for()
            await expect(get('dj-continue-text')).to_have_count(1)
            stopping=await sample('interrupted',350)
            print(mode,'interrupted cue',stopping,flush=True)
            if not args.baseline:assert stopping['poses']>3 and not stopping['style'],stopping
            assert await p.evaluate('readerRequests.length')==2
            await shot('interrupted')
            return
        cdp=await ctx.new_cdp_session(p)
        await cdp.send('Performance.enable')
        perf=lambda rows:{x['name']:x['value'] for x in rows['metrics']}
        pre=perf(await cdp.send('Performance.getMetrics'))
        await p.evaluate('()=>startChatTrace()')
        for i,line in enumerate(LINES,1):
            await push(escape(('\n\n' if i==1 else '')+line))
            await live.get_by_role('heading',name=f'Ô nhịp {i:02d}').wait_for()
            await push(escape(' ngân, rồi thả tay.\n\n'))
            await live.get_by_text(f'Một nhịp thở; nghe phần bass {i:02d} ngân, rồi thả tay.',exact=True).wait_for()
        await p.evaluate('()=>endChatTrace()')
        post=perf(await cdp.send('Performance.getMetrics'))
        trace=await p.evaluate('chatWork')
        print(mode,'same 44 Markdown publications',trace,'JS ms',round((post['ScriptDuration']-pre['ScriptDuration'])*1000,1),flush=True)
        assert trace['commits']==44 and trace['existingHostProps']>0,trace
        if not args.baseline:assert trace['existingHostProps']<950,trace
        # Real wheel, not a scripted scroll; a focused old link is not chased
        # by completion and remains a safe HTTPS anchor.
        await bottom()
        box=await view.bounding_box()
        await p.mouse.move(box['x']+180,box['y']+90)
        gap=lambda: view.evaluate('n=>n.scrollTop')
        await p.mouse.wheel(0,-21)
        await get('dj-latest').wait_for()
        await p.wait_for_timeout(170)
        before=await gap()
        await push(escape(TAIL))
        await live.get_by_role('heading',name='Nghe lại thật khẽ').wait_for()
        assert abs(await gap()-before)<=2
        await shot('reader')
        assert 'RAW_REASONING_SENTINEL' not in await p.locator('body').inner_text()
        await push('","searched":false,"toolCallCount":0}',True)
        await get('dj-saved-markdown').get_by_text('Tiếng đàn thả xuống ở cuối câu.',exact=True).wait_for()
        await get('dj-miu-complete').wait_for()
        await shot('complete')
        assert await p.evaluate('readerRequests.length')==1
        assert not errors,errors
    except Exception:
        await shot('error')
        raise
    finally:
        tool_release.set()
        await ctx.close()

async def run(args):
    async with async_playwright() as pw:
        browser=await pw.chromium.launch(executable_path=args.chromium,args=['--disable-dev-shm-usage'])
        try:
            for mode in args.modes.split(','):
                await exercise(browser,args,mode)
                print('PASS',mode,flush=True)
        finally:await browser.close()

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('web',type=Path)
    ap.add_argument('--chromium',required=True)
    ap.add_argument('--out',type=Path)
    ap.add_argument('--baseline',action='store_true')
    ap.add_argument('--modes',default='cc,responses,tool,reduced,visibility,fallback-cc,fallback-responses')
    args=ap.parse_args();args.web=args.web.resolve()
    asyncio.run(run(args))
