"""R31 actual Chat: verify the wire, UI and local storage separately.
Run via dj_profile23_smoke.py --modes r31-memory-chat,r31-memory-responses
or --modes before31-memory-chat,before31-memory-responses on frozen R30a.
"""
import json
MEM='@holysic/ai/ai_dj_memory_v1'
SETTINGS='@holysic/ai/settings_v1'
TOOL='dj-suggest-memory'
OLD='Không có xác nhận lưu ghi chú cho lượt này.'
async def probe(p,mode,send,storage,reload,snap):
    by=p.get_by_test_id
    def label(s):return p.get_by_label(s,exact=True)
    def asked(quote,evidence,**extra):
        return dict(action='save_requested',quote=quote,requestEvidence=evidence,continueTask=False,**extra)
    async def result(payload):
        if isinstance(payload,str):await p.evaluate('s=>requests.at(-1).reply(s)',payload)
        else:await p.evaluate("d=>requests.at(-1).call('dj-suggest-memory',d)",payload)
    async def finish():await by('dj-stop-run').wait_for(state='detached',timeout=13000)
    async def count():return await p.evaluate('requests.length')
    async def rows():return [r for r in await storage(MEM) if r['id']!='nauto-old']
    async def transcript():return await by('dj-transcript').inner_text()
    async def run(turn,payload):
        wire=await send(turn)
        assert TOOL in wire and 'OLD_PRIVATE' not in wire
        await result(payload)
        await finish()
    profile=(await storage(SETTINGS))['memory']
    assert profile['explicitRequests']=='automatic' and not profile['shareWithProvider']
    colour='anh thích màu xanh da trời'
    colour_turn='Ghi chú giúp anh: '+colour+'.'
    music='anh thường mở cello khi vẽ'
    music_turn='Lần sau, nhớ giúp anh “'+music+'”.'
    later='Mỗi lần đi tàu anh mang một quyển truyện tranh.'
    prose_turn='Ghi chú cho lần sau nhé. '+later
    prose='Miu đã lưu ghi chú này cho anh.'
    if mode.startswith('before31-'):
        for idx,(turn,action) in enumerate([
            (colour_turn,asked(colour,colour_turn)),(music_turn,asked('“'+music+'”','Lần sau, nhớ giúp anh')),
            (prose_turn,prose)]):
            await run(turn,action)
            assert not await rows() and not await by('dj-auto-memory-receipt').count()
            assert (await transcript()).count(OLD)==idx+1,await transcript()
            await snap('before31-'+str(idx))
        await run('Nhớ rằng anh mê gốm.',asked('anh mê gốm','Nhớ rằng'))
        assert [r['text'] for r in await rows()]==['anh mê gốm']
        print('REPRO',mode,'R30a: exact unconfirmed string ×3, zero writes; control exact split = 1 verified write.')
        return
    receipt=by('dj-auto-memory-receipt')
    async def verify(notes):
        current=await rows()
        assert [n['text'] for n in current]==notes,(current,await transcript())
        assert all(n.get('origin')=='requested' and n.get('autoLocalOnly') and n.get('occurredAt') and
            n.get('confirmedAt') and not n.get('requestedFor') for n in current),current
        assert OLD not in await transcript()
    async def only(turn,payload,notes):
        n=await count()
        await run(turn,payload)
        assert await count()==n+1,'Unexpected retry after valid tool'
        await verify(notes)
    await only(colour_turn,asked(colour,colour_turn),[colour])
    await receipt.wait_for()
    await snap('after31-direct')
    if 'race-' in mode:
        # The next request captured the transcript before Undo. Its old snapshot
        # must not restore a stale Undo chip when that request eventually settles.
        wire=await send('Giúp anh phân biệt nhịp ba và bốn nhé.')
        assert colour not in wire
        await label('Hoàn tác lưu ghi chú').click()
        undone=p.get_by_text('Đã hoàn tác lưu ghi chú.',exact=True)
        await undone.wait_for()
        await verify([])
        await result('Nhịp ba có ba phách, nhịp bốn có bốn phách.')
        await finish()
        await verify([])
        await snap('after31-inflight')
        assert await undone.count()==1 and not await receipt.count(),await transcript()
        wire=await send('Trong jazz thì sao?')
        assert colour not in wire and 'Hoàn tác lưu' not in wire
        await result('Cả hai loại nhịp đều dùng trong jazz.')
        await finish()
        await verify([])
        await reload()
        await verify([])
        assert not await receipt.count()
        context='Anh hay mở cello vào buổi sáng.'
        await only(context,dict(action='offer',quote=context,continueTask=False),[])
        card=by('dj-memory-review-card')
        await card.wait_for()
        wire=await send('Còn nhịp nào nữa?')
        assert context not in wire
        await label('Bỏ qua ghi chú đề nghị').click()
        await card.wait_for(state='detached')
        await result('Cũng có nhịp năm.')
        await finish()
        assert not await card.count()
        await verify([])
        print('PASS',mode,'Undo and dismissal on earlier rows survived unrelated in-flight turns; subsequent wire and restart clean.')
        return
    await only(music_turn,asked('“'+music+'”','Lần sau, nhớ giúp anh'),[music,colour])
    assert await receipt.count()==2
    await label('Hoàn tác lưu ghi chú').last.click()
    await p.get_by_text('Đã hoàn tác lưu ghi chú.',exact=True).wait_for()
    await verify([colour])
    await reload()
    assert not await receipt.count()
    await verify([colour])
    await only(colour_turn,asked(colour,'Ghi chú giúp anh'),[colour])
    assert not await receipt.count() and 'đã có trên máy' in (await transcript()),await transcript()
    await snap('after31-duplicate')
    await label('Cuộc trò chuyện mới').click()
    count_before=await count()
    await send(prose_turn)
    await result(prose)
    await p.wait_for_function('n=>requests.length===n+2',arg=count_before)
    rescue=await p.evaluate('requests.at(-1).body')
    names=[t.get('name') or t.get('function',{}).get('name') for t in rescue['tools']]
    assert names==[TOOL],names
    assert all(k not in json.dumps(rescue,ensure_ascii=False) for k in [music,colour,'OLD_PRIVATE','nauto-'])
    assert prose not in await transcript()
    assert not await receipt.count()
    await verify([colour])
    await result(asked(later,'Ghi chú cho lần sau nhé.'))
    await finish()
    assert await count()==count_before+2
    await receipt.wait_for()
    await verify([later,colour])
    await snap('after31-repaired')
    print('PASS',mode,'direct echoed, wrapped, Undo, reload, duplicate; prose-only saved nothing, one scoped model recovery then exactly one local-only revision.')
    viable='anh thích bìa sách cũ'
    turn='Ghi chú giúp anh là '+viable+' nhé.'
    decision=asked(viable,'Ghi chú giúp anh')
    await reload()
    assert not await receipt.count()
    await p.evaluate("""k=>{
      const original=Storage.prototype.setItem;
      window.fail='silent';Storage.prototype.setItem=function(key,value){
        if(key===k&&window.fail){
          if(window.fail==='silent')return;
          throw new DOMException('Out of space','QuotaExceededError');
        }
        return original.call(this,key,value)
      }
    }""",MEM)
    for idx,fail in enumerate(['silent','disk']):
        await p.evaluate('s=>window.fail=s',fail)
        await only(turn,decision,[later,colour])
        assert not await receipt.count() and (await transcript()).count('Chưa xác minh được ghi chú trên máy')==idx+1,await transcript()
        await snap('after31-'+fail)
    await p.evaluate('window.fail=null')
    await only(turn,decision,[viable,later,colour])
    await receipt.wait_for()
    await reload()
    await verify([viable,later,colour])
    assert not await receipt.count()
    print('PASS',mode,'no false receipt for dropped or rejected write; explicit retry and fresh load confirmed; no external request or provider-release grant.')
