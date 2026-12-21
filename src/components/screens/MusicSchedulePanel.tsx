import {HolySicAudioSessionModule} from '../../../modules/holysic-audio-session';
import {supportsScheduledOutput} from '../../services/audio/scheduledOutput';
import {MusicScheduleHistory} from './MusicScheduleHistory';
import {scheduleRunReviewIssue,type ScheduleHistoryPosition,type ScheduleRunReview} from '../../services/ai-dj/scheduleHistory';
import {ScheduleTabs} from './ScheduleTabs';
import {canAddSchedule,SCHEDULE_STORAGE_LIMIT} from '../../services/ai-dj/scheduleRuns';
import {portablePlan} from '../../services/ai-dj/portableSchedule';
import {ScheduleJobEditor, checkboxKeys, isMix} from './ScheduleJobEditor';
import {ScheduleJobResultView} from './ScheduleJobResultView';
import {describeScheduleJob, scheduleJobIssue, scheduleJobLabel, usesTracks, type ScheduleJobResult} from '../../services/ai-dj/scheduleJob';
import { MiuScheduleStamp } from './MiuScheduleStamp';
import { aiAvailableNow, aiOnlineEpoch, sameAiConnection } from '../../services/net/aiAvailability';
import {ScheduleEditReview} from './ScheduleEditReview';
import {captureScheduleReview,sameScheduleReview,type ExpectedSchedule,matchingMusicSchedule,previewScheduleChange,reviseMusicSchedule,sameScheduleJob,sameScheduleSource,sameScheduleTopology,scheduleStamp,type ScheduleEditIntent} from '../../services/ai-dj/scheduleEdit';
import {saveReviewedSchedule} from '../../services/ai-dj/scheduleEditStore';
import { Ionicons } from '@expo/vector-icons';
import type {Playlist, Track} from '../../types/music';
import {aiSettingsRepository} from '../../services/ai/appRuntime';
import {readCurrentScheduleDraft,readCurrentScheduleResult} from '../../services/ai-dj/scheduleHistoryRead';
import { recoverScheduledDraft } from '../../services/ai-dj/recoverScheduledDraft';
import { saveScheduledDraft } from '../../services/ai-dj/saveScheduledDraft';
import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Platform, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { useHolySic } from '../../context/HolySicContext';
import { forecastMusicRuns,resolveScheduleDelay,skipNextSchedule,suspendSchedule,changeMusicTiming, musicTimingIssue, nextMusicOccurrence, nextReviewedOccurrence, newMusicPlan, musicCalendarDate, requestedDraftGoal, recoverablePlaybackAt,recoverableMissedAt, scheduleSourceTracks, SCHEDULE_DRAFT_TTL, validMusicPlan, withinMusicSchedule, type MusicScheduleOutcome, type SchedulePlaybackStatus, type MusicSchedule, type MusicSchedulePlan, type MusicTiming } from '../../services/ai-dj/musicSchedule';
import { readMusicSchedules, readScheduleMusic, transactMusicSchedules, watchMusicSchedules } from '../../services/ai-dj/musicScheduleStore';
import {scheduleRecordingDisplay} from '../../services/ai-dj/scheduledTrack';
import {schedulePlayHint,schedulePlayLabel} from '../../services/ai-dj/schedulePlayLabel';
import {confirmScheduleTrack,retryScheduledPlayback, musicSchedulingEnabled } from '../../services/ai-dj/useMusicScheduleRunner';
import { djReadyAlertsSupported, djRemindersSupported, enableDjReminderAccess, openDjReminderSettings } from '../../services/notify/djScheduleReminders';

