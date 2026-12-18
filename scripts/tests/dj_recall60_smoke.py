"""Actual Chat, synthetic provider, no credentials or live network. Run via:
python -B scripts/tests/dj_profile23_smoke.py WEB_EXPORT --chromium CHROME \
    --modes r60-memory-chat,r60-memory-responses --out PROOF
R66: --modes r66-memory-chat,r66-memory-responses or before66-memory-chat,before66-memory-responses on R65.
R66 exact correction: insert "correct-" immediately before chat/responses.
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
    def frame(req):
        if 'input' in req:
            rows=[json.loads(i['output']) for i in req['input'] if i.get('type')=='function_call_output']
        else:
            rows=[json.loads(i['content']) for i in req['messages'] if i.get('role')=='tool']
        assert rows and all(r['tool']==READ for r in rows),rows
        return rows[-1]
    def window(req):return frame(req)['result']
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
    if '-memory-correct-' in mode:
        first=await keep(DRAW,'listening_context')
        saved=await storage(MEM)
        request='Sửa ghi chú khi vẽ'
        corrected='anh nghe piano khi vẽ'
        exact=dict(view=None,phrase='khi vẽ',topic='listening_context',page=None,continueTask=True)
        decision=dict(action='save_requested',category='listening_context',quote=corrected,
                      requestEvidence=request,replaces=DRAW,continueTask=False)
        async def locate(lookup=exact):
            await reload()
            await fresh()
            wire=await send(request+': '+corrected+'.')
            assert READ in wire and DRAW not in wire and 'OLD_PRIVATE' not in wire
            follow=await next_request(invoke(lookup))
            assert WRITE in tools(follow)
            return window(follow)
        async def replace():
            await p.evaluate('d=>requests.at(-1).call("dj-suggest-memory",d)',decision)
            await finish()
            assert await count()==2
            return await storage(MEM)
        async def unchanged(rows,ask=False):
            assert await replace()==rows
            transcript=await by('dj-transcript').inner_text()
            assert 'Đã sửa ghi nhớ' not in transcript
            if ask:assert 'Bạn muốn đổi ghi chú nào?' in transcript,transcript
        single=dict(status='matched',requestedPreferences=[DRAW])
        assert await locate()==single
        rows=await replace()
        if mode.startswith('before66-'):
            assert rows==saved
            assert 'Chưa sửa.' in await by('dj-transcript').inner_text()
            await snap('r65-unlinked')
            print('REPRO',mode,'exact released search response, single target, no correction.')
            return
        assert len(rows)==len(saved) and rows[1:]==saved[1:]
        edited=rows[0]
        assert edited['text']==corrected and edited['revision']!=first['revision']
        assert all(edited[k]==first[k] for k in ('id','createdAt','requestedFor','origin','topic'))
        assert 'Đã sửa ghi nhớ' in await by('dj-transcript').inner_text()
        await snap('r66-linked')
        await label('Hoàn tác lưu ghi chú').click()
        await by('dj-transcript').get_by_text('Đã hoàn tác lưu ghi chú.',exact=True).wait_for()
        base=await storage(MEM)
        assert base[0]['text']==DRAW and base[0]['id']==first['id'] and base[1:]==saved[1:]
        assert await count()==2

        # Same text alone is not authority. Overview, a second possible
        # target in another category, changed release or replaced storage
        # between tool calls must never turn into a new note or stale edit.
        wide=await locate(dict(exact,view='overview',phrase=None,topic=None))
        assert wide.get('requestedPreferences')==[DRAW]
        await unchanged(base,ask=True)
        second=dict(base[0],id='nauto-66-other',topic='personal_preference',
                    text='anh thường nghe sáo khi vẽ',revision='second')
        two=[*base,second]
        await private_set(MEM,two)
        assert await locate()==single
        await unchanged(two,ask=True)
        await private_set(MEM,base)
        assert await locate()==single
        previous=await storage(SETTINGS)
        await private_set(SETTINGS,{**previous,'remoteDataCategories':
            [c for c in previous['remoteDataCategories'] if c!='requested_memory']})
        await unchanged(base)
        await private_set(SETTINGS,previous)
        assert await locate()==single
        changed=[dict(base[0],revision='changed-in-another-tab'),*base[1:]]
        await private_set(MEM,changed)
        await unchanged(changed)
        print('PASS',mode,'same-turn targeted correction of one prior released fact, same ID and Undo; overview, ambiguous alias, revocation and stale revision refused.')
        return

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
    if mode.startswith(('before66-','r66-')):
        # Identical synthetic local and explicitly released records. Ask for a
        # subject in the other UI language; never include unrelated notes.
        before=mode.startswith('before66-')
        async def answer_call(text):
            await p.evaluate('s=>requests.at(-1).reply(s)',text)
        async def next_subject(question):
            await fresh()
            initial=await send(question)
            assert READ in initial and not any(t in initial for t in (*FACTS,OLD,'OLD_PRIVATE'))
        shorthand={**page2,'view':None}
        first=await next_request(invoke(broad))
        assert window(first)==dict(status='matched',requestedPreferences=[TRAVEL,DRAW],nextPage=2)
        if not before:
            # Page 3 has not been issued. The client must not consume a read,
            # drift to a different query or disclose the corrected fact yet.
            rejected=await next_request(invoke({**broad,'page':3}))
            assert tools(rejected)==[READ] and COLOUR not in json.dumps(rejected,ensure_ascii=False)
            assert frame(rejected).get('recovery')==dict(code='invalid',fields=['page'],action='correct')
        end=await next_request(invoke(shorthand))
        if before:
            assert not tools(end) and COLOUR not in json.dumps(end,ensure_ascii=False)
            await reply('Em thấy hai ghi chú đầu tiên.')
        else:
            assert window(end)==dict(status='matched',requestedPreferences=[COLOUR])
            assert not tools(end)
            await reply('Màu anh thích là hổ phách.')
            assert 'Có bước chưa xong' not in await by('dj-transcript').inner_text()
        await next_subject('Which instrument do I listen to when I draw?')
        subject=window(await next_request(invoke({**miss,'phrase':'draw'})))
        if before:
            assert subject=={'status':'miss'}
            await next_request(answer_call(EARLY))
            await answer_call(EARLY)
            await finish()
        else:
            assert subject==dict(status='nearby',requestedPreferences=[DRAW])
            await reply('You listen to cello when drawing.')
        print('PASS',mode,'cursor and specific cross-language search', 'reproduced old failure' if before else 'recovered')
        # Newer private notes may be shown locally when requested. Their
        # contents and even their count cannot affect either provider page.
        private_words=[
            'anh chọn playlist theo mùa', 'nghe lúc chiều muộn',
            'anh để tên album bằng chữ thường', 'anh tập đàn ở hiên nhà',
            'anh lưu ảnh bìa theo màu', 'anh hay đọc sách buổi tối',
            'anh thích bìa màu nước', 'khi làm việc anh tắt thông báo']
        private=[dict(id=f'nauto-private-{i}',text=text,autoLocalOnly=True,
            topic='listening_context' if i%2 else 'personal_preference',usedCount=0,
            createdAt=max(n['createdAt'] for n in saved)+100+i) for i,text in enumerate(private_words)]
        await private_set(MEM,private+saved)
        await reload()
        await next_subject(QUESTION)
        first=await next_request(invoke(broad))
        assert window(first)==dict(status='matched',requestedPreferences=[TRAVEL,DRAW],nextPage=2)
        last=await next_request(invoke(page2))
        assert window(last)==dict(status='matched',requestedPreferences=[COLOUR])
        await reply('Anh thường mở cello khi vẽ, thích màu hổ phách và hay đạp xe sau giờ học.')
        await label('Ghi chú liên quan trên máy').click()
        local=by('dj-local-note-recall')
        await local.get_by_text(private_words[-1] if before else COLOUR,exact=True).wait_for()
        shown=await local.inner_text()
        if before:assert not any(s in shown for s in FACTS)
        else:
            assert all(s in shown for s in FACTS)
            assert not any(s in shown for s in private_words)
        await snap('r65-receipt' if before else 'r66-receipt')
        await by('dj-more-local-notes').click()
        await local.get_by_text(private_words[-1],exact=True).wait_for()
        assert 'Không gửi lần này' in await local.inner_text()
        assert await count()==3
        wire=json.dumps(await p.evaluate('requests.map(r=>r.body)'),ensure_ascii=False)
        assert not any(s in wire for s in private_words)
        print('PASS',mode,'private-first receipt reproduced' if before else 'released evidence first on user-opened receipt; private extras only on tap')
        if before:return
        await label('Ghi chú liên quan trên máy').click()
        await next_subject(QUESTION)
        # A revision of the still-undisclosed note must cancel, not post
        # the old value, substitute a newer one or turn into "no memory".
        first=await next_request(invoke(broad))
        assert window(first)['nextPage']==2 and COLOUR not in json.dumps(first,ensure_ascii=False)
        await private_set(MEM,[n for n in private+saved if n.get('text')!=COLOUR])
        await invoke(shorthand)
        await finish()
        assert await count()==5 and EMPTY not in await by('dj-transcript').inner_text()
        print('PASS',mode,'deletion between page 1 and shorthand page 2: no third POST')
        return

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
