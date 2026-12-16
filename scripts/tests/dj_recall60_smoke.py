"""Actual Chat, synthetic provider, no credentials or live network. Run via:
python -B scripts/tests/dj_profile23_smoke.py WEB_EXPORT --chromium CHROME \
    --modes r60-memory-chat,r60-memory-responses --out PROOF
Use before60-memory-chat with a frozen R59 export to reproduce the original miss.
"""
import json
from ai_dj_cross_tab_smoke import KEY,SETTINGS

MEM='@holysic/ai/ai_dj_memory_v1'
OWNER='@holysic/ai/dj_memory_owner_v1'
READ='dj-recall-personal-notes'
WRITE='dj-suggest-memory'
OLD='anh thích màu xanh da trời'
COLOUR='anh thích màu hổ phách'
DRAW='anh thường mở cello khi vẽ'
TRAVEL='anh hay đạp xe sau giờ học'
FACTS=(COLOUR,DRAW,TRAVEL)
QUESTION='Miu nhớ gì về anh?'
EARLY='Em không nhớ gì cả.'
EMPTY='Miu chưa có ghi chú nào được chia sẻ để trả lời câu này.'
SCOPE=['Tên gọi và kiểu trình phát','Nhớ qua các cuộc trò chuyện']

async def probe(p,mode,send,storage,reload,snap,consent,reply):
    by=p.get_by_test_id
    def label(s):return p.get_by_label(s,exact=True)
    async def fresh():await label('Cuộc trò chuyện mới').click()
    async def finish():await by('dj-stop-run').wait_for(state='detached',timeout=15000)
    async def count():return await p.evaluate('requests.length')
    async def body():return await p.evaluate('requests.at(-1).body')
    async def invoke(args):await p.evaluate('d=>requests.at(-1).call("dj-recall-personal-notes",d)',args)
    async def private_set(key,value):await p.evaluate('([k,v])=>localStorage.setItem(k,JSON.stringify(v))',[key,value])
    async def next_request(callback):
        n=await count()
        await callback
        await p.wait_for_function('n=>requests.length===n+1',arg=n,timeout=11000)
        req=await body()
        text=json.dumps(req,ensure_ascii=False)
        owner=await storage(OWNER)
        for blocked in (OLD,'OLD_PRIVATE','nauto-','createdAt','updatedAt','confirmedAt','requestedFor','expiresAt','revision":"',owner):
            if blocked:assert blocked not in text,blocked
        return req
    def tools(req):
        return [(t.get('function') or t)['name'] for t in req.get('tools',[])]
    def window(req):
        if 'input' in req:
            rows=[json.loads(i['output']) for i in req['input'] if i.get('type')=='function_call_output']
        else:
            rows=[json.loads(i['content']) for i in req['messages'] if i.get('role')=='tool']
        assert rows and all(r['tool']==READ for r in rows),rows
        return rows[-1]['result']
    async def keep(fact,category,replace=None):
        directive='Sửa ghi nhớ thành' if replace else 'AI DJ nhớ là'
        wire=await send(directive+' “'+fact+'”')
        assert WRITE in wire and 'OLD_PRIVATE' not in wire
        decision=dict(action='save_requested',category=category,quote=fact,requestEvidence=directive,continueTask=False)
        if replace:
            assert replace in wire
            decision.update(replaces=replace)
        await p.evaluate('d=>requests.at(-1).call("dj-suggest-memory",d)',decision)
        await finish()
        n=(await storage(MEM))[0]
        assert n['text']==fact and n['origin']=='requested' and n['requestedFor'],n
        return n

    await consent(SCOPE)
    prior=await keep(OLD,'personal_preference')
    changed=await keep(COLOUR,'personal_preference',OLD)
    assert changed['id']==prior['id'] and changed['revision']!=prior['revision']
    await keep(DRAW,'listening_context')
    await keep(TRAVEL,'personal_preference')
    saved=await storage(MEM)
    assert len(saved)==4
    await reload()
    await fresh()
    wire=await send(QUESTION)
    assert READ in wire and not any(t in wire for t in (*FACTS,OLD,'OLD_PRIVATE'))
    if mode.startswith('before60-'):
        await invoke(dict(phrase='nhớ gì',topic=None,continueTask=False))
        await finish()
        assert await count()==1
        await label('Ghi chú liên quan trên máy').click()
        assert 'Không thấy ghi chú' in await by('dj-local-note-recall').inner_text()
        await snap('r59-closed-on-miss')
        print('REPRO',mode,'three explicitly released facts, fresh chat, one provider round then local-only miss.')
        return

    assert 'overview' in wire and 'nextPage' in wire
    miss=dict(view=None,phrase='nhớ gì',topic=None,page=None,continueTask=False)
    broad=dict(view='overview',phrase=None,topic=None,page=1,continueTask=False)
    page2={**broad,'page':2}
    first=await next_request(invoke(miss))
    assert window(first)=={'status':'miss'} and tools(first)==[READ]
    assert not any(f in json.dumps(first,ensure_ascii=False) for f in FACTS)
    repair=await next_request(p.evaluate('s=>requests.at(-1).reply(s)',EARLY))
    assert tools(repair)==[READ] and 'Only the filter missed.' in json.dumps(repair)
    assert EARLY not in await by('dj-transcript').inner_text()
    front=await next_request(invoke(broad))
    assert window(front)==dict(status='matched',requestedPreferences=[TRAVEL,DRAW],nextPage=2),window(front)
    assert COLOUR not in json.dumps(front,ensure_ascii=False)
    assert tools(front)==[READ]
    end=await next_request(invoke(page2))
    assert window(end)==dict(status='matched',requestedPreferences=[COLOUR]),window(end)
    assert not tools(end)
    answer='Em nhớ lúc vẽ anh hay mở cello. Anh thích màu hổ phách và thường đạp xe sau giờ học.'
    await reply(answer)
    transcript=await by('dj-transcript').inner_text()
    assert transcript.count(answer)==1 and await count()==5,transcript
    assert not any(s in transcript for s in (OLD,EARLY,'Lượt này tra','Miu chưa lưu','Đã nhớ','OLD_PRIVATE','đã lưu ghi chú')),transcript
    assert await by('dj-local-note-recall').count()==1 and not await by('dj-auto-memory-receipt').count()
    assert await storage(MEM)==saved
    # The tool itself is never serialized to history. Its answer is local prose,
    # not an authorization to re-send to a later model or another topic.
    archive=await storage(KEY)
    turns=[t for r in archive for t in r['turns'] if t['text']==answer]
    assert len(turns)==1 and 'memory' in turns[0].get('privateScopes',[])
    assert 'noteLookup' not in turns[0] and 'requestedPreferences' not in str(turns[0])
    await snap('r60-recalled')
    await by('dj-context-menu').click()
    assert '3 điều bạn nhờ nhớ' in await by('dj-chat-disclosure').inner_text()
    await by('dj-context-menu').click()
    await label('Ghi chú liên quan trên máy').click()
    local=by('dj-local-note-recall')
    await local.get_by_text(COLOUR,exact=True).wait_for()
    assert 'đã sửa' in await local.inner_text() and OLD not in await local.inner_text()
    assert not await local.get_by_text('OLD_PRIVATE',exact=True).count()
    await by('dj-more-local-notes').click()
    await local.get_by_text('OLD_PRIVATE',exact=True).wait_for()
    assert 'Không gửi lần này' in await local.inner_text()
    assert await count()==5
    await label('Ghi chú liên quan trên máy').click()
    wire=await send('Nhịp ba có mấy phách?')
    assert not any(s in wire for s in (*FACTS,answer,'OLD_PRIVATE'))
    await reply('Có ba phách.')
    print('PASS',mode,'fresh chat, missed filter, premature answer withheld, scoped overview and linked page 2; latest correction, one natural answer, private card only on tap, no follow-up leak.')

    await by('dj-context-menu').click()
    await by('dj-context-sources').click()
    await label('Bỏ Ghi chú').click()
    await by('dj-context-menu').click()
    wire=await send(QUESTION)
    assert READ not in wire and WRITE not in wire and not any(s in wire for s in (*FACTS,answer,'OLD_PRIVATE'))
    await reply('Chỉ dùng cuộc trò chuyện này nhé.')
    owner=await storage(OWNER)
    async def one(expected):
        await reload()
        await fresh()
        wire=await send(QUESTION)
        assert READ in wire and not any(s in wire for s in (*FACTS,answer,'OLD_PRIVATE'))
        await invoke(broad)
        await finish()
        assert await count()==1
        await by('dj-transcript').get_by_text(expected,exact=True).wait_for()
        transcript=await by('dj-transcript').inner_text()
        assert all(f not in transcript for f in FACTS)
    await private_set(OWNER,'e'*64)
    await one(EMPTY)
    await private_set(OWNER,owner)
    await private_set(MEM,[])
    await one(EMPTY)
    await label('Ghi chú liên quan trên máy').click()
    await by('dj-local-note-recall').get_by_text('Không thấy ghi chú đã lưu phù hợp với lần tra này.',exact=True).wait_for()
    await snap('r60-empty')
    await private_set(MEM,saved)
    await reload()
    await fresh()
    await send(QUESTION)
    front=await next_request(invoke(broad))
    assert window(front)['nextPage']==2
    # Same-tab, hidden replacement of authoritative storage, not an app API.
    # Do not rely on a storage event to stop the pending second page.
    await private_set(MEM,saved[1:])
    await invoke(page2)
    await finish()
    assert await count()==2 and COLOUR not in json.dumps(front,ensure_ascii=False)
    await private_set(MEM,saved)
    await reload()
    await fresh()
    await send(QUESTION)
    front=await next_request(invoke(broad))
    assert window(front)['nextPage']==2
    previous=await storage(SETTINGS)
    revoked={**previous,'remoteDataCategories':[c for c in previous['remoteDataCategories'] if c!='requested_memory']}
    await private_set(SETTINGS,revoked)
    await invoke(page2)
    await finish()
    assert await count()==2
    assert answer not in await by('dj-transcript').inner_text()
    await private_set(SETTINGS,previous)
    await reload()
    await consent(SCOPE,False)
    await one('Phần này chỉ xem được trên máy.')
    assert await storage(MEM)==saved
    print('PASS',mode,'one-turn exclusion, other owner, truly empty, stale selected revision and mid-read revocation both stop page 2, Settings revoke falls back to one device-only receipt.')

    # The manual switch and old requested-memory release are independent.
    # A legacy broad question must reach Chat instead of a hard-coded editor.
    manual='Mình thường nghe nhạc không lời khi đọc sách.'
    await by('dj-context-menu').click()
    await by('dj-open-memory').click()
    await label('Nội dung ghi chú').fill(manual)
    await label('Thêm ghi chú').click()
    await by('dj-memory-panel').get_by_text(manual,exact=True).wait_for()
    await label('Về hội thoại').click()
    await by('dj-context-menu').click()
    await label('Cài đặt AI & Quyền riêng tư').click()
    await by('ai-settings-door-memory').click()
    toggle=p.get_by_text('Ghi chú DJ được nhớ và gửi đi',exact=True).locator('..').locator('input')
    await toggle.set_checked(True)
    await p.wait_for_function('k=>JSON.parse(localStorage.getItem(k)).memory.shareWithProvider===true',arg=SETTINGS)
    await reload()
    await fresh()
    wire=await send('What do you remember about me?')
    assert READ in wire and manual not in wire
    handoff=await next_request(invoke({**broad,'view':'recent'}))
    assert window(handoff)==dict(status='matched',savedTasteNotes=[manual])
    assert all(f not in json.dumps(handoff,ensure_ascii=False) for f in FACTS)
    assert not tools(handoff)
    await reply('Khi đọc sách, bạn thường mở nhạc không lời.')
    assert await count()==2
    print('PASS',mode,'manual-only grant, actual Chat for old English shortcut, recent lookup released only typed note, no old requested notes.')