const DAY = 86400000;
class RecordingIssue extends Error {}
const trackName=(p:MusicSchedulePlan,vi:boolean)=>{
  if(!p.recording)return;
  const hint=scheduleRecordingDisplay(p.recording);
  return [p.recording.title,p.recording.artist,p.recording.album,hint?.year,
    hint?.copy===undefined?undefined:(vi?'Bản ':'Copy ')+hint.copy].filter(Boolean).join(' · ');
};
type Handoff = {id:string; rev:number; at:number; kind:'pin'|'draft'|'letter'; stamp:string};
const handoffFor = (row:MusicSchedule,at:number,kind:Handoff['kind']):Handoff => ({
  id:row.id, rev:row.rev, at, kind, stamp:JSON.stringify([kind,row.id,row.anchor,row.rev,at]),
});
type DraftView = {kind:'ready'; tracks:Track[]} | {kind:'result'; result:ScheduleJobResult} | {kind:'changed'|'unavailable'};
const viewKey = (row:MusicSchedule) => JSON.stringify([row.id,row.anchor,row.receipt?.at,row.rev]);
async function verifyDraft(row:MusicSchedule, blocked:(t:Track)=>boolean,vi:boolean):Promise<DraftView> {
  try {
    if(!isMix(row.job)){
      const result=await readCurrentScheduleResult(row,blocked,vi);
      return result ? {kind:'result',result} : {kind:'changed'};
    }
    const tracks = await readCurrentScheduleDraft(row,blocked);
    return tracks?.length ? {kind:'ready',tracks} : {kind:'changed'};
  } catch { return {kind:'unavailable'}; }
}
export type SchedulePanelView='schedules'|'runs'|'editor'|'proposal';
export interface SchedulePanelBack {
  /** An initial proposal can return to its original screen without rejecting it.
   * Changes are still reviewed; editors launched from the list go back there. */
  back(leaveProposal?:()=>void):boolean;
}
export function MusicSchedulePanel({vi, request, initialDraft, editIntent, onRetireEdit,proposal,onAskDj,onRetireProposal,
  hasSheetTitle=false,navigation,onViewChange,initialRunReview,onRetireRunReview,onReturnToRun}: {
  initialRunReview?:ScheduleRunReview;onRetireRunReview?:()=>void;onReturnToRun?:(position:ScheduleHistoryPosition)=>void;
  proposal?:MusicSchedulePlan; onRetireProposal?:()=>void; onAskDj?:(text:string)=>void;
  vi:boolean; request:string; onRetireEdit?:()=>void; editIntent?:ScheduleEditIntent; initialDraft?: {id:string; at:number; anchor?:number};
  hasSheetTitle?:boolean;navigation?:React.Ref<SchedulePanelBack>; onViewChange?:(view:SchedulePanelView)=>void;
}) {
  const {likedTracks, isBlocked, playlists} = useHolySic();
  const t = (v:string, e:string) => vi ? v : e;
  const [editStudio,setEditStudio]=useState<{row?:MusicSchedule;op?:ScheduleEditIntent}|undefined>(()=>editIntent?{op:editIntent}:undefined);
  const [plan, setPlan] = useState<MusicSchedulePlan | undefined>(() => {
    const initial=proposal??(request?newMusicPlan(Date.now(),request):undefined);
    // Only a recording selected in this editor can be scheduled for playback.
    if(initial?.job?.kind==='play')return {...initial,playApproved:undefined,recording:undefined};
    // The local checkbox, never a model proposal, grants access.
    return initial?.job?.kind==='recap' ? {...initial,job:{...initial.job,historyApproved:undefined}} : initial;
  });
  const initialPlan=useRef(JSON.stringify(plan));
  const beginPlan=(value:MusicSchedulePlan)=>{initialPlan.current=JSON.stringify(value);setPlan(value);};
  const [discard,setDiscard]=useState<{leave?:()=>void}>();
  const [proposalOpen,setProposalOpen]=useState(!!proposal||!!request);
  const [goalReviewed,setGoalReviewed] = useState(!!proposal || !request || requestedDraftGoal(request) !== undefined);
  const {height,fontScale}=useWindowDimensions();
  const [panelWidth,setPanelWidth]=useState(0);
  // Width of the form rather than the screen: Settings can show the same
  // editor in a narrow sheet. Larger type keeps one logical reading column.
  const sideBySide=panelWidth>=508 && height<600 && fontScale<=1.18;
  const compact=height<540;
  const [showRequest,setShowRequest] = useState(!!request);
  const [editing, setEditing] = useState<MusicSchedule>();
  const [reviewTemplate,setReviewTemplate]=useState<MusicSchedule>();
  const [sourceReviewed,setSourceReviewed]=useState(false);
  type RunsOrigin={ruleId?:string;offset:number;position?:ScheduleHistoryPosition};
  const [localHistory,setLocalHistory]=useState<RunsOrigin>();
  const [pendingRun,setPendingRun]=useState(initialRunReview);
  const runReturn=useRef<{position:ScheduleHistoryPosition;origin?:RunsOrigin}>(undefined);
  const listOffset=useRef(0),restoreList=useRef<RunsOrigin|undefined>(undefined);
  const runsTab=useRef<View>(null),ruleRuns=useRef(new Map<string,View>()),keepEditing=useRef<View>(null);
  const ruleRunsFor=(id:string)=>(node:View|null)=>{if(node)ruleRuns.current.set(id,node);else ruleRuns.current.delete(id);};
  const historyBack=useRef<()=>void>(null),reviewBack=useRef<(leaveProposal?:()=>void)=>void>(null);
  const view:SchedulePanelView=localHistory?'runs':
    (editStudio?.op||plan&&proposalOpen)?'proposal':(plan||editStudio||pendingRun)?'editor':'schedules';
  useLayoutEffect(()=>onViewChange?.(view),[view,onViewChange]);
  const browse=(ruleId?:string)=>{
    if(saving.current)return;
    setReview(undefined);
    setLocalHistory({ruleId,offset:listOffset.current});
  };
  const closeHistory=()=>{
    restoreList.current=localHistory;
    setLocalHistory(undefined);
  };
  const [rows,setRows] = useState<MusicSchedule[]>([]);
  const [clock, setClock] = useState(Date.now);
  const liveBlocked = useRef(isBlocked);
  liveBlocked.current = isBlocked;
  const [sourcePicker,setSourcePicker] = useState(false);
  const [readable,setReadable] = useState(false);
  const [loadFailed,setLoadFailed] = useState(false);
  const [advanced,setAdvanced] = useState(false);
  const [customDay,setCustomDay] = useState(false);
  const [otherTiming,setOtherTiming] = useState(false);
  const [manage,setManage] = useState<string>();
  const [showEnded,setShowEnded]=useState(false);
  const [rebook,setRebook]=useState<MusicSchedule>();
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [reminderAccessIssue,setReminderAccessIssue] = useState(false);
  const saving = useRef(false);
  const scroll = useRef<ScrollView>(null);
  useLayoutEffect(()=>{
    const restore=restoreList.current;
    if(view!=='schedules'||!restore)return;
    const frame=requestAnimationFrame(()=>{
      restoreList.current=undefined;
      const rule=restore.ruleId?ruleRuns.current.get(restore.ruleId):undefined;
      // Keep the exact reading offset unless rotation, text scaling or a
      // removed schedule would leave the return target outside the pane.
      scroll.current?.scrollTo({y:restore.ruleId&&!rule?0:restore.offset,animated:false});
      if(Platform.OS==='web'){
        const target=(rule??runsTab.current) as unknown as HTMLElement|null;
        target?.focus({preventScroll:true});
        target?.scrollIntoView({block:'nearest',inline:'nearest'});
      }
    });
    return ()=>cancelAnimationFrame(frame);
  },[view]);
  useEffect(()=>{
    if(!discard)return;
    scroll.current?.scrollTo({y:0,animated:false});
    if(Platform.OS!=='web')return;
    const frame=requestAnimationFrame(()=>keepEditing.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[discard]);
  const [review,setReview]=useState<{kind:'delete'|'skip';target:ExpectedSchedule}>();
  const beginReview=(row:MusicSchedule,kind:'delete'|'skip')=>{
    setNotice('');
    setReview({kind,target:captureScheduleReview(row)});
  };
  useEffect(()=>{
    if(!review||!readable||sameScheduleReview(rows.find(r=>r.id===review.target.id),review.target))return;
    setReview(undefined);
    setNotice(vi?'Đã giữ nguyên vì lịch vừa thay đổi. Kiểm tra lại trước khi xác nhận.':
      'Nothing was changed because the schedule was updated. Review it before confirming.');
  },[readable,review,rows,vi]);
  const [expanded,setExpanded] = useState(initialDraft);

  const [draftViews,setDraftViews] = useState<Record<string,DraftView>>({});
  const [handoff,setHandoff]=useState<Handoff>();
  // A save acknowledgement is momentary. Once the timer fires, the live
  // playback receipt is the only source of status.
  useEffect(()=>{
    if(handoff?.kind!=='pin'||!notice||!rows.some(row=>row.id===handoff.id&&row.job?.kind==='play'))return;
    const timer=setTimeout(()=>setNotice(''),4500);
    return ()=>clearTimeout(timer);
  },[handoff,notice]);
  const seenDrafts=useRef<Map<string,number|undefined>|undefined>(undefined);
  const showPin=(stored:MusicSchedule[],id:string)=>{
    const row=stored.find(item=>item.id===id);
    if (row && row.nextAt!==null && row.nextAt>Date.now()) setHandoff(handoffFor(row,row.nextAt,'pin'));
  };
  // Distinguish a *new delivery* from opening a previously prepared draft,
  // refreshing the library, resuming, or acknowledging its playlist save.
  useEffect(()=>{
    if (!readable) return;
    const previous=seenDrafts.current;
    const seen=new Map<string,number|undefined>();
    let arrived: Handoff|undefined;
    for (const row of rows) {
      const key=JSON.stringify([row.id,row.anchor]);
      const at=row.receipt?.state==='ready' ? row.receipt.at : undefined;
      const was=previous?.get(key);
      if (at!==undefined && previous?.has(key) && was!==at && !row.paused && !row.receipt?.saveState &&
          at+SCHEDULE_DRAFT_TTL>Date.now() && !plan && !editStudio) {
        const view=draftViews[viewKey(row)];
        if (!view) { seen.set(key,was); continue; }
        if(view.kind==='result' && aiAvailableNow())arrived??=handoffFor(row,at,'letter');
        if (view.kind==='ready' && view.tracks.length===row.receipt?.trackIds.length &&
            !view.tracks.some(isBlocked) && aiAvailableNow()) arrived??=handoffFor(row,at,'draft');
      }
      seen.set(key,at);
    }
    seenDrafts.current=seen;
    if (arrived) {
      setHandoff(arrived);
      // A fresh draft supersedes the earlier creation confirmation, not the
      // explicit acknowledgement of a listener-requested manual recovery.
      if (rows.find(row=>row.id===arrived.id)?.receipt?.recoveredFrom===undefined) setNotice('');
    }
  },[readable,rows,draftViews,plan,editStudio,isBlocked]);
  // Names are source data too; do not paint them from the possibly stale application context.
  const [sourceNames,setSourceNames] = useState<Pick<Playlist,'id'|'updatedAt'|'name'|'isSystem'>[]>([]);
  const selectedSource = plan?.source;
  const reload = useRef<()=>Promise<void>>(async()=>{});
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    let alive = true;
    let fetchId = 0;
    const refresh = async () => {
      const current = ++fetchId;
      setDraftViews({});setSourceNames([]);
      if (Platform.OS==='web' && document.hidden) return;
      try {
        if (!await musicSchedulingEnabled()) throw new Error('DJ disabled');
        const stored = await readMusicSchedules();
        if (!await musicSchedulingEnabled()) throw new Error('DJ disabled');
        if (!alive || fetchId !== current) return;
        setRows(stored); setReadable(true); setLoadFailed(false);
        const candidates = pendingRun||plan||localHistory||editStudio ? [] : stored.filter(r=>!r.paused && r.receipt?.state==='ready' && r.receipt.at+SCHEDULE_DRAFT_TTL>Date.now());
        const [entries,sourceMusic] = await Promise.all([
          Promise.all(candidates.map(async row=>[viewKey(row),await verifyDraft(row,track=>liveBlocked.current(track),vi)] as const)),
          sourcePicker || selectedSource || stored.some(r=>r.source) ? readScheduleMusic(false,true).catch(()=>undefined) : undefined,
        ]);
        if (!await musicSchedulingEnabled() || !alive || fetchId!==current) return;
        setDraftViews(Object.fromEntries(entries));
        setSourceNames((sourceMusic?.playlists??[]).filter(p=>sourcePicker ||
          (p.id===selectedSource?.playlistId && p.updatedAt===selectedSource.updatedAt) ||
          stored.some(r=>r.source?.playlistId===p.id && r.source.updatedAt===p.updatedAt))
          .map(({id,updatedAt,name,isSystem})=>({id,updatedAt,name,isSystem})));
      } catch { if (alive && fetchId === current) { setRows([]); setReadable(false); setLoadFailed(true); } }
    };
    reload.current=refresh;
    const invalidate=()=>void refresh();
    invalidate();
    const off=watchMusicSchedules(invalidate);
    const settings=aiSettingsRepository.subscribe(invalidate);
    const app=AppState.addEventListener('change',state=>{
      if(state==='active') invalidate(); else { fetchId++; setDraftViews({});setSourceNames([]); }
    });
    const storage=(event:StorageEvent)=>{
      if(!event.key || /^@holysic\/(liked_tracks|playlists|preferences|ai\/settings)/.test(event.key)) invalidate();
    };
    if(Platform.OS==='web'){
      window.addEventListener('storage',storage);
      window.addEventListener('focus',invalidate);
      document.addEventListener('visibilitychange',invalidate);
    }
    return ()=>{alive=false; mounted.current=false; fetchId++; off(); settings(); app.remove();reload.current=async()=>{};
      if(Platform.OS==='web'){
        window.removeEventListener('storage',storage);
        window.removeEventListener('focus',invalidate);
        document.removeEventListener('visibilitychange',invalidate);
      }
    };
  }, [likedTracks,playlists,isBlocked,sourcePicker,selectedSource,vi,!!pendingRun,!!plan,!!localHistory,!!editStudio]);
  useEffect(() => {
    const current = Date.now();
    // Paused schedules are not visited by the runner. Their projected next
    // occurrence and the manual catch-up button still age in real time.
    const changes=rows.flatMap(row=>{
      const future=row.paused && row.nextAt!==null && row.expires>current
        ? nextReviewedOccurrence(row,row,current) : row.nextAt;
      return [future,row.expires,row.receipt && row.receipt.at+SCHEDULE_DRAFT_TTL,
        row.manualOffer!=null?row.manualOffer+SCHEDULE_DRAFT_TTL:undefined]
        .filter((at):at is number=>typeof at==='number' && at>current);
    });
    const nextExpiry = Math.min(...changes);
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(() => setClock(Date.now()),Math.min(2147483647,nextExpiry-current+1));
    return () => clearTimeout(timer);
  }, [rows, clock]);
  const viewTime = (time:number, zone:string) => new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',
    {dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(time);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const showTime = (time:number, zone:string) => {
    if (zone===deviceZone || (['Asia/Ho_Chi_Minh','Asia/Saigon'].includes(zone)&&['Asia/Ho_Chi_Minh','Asia/Saigon'].includes(deviceZone)) ||
        new Intl.DateTimeFormat('en',{timeZone:zone}).resolvedOptions().timeZone===deviceZone)
      return viewTime(time,zone);
    // Keep the two clocks labelled. Repeat the date only if the device is
    // actually on a different civil day (e.g. Hanoi vs. Los Angeles).
    const sameDate=musicCalendarDate(time,zone)===musicCalendarDate(time,deviceZone);
    const compact=(zone:string,day:boolean)=>new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',{
      timeZone:zone,timeStyle:'short',dateStyle:day?'short':undefined,
    }).format(time);
    return compact(zone,true)+' · '+zone+'\n'+t('Giờ máy','Device time')+' '+compact(deviceZone,!sameDate);
  };
  const weekdays = vi ? ['CN','T2','T3','T4','T5','T6','T7'] : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const label = (mode:MusicTiming) => mode==='once' ? t('Một lần','Once') : mode==='daily' ? t('Mỗi ngày','Daily') :
    mode==='weekly' ? t('Mỗi tuần','Weekly') : t('Theo khoảng phút','Interval');
  const goalLabel = (goal:MusicSchedulePlan['goal']) => goal==='five' ? t('5 bài','5 songs') : goal + t(' phút',' min');
  const button = (name:string, onPress:()=>void, disabled=false, primary=false, selected?:boolean,ref?:React.Ref<View>) =>
    <Tap key={name} ref={ref} accessibilityRole="button" aria-pressed={selected} accessibilityState={{disabled:disabled || busy,selected}} disabled={disabled || busy} onPress={onPress}
      style={[styles.button,selected && styles.chosen,primary && styles.primary,(disabled || busy) && styles.disabled]}>
      <Text style={[styles.label,selected && {color:UI.gold},primary && {color:UI.bg}]}>{name}</Text></Tap>;
  const update = (change:Partial<MusicSchedulePlan>) => {
    if(saving.current)return;
    if('job' in change && plan?.job?.kind!==change.job?.kind){
      setSourcePicker(false);setSourceReviewed(false);setReminderAccessIssue(false);
      if(!change.job)setGoalReviewed(true);
    }
    setPlan(old => old && ({...old,...change}));
  };
  const playbackSupported=supportsScheduledOutput(Platform.OS,HolySicAudioSessionModule);
  const validateRecording=async(rule:MusicSchedulePlan)=>{
    if(rule.job?.kind!=='play')return;
    if(!playbackSupported)throw new RecordingIssue(schedulePlayHint('signalUnavailable',vi));
    const result=rule.recording?await confirmScheduleTrack(rule.recording):'missing';
    if(result!=='ready')throw new RecordingIssue(schedulePlayLabel(result,vi)+'. '+schedulePlayHint(result,vi));
  };
  const transact = async (fn: Parameters<typeof transactMusicSchedules>[0], success:string, onSaved?:(rows:MusicSchedule[])=>void) => {
    if (!readable || saving.current || !aiAvailableNow()) return;
    const epoch=aiOnlineEpoch();
    const current=()=>mounted.current && sameAiConnection(epoch);
    saving.current = true; setBusy(true); setNotice('');
    try {
      let remindersSynced = true;
      const stored = await transactMusicSchedules(async rows=>{
        if (!current() || !await musicSchedulingEnabled()) throw Error('Schedule disabled');
        return fn(rows);
      },synced=>{remindersSynced=synced;},()=>{
        if (!current()) throw Error('Schedule closed');
      });
      if (!current()) return;
      setRows(stored);
      setNotice(remindersSynced ? success : success+' '+t('iOS chưa xác nhận đồng bộ thông báo.','iOS notification sync could not be confirmed.'));
      onSaved?.(stored);
    }
    catch (error) {
      if (current()) {
        setNotice(error instanceof RecordingIssue?error.message:t('Chưa xác nhận thay đổi. Kiểm tra lịch mới nhất rồi thử lại.','Change not confirmed. Review the current schedules and retry.'));
        void reload.current();
      }
    }
    finally { saving.current = false; if (mounted.current) setBusy(false); }
  };
  const retryPlay=async(row:MusicSchedule)=>{
    if(!readable || saving.current)return;
    saving.current=true;setBusy(true);setNotice('');
    try{
      await retryScheduledPlayback(row,()=>mounted.current);
      if(mounted.current)await reload.current();
    }catch{
      if(mounted.current)setNotice(t('Lịch đã đổi hoặc chưa xác nhận phát. Kiểm tra trước khi thử lại.',
        'The schedule changed or playback was not confirmed. Check before retrying.'));
    }finally{
      saving.current=false;
      if(mounted.current)setBusy(false);
    }
  };
  const recoverDraft=async(row:MusicSchedule)=>{
    if(!readable || saving.current)return;
    saving.current=true;setBusy(true);setNotice('');
    const current=()=>mounted.current && (AppState.currentState==null || AppState.currentState==='active') &&
      (typeof document==='undefined' || !document.hidden);
    try{
      const {rows,recovered}=await recoverScheduledDraft(row,current,track=>liveBlocked.current(track));
      if(!current())return;
      setRows(rows);
      if(!recovered?.receipt){
        setNotice(!isMix(row.job)?t('Chưa có kết quả. Xem lại dữ liệu của tác vụ.','No result yet. Review the task data.'):t('Chưa soạn bù được. Kiểm tra nguồn nhạc của lịch rồi thử lại.','Could not make a draft. Check the schedule’s source and try again.'));
        return;
      }
      setExpanded({id:recovered.id,anchor:recovered.anchor,at:recovered.receipt.at});
      setNotice(!isMix(row.job)?t('Đã chạy bù trên máy.','Ran the missed task on this device.'):t('Đã soạn bù trên máy.','Prepared a catch-up draft on this device.'));
    }catch{
      if(mounted.current)setNotice(t('Lịch hoặc quyền đã thay đổi. Hãy kiểm tra lại.','Schedule or permissions changed. Check again.'));
    }finally{
      saving.current=false;
      if(mounted.current){setBusy(false);void reload.current();}
    }
  };
  const toggleNotification = async (field:'reminderLanguage'|'readyAlertLanguage') => {
    if (!plan || saving.current) return;
    setReminderAccessIssue(false);
    if (plan[field]) { update({[field]:undefined}); return; }
    saving.current = true;
    setBusy(true);
    try {
      if (await enableDjReminderAccess()) {
        setPlan(current=>current===plan ? {...plan,[field]:vi?'vi':'en'} : current);
      } else setReminderAccessIssue(true);
    } catch { setReminderAccessIssue(true); }
    finally { saving.current=false; setBusy(false); }
  };
  const expiredDraft = (row:MusicSchedule) => !!row.receipt && row.receipt.at + SCHEDULE_DRAFT_TTL <= Date.now();
  const tracksFor = (row:MusicSchedule) => {
    if (row.paused || expiredDraft(row)) return [];
    const view = draftViews[viewKey(row)];
    return view?.kind==='ready' && view.tracks.every(track=>!isBlocked(track)) ? view.tracks : [];
  };
  const zoneLabel=(zone:string)=>zone===deviceZone?t('giờ địa phương','local time'):zone;
  const now = Date.now();
  const job=plan?.job;
  const jobIssue=job?.kind==='play'&&!playbackSupported?schedulePlayHint('signalUnavailable',vi):
    job?.kind==='play'&&!plan?.recording?t('Chọn bản thu muốn phát khi đến hẹn.','Choose the recording to play when due.'):job && scheduleJobIssue(job,vi);
  const jobChanged=!!editing && !!plan && !sameScheduleJob(editing,plan);
  const needsSource=usesTracks(job);
  const preserving=!!editing&&!!plan&&sameScheduleTopology(editing,plan);
  const gentle=preserving&&editing&&plan?previewScheduleChange(editing,{
    ...(editing.time!==plan.time?{time:plan.time}:{}),...(editing.interval!==plan.interval?{interval:plan.interval}:{}),
    ...(editing.goal!==plan.goal?{goal:plan.goal}:{})},now):undefined;
  const revised=editing && plan && !preserving ? reviseMusicSchedule(editing,plan,now) : undefined;
  const next = editing ? (preserving ? gentle?.nextAt : revised?.nextAt)??null
    : plan && validMusicPlan(plan) ? nextMusicOccurrence(plan, now, now) : null;
  const expires=editing?.expires??now+30*DAY;
  const previewable = plan && next !== null && (job?.kind!=='play'||playbackSupported) && withinMusicSchedule(plan,expires,next);
  const duplicate=!editing && plan && next!==null && matchingMusicSchedule(rows,plan,next);
  const expected=editing??reviewTemplate??rebook;
  const stale=!!expected && !rows.some(row=>scheduleStamp(row)===scheduleStamp(expected));
  const sourceChanged=!!(editing && plan && !sameScheduleSource(editing,plan));
  useEffect(()=>{
    // A form can sit across midnight, a DST boundary or a resume. Date chips
    // and previews must change even if no occurrence or expiry fires.
    if (!plan) return;
    const refresh=()=>setClock(Date.now());
    const timer=setTimeout(refresh,Math.max(1,60001-Date.now()%60000));
    const app=AppState.addEventListener('change',state=>{if (state==='active') refresh();});
    return ()=>{clearTimeout(timer);app.remove();};
  },[plan,clock]);
  const issue=plan && !previewable ? musicTimingIssue(plan) : undefined;
  const guidance = jobIssue || (issue==='zone' ? t('Múi giờ chưa đúng. Kiểm tra Tuỳ chỉnh lịch hoặc dùng giờ máy.','Check the time zone in Schedule options or use device time.')
    : issue==='weekdays' ? t('Chọn ít nhất một ngày trong tuần.','Select at least one weekday.')
    : issue==='date' ? t('Nhập ngày bắt đầu hợp lệ (YYYY-MM-DD).','Enter a valid start date (YYYY-MM-DD).')
    : issue==='time' ? t('Nhập giờ từ 00:00 đến 23:59.','Enter a time between 00:00 and 23:59.')
    : issue==='delay' ? t('Nhập số phút từ 1 đến 43.200.','Enter 1 to 43,200 minutes.')
    : issue==='interval' ? t('Nhập khoảng lặp từ 15 đến 1440 phút.','Enter an interval of 15 to 1440 minutes.')
    : issue==='limit' ? t('Chọn từ 1 đến 14 lần chạy.','Set 1 to 14 runs.')
    : issue==='end' ? t('Kiểm tra ngày dừng trong Tuỳ chỉnh lịch.','Check the end date in Schedule options.')
    : editing && plan && plan.limit<=editing.runs ?
      t('Số lần tối đa phải lớn hơn số lần đã chạy.','The limit must exceed the number of completed runs.')
    : (sourceChanged||jobChanged) && (editing?.receipt?.saveState==='pending'||editing?.runOutputs?.some(r=>r.saveState==='pending')) ?
      t('Kiểm tra lần lưu playlist trước khi đổi tác vụ hoặc nguồn nhạc.','Check the playlist save before changing the task or source.')
    : preserving && editing && plan && editing.time===plan.time && editing.interval===plan.interval && editing.goal===plan.goal ?
      t('Chưa có thay đổi để lưu.','No changes to save.')
    : editing ? t('Chọn kỳ tiếp theo trước khi lịch hết hạn: ','Choose a run before the schedule expires: ')+showTime(editing.expires,editing.zone)
    : t('Chọn một lần chạy hợp lệ trong 30 ngày tới.','Choose a valid run in the next 30 days.'));
  const remaining=plan ? plan.timing==='once'?1:plan.limit-(editing?.runs??0) : 0;
  const forecast=previewable && next!==null && plan ? forecastMusicRuns(plan,editing?.anchor??now,next,expires,editing?.runs):[];
  const lastRun=forecast.at(-1);
  const outcome = (state: MusicScheduleOutcome,kind?:'mix'|'recap'|'compare'|'note'|'play',playback?:SchedulePlaybackStatus) =>
    state==='playback'?schedulePlayLabel(playback??'uncertain',vi):
    state==='skipped'?t('Đã chọn bỏ qua','Skipped by you'):kind && kind!=='mix' && state!=='missed'
    ? state==='ready' ? t('Có kết quả','Result ready')
      : state==='source_changed' ? t('Dữ liệu đã đổi','Data changed')
      : kind==='compare' ? t('Chưa xác định được hai bản khác nhau','Could not identify two distinct recordings')
      : t('Chưa có dữ liệu phù hợp','No matching data')
    : state === 'ready' ? t('Đã soạn nháp','Draft prepared')
    : state === 'empty' ? t('Không đủ bài phù hợp','No suitable tracks')
    : state === 'source_changed' ? t('Nguồn đã đổi · duyệt lại lịch','Source changed · review the schedule')
    : t('Đã bỏ lỡ','Missed');
  const returnToRun=(position:ScheduleHistoryPosition,origin?:RunsOrigin)=>{
    if(origin){setLocalHistory({...origin,position});return;}
    onReturnToRun?.(position);
  };
  const closeForm = (retire=true,saved=false) => {
    const run=runReturn.current;runReturn.current=undefined;
    setDiscard(undefined);setProposalOpen(false);setRebook(undefined);setReviewTemplate(undefined);setSourceReviewed(false);
    if(retire&&(proposal||request)&&!editing)onRetireProposal?.();
    setShowRequest(false);setSourcePicker(false);setPlan(undefined);setEditing(undefined);setAdvanced(false);
    setOtherTiming(false);setCustomDay(false);setReminderAccessIssue(false);setManage(undefined);
    if(run&&!saved)returnToRun(run.position,run.origin);
    else scroll.current?.scrollTo({y:0,animated:false});
  };
  const openExisting=(row:MusicSchedule,focusSource=false)=>{
    setHandoff(undefined);setEditing(row);beginPlan(row);setGoalReviewed(true);setNotice('');
    setShowRequest(false);setProposalOpen(false);setReviewTemplate(undefined);setRebook(undefined);setManage(undefined);
    setSourceReviewed(false);setSourcePicker(focusSource);setAdvanced(false);setOtherTiming(false);setCustomDay(false);
    setReview(undefined);scroll.current?.scrollTo({y:0,animated:false});
  };
  const reviewFromRun=(review:ScheduleRunReview,row:MusicSchedule,origin?:RunsOrigin)=>{
    runReturn.current={position:review.from,origin};
    setLocalHistory(undefined);
    openExisting(row,review.issue==='source_changed'&&!!row.source);
  };
  // A Chat history shortcut mounts this panel anew. Re-read its exact rule
  // on mount rather than trusting the previously visible run or a title.
  useEffect(()=>{
    if(!pendingRun||(!readable&&!loadFailed))return;
    const review=pendingRun;
    setPendingRun(undefined);onRetireRunReview?.();
    const live=rows.find(row=>row.id===review.target.id);
    if(!readable||!aiAvailableNow()||!live||!sameScheduleReview(live,review.target)||
       scheduleRunReviewIssue(live,review.from.opened,Date.now())!==review.issue){
      returnToRun({...review.from,notice:t('Lịch hoặc lần chạy vừa đổi. Xem lại trước khi sửa.',
        'The schedule or run changed. Review it again before editing.')});
      return;
    }
    reviewFromRun(review,live);
  },[pendingRun,readable,loadFailed,rows]);
  const sourceName = reviewTemplate&&needsSource&&!sourceReviewed ? undefined : plan?.source ? sourceNames.find(p=>p.id===plan.source?.playlistId && p.updatedAt===plan.source.updatedAt)?.name : t('Đã thích','Liked songs');
  const storedName = sourceName ?? t('Chọn lại nguồn','Choose a source again');
  const fresh=handoff && rows.some(row=>row.id===handoff.id && row.rev===handoff.rev) ? handoff : undefined;
  const ordered = [...rows].sort((a,b)=>{
    if(fresh && (a.id===fresh.id || b.id===fresh.id)) return Number(b.id===fresh.id)-Number(a.id===fresh.id);
    if(initialDraft && (a.id===initialDraft.id || b.id===initialDraft.id)) return Number(b.id===initialDraft.id)-Number(a.id===initialDraft.id);
    const group=(r:MusicSchedule)=>r.receipt?.state==='ready' && !r.paused && !expiredDraft(r) && r.receipt.saveState!=='saved' ? 0 : r.nextAt !== null && !r.paused ? 1 : 2;
    return group(a)-group(b) || (a.nextAt ?? Infinity)-(b.nextAt ?? Infinity) || (b.receipt?.at ?? b.anchor)-(a.receipt?.at ?? a.anchor);
  });
  // Keep a long shelf of completed schedules out of the way. Never fold
  // away a fresh result, a manual catch-up or a just-opened notification.
  const retired=(r:MusicSchedule)=>r.nextAt===null&&r.job?.kind==='play'&&r.manualOffer===null&&
    (r.receipt?.state==='missed'||!!r.receipt?.playback&&!['started','startedInterrupted','uncertain','pending'].includes(r.receipt.playback));
  const quiet=ordered.filter(r=>retired(r)||r.nextAt===null&&!r.importedTemplate&&r.id!==initialDraft?.id&&
    (!r.receipt||expiredDraft(r)||r.receipt.saveState==='saved')&&recoverableMissedAt(r,now)===undefined);
  const folded=quiet.length>2||quiet.some(retired);
  const shown=folded?ordered.filter(r=>!quiet.includes(r)):ordered;
  const pickTiming=(mode:MusicTiming)=>{
    if (saving.current) return;
    setPlan(current=>{
      if(!current||mode===current.timing)return current;
      const adjusted=changeMusicTiming(current,mode,now);
      return mode==='once'?{...adjusted,limit:(editing?.runs??0)+1}:adjusted;
    });
  };
  const tzDates=(()=>{try{return [musicCalendarDate(now,plan?.zone??deviceZone),musicCalendarDate(now,plan?.zone??deviceZone,1)];}catch{return [];}})();
  const openNew=()=>{setReviewTemplate(undefined);setSourceReviewed(false);setHandoff(undefined);setShowRequest(false);setNotice('');setReview(undefined);setManage(undefined);setGoalReviewed(true);beginPlan(newMusicPlan());scroll.current?.scrollTo({y:0});};
  useImperativeHandle(navigation,()=>({back(leaveProposal?:()=>void){
    if(localHistory){historyBack.current?.();return true;}
    if(saving.current)return true;
    if(pendingRun){
      const review=pendingRun;
      setPendingRun(undefined);onRetireRunReview?.();
      returnToRun(review.from);
      return true;
    }
    if(editStudio){reviewBack.current?.(editStudio.op?leaveProposal:undefined);return true;}
    if(plan){
      Keyboard.dismiss();
      if(discard){setDiscard(undefined);return true;}
      const leave=proposalOpen?leaveProposal:undefined;
      if(initialPlan.current!==JSON.stringify(plan))setDiscard({leave});
      else if(leave)leave();
      else closeForm();
      return true;
    }
    return false;
  }}));
  if(localHistory)return <MusicScheduleHistory vi={vi}
    initial={localHistory.position?.query??{range:'month',ruleId:localHistory.ruleId}} initialOpened={localHistory.position?.opened}
    initialShown={localHistory.position?.shown} initialNotice={localHistory.position?.notice} backToSchedules hasSheetTitle={hasSheetTitle||!!initialDraft}
    requestBack={historyBack} onAskDj={onAskDj} onClose={closeHistory}
    onReviewSchedule={(review,row)=>reviewFromRun(review,row,localHistory)}/>;
  if(pendingRun)return <View style={styles.body}><Text accessibilityLiveRegion="polite" style={styles.text}>
    {t('Đang kiểm đúng lịch trên máy…','Checking this schedule on the device…')}</Text></View>;
  if(editStudio)return <ScheduleEditReview vi={vi} rows={rows} readable={readable} initial={editStudio.op} target={editStudio.row} requestBack={reviewBack}
    refresh={()=>reload.current()} sourceName={r=>!usesTracks(r.job)&&r.job?scheduleJobLabel(r.job.kind,vi):r.source?sourceNames.find(p=>p.id===r.source!.playlistId&&p.updatedAt===r.source!.updatedAt)?.name:t('Đã thích','Liked songs')}
    close={()=>{if(editStudio.op)onRetireEdit?.();setEditStudio(undefined);setManage(undefined);setNotice(t('Đã đóng đề xuất. Lịch không đổi.','Proposal closed. Schedule unchanged.'));}}
    done={(next,synced,id)=>{showPin(next,id);if(editStudio.op)onRetireEdit?.();setRows(next);setEditStudio(undefined);setManage(undefined);setNotice(t('Đã cập nhật chính lịch này.','This schedule was updated.')+
       (synced?'':t(' Chưa xác nhận đồng bộ thông báo iOS.',' iOS notification sync could not be confirmed.')));}}/>;
  const runCount=plan&&plan.timing!=='once'?<View style={styles.runField}>
        <Text style={styles.caption}>{t('Tổng số lần','Total runs')}</Text>
        <TextInput testID="dj-run-count" editable={!busy} style={[styles.input,styles.runInput]}
          value={Number.isNaN(plan.limit)?'':String(plan.limit)} keyboardType="number-pad" maxLength={5}
          accessibilityLabel={t('Số lần tối đa','Maximum runs')} onChangeText={v=>update({limit:/^\d+$/.test(v)?Number(v):NaN})}/>
        <Text style={styles.caption}>{editing&&editing.runs>0
          ? editing.runs+t(' đã chạy',' already run')+(plan.limit>editing.runs&&plan.limit<=14?t(' · Còn ',' · ')+(plan.limit-editing.runs)+t(' lần',' left'):'')
          : t('1–14, tính cả lần đầu','1–14, first run included')}</Text>
      </View>:null;
  const requestQuote=showRequest&&!!request&&!editing&&!job
    ? <Text numberOfLines={compact?2:3} style={styles.quote}>{request}</Text> : null;
  return <ScrollView ref={scroll} contentContainerStyle={[styles.body,compact&&styles.shallow]} keyboardShouldPersistTaps="handled"
    automaticallyAdjustKeyboardInsets testID="dj-schedules"
    onLayout={e=>setPanelWidth(old=>Math.abs(old-e.nativeEvent.layout.width)<2?old:e.nativeEvent.layout.width)}
    scrollEventThrottle={32} onScroll={({nativeEvent})=>{if(!plan&&!restoreList.current)listOffset.current=nativeEvent.contentOffset.y;}}>
    {(!(hasSheetTitle||initialDraft)||!!plan)&&<View style={styles.titleRow}>{plan&&!compact&&<View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.mark}>
      <Ionicons name="calendar-outline" color={UI.gold} size={21}/></View>}
      <View style={styles.titleCopy}>
      <Text accessibilityRole="header" style={[styles.title,compact&&styles.shallowTitle]}>{plan?(reviewTemplate?t('Xem lại lịch','Review template'):editing?t('Sửa lịch','Edit schedule'):t('Tạo lịch','New schedule')):t('Lịch DJ','DJ schedules')}</Text></View></View>}
    {!!plan&&!!editing&&runReturn.current&&<Text style={styles.text} testID="dj-run-edit-context">
      {editing.paused?
        t('Sửa chính lịch này. Sau khi lưu, lịch vẫn tạm dừng cho đến khi bạn chọn Tiếp tục.',
          'Editing this schedule. Saving keeps it paused until you choose Resume.'):
        t('Sửa chính lịch này. Lần chạy đã qua không chạy lại.',
          'Editing this schedule. Past occurrences will not be replayed.')}
    </Text>}
    {!plan && <View style={sideBySide?styles.wideTools:styles.listTools}>
      <View style={sideBySide?styles.flexLane:undefined}>
        <ScheduleTabs vi={vi} busy={busy} switchRef={runsTab} switchTab={()=>browse()}/>
      </View>
      <View style={styles.addSchedule}>{button(t('Tạo lịch','New schedule'),openNew,!readable || !canAddSchedule(rows),true)}</View>
    </View>}
    {!plan && <Text style={styles.text}>{t('Hoạt động khi mở HolySic và có mạng. Không tự chạy bù.','Runs while HolySic is open and online. No automatic catch-up.')}</Text>}
    {!plan && !!notice && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{notice}</Text>}
    {!readable && <Text style={styles.text}>{loadFailed?t('Không thể đọc lịch trên máy. Đóng rồi mở lại để thử.','Could not read schedules on this device. Close and reopen to retry.'):t('Đang đọc lịch…','Loading schedules…')}</Text>}
    {plan ? discard ? <View style={styles.review} testID="dj-schedule-discard-review">
      <Text accessibilityRole="header" style={styles.heading}>{t('Bỏ phần đang sửa?','Discard your edits?')}</Text>
      <Text style={styles.text}>{t('Lịch đã lưu không thay đổi.','Your saved schedules will not change.')}</Text>
      <View style={styles.actions}>
        {button(t('Tiếp tục sửa','Keep editing'),()=>setDiscard(undefined),false,true,undefined,keepEditing)}
        {button(t('Bỏ thay đổi','Discard changes'),()=>{setNotice('');closeForm(!discard.leave);discard.leave?.();})}
      </View>
    </View> : <>
      {!!reviewTemplate && <Text style={styles.text}>{t('Mẫu đã nhập chưa chạy. Kiểm tra thời gian và chọn lại dữ liệu. Chỉ bật sau khi lưu.',
        'This imported template is inactive. Review its time and choose data again. Only saving enables it.')}</Text>}
      {!sideBySide&&requestQuote}
      <View testID="dj-schedule-form" style={sideBySide?styles.formColumns:styles.formStack}>
      <View testID="dj-schedule-task-card" style={[styles.card,sideBySide&&styles.flexLane]}>
        {sideBySide&&requestQuote}
        <ScheduleJobEditor plan={plan} vi={vi} busy={busy} request={showRequest&&!editing?request:''} onChange={update}>
        {!job && <>
        <View style={styles.actions}>{(['five',15,30] as const).map(goal=>button(goalLabel(goal),()=>{update({goal});setGoalReviewed(true);},false,false,plan.goal===goal && goalReviewed))}</View>
        {!goalReviewed && <Text style={styles.text}>{t('Chọn số bài hoặc thời lượng bạn muốn.','Choose a track count or duration.')}</Text>}
        </>}
        {needsSource&&<>
        <View style={styles.inline}><Text style={styles.stretchText}>{t('Nguồn','Source')} · {storedName}</Text>
          {button(t('Chọn nguồn','Choose source'),()=>setSourcePicker(!sourcePicker))}</View>
              {sourcePicker && <View style={styles.actions}>
        {button(t('Đã thích','Liked'),()=>{update({source:undefined});setSourceReviewed(true);setSourcePicker(false);})}
        {sourceNames.filter(p=>!p.isSystem).map(p=><Tap key={p.id} accessibilityRole="button" style={styles.button}
          onPress={()=>{update({source:{playlistId:p.id,updatedAt:p.updatedAt}});setSourceReviewed(true);setSourcePicker(false);}}>
          <Text style={styles.label}>{p.name}</Text></Tap>)}
      </View>}

        </>}
      </ScheduleJobEditor></View>
      <View testID="dj-schedule-time-card" style={[styles.card,sideBySide&&styles.timeLane]}><Text style={styles.section}>{t('Khi nào?','When?')}</Text>
        <View style={styles.actions}>{(['once','daily'] as const).map(mode=>button(label(mode),()=>pickTiming(mode),false,false,plan.timing===mode))}
        {button(t('Kiểu lặp khác','More repeats'),()=>setOtherTiming(!otherTiming),false,false,otherTiming || plan.timing==='weekly' || plan.timing==='interval')}</View>
        {(otherTiming || plan.timing==='weekly' || plan.timing==='interval') && <View style={styles.actions}>{(['weekly','interval'] as const).map(mode=>button(label(mode),()=>pickTiming(mode),false,false,plan.timing===mode))}</View>}
        {plan.timing==='once' && <View style={styles.actions}>
          {button(t('Đúng giờ','At a time'),()=>update({delayMinutes:undefined}),false,false,plan.delayMinutes===undefined)}
          {button(t('Sau vài phút','After a delay'),()=>{
            if(plan.delayMinutes===undefined)update({time:'',date:tzDates[0]??new Date(now).toISOString().slice(0,10),delayMinutes:30});
          },false,false,plan.delayMinutes!==undefined)}
        </View>}
        {plan.delayMinutes!==undefined ? <View style={styles.inline}>
          <Text style={styles.stretchText}>{t('Sau khi lưu (phút)','Minutes after saving')}</Text>
          <TextInput testID="dj-once-delay" editable={!busy} style={[styles.input,styles.numeric]} accessibilityLabel={t('Số phút sau khi lưu','Minutes after saving')}
            keyboardType="number-pad" maxLength={7} value={Number.isNaN(plan.delayMinutes)?'':String(plan.delayMinutes)}
            onChangeText={v=>update({delayMinutes:/^\d+$/.test(v)?Number(v):NaN})}/>
        </View> : plan.timing==='interval' ? <View style={styles.fields}>
          <View style={styles.field}>
            <Text style={styles.caption}>{t('Lặp mỗi (phút)','Repeat every (minutes)')}</Text>
            <TextInput editable={!busy} style={styles.input} accessibilityLabel={t('Khoảng phút','Minutes between runs')} keyboardType="number-pad" maxLength={6}
              value={Number.isNaN(plan.interval)?'':String(plan.interval)} onChangeText={v=>update({interval:/^\d+$/.test(v)?Number(v):NaN})}/>
          </View>
          {runCount}
        </View> : <>
          <Text style={styles.caption}>{t('Ngày bắt đầu','Start date')}</Text>
          <View style={styles.actions}>{tzDates.map((date,i)=>button(i?t('Ngày mai','Tomorrow'):t('Hôm nay','Today'),()=>{update({date});setCustomDay(false);},false,false,plan.date===date && !customDay))}
            {button(t('Ngày khác','Other date'),()=>setCustomDay(!customDay),false,false,customDay || !tzDates.includes(plan.date))}</View>
          <View style={styles.fields}>{(customDay || !tzDates.includes(plan.date)) && <View style={styles.field}><Text style={styles.caption}>{t('Ngày (YYYY-MM-DD)','Date (YYYY-MM-DD)')}</Text>
              <TextInput editable={!busy} style={styles.input} value={plan.date} maxLength={10} placeholder="YYYY-MM-DD" placeholderTextColor={UI.text3}
                accessibilityLabel={t('Ngày đầu YYYY-MM-DD','First date YYYY-MM-DD')} onChangeText={date=>update({date})}/></View>}
            <View style={styles.field}><Text style={styles.caption}>{t('Giờ','Time')}</Text>
              <TextInput editable={!busy} style={styles.input} value={plan.time} maxLength={5} placeholder="HH:MM" placeholderTextColor={UI.text3}
                accessibilityLabel={t('Giờ HH:MM','Time HH:MM')} onChangeText={time=>update({time})}/></View>
            {runCount}
          </View>
        </>}
              {plan.timing === 'weekly' && <>
        <Text style={styles.text}>{t('Ngày trong tuần','Days of the week')}</Text>
        <View style={styles.actions}>{[1,2,3,4,5,6,0].map(day => {
          const defaultDay = new Date(plan.date + 'T00:00:00Z').getUTCDay();
          const selected = plan.weekdays ?? (Number.isInteger(defaultDay) ? [defaultDay] : []);
          const active = selected.includes(day);
          const toggle=()=>update({weekdays:active ? selected.filter(value=>value!==day) : [...selected,day]});
          return <Tap key={day} accessibilityRole="checkbox" accessibilityState={{checked:active}} aria-checked={active}
            {...checkboxKeys(busy,toggle)} disabled={busy} style={[styles.button,active && styles.chosen]} onPress={toggle}>
            <Text style={[styles.label,active && {color:UI.gold}]}>{weekdays[day]}</Text>
          </Tap>;
        })}</View>
      </>}
      </View>
      </View>
      <Tap accessibilityRole="button" accessibilityLabel={t('Tuỳ chỉnh lịch','Schedule options')} accessibilityState={{expanded:advanced}} aria-expanded={advanced} onPress={()=>setAdvanced(!advanced)} style={styles.disclosure}>
        <Ionicons name="options-outline" size={18} color={UI.text2}/>
        <View style={styles.titleCopy}>
          <Text style={styles.section}>{t('Tuỳ chỉnh lịch','Schedule options')}</Text>
          <Text style={styles.caption}>{plan.timing==='once'?
            t('Múi giờ & lời nhắc khi có hỗ trợ','Time zone & supported reminders'):
            t('Múi giờ, ngày dừng & lời nhắc','Time zone, end date & reminders')}</Text>
        </View>
        <Ionicons name={advanced?'chevron-up':'chevron-down'} size={16} color={UI.text2}/></Tap>
      {advanced && <View style={styles.card}>
        <Text style={styles.caption}>{t('Múi giờ của lịch','Schedule time zone')}</Text>
        <TextInput editable={!busy} style={styles.input} value={plan.zone} maxLength={100} autoCapitalize="none" autoCorrect={false}
          accessibilityLabel={t('Múi giờ IANA','IANA time zone')} onChangeText={zone=>update({zone})}/>
        {plan.timing!=='once' && <>
          <Text style={styles.caption}>{t('Ngày dừng (tuỳ chọn)','End date (optional)')}</Text>
          <TextInput editable={!busy} style={styles.input} value={plan.endDate??''} maxLength={10} placeholder="YYYY-MM-DD" placeholderTextColor={UI.text3}
            accessibilityLabel={t('Ngày dừng YYYY-MM-DD','End date YYYY-MM-DD')} onChangeText={endDate=>update({endDate:endDate||undefined})}/></>}
        <Text style={styles.text}>{t('Lịch có hiệu lực tối đa 30 ngày. HolySic bỏ qua lần trễ quá 10 phút thay vì soạn dồn. Khoảng lặp: 15–1440 phút.','Schedules expire after 30 days. A run more than 10 minutes late is skipped, not replayed. Intervals: 15–1440 minutes.')}</Text>
              {djRemindersSupported() && isMix(job) && <>
        {button(plan.reminderLanguage ? t('Tắt nhắc mở HolySic','Turn off reminders')
          : t('Nhắc mở HolySic','Remind me to open HolySic'),()=>void toggleNotification('reminderLanguage'),false,!!plan.reminderLanguage)}
        <Text style={styles.text}>{t('iOS giữ tối đa 14 lời nhắc. Mở HolySic và kết nối mạng trước giờ hẹn. Khi app đã đóng, iOS vẫn có thể hiện lời nhắc cũ.',
          'iOS keeps up to 14 reminders. Open HolySic and connect before the scheduled time. iOS may still show an earlier reminder if the app is closed.')}</Text>
      </>}
      {djReadyAlertsSupported() && isMix(job) && <>
        {button(plan.readyAlertLanguage ? t('Tắt báo bản nháp sẵn sàng','Turn off draft-ready alerts')
          : t('Báo khi bản nháp sẵn sàng','Notify when the draft is ready'),
          ()=>void toggleNotification('readyAlertLanguage'),false,!!plan.readyAlertLanguage)}
        <Text style={styles.text}>{t('Nếu bạn rời app khi đang soạn, iOS có thể cho HolySic ít giây để hoàn tất. Chỉ báo khi đã có bản nháp.',
          'If you leave while a draft is being prepared, iOS may give HolySic a few seconds to finish. An alert requires a completed draft.')}</Text>
      </>}
      {reminderAccessIssue && <>
          <Text style={styles.text}>{t('Lịch vẫn dùng được. Kiểm tra quyền thông báo của HolySic trong Cài đặt iOS.',
            'Schedules still work. Check HolySic notification access in iOS Settings.')}</Text>
          {button(t('Mở Cài đặt iOS','Open iOS Settings'),openDjReminderSettings)}
      </>}

      </View>}
      <View style={styles.review} testID="dj-schedule-preview"><Text style={styles.eyebrow}>{t('TRƯỚC KHI LƯU','BEFORE SAVING')}</Text>
        {editing && jobChanged && <View style={styles.historyRow} testID="dj-job-before">
          <Text style={styles.caption}>{t('Tác vụ trước','Previous task')}</Text>
          <Text style={styles.text}>{editing.job?describeScheduleJob(editing.job,vi):goalLabel(editing.goal)}</Text>
          {!!editing.job && editing.job.instruction!==job?.instruction && <Text style={styles.quote}>{editing.job.instruction}</Text>}
          <Text style={styles.caption}>{t('Sau khi lưu','After saving')}</Text>
        </View>}
        {job?.kind!=='play'&&<Text style={styles.heading}>{job?describeScheduleJob(job,vi):goalReviewed?goalLabel(plan.goal):t('Chưa chọn độ dài','Choose a length')}{needsSource?' · '+storedName:''}</Text>}
        {job?.kind==='play'&&<>
          {!!plan.recording&&<Text testID="dj-play-review" style={styles.heading}>{t('Phát ','Play ')}{trackName(plan,vi)}</Text>}
          <Text style={styles.text}>{t('Khi trình phát rảnh, Miu thêm bài vào cuối hàng đợi, phát đúng bản đã chọn rồi dừng. Không ngắt nhạc đang nghe.',
            'When the player is idle, Miu adds this recording to the end of the queue, plays it once, then stops. Never interrupts playback.')}</Text>
        </>}
        {!!job?.instruction && job.kind!=='play' && <Text style={styles.quote}>{job.instruction}</Text>}
        {!isMix(job)&&job?.kind!=='play'&&<Text style={styles.text}>{job?.kind==='note'?
          t('Chỉ giữ lời nhắn, không gửi hay tự thực hiện.','Stores the prompt only. Does not send or act on it.'):
          job?.kind==='recap'?t('Chỉ đọc lịch sử trên máy, không gửi cho AI.',
            'Uses on-device history. Nothing is sent to an AI provider.'):
          t('Chỉ đối chiếu trong nguồn đã chọn. Không tìm trên mạng.',
            'Compares within the selected source. No web search.')}</Text>}
        {job?.kind==='mix'&&<Text style={styles.text}>{t('Chỉ lọc theo từ khoá và số bài ở trên, không tự diễn giải lại lời dặn.',
          'Uses the filters and count above, not a new interpretation of the request.')}</Text>}
        <Text testID="dj-schedule-next" style={[styles.text,previewable&&styles.nextRun]}>{previewable && next !== null
          ? (editing?.paused?t('Nếu tiếp tục','If resumed'):t('Lần tới','Next run'))+' · '+showTime(next,plan.zone)+
            (lastRun && forecast.length>1 ? '\n'+(forecast.length===2?t('Lần kế','Following run'):t('Lần cuối dự kiến','Expected last run'))+' · '+showTime(lastRun,plan.zone) : '')
          : guidance}</Text>
        {!!forecast.length && forecast.length<remaining && <Text style={styles.feedback} accessibilityLiveRegion="polite">
          {t('Trước hạn dừng chỉ còn ','Only ')+forecast.length+'/'+remaining+t(' lần chạy theo lịch này.',' runs fit before the schedule ends.')}
        </Text>}
        {issue==='zone' && button(t('Dùng múi giờ của máy','Use device time zone'),()=>update({zone:deviceZone}))}

        {!issue && <Text style={styles.text}>{plan.delayMinutes!==undefined || (!editing&&plan.timing==='interval'&&plan.limit===1)
          ? t('Một lần · ','Once · ')+(plan.delayMinutes??plan.interval)+t(' phút sau khi lưu',' min after saving')
          : (plan.timing==='interval' ? t('Mỗi ','Every ')+plan.interval+t(' phút',' min'):label(plan.timing))+
            (plan.timing!=='once'?' · '+t('tối đa ','up to ')+plan.limit+t(' lần',' runs'):'')+' · '+zoneLabel(plan.zone)}</Text>}
        {plan.timing==='interval'&&(!!editing||plan.limit!==1)&&<Text style={styles.text}>{editing?t('Giữ nguyên mốc bắt đầu khoảng lặp.','The original interval anchor stays in place.'):t('Khoảng lặp bắt đầu khi bạn lưu lịch.','Intervals start when you save.')}</Text>}
        <Text style={styles.text}>{t('Giữ HolySic trên màn hình và có mạng khi đến hẹn.','Keep HolySic open in the foreground and online when due.')+
          (job?.kind==='play'?t(' Nếu lỡ hẹn, bạn có thể chọn phát sau.',' If missed, you can choose to play later.'):isMix(job)?t(' Không tự phát hoặc lưu playlist.',' No autoplay or automatic playlist saves.'):t(' Xem từng kết quả trong 24 giờ.',' Each result can be viewed for 24 hours.'))}</Text>
        {editing&&<Text style={styles.text}>{(editing.paused?t('Lịch vẫn tạm dừng. ','Still paused. '):'')+t('Giữ lịch sử và số lần đã chạy.','History and completed runs are kept.')}</Text>}
        {editing && (editing.reminderLanguage||editing.readyAlertLanguage) && !isMix(job) &&
          <Text style={styles.text}>{t('Tác vụ này không có thông báo iOS. Lưu sẽ tắt thông báo cũ.',
            'This task has no iOS alerts. Saving will turn off existing alerts.')}</Text>}
        {(sourceChanged||jobChanged) && (editing?.receipt?.state==='ready'||!!editing?.runOutputs?.length) && <Text style={styles.text}>{t('Đổi tác vụ hoặc nguồn sẽ đóng kết quả cũ. Playlist đã lưu vẫn còn.','Changing the task or source retires the old result. Saved playlists stay in your library.')}</Text>}
        {duplicate && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{t('Đã có lịch này. Bạn có thể sửa trong Quản lý.','This schedule already exists. Edit it under Manage.')}</Text>}
        {stale && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{t('Lịch đã thay đổi. Đóng bản sửa và kiểm tra lại.','This schedule changed. Close the editor and review it again.')}</Text>}
        {!!notice && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{notice}</Text>}
        <View style={styles.actions}>{button(job?.kind==='play'?editing?.paused?t('Lưu lịch phát · vẫn tạm dừng','Save playback · stay paused'):t('Lưu và cho phép phát','Save and allow playback'):reviewTemplate?t('Lưu và bật lịch','Save and activate'):t('Lưu lịch','Save schedule'),()=>{
          if(preserving){
            if(!gentle||saving.current)return;
            saving.current=true;setBusy(true);setNotice('');
            void saveReviewedSchedule(gentle,()=>mounted.current).then(({rows,synced})=>{
              if(!mounted.current)return;setRows(rows);showPin(rows,gentle.target.id);closeForm();setNotice(t('Đã cập nhật chính lịch này.','This schedule was updated.')+
               (synced?'':t(' Chưa xác nhận đồng bộ thông báo iOS.',' iOS notification sync could not be confirmed.')));
            }).catch(()=>{if(mounted.current)setNotice(t('Lịch đã đổi hoặc chưa xác nhận lưu. Kiểm tra lịch mới nhất.','The schedule changed or save was not confirmed. Review its current state.'));})
            .finally(()=>{saving.current=false;if(mounted.current){setBusy(false);reload.current();}});return;
          }
          let savedId='';
          void transact(async current => {
            await validateRecording(plan);
            if (plan.source && !scheduleSourceTracks(plan,[],(await readScheduleMusic(false,true)).playlists))
              throw new Error('Source changed');
            if (!await musicSchedulingEnabled()) throw new Error('AI disabled');
            const anchor = Date.now();
            // The explicitly labelled Save and allow playback action is the
            // only source of this grant. No assistant/import ever supplies it.
            const reviewed=job?.kind==='play'?{...plan,playApproved:true as const}:plan;
            const draft = reviewed.timing === 'once' ? {...reviewed,endDate:undefined,limit:(editing?.runs??0)+1}
              : !editing && reviewed.timing==='interval' && reviewed.limit===1 && !reviewed.endDate
                ? {...reviewed,timing:'once' as const,time:'',delayMinutes:reviewed.interval}:reviewed;
            const delayed=resolveScheduleDelay(draft,anchor);
            const approved=delayed?.plan??draft;
            if (editing) {
              const live=current.find(item=>item.id===editing.id);
              if (!live || scheduleStamp(live)!==scheduleStamp(editing)) throw Error('Schedule changed');
              const revised=reviseMusicSchedule(live,draft,anchor);
              if (!revised || revised.nextAt!==(delayed?.at??next)) throw Error('Stale revision');
              savedId=live.id;
              return current.map(item=>item===live?revised:item);
            }
            const at = validMusicPlan(approved) ? delayed?.at??nextMusicOccurrence(approved,anchor,anchor) : null;
            if (at===null || (!delayed && approved.timing!=='interval' && at!==next) || !withinMusicSchedule(approved,anchor+30*DAY,at) ||
                (!reviewTemplate && !canAddSchedule(current)) || matchingMusicSchedule(current,approved,at)) throw new Error('Stale plan');
            if(reviewTemplate){
              const live=current.find(r=>r.id===reviewTemplate.id);
              if(!live?.importedTemplate || scheduleStamp(live)!==scheduleStamp(reviewTemplate) ||
                 (usesTracks(approved.job)&&!sourceReviewed))throw Error('Template changed');
              savedId=live.id;
              return current.map(r=>r!==live?r:{...approved,id:live.id,rev:live.rev+1,anchor,nextAt:at,
                expires:anchor+30*DAY,paused:false,runs:0,history:live.history,manualOffer:null,planVersion:1});
            }
            savedId=String(anchor)+'-'+Math.random().toString(36).slice(2);
            // Retire the earlier Play now offer only if this exact edition is
            // deliberately rebooked, never on preview/cancel or another task.
            let prior=current;
            if(rebook){
              const live=current.find(item=>item.id===rebook.id);
              if(!live || scheduleStamp(live)!==scheduleStamp(rebook) || recoverablePlaybackAt(live,anchor)===undefined)
                throw Error('Playback offer changed');
              if(approved.job?.kind==='play'&&approved.recording?.stamp===live.recording?.stamp)
                prior=current.map(item=>item!==live?item:{...item,manualOffer:null,rev:item.rev+1});
            }
            return [...prior,{...approved,id:savedId,rev:1,anchor,nextAt:at,expires:anchor+30*DAY,paused:false,runs:0}];
          },editing?(editing.paused?
            t('Đã cập nhật chính lịch này. Lịch vẫn tạm dừng.','This schedule was updated and is still paused.'):
            t('Đã cập nhật chính lịch này.','This schedule was updated.')):t('Đã lưu lịch trên máy.','Schedule saved on this device.'),
          stored=>{
            const followUp=!!runReturn.current;
            showPin(stored,savedId);
            closeForm(true,true);
            if(followUp&&editing?.paused)setManage(savedId);
          });

          },(!job&&!goalReviewed) || !!jobIssue || !previewable || !readable || (needsSource&&!sourceName) || !!duplicate || stale,true)}
          {button(t('Huỷ','Cancel'),()=>{setNotice('');closeForm();})}</View>
      </View>
    </> : <>
      {readable && rows.length===0 && <View style={styles.card}><Text style={styles.heading}>{t('Chưa có lịch nào','No schedules yet')}</Text>
        <Text style={styles.text}>{t('Hẹn phát một bài, soạn nhạc, tổng kết, so sánh hai bản thu hoặc giữ lời nhắn.','Schedule a song, mix, listening recap, recording comparison or private prompt.')}</Text></View>}
      {!canAddSchedule(rows)&&<Text style={styles.text}>{rows.length>=SCHEDULE_STORAGE_LIMIT?
        t('Đã đầy bộ nhớ lịch. Xoá lịch cũ để thêm lịch mới.','Schedule storage is full. Delete an old schedule to add another.'):
        t('Đã có 7 lịch chưa kết thúc, kể cả lịch tạm dừng. Xoá lịch không dùng để tạo lịch khác.',
          'You have 7 unfinished schedules, including paused ones. Delete an unused schedule to add another.')}</Text>}
    </>}
    {readable && initialDraft && !plan && !rows.some(row=>{
      if(row.id!==initialDraft.id || row.receipt?.at!==initialDraft.at || row.paused ||
        (initialDraft.anchor!==undefined && initialDraft.anchor!==row.anchor) ||
        expiredDraft(row))return false;
      if(row.job?.kind==='play')return true;
      if(row.receipt.state!=='ready')return false;
      const checked=draftViews[viewKey(row)];
      if(!checked)return true; // revalidating
      return isMix(row.job) ? row.receipt.trackIds.length>0 && tracksFor(row).length===row.receipt.trackIds.length
        : checked.kind==='result';
    }) && <Text accessibilityLiveRegion="polite" style={styles.text}>{t('Kết quả bạn mở đã thay đổi. Xem lịch mới nhất bên dưới.',
      'The result you opened changed. Review the current schedules below.')}</Text>}

    {!plan&&folded&&<View style={styles.actions}>
      {button(showEnded?t('Ẩn lịch cũ','Hide past schedules'):t('Lịch đã kết thúc','Past schedules')+' · '+quiet.length,
        ()=>setShowEnded(!showEnded),false,false,showEnded)}
    </View>}
    {!plan && (folded&&showEnded?[...shown,...quiet]:shown).map(row=>{
      const selected = tracksFor(row);
      const rawView=draftViews[viewKey(row)];
      const textJob=!isMix(row.job);
      const result=!row.paused && !expiredDraft(row) && row.receipt?.state==='ready' && rawView?.kind==='result' ? rawView.result : undefined;
      const receiptStatus = row.receipt?.state==='ready' && textJob ?
        expiredDraft(row)?t('Kết quả hết hạn','Result expired'):row.paused?t('Kết quả tạm ẩn','Result hidden while paused'):
        result?t('Có kết quả','Result ready'):!rawView?t('Đang kiểm kết quả…','Checking result…'):
        rawView.kind==='unavailable'?t('Chưa đọc được dữ liệu','Data unavailable'):t('Kết quả không còn khả dụng','Result no longer available')
        : row.receipt?.state==='ready' ? expiredDraft(row) ? t('Bản nháp hết hạn','Draft expired') :
        row.paused ? t('Bản nháp đang tạm ẩn','Draft hidden while paused') : (selected.length && selected.length===row.receipt.trackIds.length
        ? (row.receipt.recoveredFrom===undefined?t('Có bản nháp','Draft ready'):t('Bản nháp soạn bù','Catch-up draft')) : !draftViews[viewKey(row)] ? t('Đang kiểm bản nháp…','Checking draft…') :
          draftViews[viewKey(row)].kind==='unavailable' ? t('Chưa đọc được nguồn nhạc','Music source unavailable') :
          t('Nguồn nhạc đã đổi · duyệt lại lịch','Music source changed · review the schedule')) :
        row.receipt ? outcome(row.receipt.state,row.job?.kind,row.receipt.playback) : '';
      const history = row.history?.filter(event=>event.checkedAt >= now-30*DAY) ?? [];
      const reviewed=review&&sameScheduleReview(row,review.target)?review:undefined;
      const removing=reviewed?.kind==='delete'?reviewed.target:undefined;
      const skipping=reviewed?.kind==='skip'?reviewed.target:undefined;
      const change = (fn:(item:MusicSchedule)=>MusicSchedule | undefined, message:string, target=captureScheduleReview(row)) =>
        void transact(async current => {
          const live = current.find(item=>item.id===row.id);
          if (!live||!sameScheduleReview(live,target)) throw new Error('Schedule changed');
          const updated = fn(live);
          return current.flatMap(item=>item.id!==row.id?[item]:updated?[{...updated,rev:item.rev+1}]:[]);
        },message);
      if(row.importedTemplate)return <View key={row.id} testID="dj-schedule-template" style={styles.card}>
        <Text style={styles.eyebrow}>{t('ĐÃ NHẬP · CHƯA BẬT','IMPORTED · INACTIVE')}</Text>
        <Text style={styles.heading}>{row.job?describeScheduleJob(row.job,vi):goalLabel(row.goal)}</Text>
        <Text style={styles.text}>{[label(row.timing),row.timing==='interval'?row.interval+t(' phút',' min'):row.time,row.zone].join(' · ')}</Text>
        {row.job&&<Text selectable style={styles.quote}>{row.job.instruction}</Text>}
        <Text style={styles.text}>{row.importedTemplate==='history'?t('Cần cho phép đọc lịch sử nghe.','Listening access required.'):
          row.importedTemplate==='private'?t('Chỉ giữ trên máy. Không tự gửi.','Only on this device. Not sent.'):
          row.importedTemplate==='playlist'?t('Chọn lại playlist trên máy này.','Reselect a playlist on this device.'):
          t('Chọn lại nguồn nhạc.','Choose a music source again.')}</Text>
        <View style={styles.actions}>
          {button(t('Xem lại lịch','Review template'),()=>{
            setReviewTemplate(row);setSourceReviewed(false);setShowRequest(false);setEditing(undefined);setNotice('');
            setReview(undefined);setGoalReviewed(true);setManage(undefined);beginPlan(portablePlan(row));scroll.current?.scrollTo({y:0});
          },false,true)}
          {!!history.length&&button(t('Lần chạy đã nhập','Imported runs'),()=>browse(row.id),false,false,undefined,ruleRunsFor(row.id))}
          {removing?<>{button(t('Xác nhận xoá','Confirm delete'),()=>{setReview(undefined);change(()=>undefined,
            t('Đã xoá mẫu và các mốc đã nhập.','Template and imported stamps deleted.'),removing);})}
            {button(t('Giữ lịch','Keep schedule'),()=>setReview(undefined))}</>:button(t('Xoá mẫu','Delete template'),()=>beginReview(row,'delete'))}
        </View>
      </View>;
      const ready = !!result || !row.paused && row.receipt?.state==='ready' && !!selected.length && selected.length===row.receipt.trackIds.length;
      const viewing = ready && expanded?.id===row.id && expanded?.at===row.receipt?.at && (expanded.anchor===undefined || expanded.anchor===row.anchor);
      const stamp=fresh?.id===row.id && (fresh.kind==='pin' || ready) ? fresh : undefined;
      const last=history.filter(e=>!e.imported&&!e.archived).at(-1);
      const receiptZone=history.find(event=>event.at===row.receipt?.at)?.plan?.zone??row.zone;
      const candidate=row.paused ? nextReviewedOccurrence(row,row,now) : row.nextAt;
      const future=candidate!==null && row.nextAt!==null && withinMusicSchedule(row,row.expires,candidate) && row.runs<row.limit ? candidate : null;
      const sourceName=row.source && sourceNames.find(item=>item.id===row.source?.playlistId && item.updatedAt===row.source.updatedAt)?.name;
      const canResume=future!==null && (!row.source || !!sourceName);
      const canEdit=row.nextAt!==null && row.runs<row.limit && row.expires>now;
      const playing=row.job?.kind==='play';
      const attempt=row.receipt?.playback;
      const retry=playing&&recoverablePlaybackAt(row,now)!==undefined;
      const quickRetry=retry && !canEdit && (attempt==='busy'||attempt==='otherAudio'||attempt==='noOutput'||attempt==='interrupted');
      const details=playing?[row.recording?.artist,row.recording?.album].filter(Boolean).join(' · '):row.job?describeScheduleJob(row.job,vi):goalLabel(row.goal);
      const description=[
        result ? details.slice(result.title.length).replace(/^ · /,'') : details,
        usesTracks(row.job)?(row.source ? sourceName??t('Cần duyệt lại','Review required') : t('Đã thích','Liked')):undefined,
        playing ? (row.timing==='once'?t('Một lần','Once'): (row.timing==='interval'?t('Mỗi ','Every ')+row.interval+t(' phút',' min'):label(row.timing))+' · '+t('Kỳ ','Run ')+row.runs+'/'+row.limit)
        : row.receipt?.recoveredFrom!==undefined && row.timing==='once' ? t('Đã chạy bù','Ran manually')
          : row.runs+'/'+row.limit+(row.receipt?.recoveredFrom!==undefined?t(' lần tự động',' automatic runs'):t(' lần',' runs')),
        row.endDate&&t('Dừng ngày ','Ends on ')+row.endDate,
      ].filter(Boolean).join(' · ');
      const partial=row.job?.kind==='mix' && row.job.count && selected.length<row.job.count;
      const status=playing&&!row.paused&&attempt==='started'&&row.nextAt===null?row.receipt?.recoveredFrom?t('PHÁT THỦ CÔNG','MANUAL PLAYBACK'):t('PHÁT THEO LỊCH','SCHEDULED PLAYBACK'):
        playing&&!row.paused&&attempt==='startedInterrupted'?t('ĐÃ NGẮT','INTERRUPTED'):
        playing&&!row.paused&&attempt==='uncertain'?t('CẦN KIỂM TRA','CHECK PLAYER'):
        playing&&!row.paused&&attempt==='pending'?t('ĐANG MỞ BÀI','OPENING TRACK'):
        playing&&retry?t('CHƯA PHÁT','NOT PLAYED'):result ? result.kind==='note'?t('ĐẾN HẸN','DUE'):t('KẾT QUẢ','RESULT') : ready ? row.receipt?.saveState==='saved' ? t('ĐÃ LƯU PLAYLIST','PLAYLIST SAVED') : t('BẢN NHÁP','DRAFT')
        : row.paused ? t('TẠM DỪNG','PAUSED') : row.nextAt===null ? t('ĐÃ KẾT THÚC','FINISHED')
        : row.nextAt<=now ? t('ĐẾN HẸN','DUE') : t('SẮP TỚI','UPCOMING');
      return <View style={ready?styles.review:styles.card} key={row.id} testID="dj-schedule-item">
        <View style={styles.stampRow}>
          {stamp && <MiuScheduleStamp key={stamp.stamp} {...stamp} vi={vi} zone={stamp.kind==='pin'?row.zone:receiptZone}/>}
          <View style={styles.stampCaption}>
            <Text style={styles.eyebrow}>{status}</Text>
            <Text style={styles.heading}>{playing?row.recording?.title:result?result.title:ready?(partial?selected.length+'/'+row.job!.count+t(' bài khớp',' matching tracks'):selected.length+t(' bài đã soạn',' tracks prepared')):(label(row.timing)+' · '+(row.timing==='interval'?row.interval+t(' phút',' min'):row.time))}</Text>
            {stamp && stamp.kind!=='pin' && <Text style={styles.text}>{showTime(stamp.at,receiptZone)}</Text>}
          </View>
        </View>
        {future!==null ? <Text style={styles.text}>{row.paused?t('Nếu tiếp tục · ','If resumed · '):future<=now?t('Kỳ dự kiến · ','Scheduled · '):t('Lần tới · ','Next · ')}{showTime(future,row.zone)}</Text>
          : row.paused && <Text style={styles.text}>{canEdit?t('Kỳ đã qua. Đổi ngày hoặc giờ trước khi tiếp tục.','That occurrence has passed. Edit its date or time before resuming.'):t('Lịch đã hết hạn.','This schedule has expired.')}</Text>}
        {djRemindersSupported() && row.reminderLanguage && !row.paused && row.nextAt !== null &&
          <Text style={styles.text}>{t('Đã chọn lời nhắc iOS','iOS reminders selected')}</Text>}
        {djReadyAlertsSupported() && row.readyAlertLanguage && !row.paused && row.nextAt !== null &&
          <Text style={styles.text}>{t('Đã chọn báo bản nháp sẵn sàng','Draft-ready alerts selected')}</Text>}
        <Text style={styles.text}>{description}</Text>
        {row.job && !playing && (!viewing||manage===row.id && row.job.kind!=='note') && <Text style={styles.quote} numberOfLines={manage===row.id?undefined:2}>{row.job.instruction}</Text>}
        {!!row.receipt && (!stamp||stamp.kind==='pin') &&
          <Text style={styles.text} accessibilityLiveRegion={playing?'polite':'none'}>{receiptStatus} · {showTime(row.receipt.at,receiptZone)}</Text>}
        {playing && !row.paused && !retired(row) && attempt && attempt!=='started' && attempt!=='pending' &&
          <Text style={styles.text} accessibilityLiveRegion="polite">{schedulePlayHint(attempt,vi)}</Text>}
        {playing && row.receipt?.state==='missed'&&retry&&<Text style={styles.text}>{future!==null?
          t('Không tự phát bù. Kỳ tiếp theo giữ nguyên.','No automatic replay. Your next occurrence is unchanged.'):
          t('Bạn có thể phát ngay hoặc chọn giờ khác.','Play now or pick another time.')}</Text>}
        {last?.state==='missed' && row.receipt?.state==='ready' && <Text style={styles.text}>{t('Đã bỏ lỡ','Missed')} · {showTime(last.at,last.plan?.zone??row.zone)}</Text>}
        <View style={styles.actions}>
          {retry&&playbackSupported&&button(t('Phát ngay','Play now'),()=>void retryPlay(row),false,true)}
          {playing && playbackSupported && !row.paused && (retry||attempt==='uncertain') &&
            (!canEdit||attempt==='missing'||attempt==='blocked'||attempt==='changed'||attempt==='unavailable'||attempt==='failed') &&
            button(canEdit?t('Chọn lại bản thu','Choose recording'):quickRetry?t('Hẹn sau 5 phút','Retry in 5 min'):t('Hẹn lại','Reschedule'),()=>{
              setHandoff(undefined);setNotice('');setReview(undefined);setManage(undefined);setShowRequest(false);
              setGoalReviewed(true);setAdvanced(false);setOtherTiming(false);setCustomDay(false);
              setEditing(canEdit?row:undefined);
              setRebook(!canEdit&&retry?row:undefined);
              const chooseAgain=canEdit || attempt==='changed'||attempt==='missing'||attempt==='blocked';
              // An ended one-off stays in history. Reuse its reviewed edition
              // when possible, but never silently renew consent or schedule now.
              const date=musicCalendarDate(Date.now(),row.zone);
              const time=row.timing==='once'?row.time:'';
              const original=time&&nextMusicOccurrence({...row,timing:'once',date,time},now,now);
              const nextDay=time&&original===null?musicCalendarDate(now,row.zone,1):date;
              beginPlan(canEdit?{...row,recording:undefined,playApproved:undefined}:
                {...newMusicPlan(),date:nextDay,time,zone:row.zone,job:row.job,recording:chooseAgain?undefined:row.recording,
                  ...(quickRetry?{date,time:'',delayMinutes:5}:{})});
              scroll.current?.scrollTo({y:0});
            },!canEdit&&!canAddSchedule(rows))}
          {recoverableMissedAt(row,now)!==undefined &&
            button(textJob?t('Chạy bù ngay','Run missed task'):t('Soạn bù ngay','Prepare missed draft'),()=>void recoverDraft(row),false,true)}
          {ready &&
            button(textJob?(viewing?t('Ẩn kết quả','Hide result'):t('Xem kết quả','View result')):viewing?t('Thu gọn bản nháp','Collapse draft'):t('Xem bản nháp','View draft'),()=>{
              if (viewing) {setExpanded(undefined);return;}
              reload.current();setExpanded({id:row.id,at:row.receipt!.at,anchor:row.anchor});
            })}
          {draftViews[viewKey(row)]?.kind==='unavailable' && button(textJob?t('Kiểm tra lại','Check again'):t('Đọc lại nguồn','Check source again'),()=>reload.current())}
          {button(manage===row.id?t('Ẩn tuỳ chọn','Hide options'):t('Quản lý','Manage'),()=>{setManage(manage===row.id?undefined:row.id);setReview(undefined);})}
        </View>
        {manage===row.id && <View style={styles.actions}>
          {history.length > 0 && button(t('Lịch sử chạy','Run history'),()=>browse(row.id),false,false,undefined,ruleRunsFor(row.id))}
          {canEdit && (!row.paused || canResume) && button(row.paused?t('Tiếp tục','Resume'):t('Tạm dừng','Pause'),()=>{
            if (!row.paused) { change(suspendSchedule,t('Đã tạm dừng.','Paused.')); return; }
            void transact(async current=>{
              const live=current.find(item=>item.id===row.id);
              if (!live || scheduleStamp(live)!==scheduleStamp(row) || !await musicSchedulingEnabled() ||
                  (live.source && !scheduleSourceTracks(live,[],(await readScheduleMusic(false,true)).playlists))) throw new Error('Stale schedule');
              await validateRecording(live);
              const nextAt=nextReviewedOccurrence(live,live,Date.now());
              if (nextAt===null || !withinMusicSchedule(live,live.expires,nextAt)) throw new Error('Schedule expired');
              return current.map(item=>item===live?{...item,nextAt,paused:false,rev:item.rev+1}:item);
            },t('Đã tiếp tục từ lần tới.','Resumed from the next occurrence.'),stored=>showPin(stored,row.id));
          })}
          {canEdit&&!row.paused&&row.nextAt!==null&&row.nextAt>now&&row.timing!=='once'&&
            button(t('Bỏ qua lần tới','Skip next run'),()=>beginReview(row,'skip'))}
          {canEdit && (!row.source || !!sourceName) && button(t('Sửa cùng DJ','Adjust with DJ'),()=>{setHandoff(undefined);setEditStudio({row});setNotice('');})}
          {canEdit && button(t('Sửa','Edit'),()=>openExisting(row))}
          {!removing&&button(t('Xoá','Delete'),()=>beginReview(row,'delete'))}
        </View>}
        {manage===row.id&&skipping&&row.nextAt!==null&&row.nextAt>now&&<View style={styles.review}>
          <Text style={styles.text}>{t('Bỏ qua lần chạy lúc ','Skip the run at ')+showTime(row.nextAt,row.zone)+'? '+
            t('Không chạy bù hoặc trừ lượt.','No catch-up or run charged.')}</Text>
          <View style={styles.actions}>
            {button(t('Giữ lần tới','Keep next run'),()=>setReview(undefined))}
            {button(t('Xác nhận bỏ qua','Confirm skip'),()=>{setReview(undefined);change(live=>skipNextSchedule(live,Date.now()),
              t('Đã bỏ qua lần hẹn này.','Skipped this occurrence.'),skipping);})}
          </View>
        </View>}
        {removing&&<View style={styles.review} testID="dj-schedule-delete-review">
          <Text accessibilityRole="header" style={styles.heading}>{t('Xoá lịch này?','Delete this schedule?')}</Text>
          <Text style={styles.text}>{t('Xoá cả lịch và các lần chạy. Playlist đã lưu không thay đổi.',
            'Deletes the schedule and its runs. Saved playlists stay in your library.')}</Text>
          <View style={styles.actions}>
            {button(t('Giữ lịch','Keep schedule'),()=>setReview(undefined))}
            {row.nextAt!==null&&!row.paused&&button(t('Kết thúc và giữ kết quả','End and keep results'),()=>{
              change(live=>({...live,nextAt:null,manualOffer:null,reminderLanguage:undefined,readyAlertLanguage:undefined}),
                t('Đã kết thúc lịch. Giữ lại các lần chạy.','Schedule ended. Existing runs were kept.'),removing);
              setReview(undefined);setManage(undefined);
            })}
            {button(t('Xác nhận xoá','Confirm delete'),()=>{setReview(undefined);
              change(()=>undefined,t('Đã xoá lịch.','Schedule deleted.'),removing);})}
          </View>
        </View>}
        {result && viewing && <ScheduleJobResultView result={result} vi={vi} onAskDj={onAskDj} readNote={async()=>{
          const checked=await readCurrentScheduleResult(row,track=>liveBlocked.current(track),vi);
          return checked?.kind==='note' && row.job?.kind==='note' && JSON.stringify(checked)===JSON.stringify(result) ? row.job.instruction : undefined;
        }}/>}
        {ready && !textJob && expanded?.id===row.id && expanded.at===row.receipt?.at &&
          (expanded.anchor === undefined || (expanded.anchor === row.anchor && !row.paused)) && row.receipt?.state==='ready' &&
          selected.length > 0 && selected.length===row.receipt.trackIds.length && <>
          {selected.map((track,index)=>track && <Text key={track.id} style={styles.text}>{index+1}. {track.title} · {track.artist}</Text>)}
          {!row.paused && (row.receipt.saveState==='saved' ? <Text style={styles.text}>{t('Đã lưu playlist','Playlist saved')}</Text> :
            button(row.receipt.saveState==='pending' ? t('Kiểm tra đã lưu','Check playlist save') : t('Lưu playlist','Save playlist'),()=>{
              if (saving.current) return;
              const epoch=aiOnlineEpoch();
              const current=()=>mounted.current && sameAiConnection(epoch);
              if (!current()) return;
              saving.current=true;setBusy(true);setNotice('');
              // Never use the React library snapshot as authorization, even if a storage event went missing.
              setDraftViews({});
              void (async()=>{
                const state=await verifyDraft(row,track=>liveBlocked.current(track),vi);
                if(!current()) return;
                if(state.kind!=='ready'){
                  setNotice(state.kind==='changed'?(row.receipt?.saveState==='pending'?
                    t('Nguồn đã đổi. Kiểm tra Thư viện để xác nhận lần lưu trước.','The source changed. Check Library for the earlier save.'):
                    t('Nguồn nhạc đã đổi. Không lưu playlist.','Music source changed. No playlist was saved.')):
                    t('Chưa đọc được nguồn nhạc.','Music source could not be verified.'));return;
                }
                const outcome=await saveScheduledDraft(row,async()=>current() && await musicSchedulingEnabled() && current(),track=>liveBlocked.current(track));
                if(current()) setNotice(outcome==='saved' ? t('Đã lưu playlist.','Playlist saved.') :
                  outcome==='not_applied' ? t('Chưa lưu được. Bản nháp vẫn còn, bạn có thể thử lưu lại.','Not saved. Your draft is still here. You can try saving again.') :
                  t('Chưa xác nhận được bản đã lưu. Hãy kiểm tra Thư viện.','Could not confirm the original save. Check Library.'));
              })().catch(()=>{if(mounted.current)setNotice(t('Chưa xác nhận lưu playlist.','Playlist save could not be confirmed.'));})
                .finally(()=>{saving.current=false;if(mounted.current){setBusy(false);reload.current();}});
            },false,true))}
        </>}
      </View>;
    })}

  </ScrollView>;
}
const styles = themedSheet(() => ({
  body:{padding:14,paddingBottom:26,gap:12}, titleRow:{flexDirection:'row',gap:11,alignItems:'center'},mark:{width:42,height:42,borderRadius:14,backgroundColor:UI.fg(.08),alignItems:'center',justifyContent:'center'},titleCopy:{flex:1,gap:2},
  shallow:{paddingTop:6,gap:9},
  shallowTitle:{fontSize:18},
  formColumns:{flexDirection:'row',alignItems:'flex-start',gap:12},
  formStack:{gap:12},
  flexLane:{flex:1,minWidth:0},
  timeLane:{flex:1.23,minWidth:0},
  listTools:{gap:9},
  wideTools:{flexDirection:'row',alignItems:'center',gap:16},
  addSchedule:{alignSelf:'flex-start'},
  runField:{flexGrow:1,flexShrink:1,flexBasis:112,minWidth:0,flexDirection:'column',gap:4},
  runInput:{textAlign:'center'},
  nextRun:{color:UI.text,fontWeight:'600'},
  stampRow:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8},
  stampCaption:{flexBasis:118,flexGrow:1,flexShrink:1,minWidth:0,gap:3},
  title:{fontSize:23,fontWeight:'800',color:UI.text},eyebrow:{fontSize:10,letterSpacing:1.1,fontWeight:'800',color:UI.gold},
  heading:{color:UI.text,fontWeight:'700',fontSize:16},section:{minWidth:0,flexShrink:1,color:UI.text,fontWeight:'700',fontSize:15},caption:{color:UI.text2,fontWeight:'600',fontSize:12},
  text:{color:UI.text2,fontSize:13,lineHeight:20},stretchText:{color:UI.text2,flexBasis:100,flexGrow:1,flexShrink:1,minWidth:0,fontSize:13},label:{color:UI.text,fontSize:13,fontWeight:'600'},
  card:{padding:12,borderWidth:1,borderColor:UI.fg(.12),backgroundColor:UI.fg(.035),borderRadius:16,gap:9},review:{padding:13,borderLeftWidth:3,borderColor:UI.gold,backgroundColor:UI.fg(.045),borderRadius:12,gap:7},
  quote:{borderLeftWidth:2,borderColor:UI.fg(.25),paddingLeft:10,color:UI.text2,fontSize:13,lineHeight:20},
  historyRow:{paddingTop:7,borderTopWidth:1,borderColor:UI.fg(.12)},actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6},
  inline:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:6},fields:{flexDirection:'row',flexWrap:'wrap',gap:8},field:{flexGrow:1,flexBasis:130,minWidth:0,maxWidth:'100%',gap:4},disclosure:{minHeight:44,flexDirection:'row',gap:8,alignItems:'center'},
  primary:{backgroundColor:UI.gold},chosen:{borderWidth:1,borderColor:UI.gold,backgroundColor:UI.fg(.03)},button:{maxWidth:'100%',minWidth:44,minHeight:44,justifyContent:'center',paddingHorizontal:10,borderRadius:12,backgroundColor:UI.fg(.08)},
  numeric:{width:96,textAlign:'center'},disabled:{opacity:.48},input:{color:UI.text,maxWidth:'100%',minHeight:44,borderRadius:10,paddingHorizontal:10,minWidth:0,borderWidth:1,borderColor:UI.fg(.20)},
  feedback:{color:UI.text,fontSize:13,fontWeight:'600',lineHeight:20},
}));
