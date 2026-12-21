// Library-only. Dated Chat previews continue to mount ListeningDayReplay directly,
// without reading this screen, its private bodies or even the journal date cursor.
import React,{useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from 'react';
import {AppState,KeyboardAvoidingView,Platform,ScrollView,Text,useWindowDimensions,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {DISPLAY_SERIF,resolveFontFamily} from '../../constants/theme';
import {fitInk} from '../../services/ui/signature';
import {useUi} from '../../theme/ui';
import {useTabScrollToTop} from '../../services/ui/tabBus';
import {readStoredReplaySource,replaySourceAtCommit} from '../../services/library/replaySource';
import {civilDay,dateForDay,daySummary,listeningCalendar,shiftDay,type ListeningCalendar} from '../../services/library/listeningCalendar';
import {JournalConflict,MOODS,type JournalPage} from '../../services/library/journal';
import {journal,lastJournalDay,onJournalErasure,reconcilePictures,rememberDay,watchJournal} from '../../services/library/journalStore';
import {deviceArtwork} from '../../services/audio/devicePlayback';
import {Tap} from '../ui/Tap';
import {ArtworkImage} from '../ArtworkImage';
import {ListeningDayReplay} from './ListeningDayReplay';
import {Action,Confirm,dayTitle,focusJournal,stamp} from './JournalActions';
import {JournalCalendar,JournalSearch} from './JournalCalendar';
import {JournalEditor} from './JournalEditor';
import {JournalPhotos} from './JournalPhotos';
import {JournalTools} from './JournalTools';
import {cleanJournalExports} from '../../services/library/journalTransfer';

function useRetainedHistory(){
  const {history,isBlocked,activeTab}=useHolySic();
  const [revision,reload]=useReducer(n=>n+1,0);
  const [calendar,setCalendar]=useState<ListeningCalendar|null>();
  useEffect(()=>{
    const changed=(e:StorageEvent)=>{if(!e.key||e.key==='@holysic/history_v1'||e.key==='@holysic/preferences_v1')reload();};
    if(Platform.OS==='web')window.addEventListener('storage',changed);
    const app=AppState.addEventListener('change',s=>{if(s==='active')reload();});
    return ()=>{app.remove();if(Platform.OS==='web')window.removeEventListener('storage',changed);};
  },[]);
  useEffect(()=>{
    if(activeTab!=='library')return;
    let active=true;
    void readStoredReplaySource().then(source=>{
      if(!active)return;
      const current=replaySourceAtCommit(source);
      setCalendar(listeningCalendar(current.history,t=>current.blocked(t)||isBlocked(t)));
    }).catch(()=>{if(active)setCalendar(null);});
    return ()=>{active=false;};
  },[history,isBlocked,revision,activeTab]);
  return {calendar,reload};
}

function Stats({history,day,vi}:{history:ListeningCalendar;day:string;vi:boolean}){
  const {downloads,prefs}=useHolySic(),u=useUi(),{width,fontScale}=useWindowDimensions();
  const summary=useMemo(()=>daySummary(history,day),[history,day]);
  const {best,playCount:n,unique,missing,legacy,seconds,countExact}=summary;
  const say=(v:string,e:string)=>vi?v:e;
  const h=Math.floor(seconds/3600),m=Math.floor(seconds%3600/60);
  const duration=seconds<60?say(Math.floor(seconds)+' giây',Math.floor(seconds)+' sec'):
    [h?say(h+' giờ',h+' hr'):'',m?say(m+' phút',m+' min'):''].filter(Boolean).join(' ');
  const subtitle={color:u.text2,fontSize:14};
  const caption={...subtitle,textAlign:'center' as const};
  const typeface=resolveFontFamily(prefs.fontStyle),cover=width<360?60:72;
  const local=best&&deviceArtwork(best.track,downloads[best.track.id]?.artworkLocalUri);
  const bound=countExact?'':say('ít nhất ','at least ');
  return <View style={{gap:5}} testID="journal-stats">
    {!countExact&&<Text style={caption}>{say('Theo lịch sử còn trên máy','Based on history still on this device')}</Text>}
    <Text style={{color:u.text,fontSize:width<360?14:15,fontFamily:typeface,textAlign:'center'}}>{n?[
      bound+say(unique+' bài',unique+(unique===1?' song':' songs')),
      bound+say(n+' lượt',n+(n===1?' play':' plays')),
      !missing&&bound+duration.replace(/(\d+) /g,'$1\u00a0'),
    ].filter(Boolean).join(' · '):say('Chưa có lượt nghe được ghi nhận','No recorded plays')}</Text>
    {missing&&<Text style={caption}>{say('Chưa đủ dữ liệu thời lượng','Not enough listening time data')}</Text>}
    {legacy&&<Text style={caption}>{say('Theo giờ máy','Device time')}</Text>}
    {best&&<View testID="journal-feature" style={{flexDirection:width<344&&fontScale>1.3?'column':'row',
      alignItems:'center',gap:15,marginTop:18}}>
      <ArtworkImage source={{uri:local}} fallbackSeed={best.track.title} style={{width:cover,height:cover,borderRadius:12}}/>
      <View style={{flexShrink:1,gap:3,maxWidth:'100%'}}>
        <Text style={subtitle}>{say('Nghe lâu nhất','Most time spent with')}</Text>
        <Text style={{fontSize:width<360?18:19,fontFamily:typeface,fontWeight:'600',color:u.text}}>{best.track.title}</Text>
        <Text style={{fontSize:15,color:u.text2}}>{best.track.artist}</Text>
      </View>
    </View>}
  </View>;
}

type Mode='day'|'month'|'search'|'replay';
type Removal={page:JournalPage;type:'delete'|'discard'};
export function ListeningJournal({onClose,onProtectJump}:{
  onClose:()=>void;
  onProtectJump:(locked:boolean)=>void;
}){
  const {prefs,activeTab,palette}=useHolySic(),u=useUi(),{width,fontScale}=useWindowDimensions();
  const vi=prefs.language==='vi',say=(v:string,e:string)=>vi?v:e;
  const {calendar,reload}=useRetainedHistory();
  const [today,setToday]=useState(()=>civilDay(new Date()));
  const [day,setDay]=useState(''),[mode,setMode]=useState<Mode>('day');
  const [revision,refresh]=useReducer(n=>n+1,0);
  const [page,setPage]=useState<JournalPage|null>(),[editor,setEditor]=useState<JournalPage>();
  const [tools,setTools]=useState<JournalPage>();
  const [remove,setRemove]=useState<Removal>(),[problem,setProblem]=useState(''),[busy,setBusy]=useState(false);
  const lock=useRef(false),scrollRef=useTabScrollToTop('library'),back=useRef<View>(null),calendarButton=useRef<View>(null);
  // A hidden Library tab can be suspended while its editor remains mounted.
  // Don't release this fence on hide; the owner resets it after an actual exit.
  useLayoutEffect(()=>{
    onProtectJump(!!(editor||tools||remove||busy));
  },[editor,tools,remove,busy,onProtectJump]);
  useEffect(()=>{
    let active=true;
    void lastJournalDay(today).then(d=>{if(active)setDay(d);},()=>{if(active)setDay(today);});
    const off=watchJournal(refresh);
    cleanJournalExports();
    void reconcilePictures().catch(()=>{/* Never block text access when media storage is unavailable. */});
    const current=()=>setToday(civilDay(new Date()));
    const app=AppState.addEventListener('change',s=>{if(s==='active'){current();refresh();}});
    const tick=setInterval(current,60000);
    return ()=>{active=false;off();app.remove();clearInterval(tick);};
  },[]);
  useEffect(()=>onJournalErasure(()=>{
    setPage(undefined);setTools(undefined);setRemove(undefined);refresh();
    // A bulk wipe may exclude this day or stop partway. Only dismiss a
    // retained editor once its own day has actually become a tombstone.
    if(editor)void journal.read(editor.day).then(latest=>{
      if(latest.version>editor.version&&!latest.saved&&!latest.draft)
        setEditor(open=>open===editor?undefined:open);
    }).catch(()=>{ /* No deletion proof. Keep unsaved edits on screen. */ });
  }),[editor]);
  useEffect(()=>{
    if(!day||editor||activeTab!=='library')return;
    let active=true;setPage(undefined);
    void journal.read(day).then(n=>{if(active)setPage(n);},()=>{if(active)setPage(null);});
    return ()=>{active=false;};
  },[day,revision,editor,activeTab]);
  useEffect(()=>{
    if(activeTab!=='library')return;
    scrollRef.current?.scrollTo({y:0,animated:false});
    if(!editor&&!tools){
      const frame=requestAnimationFrame(()=>focusJournal(mode==='month'?calendarButton.current:back.current));
      return ()=>cancelAnimationFrame(frame);
    }
  },[mode,day,editor,tools,scrollRef]);
  function go(next:string){
    if(lock.current||editor||!day)return;
    if(next!==day)setPage(undefined);
    setRemove(undefined);setProblem('');setDay(next);
    if(next<=today)rememberDay(next);
    setMode('day');
  }
  async function erase(target:Removal){
    if(lock.current)return;
    lock.current=true;setBusy(true);setProblem('');
    try{
      const result=await journal.change(target.page,{type:target.type});
      if(result)setPage(result);
      setRemove(undefined);refresh();
    }catch(error){
      if(error instanceof JournalConflict){setPage(error.current);setRemove(undefined);
        setProblem(say('Nhật ký đã thay đổi. Xem lại trước khi xóa.','Journal changed. Review it before deleting.'));}
      else setProblem(say('Chưa xóa được. Hãy thử lại.','Couldn’t delete. Try again.'));
    }finally{lock.current=false;setBusy(false);}
  }
  const p=page?.day===day?page:undefined,saved=p?.saved,draft=p?.draft;
  const nav={vi,day,today,history:calendar??undefined,revision,go};
  const body={color:u.text,fontSize:16},quiet={color:u.text2,fontSize:14};
  const future=day>today;
  const compact=width<360||fontScale>1.25;
  const date=day&&dateForDay(day);
  const locale=vi?'vi-VN':'en-GB';
  const hasPlays=!!calendar?.plays.get(day)?.length;
  const ink=fitInk(palette.accent,u.bg);
  const replay=!future&&!remove&&hasPlays?
    <Tap feedback="opacity" testID="journal-replay" accessibilityRole="button"
      accessibilityLabel={say('Nghe lại','Replay')} onPress={()=>setMode('replay')}
      style={{minHeight:48,paddingHorizontal:14,paddingVertical:10,borderRadius:14,backgroundColor:u.card,
        flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8}}>
      <Text style={{flexShrink:1,fontSize:16,fontWeight:'600',color:ink}}>{say('Nghe lại','Replay')}</Text>
      <Ionicons name="chevron-forward" size={18} color={u.text2}/>
    </Tap>:null;
  // With room to show both labels, keep listening and writing at the same level.
  // On narrow displays stack the new-note action, but retain the saved entry’s pencil.
  const inlineReplay=!!(p&&!draft&&replay&&(saved||!compact));
  const editIcon=inlineReplay&&!!saved;
  const close=()=>{if(!lock.current){if(mode==='day')onClose();else go(day);}};
  return <KeyboardAvoidingView testID="journal-day" style={{flex:1}} behavior={Platform.OS==='ios'?'padding':undefined}>
    <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
      contentContainerStyle={{paddingHorizontal:width<360?16:20,paddingTop:10,paddingBottom:190,gap:18,
        width:'100%',maxWidth:640,alignSelf:'center'}}>
      {tools?<JournalTools page={tools} today={today} history={calendar??undefined}
        scrollUp={()=>scrollRef.current?.scrollTo({y:0,animated:false})}
        revoke={()=>{
          setTools(undefined);setPage(undefined);refresh();
          setProblem(say('Dữ liệu đã đổi. Hãy mở lại và xem trước.','Data changed. Reopen and review.'));
        }}
        exit={d=>{setTools(undefined);setPage(undefined);refresh();go(d);}}/>:
        editor?<JournalEditor initial={editor} done={()=>{rememberDay(day);setPage(undefined);setEditor(undefined);refresh();}}/>:<>
        <View style={{flexDirection:'row',alignItems:'center',gap:2,flexWrap:'wrap'}}>
          <Action ref={back} id="journal-back" icon="chevron-back" label={say('Quay lại','Back')} run={close} disabled={busy}/>
          <Text accessibilityRole="header" style={{color:u.text,fontFamily:DISPLAY_SERIF,fontSize:compact?16:25,flex:1,minWidth:90}}>
            {mode==='search'?say('Tìm nhật ký','Search journal'):say('Nhật ký','Journal')}
          </Text>
          {!!day&&mode!=='search'&&mode!=='replay'&&<View style={{flexDirection:'row',alignItems:'center',maxWidth:'100%'}}>
            <Action id="journal-today" icon={compact?'today-outline':undefined} label={say('Hôm nay','Today')} run={()=>go(today)} disabled={busy}/>
            <Action id="journal-search" label={say('Tìm trong nhật ký','Search journal')} icon="search-outline"
              run={()=>{setProblem('');setRemove(undefined);setMode('search');}} disabled={busy}/>
            {mode==='day'&&<Action id="journal-tools" icon="ellipsis-horizontal" label={say('Xuất, sao lưu và phục hồi nhật ký','Export, back up and restore journal')}
              run={()=>{if(p){setRemove(undefined);setProblem('');setTools(p);}}} disabled={busy||!p||future}/>}
          </View>}
        </View>
        {!day?<Text style={quiet}>{say('Đang mở…','Opening…')}</Text>:
          mode==='replay'?<ListeningDayReplay day={day} onClose={()=>go(day)}/>:
          mode==='search'?<JournalSearch {...nav}/>:<>
          {mode==='day'&&<View style={{flexDirection:'row',alignItems:'center'}}>
            <Action id="journal-previous" icon="chevron-back" label={say('Ngày trước','Previous day')} run={()=>go(shiftDay(day,-1))} disabled={busy||day==='1000-01-01'}/>
            <Tap ref={calendarButton} testID="journal-date" feedback="opacity" accessibilityRole="button"
              accessibilityState={{expanded:false}} aria-expanded={false} disabled={busy}
              accessibilityLabel={dayTitle(day,vi)+say(', lịch tháng',', monthly calendar')}
              onPress={()=>{setRemove(undefined);setProblem('');setMode('month');}}
              style={{flex:1,minHeight:48,justifyContent:'center',alignItems:'center',gap:4}}>
              {!!date&&<View style={{flexDirection:'row',alignItems:'center',gap:5}}>
                <Text style={{flexShrink:1,color:ink,fontSize:14,fontWeight:'600',textAlign:'center'}}>
                  {date.toLocaleDateString(locale,{weekday:'long'})}
                </Text>
                <Ionicons name="chevron-down" size={14} color={ink}/>
              </View>}
              {!!date&&<Text style={{fontSize:compact?18:28,color:u.text,fontFamily:DISPLAY_SERIF,textAlign:'center'}}>
                {date.toLocaleDateString(locale,{day:'2-digit',month:compact?'2-digit':'long',year:'numeric'})}
              </Text>}
            </Tap>
            <Action id="journal-next" label={say('Ngày sau','Next day')} icon="chevron-forward" run={()=>go(shiftDay(day,1))} disabled={busy||day>=today}/>
          </View>}
          {calendar===null&&<View style={{gap:4}}>
            <Text accessibilityRole="alert" style={body}>{say('Chưa đọc được lịch sử','Couldn’t read history')}</Text>
            <Action id="journal-history-retry" label={say('Thử lại','Retry')} run={reload}/>
          </View>}
          {mode==='month'?<JournalCalendar {...nav} headingRef={calendarButton}/>:<>
            {calendar?<Stats history={calendar} day={day} vi={vi}/>:
              calendar===undefined&&<Text style={quiet}>{say('Đang đọc lịch sử…','Reading history…')}</Text>}
            <View style={{gap:14,borderTopColor:u.borderStrong,borderTopWidth:1,paddingTop:20}}>
              {page===null?<><Text style={body}>{say('Chưa đọc được nhật ký.','Couldn’t read the journal.')}</Text>
                <Action id="journal-read-retry" label={say('Thử lại','Retry')} run={refresh}/></>:
                !p?<Text style={quiet}>{say('Đang đọc nhật ký…','Reading journal…')}</Text>:<>
                {!!saved&&<View testID="journal-saved" style={{gap:10}}>
                  {!!saved.mood&&<Text style={{color:ink,fontSize:15,fontWeight:'600'}}>{MOODS[saved.mood][vi?0:1]}</Text>}
                  {!!saved.text&&<Text selectable style={{color:u.text,fontFamily:DISPLAY_SERIF,fontSize:compact?19:21,lineHeight:compact?26:30}}>
                    {saved.text}
                  </Text>}
                  <JournalPhotos vi={vi} keys={saved.photos}/>
                  <Text style={quiet}>{say('Đã lưu','Saved')} · {stamp(saved.updatedAt,vi)}</Text>
                </View>}
                {!!draft&&<Text testID="journal-draft" style={quiet}>{say('Bản nháp','Draft')} · {stamp(draft.updatedAt,vi)}</Text>}
                {!draft&&!saved&&!future&&<Text style={quiet}>{say('Chưa có ghi chú. Chỉ lưu trên máy này.','No note yet. Saved only on this device.')}</Text>}
                {future&&<Text style={quiet}>{say('Ngày này chưa đến.','This date is in the future.')}</Text>}
                {!!problem&&<Text testID="journal-tools-status" style={body} accessibilityRole="alert">{problem}</Text>}
                {remove?<Confirm vi={vi} working={busy}
                  label={remove.type==='delete'?say('Xóa ghi chú và nháp của ngày này? Lượt nghe vẫn còn.',
                    'Delete the entry and draft for this day? Your plays will remain.'):
                    say('Xóa bản nháp này? Bản đã lưu và lượt nghe vẫn còn.','Delete this draft? Saved entries and plays will remain.')}
                  cancel={()=>{setRemove(undefined);setProblem('');}} run={()=>void erase(remove)}/>:<>
                  <View style={{flexDirection:'row',alignItems:'center',gap:8}}>
                    {inlineReplay&&<View style={{flex:1}}>{replay}</View>}
                    {!future&&<View style={editIcon?undefined:{flex:1,minHeight:48,justifyContent:'center',
                      borderRadius:14,backgroundColor:inlineReplay?undefined:u.card}}>
                      <Action id={draft?'journal-resume':'journal-write'} icon={editIcon?'create-outline':undefined}
                        label={draft?say('Tiếp tục nháp','Resume draft'):saved?say('Sửa ghi chú','Edit entry'):say('Viết vài dòng','Write a note')}
                        run={()=>{setProblem('');setEditor(p);}}/>
                    </View>}
                    {!!saved&&<Action id="journal-delete" icon="trash-outline" label={say('Xóa nhật ký ngày này','Delete this entry')} run={()=>setRemove({type:'delete',page:p})}/>}
                  </View>
                  {!!draft&&<Action id="journal-discard" label={say('Bỏ nháp','Discard draft')} run={()=>setRemove({type:'discard',page:p})}/>}
                </>}
              </>}
            </View>
            {!inlineReplay&&replay}
          </>}
        </>}
      </>}
    </ScrollView>
  </KeyboardAvoidingView>;
}
