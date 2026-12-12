import {ScheduleEditReview} from './ScheduleEditReview';
import {previewScheduleChange,sameScheduleTopology,type ScheduleEditIntent} from '../../services/ai-dj/scheduleEdit';
import {saveReviewedSchedule} from '../../services/ai-dj/scheduleEditStore';
import { Ionicons } from '@expo/vector-icons';
import type {Playlist, Track} from '../../types/music';
import {aiSettingsRepository} from '../../services/ai/appRuntime';
import {readCurrentScheduleDraft} from '../../services/ai-dj/scheduleHistoryRead';
import { recoverScheduledDraft } from '../../services/ai-dj/recoverScheduledDraft';
import { saveScheduledDraft } from '../../services/ai-dj/saveScheduledDraft';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { useHolySic } from '../../context/HolySicContext';
import { nextMusicOccurrence, newMusicPlan, musicCalendarDate, requestedDraftGoal, recoverableMissedAt, scheduleSourceTracks, SCHEDULE_DRAFT_TTL, validMusicPlan, withinMusicSchedule, type MusicScheduleOutcome, type MusicSchedule, type MusicSchedulePlan, type MusicTiming } from '../../services/ai-dj/musicSchedule';
import { readMusicSchedules, readScheduleMusic, transactMusicSchedules, watchMusicSchedules } from '../../services/ai-dj/musicScheduleStore';
import { musicSchedulingEnabled } from '../../services/ai-dj/useMusicScheduleRunner';
import { djReadyAlertsSupported, djRemindersSupported, enableDjReminderAccess, openDjReminderSettings } from '../../services/notify/djScheduleReminders';

