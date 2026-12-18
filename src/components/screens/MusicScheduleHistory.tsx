import {Ionicons} from '@expo/vector-icons';
import {ScheduleTabs} from './ScheduleTabs';
import {MiuScheduleStamp} from './MiuScheduleStamp';
import {RunDiscussion} from './RunDiscussion';
import {aiOnlineEpoch,sameAiConnection} from '../../services/net/aiAvailability';
import {captureScheduleReview,sameScheduleReview,type ExpectedSchedule} from '../../services/ai-dj/scheduleEdit';
import {changeScheduleRun,outputAt,runKey,sameRun,scheduleDiscussion,type RunChange} from '../../services/ai-dj/scheduleRuns';
import {saveScheduledDraft} from '../../services/ai-dj/saveScheduledDraft';
import {recoverScheduledDraft} from '../../services/ai-dj/recoverScheduledDraft';
import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { aiSettingsRepository } from '../../services/ai/appRuntime';
import { recoverableMissedAt,recoverablePlaybackAt,scheduleSourceTracks, SCHEDULE_DRAFT_TTL, type MusicSchedule, type MusicScheduleOutcome } from '../../services/ai-dj/musicSchedule';
import { transactMusicSchedules,readMusicSchedules, SCHEDULE_PREFERENCES_KEY, watchMusicSchedules } from '../../services/ai-dj/musicScheduleStore';
import {schedulePlayHint,schedulePlayLabel} from '../../services/ai-dj/schedulePlayLabel';
import { musicSchedulingEnabled,retryScheduledPlayback } from '../../services/ai-dj/useMusicScheduleRunner';
import {ScheduleJobResultView} from './ScheduleJobResultView';
import {scheduleJobLabel, type ScheduleJobResult} from '../../services/ai-dj/scheduleJob';
import { readScheduleHistoryDraft,readScheduleJobResult } from '../../services/ai-dj/scheduleHistoryRead';
import { scheduleHistoryHits,SCHEDULE_HISTORY_LIMIT,
  scheduleRunReviewIssue,type ScheduleHistoryQuery,type ScheduleHistoryRange,type ScheduleHistoryRef,type ScheduleRunReview } from '../../services/ai-dj/scheduleHistory';
import type { Track } from '../../types/music';
import { Tap } from '../ui/Tap';

