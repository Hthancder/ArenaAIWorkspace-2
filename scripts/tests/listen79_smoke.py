"""HolySic R78/R79 real listening comparison. Exact local WAV and editable timed lyrics."""
import argparse,asyncio,os,sys
from pathlib import Path
from playwright.async_api import async_playwright,expect

tests=Path(os.environ.get('HS79_FIXTURES',Path(__file__).parent)).resolve()
sys.path.insert(0,str(tests))
import player_reviews71_smoke as f
from library_download_continuity_smoke import SCALE

base=f.BASE.replace('lines:2,fp','lines:5,fp')
base=base.replace("put('preferences',prefs);", "prefs.miniPlayerAction='lyrics';put('preferences',prefs);")
base=base[:base.index("lines:[{id:'line-open'")]+"""lines:[
 {id:'verse-a',text:'Đèn ga còn thức',startSec:1,endSec:8,endEstimated:false},
 {id:'verse-b',text:'Giữ lại mùa mưa',startSec:12,endSec:29,endEstimated:false,agent:'a'},
 {id:'duet',text:'Qua hiên thật khẽ',startSec:15,endSec:20,endEstimated:false,isBackground:true,agent:'b'},
 {id:'short',text:'Ơi',startSec:36.3,endSec:36.47,endEstimated:false},
 {id:'out',text:'Con tàu ngoài hiên',startSec:47,endSec:56,endEstimated:false}
 ]}));
}"""
TITLE='Giữ lại mùa mưa'
BACKING='Qua hiên thật khẽ'
QUEUE_LABEL='Hàng chờ'
def T(p,k):return p.get_by_test_id(k)
def label(p,n):return f.label(p,n)
def bounds(p,q):return T(p,q).evaluate(f.HIT)
async def at(p,sec):
    await p.evaluate('(t)=>{song.playbackRate=.2; song.currentTime=t;}',sec)
    await p.wait_for_function('(t)=>song.currentTime>=t&&song.currentTime<t+1',arg=sec)
    await p.wait_for_timeout(480)
async def now(p):
    return await p.evaluate('song.currentTime')
async def opened(p,w):
    return await T(p,'mini-player-open').is_visible()

async def observe(b,a,w):
    f.BASE=base
    c,p,e=await f.player(b,a,w,True)
    try:
        cue=T(p,'player-current-lyric')
        await at(p,17.4)
        if w==390:
            if a.before:await expect(cue).to_have_text(BACKING)
            else:await expect(cue).to_have_text(TITLE)
            await f.shot(p,a,f'cue-overlap-{w}')
        await at(p,24)
        if w==390:
            await expect(cue).to_have_text('Tìm đoạn' if a.before else TITLE)
            await f.shot(p,a,f'cue-after-harmony-{w}')
        await at(p,17.4)
        await label(p,'Thu nhỏ trình phát').click()
        await expect(T(p,'mini-player-open')).to_be_visible()
        await expect(T(p,'mini-lyrics')).to_be_visible()
        if a.before:await expect(T(p,'mini-lyrics')).to_contain_text(BACKING)
        else:await expect(T(p,'mini-player-open')).to_contain_text(TITLE)
        await p.wait_for_timeout(580) # modal scale settled; record stable control bounds
        m=[await bounds(p,k) for k in ('mini-player-open','mini-lyrics')]
        await f.shot(p,a,f'mini-overlap-{w}')
        if a.before:assert min(g[3] for g in m)<32,m
        else:assert all(g[2]>=44 and g[3]>=44 and g[4] for g in m),m
        print('MINI_TARGETS',w,m,flush=True)
        await at(p,32)
        if a.before:await expect(T(p,'mini-lyrics')).to_have_count(0)
        else:await expect(T(p,'mini-lyrics')).to_be_visible()
        await expect(T(p,'mini-player-open')).to_contain_text('Ngân Hà')
        await f.shot(p,a,f'mini-gap-{w}')
        if not a.before:
            await f.keep_sound(p)
            await T(p,'mini-lyrics').tap()
            await expect(T(p,'lyrics-toolbar')).to_be_visible()
            await f.same_sound(p)
            print('MINI_GAP_READER_NO_SEEK',w,flush=True)
        assert not e,e
    except Exception:
        await f.shot(p,a,f'cue-error-{w}')
        raise
    finally:
        await c.close()