const DAY = 86400000;
type DraftView = {kind:'ready'; tracks:Track[]} | {kind:'changed'|'unavailable'};
const viewKey = (row:MusicSchedule) => JSON.stringify([row.id,row.anchor,row.receipt?.at,row.rev]);
async function verifyDraft(row:MusicSchedule, blocked:(t:Track)=>boolean):Promise<DraftView> {
  try {
    const tracks = await readCurrentScheduleDraft(row,blocked);
    return tracks?.length ? {kind:'ready',tracks} : {kind:'changed'};
  } catch { return {kind:'unavailable'}; }
}
export function MusicSchedulePanel({vi, request, initialDraft, onBrowseHistory, editIntent, onRetireEdit}: {
  vi:boolean; request:string; onRetireEdit?:()=>void; editIntent?:ScheduleEditIntent; initialDraft?: {id:string; at:number; anchor?:number}; onBrowseHistory?:()=>void;
}) {
  const {likedTracks, isBlocked, playlists} = useHolySic();
  const t = (v:string, e:string) => vi ? v : e;
  const [editStudio,setEditStudio]=useState<{row?:MusicSchedule;op?:ScheduleEditIntent}|undefined>(()=>editIntent?{op:editIntent}:undefined);
  const [plan, setPlan] = useState<MusicSchedulePlan | undefined>(() => request ? newMusicPlan(Date.now(), request) : undefined);
  const [goalReviewed,setGoalReviewed] = useState(!request || requestedDraftGoal(request) !== undefined);
  const [showRequest,setShowRequest] = useState(!!request);
  const [editing, setEditing] = useState<MusicSchedule>();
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
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [reminderAccessIssue,setReminderAccessIssue] = useState(false);
  const saving = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const [remove,setRemove] = useState<string>();
  const [expanded,setExpanded] = useState(initialDraft);

  const [draftViews,setDraftViews] = useState<Record<string,DraftView>>({});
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
        const candidates = stored.filter(r=>!r.paused && r.receipt?.state==='ready' && r.receipt.at+SCHEDULE_DRAFT_TTL>Date.now());
        const [entries,sourceMusic] = await Promise.all([
          Promise.all(candidates.map(async row=>[viewKey(row),await verifyDraft(row,track=>liveBlocked.current(track))] as const)),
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
  }, [likedTracks,playlists,isBlocked,sourcePicker,selectedSource]);
  useEffect(() => {
    const current = Date.now();
    const nextExpiry = Math.min(...rows.flatMap(row => row.receipt?.state === 'ready' &&
      row.receipt.at + SCHEDULE_DRAFT_TTL > current ? [row.receipt.at + SCHEDULE_DRAFT_TTL] : []));
    if (!Number.isFinite(nextExpiry)) return;
    const timer = setTimeout(() => setClock(Date.now()), nextExpiry - current);
    return () => clearTimeout(timer);
  }, [rows, clock]);
  const viewTime = (time:number, zone:string) => new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',
    {dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(time);
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const showTime = (time:number, zone:string) => viewTime(time,zone) +
    (zone === deviceZone ? '' : ' · ' + t('Giờ máy', 'Device time') + ' ' + viewTime(time,deviceZone));
  const weekdays = vi ? ['CN','T2','T3','T4','T5','T6','T7'] : ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  const [openHistory, setOpenHistory] = useState<string>();
  const label = (mode:MusicTiming) => mode==='once' ? t('Một lần','Once') : mode==='daily' ? t('Mỗi ngày','Daily') :
    mode==='weekly' ? t('Mỗi tuần','Weekly') : t('Theo khoảng phút','Interval');
  const goalLabel = (goal:MusicSchedulePlan['goal']) => goal==='five' ? t('5 bài','5 songs') : goal + t(' phút',' min');
  const button = (name:string, onPress:()=>void, disabled=false, primary=false, selected?:boolean) =>
    <Tap key={name} accessibilityRole="button" aria-pressed={selected} accessibilityState={{disabled:disabled || busy,selected}} disabled={disabled || busy} onPress={onPress}
      style={[styles.button,selected && styles.chosen,primary && styles.primary,(disabled || busy) && styles.disabled]}>
      <Text style={[styles.label,selected && {color:UI.gold},primary && {color:UI.bg}]}>{name}</Text></Tap>;
  const update = (change:Partial<MusicSchedulePlan>) => { if (saving.current) return; setPlan(old => old && ({...old,...change})); };
  const transact = async (fn: Parameters<typeof transactMusicSchedules>[0], success:string, onSaved?:()=>void) => {
    if (!readable || saving.current) return;
    saving.current = true; setBusy(true); setNotice('');
    try {
      let remindersSynced = true;
      const stored = await transactMusicSchedules(fn,synced=>{remindersSynced=synced;});
      setRows(stored);
      setNotice(remindersSynced ? success : success+' '+t('iOS chưa xác nhận đồng bộ thông báo.','iOS notification sync could not be confirmed.'));
      onSaved?.();
    }
    catch { setNotice(t('Chưa lưu được. Kiểm tra lịch mới nhất rồi thử lại.','The change could not be saved. Review the current schedules and retry.')); }
    finally { saving.current = false; setBusy(false); }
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
        setNotice(t('Chưa soạn bù được. Kiểm tra nguồn nhạc của lịch rồi thử lại.','Could not make a draft. Check the schedule’s source and try again.'));
        return;
      }
      setExpanded({id:recovered.id,anchor:recovered.anchor,at:recovered.receipt.at});
      setNotice(t('Đã soạn bù trên máy.','Prepared a catch-up draft on this device.'));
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
  const preserving=!!editing&&!!plan&&sameScheduleTopology(editing,plan);
  const gentle=preserving&&editing&&plan?previewScheduleChange(editing,{
    ...(editing.time!==plan.time?{time:plan.time}:{}),...(editing.interval!==plan.interval?{interval:plan.interval}:{}),
    ...(editing.goal!==plan.goal?{goal:plan.goal}:{})},now):undefined;
  const next = preserving ? gentle?.nextAt??null : plan && validMusicPlan(plan) ? nextMusicOccurrence(plan, now, now) : null;
  const previewable = plan && next !== null && withinMusicSchedule(plan, now+30*DAY, next);
  useEffect(()=>{
    if (!plan || plan.timing==='interval' || next===null) return;
    const timer=setTimeout(()=>setClock(Date.now()),Math.min(Math.max(1,next-Date.now()+1),2147483647));
    return ()=>clearTimeout(timer);
  },[next,plan,clock]);
  const after = next && plan && plan.timing !== 'once' ? nextMusicOccurrence(plan, preserving&&editing?editing.anchor:now, next) : null;
  const outcome = (state: MusicScheduleOutcome) => state === 'ready' ? t('Đã soạn nháp','Draft prepared')
    : state === 'empty' ? t('Không đủ bài phù hợp','No suitable tracks')
    : state === 'source_changed' ? t('Nguồn đã đổi · duyệt lại lịch','Source changed · review the schedule')
    : t('Đã bỏ lỡ','Missed');
  const closeForm = () => { setShowRequest(false); setSourcePicker(false); setPlan(undefined); setEditing(undefined); setAdvanced(false); setOtherTiming(false); setCustomDay(false); setReminderAccessIssue(false); setManage(undefined); scroll.current?.scrollTo({y:0,animated:false}); };
  const sourceName = plan?.source ? sourceNames.find(p=>p.id===plan.source?.playlistId && p.updatedAt===plan.source.updatedAt)?.name : t('Đã thích','Liked songs');
  const storedName = sourceName ?? t('Chọn lại nguồn','Choose a source again');
  const ordered = [...rows].sort((a,b)=>{
    if(initialDraft && (a.id===initialDraft.id || b.id===initialDraft.id)) return Number(b.id===initialDraft.id)-Number(a.id===initialDraft.id);
    const group=(r:MusicSchedule)=>r.receipt?.state==='ready' && !r.paused && !expiredDraft(r) && r.receipt.saveState!=='saved' ? 0 : r.nextAt !== null && !r.paused ? 1 : 2;
    return group(a)-group(b) || (a.nextAt ?? Infinity)-(b.nextAt ?? Infinity) || (b.receipt?.at ?? b.anchor)-(a.receipt?.at ?? a.anchor);
  });
  const pickTiming=(mode:MusicTiming)=>update({timing:mode,limit:mode==='once'?1:Math.max(2,plan?.limit ?? 1),endDate:mode==='once'?undefined:plan?.endDate});
  const tzDates=(()=>{try{return [musicCalendarDate(now,plan?.zone??deviceZone),musicCalendarDate(now,plan?.zone??deviceZone,1)];}catch{return [];}})();
  const openNew=()=>{setShowRequest(false);setNotice('');setRemove(undefined);setManage(undefined);setGoalReviewed(true);setPlan(newMusicPlan());scroll.current?.scrollTo({y:0});};
  if(editStudio)return <ScheduleEditReview vi={vi} rows={rows} readable={readable} initial={editStudio.op} target={editStudio.row}
    refresh={()=>reload.current()} sourceName={r=>r.source?sourceNames.find(p=>p.id===r.source!.playlistId&&p.updatedAt===r.source!.updatedAt)?.name:t('Đã thích','Liked songs')}
    close={()=>{if(editStudio.op)onRetireEdit?.();setEditStudio(undefined);setManage(undefined);setNotice(t('Đã đóng đề xuất. Lịch không đổi.','Proposal closed. Schedule unchanged.'));}}
    done={(next,synced)=>{if(editStudio.op)onRetireEdit?.();setRows(next);setEditStudio(undefined);setManage(undefined);setNotice(t('Đã cập nhật chính lịch này.','This schedule was updated.')+
       (synced?'':t(' Chưa xác nhận đồng bộ thông báo iOS.',' iOS notification sync could not be confirmed.')));}}/>;
  return <ScrollView ref={scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" testID="dj-schedules">
    <View style={styles.titleRow}><View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.mark}>
      <Ionicons name={plan?'calendar-outline':'musical-notes-outline'} color={UI.gold} size={21}/></View>
      <View style={styles.titleCopy}><Text style={styles.eyebrow}>{t('HOLYSIC · DJ TRÊN MÁY','HOLYSIC · ON-DEVICE DJ')}</Text>
      <Text accessibilityRole="header" style={styles.title}>{plan?(editing?t('Sửa lịch nghe','Edit schedule'):t('Hẹn một bản nháp','Schedule a draft')):t('Lịch nghe','Listening schedules')}</Text></View></View>
    {!plan && <Text style={styles.text}>{t('Hẹn giờ để có nhạc chờ bạn. DJ soạn khi HolySic đang mở, không tự phát.','Schedule a mix for later. DJ prepares it while HolySic is open and never starts playback.')}</Text>}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.feedback}>{notice}</Text>}
    {!readable && <Text style={styles.text}>{loadFailed?t('Không thể đọc lịch trên máy. Đóng rồi mở lại để thử.','Could not read schedules on this device. Close and reopen to retry.'):t('Đang đọc lịch…','Loading schedules…')}</Text>}
    {plan ? <>
      {showRequest && !!request && !editing && <Text numberOfLines={3} style={styles.quote}>{request}</Text>}
      <View style={styles.card}><Text style={styles.section}>{t('Khi nào?','When?')}</Text>
        <View style={styles.actions}>{(['once','daily'] as const).map(mode=>button(label(mode),()=>pickTiming(mode),false,false,plan.timing===mode))}
        {button(t('Kiểu lặp khác','More repeats'),()=>setOtherTiming(!otherTiming),false,false,otherTiming || plan.timing==='weekly' || plan.timing==='interval')}</View>
        {(otherTiming || plan.timing==='weekly' || plan.timing==='interval') && <View style={styles.actions}>{(['weekly','interval'] as const).map(mode=>button(label(mode),()=>pickTiming(mode),false,false,plan.timing===mode))}</View>}
        {plan.timing==='interval' ? <View style={styles.field}><Text style={styles.caption}>{t('Lặp sau mỗi (phút)','Repeat every (minutes)')}</Text>
          <TextInput editable={!busy} style={styles.input} accessibilityLabel={t('Khoảng phút','Minutes between drafts')} keyboardType="number-pad" maxLength={4}
            value={Number.isNaN(plan.interval)?'':String(plan.interval)} onChangeText={v=>update({interval:v?Number(v):NaN})}/></View> : <>
          <Text style={styles.caption}>{t('Ngày bắt đầu','Start date')}</Text>
          <View style={styles.actions}>{tzDates.map((date,i)=>button(i?t('Ngày mai','Tomorrow'):t('Hôm nay','Today'),()=>{update({date});setCustomDay(false);},false,false,plan.date===date && !customDay))}
            {button(t('Ngày khác','Other date'),()=>setCustomDay(!customDay),false,false,customDay || !tzDates.includes(plan.date))}</View>
          <View style={styles.fields}>{(customDay || !tzDates.includes(plan.date)) && <View style={styles.field}><Text style={styles.caption}>{t('Ngày (YYYY-MM-DD)','Date (YYYY-MM-DD)')}</Text>
              <TextInput editable={!busy} style={styles.input} value={plan.date} maxLength={10} placeholder="YYYY-MM-DD" placeholderTextColor={UI.text3}
                accessibilityLabel={t('Ngày đầu YYYY-MM-DD','First date YYYY-MM-DD')} onChangeText={date=>update({date})}/></View>}
            <View style={styles.field}><Text style={styles.caption}>{t('Giờ','Time')}</Text>
              <TextInput editable={!busy} style={styles.input} value={plan.time} maxLength={5} placeholder="HH:MM" placeholderTextColor={UI.text3}
                accessibilityLabel={t('Giờ HH:MM','Time HH:MM')} onChangeText={time=>update({time})}/></View></View>
        </>}
              {plan.timing === 'weekly' && <>
        <Text style={styles.text}>{t('Ngày trong tuần','Days of the week')}</Text>
        <View style={styles.actions}>{[1,2,3,4,5,6,0].map(day => {
          const defaultDay = new Date(plan.date + 'T00:00:00Z').getUTCDay();
          const selected = plan.weekdays ?? (Number.isInteger(defaultDay) ? [defaultDay] : []);
          const active = selected.includes(day);
          return <Tap key={day} accessibilityRole="checkbox" accessibilityState={{checked:active}}
            disabled={busy} style={[styles.button,active && styles.chosen]}
            onPress={()=>update({weekdays:active ? selected.filter(value=>value!==day) : [...selected,day]})}>
            <Text style={[styles.label,active && {color:UI.gold}]}>{weekdays[day]}</Text>
          </Tap>;
        })}</View>
      </>}

      </View>
      <View style={styles.card}><Text style={styles.section}>{t('Soạn gì?','What to prepare?')}</Text>
        <View style={styles.actions}>{(['five',15,30] as const).map(goal=>button(goalLabel(goal),()=>{update({goal});setGoalReviewed(true);},false,false,plan.goal===goal && goalReviewed))}</View>
        {!goalReviewed && <Text style={styles.text}>{t('Chọn số bài hoặc thời lượng bạn muốn.','Choose a track count or duration.')}</Text>}
        <View style={styles.inline}><Text style={styles.stretchText}>{t('Nguồn','Source')} · {storedName}</Text>
          {button(t('Chọn nguồn','Choose source'),()=>setSourcePicker(!sourcePicker))}</View>
              {sourcePicker && <View style={styles.actions}>
        {button(t('Đã thích','Liked'),()=>{update({source:undefined});setSourcePicker(false);})}
        {sourceNames.filter(p=>!p.isSystem).map(p=><Tap key={p.id} accessibilityRole="button" style={styles.button}
          onPress={()=>{update({source:{playlistId:p.id,updatedAt:p.updatedAt}});setSourcePicker(false);}}>
          <Text style={styles.label}>{p.name}</Text></Tap>)}
      </View>}

      </View>
      <Tap accessibilityRole="button" accessibilityLabel={t('Tuỳ chỉnh lịch','Schedule options')} accessibilityState={{expanded:advanced}} onPress={()=>setAdvanced(!advanced)} style={styles.disclosure}>
        <Ionicons name="options-outline" size={18} color={UI.text2}/><Text style={styles.section}>{t('Tuỳ chỉnh lịch','Schedule options')}</Text>
        <Ionicons name={advanced?'chevron-up':'chevron-down'} size={16} color={UI.text2}/></Tap>
      {advanced && <View style={styles.card}>
        <Text style={styles.caption}>{t('Múi giờ của lịch','Schedule time zone')}</Text>
        <TextInput editable={!busy} style={styles.input} value={plan.zone} maxLength={100} autoCapitalize="none" autoCorrect={false}
          accessibilityLabel={t('Múi giờ IANA','IANA time zone')} onChangeText={zone=>update({zone})}/>
        {plan.timing!=='once' && <><Text style={styles.caption}>{t('Số lần tối đa (1–14)','Run limit (1–14)')}</Text>
          <TextInput editable={!busy} style={styles.input} value={Number.isNaN(plan.limit)?'':String(plan.limit)} keyboardType="number-pad" maxLength={2}
            accessibilityLabel={t('Số lần tối đa','Maximum runs')} onChangeText={v=>update({limit:v?Number(v):NaN})}/>
          <Text style={styles.caption}>{t('Ngày dừng (tuỳ chọn)','End date (optional)')}</Text>
          <TextInput editable={!busy} style={styles.input} value={plan.endDate??''} maxLength={10} placeholder="YYYY-MM-DD" placeholderTextColor={UI.text3}
            accessibilityLabel={t('Ngày dừng YYYY-MM-DD','End date YYYY-MM-DD')} onChangeText={endDate=>update({endDate:endDate||undefined})}/></>}
        <Text style={styles.text}>{t('Lịch có hiệu lực tối đa 30 ngày. HolySic bỏ qua lần trễ quá 10 phút thay vì soạn dồn. Khoảng lặp: 15–1440 phút.','Schedules expire after 30 days. A run more than 10 minutes late is skipped, not replayed. Intervals: 15–1440 minutes.')}</Text>
              {djRemindersSupported() && <>
        {button(plan.reminderLanguage ? t('Tắt nhắc mở HolySic','Turn off reminders')
          : t('Nhắc mở HolySic','Remind me to open HolySic'),()=>void toggleNotification('reminderLanguage'),false,!!plan.reminderLanguage)}
        <Text style={styles.text}>{t('iOS giữ tối đa 14 lời nhắc gần nhất cho các lịch đã bật. Mở app để kiểm tra và soạn nếu kỳ vẫn còn hợp lệ.',
          'iOS holds up to 14 upcoming reminders across opted-in schedules. Open the app to check and draft if the run is still eligible.')}</Text>
      </>}
      {djReadyAlertsSupported() && <>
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
      <View style={styles.review}><Text style={styles.eyebrow}>{t('TRƯỚC KHI LƯU','BEFORE SAVING')}</Text>
        <Text style={styles.heading}>{goalReviewed?goalLabel(plan.goal):t('Chưa chọn độ dài','Choose a length')} · {storedName}</Text>
              <Text style={styles.text}>{previewable && next !== null
        ? t('Lần tới','Next run')+' · '+showTime(next,plan.zone)+((preserving&&editing?editing.limit-editing.runs:plan.limit)>1 && after && withinMusicSchedule(plan,preserving&&editing?editing.expires:now+30*DAY,after)
          ? '\n'+t('Lần kế','Following run')+' · '+showTime(after,plan.zone) : '')
        : t('Kiểm tra ngày, giờ, ngày dừng và số lần. Lần đầu phải trong 30 ngày tới.','Check the dates, time and run limit. The first run must be within 30 days.')}</Text>

        {plan.timing==='interval' && <Text style={styles.text}>{preserving?t('Giữ nguyên mốc bắt đầu khoảng lặp.','The original interval anchor stays in place.'):t('Khoảng lặp bắt đầu khi bạn lưu lịch.','Intervals start when you save.')}</Text>}
        <Text style={styles.text}>{label(plan.timing)}{plan.timing!=='once'?' · '+t('tối đa ','up to ')+plan.limit+t(' lần',' runs'):''}{' · '+zoneLabel(plan.zone)}</Text>
        <Text style={styles.text}>{t('Nháp hiện ở Lịch nghe và Trang chủ khi app đang mở. Không tự phát hoặc lưu playlist.','Drafts appear here and on Home while the app is open. No automatic playback or playlist saves.')}</Text>
        {preserving&&<Text style={styles.text}>{t('Đổi các kỳ tới, giữ trạng thái tạm dừng, bản nháp, lịch sử và số lần đã chạy.','Only future runs change. Pause state, draft, history and used runs are kept.')}</Text>}
        {editing && !preserving && <Text style={styles.text}>{t('Lưu thay đổi bắt đầu lịch mới và thay lịch sử của lịch này. Playlist đã lưu vẫn giữ nguyên.','Saving restarts this schedule and replaces its run history. Previously saved playlists stay in your library.')}</Text>}
        <View style={styles.actions}>{button(t('Lưu lịch','Save schedule'),()=>{
          if(preserving){
            if(!gentle||saving.current)return;
            saving.current=true;setBusy(true);setNotice('');
            void saveReviewedSchedule(gentle,()=>mounted.current).then(({rows,synced})=>{
              if(!mounted.current)return;setRows(rows);closeForm();setNotice(t('Đã cập nhật chính lịch này.','This schedule was updated.')+
               (synced?'':t(' Chưa xác nhận đồng bộ thông báo iOS.',' iOS notification sync could not be confirmed.')));
            }).catch(()=>{if(mounted.current)setNotice(t('Lịch đã đổi hoặc chưa xác nhận lưu. Kiểm tra lịch mới nhất.','The schedule changed or save was not confirmed. Review its current state.'));})
            .finally(()=>{saving.current=false;if(mounted.current){setBusy(false);reload.current();}});return;
          }
          void transact(async current => {
            if (!await musicSchedulingEnabled()) throw new Error('AI disabled');
            const anchor = Date.now();
            const approvedPlan = plan.timing === 'once' ? {...plan, endDate:undefined, limit:1} : plan;
            const at = validMusicPlan(approvedPlan) ? nextMusicOccurrence(approvedPlan,anchor,anchor) : null;
            if (at === null || (approvedPlan.timing!=='interval' && at!==next) || !withinMusicSchedule(approvedPlan,anchor+30*DAY,at) ||
                (plan.source && !scheduleSourceTracks(plan,[],(await readScheduleMusic(false,true)).playlists)) ||
                (editing ? !current.some(item=>item.id===editing.id && item.rev===editing.rev) : current.length>=7)) throw new Error('Stale plan');
            const row:MusicSchedule = {...approvedPlan,
              id:editing?.id ?? `${anchor}-${Math.random().toString(36).slice(2)}`, rev:(editing?.rev??0)+1,
              anchor, nextAt:at, expires:anchor+30*DAY, paused:false, runs:0, receipt:undefined, history:undefined};
            return editing ? current.map(item=>item.id===editing.id?row:item) : [...current,row];
          },t('Đã lưu lịch trên máy.','Schedule saved on this device.'),closeForm);

          },!goalReviewed || !previewable || !readable || !sourceName,true)}
          {button(t('Huỷ','Cancel'),()=>{setNotice('');closeForm();})}</View>
      </View>
    </> : <>
      <View style={styles.actions}>{button(t('Tạo lịch','New schedule'),openNew,!readable || rows.length>=7,true)}
      {onBrowseHistory && button(t('Tra kết quả lịch','Find schedule results'),onBrowseHistory)}</View>
      {readable && rows.length===0 && <View style={styles.card}><Text style={styles.heading}>{t('Chưa có lịch nghe','No schedules yet')}</Text>
        <Text style={styles.text}>{t('Thử hẹn 15 phút nhạc từ các bài đã thích cho sáng mai.','Try scheduling 15 minutes from your liked songs for tomorrow morning.')}</Text></View>}
      {rows.length>=7 && <Text style={styles.text}>{t('Đã có 7 lịch. Xoá lịch không còn dùng để tạo lịch khác.','You have 7 schedules. Delete an unused schedule to add another.')}</Text>}
    </>}
        {readable && initialDraft && rows.every(row=>row.id!==initialDraft.id || row.receipt?.state!=='ready' || expiredDraft(row) || !!draftViews[viewKey(row)]) && !rows.some(row=>row.id===initialDraft.id && row.receipt?.at===initialDraft.at &&
      (initialDraft.anchor === undefined || (initialDraft.anchor === row.anchor && !row.paused)) &&
      row.receipt.state==='ready' && row.receipt.trackIds.length > 0 && tracksFor(row).length===row.receipt.trackIds.length) &&
      <Text accessibilityLiveRegion="polite" style={styles.text}>{t('Bản nháp bạn mở đã thay đổi. Xem lịch mới nhất bên dưới.','The draft you opened changed. Review the current schedules below.')}</Text>}

    {!plan && ordered.map(row=>{
      const selected = tracksFor(row);
      const receiptStatus = row.receipt?.state==='ready' ? expiredDraft(row) ? t('Bản nháp hết hạn','Draft expired') : (selected.length && selected.length===row.receipt.trackIds.length
        ? (row.receipt.recoveredFrom===undefined?t('Có bản nháp','Draft ready'):t('Bản nháp soạn bù','Catch-up draft')) : !draftViews[viewKey(row)] ? t('Đang kiểm bản nháp…','Checking draft…') :
          draftViews[viewKey(row)].kind==='unavailable' ? t('Chưa đọc được nguồn nhạc','Music source unavailable') :
          t('Nguồn nhạc đã đổi · duyệt lại lịch','Music source changed · review the schedule')) :
        row.receipt ? outcome(row.receipt.state) : '';
      const history = row.history?.filter(event=>event.checkedAt >= now-30*DAY) ?? [];
      const change = (fn:(item:MusicSchedule)=>MusicSchedule | undefined, message:string) =>
        void transact(async current => {
          const live = current.find(item=>item.id===row.id);
          if (!live || live.rev!==row.rev) throw new Error('Schedule changed');
          const updated = fn(live);
          return current.flatMap(item=>item.id!==row.id?[item]:updated?[{...updated,rev:item.rev+1}]:[]);
        },message);
      const ready = !row.paused && row.receipt?.state==='ready' && !!selected.length && selected.length===row.receipt.trackIds.length;
      const viewing = ready && expanded?.id===row.id && expanded?.at===row.receipt?.at && (expanded.anchor===undefined || expanded.anchor===row.anchor);
      return <View style={ready?styles.review:styles.card} key={row.id}>
        <Text style={styles.eyebrow}>{ready?t('BẢN NHÁP MỚI','YOUR DRAFT'):row.paused?t('ĐANG TẠM DỪNG','PAUSED'):row.nextAt===null?t('ĐÃ KẾT THÚC','FINISHED'):t('LỊCH SẮP TỚI','UPCOMING')}</Text>
        <Text style={styles.heading}>{ready?(selected.length+t(' bài đã soạn',' tracks prepared')):(label(row.timing)+' · '+(row.timing==='interval'?row.interval+t(' phút',' min'):row.time))}</Text>
        <Text style={styles.text}>{row.paused?t('Đã tạm dừng','Paused'):row.nextAt===null?t('Đã kết thúc','Finished'):t('Lần tới · ','Next · ')+showTime(row.nextAt,row.zone)} · {zoneLabel(row.zone)}</Text>
        {djRemindersSupported() && row.reminderLanguage && !row.paused && row.nextAt !== null &&
          <Text style={styles.text}>{t('Đã chọn lời nhắc iOS','iOS reminders selected')}</Text>}
        {djReadyAlertsSupported() && row.readyAlertLanguage && !row.paused && row.nextAt !== null &&
          <Text style={styles.text}>{t('Đã chọn báo bản nháp sẵn sàng','Draft-ready alerts selected')}</Text>}
        <Text style={styles.text}>{goalLabel(row.goal)} · {row.source
          ? (sourceNames.find(item=>item.id===row.source?.playlistId && item.updatedAt===row.source.updatedAt)?.name ??
            t('Cần duyệt lại','Review required')) : t('Đã thích','Liked')} · {row.runs}/{row.limit}
          {row.endDate ? ' · '+t('Dừng ngày','Ends on')+' '+row.endDate : ''}</Text>
        {!!row.receipt && <Text style={styles.text}>{receiptStatus} · {showTime(row.receipt.at,row.zone)}</Text>}
        <View style={styles.actions}>
          {recoverableMissedAt(row,now)!==undefined &&
            button(t('Soạn bù ngay','Prepare missed draft'),()=>void recoverDraft(row),false,true)}
          {ready &&
            button(viewing?t('Thu gọn bản nháp','Collapse draft'):t('Xem bản nháp','View draft'),()=>{
              if (viewing) {setExpanded(undefined);return;}
              reload.current();setExpanded({id:row.id,at:row.receipt!.at,anchor:row.anchor});
            })}
          {draftViews[viewKey(row)]?.kind==='unavailable' && button(t('Đọc lại nguồn','Check source again'),()=>reload.current())}
          {button(manage===row.id?t('Ẩn tuỳ chọn','Hide options'):t('Quản lý','Manage'),()=>{setManage(manage===row.id?undefined:row.id);setRemove(undefined);setOpenHistory(undefined);})}
        </View>
        {manage===row.id && <View style={styles.actions}>
          {history.length > 0 && button(openHistory === row.id ? t('Ẩn lịch sử','Hide history') : t('Lịch sử chạy','Run history'),
            ()=>setOpenHistory(openHistory === row.id ? undefined : row.id))}
          {row.nextAt!==null && button(row.paused?t('Tiếp tục','Resume'):t('Tạm dừng','Pause'),()=>{
            if (!row.paused) { change(live=>({...live,paused:true}),t('Đã tạm dừng.','Paused.')); return; }
            void transact(async current=>{
              const live=current.find(item=>item.id===row.id);
              if (!live || live.rev!==row.rev || !await musicSchedulingEnabled() ||
                  (live.source && !scheduleSourceTracks(live,[],(await readScheduleMusic(false,true)).playlists))) throw new Error('Stale schedule');
              const nextAt=nextMusicOccurrence(live,live.anchor,Date.now());
              if (nextAt===null || !withinMusicSchedule(live,live.expires,nextAt)) throw new Error('Schedule expired');
              return current.map(item=>item===live?{...item,nextAt,paused:false,rev:item.rev+1}:item);
            },t('Đã tiếp tục từ lần tới.','Resumed from the next occurrence.'));
          })}
          {row.nextAt!==null&&row.runs<row.limit&&row.expires>now&&button(t('Sửa cùng DJ','Adjust with DJ'),()=>{setEditStudio({row});setNotice('');})}
          {button(t('Sửa','Edit'),()=>{setEditing(row);setPlan(row);setGoalReviewed(true);setNotice('');setAdvanced(false);setOtherTiming(false);setCustomDay(false);setRemove(undefined);scroll.current?.scrollTo({y:0});})}
          {remove===row.id ? button(t('Xác nhận xoá','Confirm delete'),()=>change(()=>undefined,t('Đã xoá lịch.','Schedule deleted.'))) :
            button(t('Xoá','Delete'),()=>setRemove(row.id))}
          {remove===row.id && button(t('Giữ lịch','Keep schedule'),()=>setRemove(undefined))}
        </View>}
        {openHistory === row.id && [...history].reverse().map(event=>
          <View key={event.at+'-'+event.checkedAt} style={styles.historyRow}>
            <Text style={styles.label}>{event.recoveredFrom===undefined?outcome(event.state):t('Đã soạn bù','Prepared manually')}</Text>
            <Text style={styles.text}>{event.recoveredFrom===undefined?t('Kỳ dự kiến','Scheduled'):t('Soạn bù lúc','Prepared manually at')} · {showTime(event.at,row.zone)}</Text>
            {event.recoveredFrom!==undefined&&<Text style={styles.text}>{t('Bù cho kỳ','Missed occurrence')} · {showTime(event.recoveredFrom,row.zone)}</Text>}
            <Text style={styles.text}>{t('App kiểm lúc','Checked')} · {showTime(event.checkedAt,row.zone)}</Text>
          </View>)}
        {ready && expanded?.id===row.id && expanded.at===row.receipt?.at &&
          (expanded.anchor === undefined || (expanded.anchor === row.anchor && !row.paused)) && row.receipt?.state==='ready' &&
          selected.length > 0 && selected.length===row.receipt.trackIds.length && <>
          {selected.map((track,index)=>track && <Text key={track.id} style={styles.text}>{index+1}. {track.title} · {track.artist}</Text>)}
          {!row.paused && (row.receipt.saveState==='saved' ? <Text style={styles.text}>{t('Đã lưu playlist','Playlist saved')}</Text> :
            button(row.receipt.saveState==='pending' ? t('Kiểm tra đã lưu','Check playlist save') : t('Lưu playlist','Save playlist'),()=>{
              if (saving.current) return;
              saving.current=true;setBusy(true);setNotice('');
              // Never use the React library snapshot as authorization, even if a storage event went missing.
              setDraftViews({});
              void (async()=>{
                const state=await verifyDraft(row,track=>liveBlocked.current(track));
                if(!mounted.current) return;
                if(state.kind!=='ready'){
                  setNotice(state.kind==='changed'?(row.receipt?.saveState==='pending'?
                    t('Nguồn đã đổi. Kiểm tra Thư viện để xác nhận lần lưu trước.','The source changed. Check Library for the earlier save.'):
                    t('Nguồn nhạc đã đổi. Không lưu playlist.','Music source changed. No playlist was saved.')):
                    t('Chưa đọc được nguồn nhạc.','Music source could not be verified.'));return;
                }
                await saveScheduledDraft(row,async()=>mounted.current && await musicSchedulingEnabled(),track=>liveBlocked.current(track));
                if(mounted.current) setNotice(t('Đã lưu playlist.','Playlist saved.'));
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
  title:{fontSize:23,fontWeight:'800',color:UI.text},eyebrow:{fontSize:10,letterSpacing:1.1,fontWeight:'800',color:UI.gold},
  heading:{color:UI.text,fontWeight:'700',fontSize:16},section:{color:UI.text,fontWeight:'700',fontSize:15},caption:{color:UI.text2,fontWeight:'600',fontSize:12},
  text:{color:UI.text2,fontSize:13,lineHeight:20},stretchText:{color:UI.text2,flex:1,fontSize:13},label:{color:UI.text,fontSize:13,fontWeight:'600'},
  card:{padding:12,borderWidth:1,borderColor:UI.fg(.12),backgroundColor:UI.fg(.035),borderRadius:16,gap:9},review:{padding:13,borderLeftWidth:3,borderColor:UI.gold,backgroundColor:UI.fg(.045),borderRadius:12,gap:7},
  quote:{borderLeftWidth:2,borderColor:UI.fg(.25),paddingLeft:10,color:UI.text2,fontSize:13,lineHeight:20},
  historyRow:{paddingTop:7,borderTopWidth:1,borderColor:UI.fg(.12)},actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:6},
  inline:{flexDirection:'row',alignItems:'center',gap:6},fields:{flexDirection:'row',flexWrap:'wrap',gap:8},field:{flexGrow:1,flexBasis:95,gap:4},disclosure:{minHeight:44,flexDirection:'row',gap:8,alignItems:'center'},
  primary:{backgroundColor:UI.gold},chosen:{borderWidth:1,borderColor:UI.gold,backgroundColor:UI.fg(.03)},button:{minHeight:44,justifyContent:'center',paddingHorizontal:10,borderRadius:12,backgroundColor:UI.fg(.08)},
  disabled:{opacity:.48},input:{color:UI.text,minHeight:44,borderRadius:10,paddingHorizontal:10,minWidth:65,borderWidth:1,borderColor:UI.fg(.20)},
  feedback:{color:UI.text,fontSize:13,fontWeight:'600',lineHeight:20},
}));