export function MusicScheduleHistory({vi, initial, initialOpened, initialShown, initialNotice='', onClose, backToSchedules=false,hasSheetTitle=false,onAskDj,onReviewSchedule,requestBack,outerBack=false}: {
  hasSheetTitle?:boolean;outerBack?:boolean;requestBack?:React.Ref<()=>void>;
  initialOpened?:ScheduleHistoryRef; initialShown?:number; initialNotice?:string;
  onAskDj?:(text:string)=>void;
  onReviewSchedule?:(request:ScheduleRunReview,row:MusicSchedule)=>void;
  vi: boolean; initial: ScheduleHistoryQuery; backToSchedules?:boolean; onClose: () => void;
}) {
  const {isBlocked, likedTracks, playlists} = useHolySic();
  const [query, setQuery] = useState(initial);
  const [rows, setRows] = useState<MusicSchedule[]>();
  const [count,setCount]=useState(initialShown??SCHEDULE_HISTORY_LIMIT);
  const [refreshId,setRefreshId]=useState(0);
  const [remove,setRemove]=useState<{key:string;target:ExpectedSchedule}>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState(initialNotice);
  const [arrival,setArrival]=useState<ScheduleHistoryRef>();
  const mounted=useRef(false),held=useRef(false);
  const activeTab=useRef<View>(null),restoredRun=useRef<View>(null);
  const restoreFocus=useRef(!!initialOpened);
  useImperativeHandle(requestBack,()=>()=>{if(!held.current)onClose();});
  useEffect(()=>{
    if(Platform.OS!=='web'||!backToSchedules||restoreFocus.current)return;
    const frame=requestAnimationFrame(()=>activeTab.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[backToSchedules]);
  const liveBlocked=useRef(isBlocked);
  liveBlocked.current=isBlocked;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const [unavailable, setUnavailable] = useState(false);
  const [opened, setOpened] = useState<ScheduleHistoryRef|undefined>(initialOpened);
  useEffect(()=>{
    if(Platform.OS!=='web'||!restoreFocus.current||(!rows&&!unavailable))return;
    const frame=requestAnimationFrame(()=>{
      if(!restoreFocus.current)return;
      restoreFocus.current=false;
      // Focus only the retained receipt; if filters or live data lost it,
      // return to the history tab instead of a same-position different row.
      (restoredRun.current??activeTab.current)?.focus();
    });
    return ()=>cancelAnimationFrame(frame);
  },[rows,unavailable]);
  const [detail, setDetail] = useState<{tracks?:Track[];result?:ScheduleJobResult}>();
  const t = (vn:string, en:string) => vi ? vn : en;
  const rangeLabels = {
    today:t('Hôm nay','Today'), yesterday:t('Hôm qua','Yesterday'),
    week:t('7 ngày','7 days'), month:t('30 ngày','30 days'),
  };
  const stateLabels: Record<MusicScheduleOutcome,string> = {
    playback:t('Phát theo lịch','Scheduled playback'),skipped:t('Đã chọn bỏ qua','Skipped by you'),ready:t('Đã có kết quả','Result recorded'), missed:t('Đã bỏ lỡ','Missed'),
    empty:t('Không có kết quả','No result'), source_changed:t('Nguồn đã đổi','Source changed'),
  };
  const timingLabels = {
    once:t('Một lần','Once'), daily:t('Mỗi ngày','Daily'),
    weekly:t('Mỗi tuần','Weekly'), interval:t('Theo khoảng phút','Interval'),
  };
  useEffect(() => {
    let request = 0;
    const refresh = async () => {
      const ticket = ++request;
      setDetail(undefined);
      try {
        const stored = await musicSchedulingEnabled() ? await readMusicSchedules() : undefined;
        const row=opened && stored?.find(r=>r.id===opened.id && r.anchor===opened.anchor);
        const kind=row?.history?.find(e=>e.at===opened?.at)?.plan?.kind??row?.job?.kind;
        const textResult=!!kind&&kind!=='mix';
        const tracks = stored && opened && kind!=='play' && !textResult ? await readScheduleHistoryDraft(opened,isBlocked) : undefined;
        const result = stored && opened && kind!=='play' && textResult ? await readScheduleJobResult(opened,isBlocked,vi) : undefined;
        const allowed = !!stored && await musicSchedulingEnabled();
        if (ticket !== request) return;
        setRows(allowed ? stored : undefined);
        setUnavailable(!allowed);
        if (opened) setDetail(allowed ? {tracks,result} : {});
      } catch {
        if (ticket !== request) return;
        setRows(undefined);
        setUnavailable(true);
      }
    };
    const invalidate = () => {
      setRows(undefined);
      void refresh();
    };
    void refresh();
    const off = watchMusicSchedules(invalidate);
    const settings = aiSettingsRepository.subscribe(invalidate);
    const appState = AppState.addEventListener('change',state => {
      if (state === 'active') invalidate();
      else { request++; setRows(undefined); setDetail(undefined); }
    });
    const storage = (event: StorageEvent) => {
      if (!event.key || event.key === SCHEDULE_PREFERENCES_KEY || /^@holysic\/(?:liked_tracks|playlists)/.test(event.key)) invalidate();
    };
    if (Platform.OS === 'web') window.addEventListener('storage',storage);
    const remaining = opened ? opened.at + SCHEDULE_DRAFT_TTL - Date.now() : 0;
    const expiry = remaining > 0 ? setTimeout(invalidate,remaining) : undefined;
    return () => {
      request++;
      off();
      settings();
      appState.remove();
      clearTimeout(expiry);
      if (Platform.OS === 'web') window.removeEventListener('storage',storage);
    };
  },[opened,isBlocked,likedTracks,playlists,vi,refreshId]);

  useEffect(()=>{
    if(!remove||!rows||sameScheduleReview(rows.find(r=>r.id===remove.target.id),remove.target))return;
    setRemove(undefined);
    setNotice(vi?'Đã giữ nguyên vì lần chạy vừa thay đổi. Kiểm tra lại trước khi xác nhận.':
      'Nothing was deleted because this run changed. Review it before confirming.');
  },[remove,rows,vi]);

  // A last page can contain less than eight rows. Ask for one extra to
  // avoid suggesting more when the user has reached the end.
  const hits=rows?scheduleHistoryHits(rows,query,Date.now(),count+1):[];
  const selectedRow = opened && rows?.find(row=>row.id === opened.id && row.anchor === opened.anchor);
  const source = selectedRow && (!selectedRow.job||selectedRow.job.kind==='mix') ? scheduleSourceTracks(selectedRow,likedTracks,playlists) : undefined;
  const tracks = detail?.tracks;
  const showTracks = opened && Date.now() < opened.at + SCHEDULE_DRAFT_TTL && tracks &&
    tracks.every(track=>!isBlocked(track) && source?.some(item=>item.id===track.id));
  const clocks=new Map<string,Intl.DateTimeFormat>();
  const time=(at:number,zone:string,precise=false)=>{
    const id=precise?zone+'@seconds':zone;
    let clock=clocks.get(id);
    if(!clock){
      clock=new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',{dateStyle:'medium',timeStyle:precise?'medium':'short',timeZone:zone});
      clocks.set(id,clock);
    }
    return clock.format(at);
  };
  const localZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const local=(zone:string)=>(clocks.get(zone)??clocks.get(zone+'@seconds'))?.resolvedOptions().timeZone===localZone||
    (['Asia/Ho_Chi_Minh','Asia/Saigon'].includes(zone)&&['Asia/Ho_Chi_Minh','Asia/Saigon'].includes(localZone));
  const place=(zone:string)=>zone.replace(/_/g,' ');
  const changeQuery=(next:ScheduleHistoryQuery)=>{
    restoreFocus.current=false;
    setOpened(undefined);setDetail(undefined);setRemove(undefined);setNotice('');setArrival(undefined);
    setCount(SCHEDULE_HISTORY_LIMIT);setQuery(next);
  };
  const runAction=async(fn:(current:()=>boolean)=>Promise<string>)=>{
    if(held.current)return;
    const epoch=aiOnlineEpoch();
    const current=()=>mounted.current && sameAiConnection(epoch) &&
      (AppState.currentState==null||AppState.currentState==='active') &&
      (typeof document==='undefined'||!document.hidden);
    if(!current())return;
    held.current=true;setNotice('');setBusy(true);setRemove(undefined);
    try{
      const success=await fn(current);
      if(current())setNotice(success);
    }catch{
      if(current())setNotice(t('Chưa xác nhận thay đổi. Xem lại lần chạy rồi thử lại.',
        'Change not confirmed. Check the current run and try again.'));
    }finally{
      held.current=false;
      if(mounted.current){setBusy(false);setRefreshId(n=>n+1);}
    }
  };
  const modify=(target:ExpectedSchedule,ref:ScheduleHistoryRef,op:RunChange)=>void runAction(async current=>{
    const assertCurrent=()=>{if(!current())throw Error('Closed');};
    await transactMusicSchedules(async stored=>{
      const live=stored.find(r=>r.id===ref.id&&r.anchor===ref.anchor);
      if(!live||!sameScheduleReview(live,target)||!await musicSchedulingEnabled())throw Error('Changed');
      const revised=changeScheduleRun(live,ref,op,Date.now());
      return stored.map(r=>r===live?revised:r);
    },undefined,assertCurrent);
    if(current()){setOpened(undefined);setDetail(undefined);}
    return op==='archive'?t('Đã cất lần chạy này.','Run archived.'):op==='restore'?t('Đã đưa lại vào danh sách.','Run restored.'):
      t('Đã xoá lần chạy. Lịch và playlist đã lưu vẫn còn.','Run deleted. Schedules and saved playlists are unchanged.');
  });
  const openReview=(row:MusicSchedule,ref:ScheduleHistoryRef,issue:ScheduleRunReview['issue'])=>void runAction(async current=>{
    const changed=()=>t('Lịch hoặc lần chạy vừa đổi. Xem lại trước khi sửa.','The schedule or run changed. Review it again before editing.');
    const target=captureScheduleReview(row);
    if(!onReviewSchedule||!await musicSchedulingEnabled()||!current())return changed();
    const live=(await readMusicSchedules()).find(candidate=>candidate.id===target.id);
    if(!live||!sameScheduleReview(live,target)||scheduleRunReviewIssue(live,ref,Date.now())!==issue||
       !await musicSchedulingEnabled()||!current())return changed();
    onReviewSchedule({target,issue,from:{query,opened:ref,shown:count}},live);
    return '';
  });
  // Catch-up changes which day is shown, never the schedule the user opened.
  const todayForCurrentRule = ():ScheduleHistoryQuery => ({range:'today',...(query.ruleId?{ruleId:query.ruleId}:{})});
  const button=(title:string,press:()=>void,selected?:boolean,testID?:string)=>{
    const prominent=testID==='dj-run-recover'||testID==='dj-run-save'||testID==='dj-run-repair';
    const subtle=testID==='dj-run-delete'||testID==='dj-run-archive';
    return <Tap key={title} testID={testID} disabled={busy} accessibilityRole="button" accessibilityState={{selected,disabled:busy}}
      aria-pressed={selected} onPress={press} style={[styles.action,selected&&styles.active,
        prominent&&styles.primary,subtle&&styles.subtle]}>
      {subtle&&<Ionicons color={UI.text2} size={15} name={testID==='dj-run-delete'?'trash-outline':'archive-outline'}/>}
      <Text style={[styles.label,selected&&{color:UI.gold},prominent&&{color:UI.bg},subtle&&{color:UI.text2}]}>{title}</Text>
    </Tap>;
  };
  const now=Date.now();
  const countArchived=!!rows?.some(r=>(!query.ruleId||query.ruleId===r.id)&&r.history?.some(e=>e.archived));
  return <ScrollView testID="dj-schedule-history" contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
    {backToSchedules?<>{!hasSheetTitle&&<Text accessibilityRole="header" style={styles.heading}>{t('Lịch DJ','DJ schedules')}</Text>}
      <ScheduleTabs vi={vi} runs busy={busy} activeRef={activeTab} switchTab={()=>{if(!held.current)onClose();}}/></>:
      <View style={styles.actions}>
        <Text accessibilityRole="header" style={styles.heading}>{t('Lần chạy','Runs')}</Text>
        {!outerBack&&button(t('Về Chat','Back to chat'),onClose)}
      </View>}
    <View style={styles.actions}>{(Object.keys(rangeLabels) as ScheduleHistoryRange[]).map(range=>
      button(rangeLabels[range],()=>changeQuery({...query,range,date:undefined}),!query.date&&range===query.range))}
      {(countArchived||query.archived)&&button(t('Đã cất','Archived'),()=>changeQuery({...query,archived:!query.archived}),!!query.archived,'dj-archive-filter')}
    </View>
    {(query.date||query.state||query.timing||query.ruleId)&&<View style={styles.actions}>
      <Text style={styles.text}>{[query.ruleId&&t('Chỉ lịch đã chọn','Selected schedule only'),query.date,
        query.state&&stateLabels[query.state],query.timing&&timingLabels[query.timing]].filter(Boolean).join(' · ')}</Text>
      {button(t('Bỏ bộ lọc','Clear filters'),()=>changeQuery({range:query.range}))}
    </View>}
    <Text style={styles.caption}>{t('Lưu trên máy 14 lần mỗi lịch, tối đa 30 ngày. Kết quả mở được trong 24 giờ.',
      'Last 14 runs per schedule, stored locally for up to 30 days. Results open for 24 hours.')}</Text>
    {!!notice&&<Text style={styles.label} accessibilityLiveRegion="polite">{notice}</Text>}
    {!hits.length&&<View style={styles.empty}>
      <Ionicons name={unavailable?'alert-circle-outline':query.archived?'archive-outline':'time-outline'} size={23} color={UI.text2}/>
      <Text style={styles.text} accessibilityLiveRegion="polite">{unavailable?t('Hiện chưa đọc được lịch.','Schedule data is unavailable.'):
        rows?t('Không có kết quả trong khoảng đã chọn.','No results in the selected range.'):t('Đang đọc…','Loading…')}</Text>
      {unavailable&&button(t('Thử lại','Retry'),()=>setRefreshId(n=>n+1))}
    </View>}
    {hits.slice(0,count).map(({ref,state,playback,timing,goal,zone,recoveredFrom,kind,plan,imported,archived,skippedFor})=>{
      const row=rows!.find(r=>r.id===ref.id&&r.anchor===ref.anchor)!;
      const selected=sameRun(opened,ref),key=runKey(ref);
      const reviewed=remove?.key===key&&sameScheduleReview(row,remove.target)?remove:undefined;
      const receipt=outputAt(row,ref.at),expired=ref.at+SCHEDULE_DRAFT_TTL<=now;
      const textResult=!!kind&&kind!=='mix';
      const checked=!!(selected&&detail&&(!textResult?showTracks:detail.result?.kind===kind));
      const verified=state==='ready'&&!imported&&!row.paused&&!expired&&receipt?.state==='ready'&&checked;
      const completed=row.history?.find(e=>e.recoveredFrom===ref.at&&!e.imported);
      const canRecover=!imported&&state==='missed'&&recoverableMissedAt(row,now)===ref.at;
      const retry=kind==='play'&&recoverablePlaybackAt(row,now)===ref.at;
      const issue=onReviewSchedule?scheduleRunReviewIssue(row,ref,now):undefined;
      const nextText=row.paused?t('Lịch hiện tạm dừng.','This schedule is paused.'):
        row.nextAt===null||row.runs>=row.limit||row.expires<=now?t('Không còn kỳ tới.','No further occurrence.'):
        row.nextAt>now?t('Lần tới · ','Next · ')+time(row.nextAt,row.zone)+(local(row.zone)?'':' · '+place(row.zone)):
        t('Lịch có một kỳ đến hẹn.','An occurrence is due.');

      const bound=kind==='play'&&plan?.version===(row.planVersion??1)&&row.recording;
      const outcome=playback?schedulePlayLabel(playback,vi):imported?t('Mốc đã nhập','Imported stamp'):state!=='ready'?stateLabels[state]:
        expired?t('Kết quả hết hạn','Result expired'):row.paused?t('Kết quả tạm ẩn','Result hidden'):
        receipt?.state!=='ready'?t('Đã đóng kết quả','Result retired'):
        receipt.saveState==='saved'?t('Đã lưu playlist','Playlist saved'):receipt.saveState==='pending'?t('Cần kiểm tra lưu','Check save'):
        recoveredFrom!==undefined?t('Đã chạy bù','Ran manually'):stateLabels.ready;
      const title=bound?[bound.title,bound.artist].filter(Boolean).join(' · '):kind?scheduleJobLabel(kind,vi):goal==='five'?
        (verified&&tracks&&tracks.length<5?t('Bản nháp · ','Draft · ')+tracks.length+t('/5 bài','/5 tracks'):t('Bản nháp 5 bài','5-track draft')):
        t('Bản nháp ','Mix · ')+goal+t(' phút',' min');
      const when=time(skippedFor??ref.at,zone,recoveredFrom!==undefined);
      const moment=local(zone)?when:when+' · '+place(zone);
      const describe=(songs?:Track[],report?:ScheduleJobResult)=>{
        if(report&&report.kind!=='note')return scheduleDiscussion(vi,moment,report.summary,report.lines);
        if(songs?.length)return scheduleDiscussion(vi,moment,
          songs.length+t(' bài đã soạn',' tracks prepared'),songs.map((s,n)=>(n+1)+'. '+s.title+' · '+s.artist));
      };
      const preview=verified?describe(tracks,detail?.result):undefined;
      const result=verified?detail?.result:undefined;
      const source=plan?.source==='playlist'?t('Playlist đã chọn','Selected playlist'):
        plan?.source==='likes'?t('Đã thích','Liked songs'):plan?.source==='history'?t('Lịch sử nghe','Listening history'):
        plan?.source==='recording'?t('Bản thu đã chọn','Chosen recording'):
        plan?.source==='private'?t('Lời nhắn trên máy','On-device prompt'):undefined;
      return <View testID="dj-run-row" key={key} style={[styles.row,selected&&styles.open]}>
        <Tap ref={sameRun(initialOpened,ref)?restoredRun:undefined} style={styles.header} feedback="opacity" accessibilityRole="button" disabled={busy}
          accessibilityState={{expanded:selected,disabled:busy}} testID="dj-run-open"
          accessibilityLabel={selected?t('Ẩn chi tiết','Hide details'):t('Xem chi tiết kỳ','View run details')}
          accessibilityHint={[title,when,outcome].join(' · ')}
          onPress={()=>{restoreFocus.current=false;setOpened(selected?undefined:ref);setRemove(undefined);setNotice('');setDetail(undefined);}}>
          <Ionicons name={state==='skipped'?'play-skip-forward-outline':state==='missed'?'time-outline':state==='source_changed'?'alert-circle-outline':
            kind==='play'?'play-circle-outline':kind==='note'?'mail-outline':kind==='recap'?'stats-chart-outline':kind==='compare'?'albums-outline':'musical-notes-outline'}
            color={selected?UI.gold:UI.text2} size={20}/>
          <View style={styles.copy}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.text}>{moment}</Text>
            <Text style={[styles.label,canRecover&&{color:UI.gold}]}>{outcome}</Text>
          </View>
          <Ionicons name={selected?'chevron-up':'chevron-down'} size={16} color={UI.text2}/>
        </Tap>
        {selected&&<View style={styles.detail} testID="dj-run-detail">
          <Text style={styles.text}>{[plan?.interval?t('Mỗi ','Every ')+plan.interval+t(' phút',' min'):timingLabels[timing],
            source,plan?.version&&t('Bản lịch ','Version ')+plan.version].filter(Boolean).join(' · ')}</Text>
          {plan?.sourceRevision!==undefined&&<Text style={styles.text}>{t('Playlist cập nhật lúc ','Playlist version at ')+time(plan.sourceRevision,zone)}</Text>}
          {ref.checkedAt!==undefined&&<Text style={styles.text}>{state==='skipped'?t('Đã chọn lúc','Decided at'):t('Đã kiểm tra lúc','Checked')} · {time(ref.checkedAt,zone,true)}</Text>}
          {recoveredFrom!==undefined&&<Text style={styles.text}>{t('Bù cho kỳ','Missed occurrence')} · {time(recoveredFrom,zone)}</Text>}
          {imported?<Text style={styles.text}>{stateLabels[state]+t('. Không nhập dữ liệu kết quả hay quyền truy cập.','. No results or permissions were imported.')}</Text>:
            kind==='play'&&(state==='playback'||state==='missed')?<>
              {!!bound&&!!bound.album&&<Text style={styles.text}>{bound.album}</Text>}
              {state==='missed'&&<Text style={styles.text}>{t('Không phát bù tự động.','No automatic replay.')}</Text>}
              {playback&&playback!=='started'&&<Text style={styles.text}>{schedulePlayHint(playback,vi)}</Text>}
              {completed?.playback&&<Text style={styles.text}>{schedulePlayLabel(completed.playback,vi)} · {time(completed.at,zone,true)}</Text>}
              {retry&&button(t('Phát ngay','Play now'),()=>void runAction(async current=>{
                const status=await retryScheduledPlayback(row,current);
                if(current())changeQuery(todayForCurrentRule());
                return schedulePlayLabel(status,vi);
              }),true,'dj-play-retry')}
            </>:state==='skipped'?<Text style={styles.text}>{t('Đã bỏ qua theo lựa chọn của bạn. Không tính lượt và không chạy bù.',
              'Skipped by choice. Does not count as a run and cannot be replayed.')}</Text>:
            state==='missed'?<>
              <Text style={styles.text}>{completed?t('Đã chạy bù lúc ','Recovered at ')+time(completed.at,zone,true):
                canRecover?t('Chạy bù thủ công sẽ dùng dữ liệu hiện có. Không đổi lần hẹn tiếp theo.',
                  'A manual run uses current data. The next scheduled time will not change.'):
                  t('Không tự chạy bù.','No automatic catch-up.')}</Text>
              {canRecover&&button(textResult?t('Chạy bù ngay','Run missed task'):t('Soạn bù ngay','Prepare missed draft'),()=>void runAction(async current=>{
                const {recovered}=await recoverScheduledDraft(row,current,t=>liveBlocked.current(t));
                if(!recovered?.receipt)return t('Chưa có kết quả. Kiểm tra lại nguồn dữ liệu.','No result yet. Check the data source.');
                if(current()){
                  const fresh={id:row.id,anchor:row.anchor,at:recovered.receipt.at,checkedAt:recovered.receipt.at};
                  setArrival(fresh);setOpened(fresh);setDetail(undefined);setQuery(todayForCurrentRule());
                }
                return t('Đã chạy bù trên máy.','Ran the missed task on this device.');
              }),undefined,'dj-run-recover')}
            </>:state==='ready'?<>
              {verified&&sameRun(arrival,ref)&&<MiuScheduleStamp vi={vi} kind={textResult?'letter':'draft'} at={ref.at} stamp={'manual:'+key} zone={zone}/>}
              {verified&&result?<ScheduleJobResultView result={result} vi={vi} onAskDj={onAskDj}
                readNote={async()=>{
                  const fresh=await readScheduleJobResult(ref,t=>liveBlocked.current(t),vi);
                  return fresh?.kind==='note'&&JSON.stringify(fresh)===JSON.stringify(result)?fresh.lines[0]:undefined;
                }}/>:
                verified&&tracks?<>
                  {tracks.map((track,n)=><View key={n} style={styles.track}>
                    <Text style={styles.index}>{n+1}</Text>
                    <Text selectable style={styles.trackName}>{track.title} · {track.artist}</Text></View>)}
                  {receipt?.saveState!=='saved' && button(receipt?.saveState==='pending'?t('Kiểm tra đã lưu','Check playlist save'):t('Lưu playlist','Save playlist'),
                    ()=>void runAction(async current=>{
                      const saved=await saveScheduledDraft(row,async()=>current()&&await musicSchedulingEnabled()&&current(),t=>liveBlocked.current(t),ref.at);
                      return saved==='saved'?t('Đã lưu playlist.','Playlist saved.'):saved==='not_applied'?
                        t('Chưa lưu. Bạn có thể thử lại.','Not saved. You can retry.'):t('Kiểm tra Thư viện để xác nhận.','Check Library to confirm.');
                    }),undefined,'dj-run-save')}
                </>:<Text style={styles.text}>{detail?textResult?t('Kết quả của kỳ này không còn khả dụng.','This result is no longer available.'):
                  t('Bản nháp của kỳ này hiện không còn mở được.','This run’s draft is no longer available.'):
                  t('Đang kiểm kết quả…','Checking result…')}</Text>}
              {preview&&<RunDiscussion key={key} vi={vi} preview={preview} onAskDj={onAskDj} recheck={async()=>textResult?
                describe(undefined,await readScheduleJobResult(ref,t=>liveBlocked.current(t),vi)):
                describe(await readScheduleHistoryDraft(ref,t=>liveBlocked.current(t)))}/>}
            </>:<View style={styles.followUp} testID="dj-run-follow-up">
              <Text style={styles.text}>{state==='source_changed'?
                t('Dữ liệu của kỳ này đã đổi. Kỳ này không tính lượt, không tự chạy lại.',
                  'Data changed. This occurrence was not charged and will not replay automatically.'):
                t('Không có dữ liệu phù hợp. Kỳ này đã tính lượt và không tự chạy lại.',
                  'Nothing matched. This occurrence counted and will not replay automatically.')}</Text>
              <Text style={styles.label} testID="dj-run-next">{nextText}</Text>
              {issue&&button(issue==='source_changed'&&row.source?t('Duyệt lại nguồn','Review source'):t('Sửa lịch này','Edit this schedule'),
                ()=>openReview(row,ref,issue),undefined,'dj-run-repair')}
            </View>}
          {reviewed?<><Text style={styles.text}>{t('Chỉ xoá mốc này và kết quả của nó. Không xoá lịch hay playlist đã lưu.',
            'Delete only this run and its result. Keep the schedule and saved playlists.')}</Text>
            <View style={styles.actions}>
              {button(t('Giữ lại','Keep'),()=>setRemove(undefined))}
              {button(t('Xác nhận xoá','Confirm delete'),()=>modify(reviewed.target,ref,'delete'),undefined,'dj-run-confirm')}
            </View></>:
            <View style={[styles.actions,styles.tools]}>
              {button(archived?t('Bỏ cất','Unarchive'):t('Cất lần chạy','Archive run'),()=>modify(captureScheduleReview(row),ref,archived?'restore':'archive'),undefined,'dj-run-archive')}
              {button(t('Xoá lần chạy','Delete run'),()=>{setNotice('');setRemove({key,target:captureScheduleReview(row)});},undefined,'dj-run-delete')}
            </View>}
        </View>}
      </View>;
    })}
    {hits.length>count&&button(t('Xem thêm','Show more'),()=>setCount(n=>n+SCHEDULE_HISTORY_LIMIT))}
  </ScrollView>;
}
const styles=themedSheet(()=>({
  body:{padding:14,paddingBottom:30,gap:10},
  heading:{fontSize:23,fontWeight:'800',color:UI.text,flexShrink:1,minWidth:0},
  actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6},
  action:{minHeight:44,minWidth:44,maxWidth:'100%',alignSelf:'flex-start',justifyContent:'center',paddingHorizontal:10,
    paddingVertical:6,borderRadius:12,backgroundColor:UI.fg(.065)},
  active:{backgroundColor:UI.fg(.12),borderBottomWidth:2,borderBottomColor:UI.gold},
  primary:{backgroundColor:UI.gold,paddingHorizontal:15},
  tools:{borderTopWidth:1,borderTopColor:UI.fg(.10),columnGap:18,marginTop:4},
  subtle:{flexDirection:'row',alignItems:'center',gap:5,backgroundColor:'transparent',paddingHorizontal:2},
  label:{fontSize:13,fontWeight:'600',color:UI.text,flexShrink:1,minWidth:0},caption:{fontSize:12,lineHeight:18,color:UI.text2},
  text:{fontSize:13,lineHeight:20,color:UI.text2,flexShrink:1,minWidth:0},copy:{flex:1,minWidth:0,gap:2},
  row:{borderTopWidth:1,borderTopColor:UI.fg(.12),gap:6},
  open:{borderTopColor:UI.gold},
  empty:{gap:10,paddingVertical:24,alignItems:'center'},
  header:{minHeight:64,flexDirection:'row',alignItems:'center',gap:12,paddingVertical:9},
  title:{fontSize:16,fontWeight:'700',color:UI.text},
  detail:{gap:6,paddingBottom:8},
  followUp:{gap:6,paddingLeft:10,borderLeftWidth:2,borderLeftColor:UI.fg(.18),paddingVertical:4},
  track:{minHeight:40,flexDirection:'row',alignItems:'center',gap:8,paddingVertical:6,borderTopWidth:1,borderTopColor:UI.fg(.12)},
  index:{fontSize:14,fontVariant:['tabular-nums'],color:UI.gold,fontWeight:'700',minWidth:18},
  trackName:{fontSize:14,lineHeight:21,color:UI.text,flex:1,minWidth:0},
}));