async def queue(b,a,w):
    f.BASE=base
    c,p,e=await f.player(b,a,w,True)
    try:
        await f.keep_sound(p)
        before=await f.order(p)
        await label(p,QUEUE_LABEL).tap()
        grip=T(p,'queue-grip-5')
        await expect(grip).to_be_visible()
        await grip.tap()
        drawer=T(p,'queue-move-menu')
        await p.wait_for_timeout(250)
        if a.before:
            await expect(drawer).to_have_count(0)
            assert await f.order(p)==before
            await f.shot(p,a,f'queue-grip-{w}')
            print('BASE_GRIP_TAP_NO_ACTIONS',w,flush=True)
        else:
            await expect(drawer).to_be_visible()
            await expect(drawer).to_contain_text('Mưa trên hiên')
            await expect(drawer).to_contain_text('2024')
            await f.shot(p,a,f'queue-grip-{w}')
            await T(p,'queue-move-down').tap()
            await expect(drawer).to_have_count(0)
            expected=before[:5]+[before[6],before[5]]+before[7:]
            await p.wait_for_function('(ids)=>JSON.stringify(JSON.parse(localStorage.getItem("@holysic/playback_session_v1")).queue.map(x=>x.id))===JSON.stringify(ids)',arg=expected)
            await T(p,'queue-row-undo').tap()
            await p.wait_for_function('(ids)=>JSON.stringify(JSON.parse(localStorage.getItem("@holysic/playback_session_v1")).queue.map(x=>x.id))===JSON.stringify(ids)',arg=before)
            await T(p,'queue-grip-5').press('Enter')
            await expect(drawer).to_be_visible()
            await p.keyboard.press('Escape')
            await expect(drawer).to_have_count(0)
            await expect(T(p,'queue-grip-5')).to_be_focused()
            print('QUEUE_EXACT_MOVE_AND_UNDO',w,flush=True)
        await f.same_sound(p)
        assert not e,e
    except Exception:
        await f.shot(p,a,f'queue-error-{w}')
        raise
    finally:
        await c.close()

async def perf(b,a,w):
    f.BASE=base[:base.index("lines:[\n")]+'''lines:[
     {id:'a',text:'Đèn ga còn thức',startSec:2.1,endSec:3.05,endEstimated:false},
     {id:'b',text:'Con đường ven biển',startSec:3.5,endSec:4.47,endEstimated:false},
     {id:'c',text:'Một nhịp rất khẽ',startSec:5.1,endSec:6.11,endEstimated:false}
    ]})); }'''
    c,p,e=await f.player(b,a,w,False)
    try:
        await p.evaluate('song.playbackRate=.60;song.currentTime=.25')
        await label(p,'Thu nhỏ trình phát').tap()
        await expect(T(p,'mini-player-open')).to_be_visible()
        await p.wait_for_timeout(570)
        await p.evaluate('window.__HS_PERF__={}')
        tick=T(p,'mini-lyrics' if a.before else 'mini-caption')
        for text in ('Đèn ga còn thức','Con đường ven biển','Một nhịp rất khẽ'):
            await expect(tick).to_contain_text(text,timeout=8500)
        if a.before:await expect(tick).to_have_count(0)
        else:await expect(tick).to_contain_text('Ngân Hà')
        delta=await p.evaluate('''()=>({parent:__HS_PERF__['render:MiniPlayer']||0,
          caption:__HS_PERF__['render:MiniCaption']||0,ticks:__HS_PERF__.clockTick||0})''')
        assert delta['ticks']>=15,delta
        if a.before:assert delta['parent']>=4,delta
        else:assert delta['parent']<delta['caption'] and delta['caption']>=5,delta
        print('MINIPLAYER_RENDER_SAMPLE',w,delta,flush=True)
        assert not e,e
    finally:
        await c.close()

async def main():
    p=argparse.ArgumentParser()
    p.add_argument('web',type=Path)
    p.add_argument('out',type=Path)
    p.add_argument('--chromium',required=True)
    p.add_argument('--before',action='store_true')
    p.add_argument('--cases',default='cue,queue')
    p.add_argument('--widths',default='320,390')
    a=p.parse_args()
    a.out.mkdir(exist_ok=True,parents=True)
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=a.chromium,args=['--disable-dev-shm-usage','--disable-gpu'])
        for k in a.cases.split(','):
            for w in map(int,a.widths.split(',')):await {'cue':observe,'queue':queue,'perf':perf}[k](b,a,w)
        await b.close()
    print('LISTEN79_PASS', 'R78 reference' if a.before else 'R79',flush=True)
if __name__=='__main__':asyncio.run(main())
