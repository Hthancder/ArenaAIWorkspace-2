import { saveScheduledDraft } from '../../services/ai-dj/saveScheduledDraft';
import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { T as UI, themedSheet } from '../../theme/ui';
import { Tap } from '../ui/Tap';
import { useHolySic } from '../../context/HolySicContext';
import { nextMusicOccurrence, newMusicPlan, scheduleSourceTracks, SCHEDULE_DRAFT_TTL, validMusicPlan, withinMusicSchedule, type MusicScheduleOutcome, type MusicSchedule, type MusicSchedulePlan, type MusicTiming } from '../../services/ai-dj/musicSchedule';
import { readMusicSchedules, readScheduleMusic, transactMusicSchedules, watchMusicSchedules } from '../../services/ai-dj/musicScheduleStore';
import { musicSchedulingEnabled } from '../../services/ai-dj/useMusicScheduleRunner';
import { djReadyAlertsSupported, djRemindersSupported, enableDjReminderAccess, openDjReminderSettings } from '../../services/notify/djScheduleReminders';

const DAY = 86400000;
export function MusicSchedulePanel({vi, request, initialDraft, onBrowseHistory}: {
  vi:boolean; request:string; initialDraft?: {id:string; at:number; anchor?:number}; onBrowseHistory?:()=>void;
}) {
  const {likedTracks, isBlocked, playlists} = useHolySic();
  const t = (v:string, e:string) => vi ? v : e;
  const [plan, setPlan] = useState<MusicSchedulePlan | undefined>(() => request ? newMusicPlan(Date.now(), request) : undefined);
  const [goalReviewed,setGoalReviewed] = useState(!request);
  const [editing, setEditing] = useState<MusicSchedule>();
  const [rows,setRows] = useState<MusicSchedule[]>([]);
  const [clock, setClock] = useState(Date.now);
  const liveBlocked = useRef(isBlocked);
  liveBlocked.current = isBlocked;
  const [sourcePicker,setSourcePicker] = useState(false);
  const [readable,setReadable] = useState(false);
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const [reminderAccessIssue,setReminderAccessIssue] = useState(false);
  const saving = useRef(false);
  const scroll = useRef<ScrollView>(null);
  const [remove,setRemove] = useState<string>();
  const [expanded,setExpanded] = useState(initialDraft);
  const [approved, setApproved] = useState(false);
  useEffect(() => {
    let alive = true;
    let fetchId = 0;
    const refresh = async () => {
      const current = ++fetchId;
      try {
        const stored = await readMusicSchedules();
        if (alive && fetchId === current) { setRows(stored); setReadable(true); }
      } catch { if (alive && fetchId === current) { setRows([]); setReadable(false); } }
    };
    void refresh();
    const off = watchMusicSchedules(() => void refresh());
    return () => { alive = false; off(); };
  }, []);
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
  const button = (name:string, onPress:()=>void, disabled=false, primary=false) =>
    <Tap key={name} accessibilityRole="button" disabled={disabled || busy} onPress={onPress}
      style={[styles.button,primary && styles.primary,(disabled || busy) && styles.disabled]}>
      <Text style={[styles.label,primary && {color:UI.bg}]}>{name}</Text></Tap>;
  const update = (change:Partial<MusicSchedulePlan>) => { if (approved || saving.current) return; setApproved(false); setPlan(old => old && ({...old,...change})); };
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
  const toggleNotification = async (field:'reminderLanguage'|'readyAlertLanguage') => {
    if (!plan || approved || saving.current) return;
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
    if (expiredDraft(row)) return [];
    const source = scheduleSourceTracks(row,likedTracks,playlists);
    return row.receipt?.trackIds.map(id=>source?.find(track=>track.id===id && !isBlocked(track))).filter(track=>!!track) ?? [];
  };
  const now = Date.now();
  const next = plan && validMusicPlan(plan) ? nextMusicOccurrence(plan, now, now) : null;
  const previewable = plan && next !== null && withinMusicSchedule(plan, now+30*DAY, next);
  const after = next && plan && plan.timing !== 'once' ? nextMusicOccurrence(plan, now, next) : null;
  const outcome = (state: MusicScheduleOutcome) => state === 'ready' ? t('Đã soạn nháp','Draft prepared')
    : state === 'empty' ? t('Không đủ bài phù hợp','No suitable tracks')
    : state === 'source_changed' ? t('Nguồn đã đổi · duyệt lại lịch','Source changed · review the schedule')
    : t('Đã bỏ lỡ','Missed');
  const closeForm = () => { setSourcePicker(false); setPlan(undefined); setEditing(undefined); setApproved(false); };
  return <ScrollView ref={scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" testID="dj-schedules">
    <Text style={styles.heading}>{t('Lịch DJ','DJ schedules')}</Text>
    <Text style={styles.text}>{t('Tới giờ, HolySic soạn nháp từ nguồn bạn chọn khi app đang mở. Xem bản nháp ở đây hoặc trên Trang chủ.','At the scheduled time while the app is in the foreground, HolySic drafts from your chosen source. View drafts here or on Home.')}</Text>
    {onBrowseHistory && button(t('Tra kết quả lịch','Find schedule results'),onBrowseHistory)}
    {!readable && <Text style={styles.text}>{t('Đang đọc lịch hoặc không mở được bộ lưu.','Loading schedules or storage is unavailable.')}</Text>}
    {plan ? <View style={styles.card}>
      <Text style={styles.heading}>{t('Duyệt lịch soạn nhạc','Review draft schedule')}</Text>
      {!!request && !editing && <Text numberOfLines={3} style={styles.text}>{request}</Text>}
      <View style={styles.actions}>{(['once','daily','weekly','interval'] as const).map(mode =>
        button(label(mode), () => update({timing:mode,limit:mode==='once'?1:Math.max(2,plan.limit),endDate:mode==='once'?undefined:plan.endDate,weekdays:plan.weekdays?.length?plan.weekdays:undefined}), approved, plan.timing===mode))}</View>
      {plan.timing==='interval' ? <TextInput editable={!approved && !busy} style={styles.input} accessibilityLabel={t('Khoảng phút','Minutes between drafts')}
        keyboardType="number-pad" value={Number.isNaN(plan.interval)?'':String(plan.interval)} onChangeText={s=>update({interval:s?Number(s):NaN})}/> :
        <View style={styles.actions}>
          <TextInput editable={!approved && !busy} style={styles.input} value={plan.date} maxLength={10} placeholder="YYYY-MM-DD"
            accessibilityLabel={t('Ngày đầu YYYY-MM-DD','First date YYYY-MM-DD')} onChangeText={date=>update({date})}/>
          <TextInput editable={!approved && !busy} style={styles.input} value={plan.time} maxLength={5} placeholder="HH:MM"
            accessibilityLabel={t('Giờ HH:MM','Time HH:MM')} onChangeText={time=>update({time})}/>
        </View>}
      {plan.timing === 'weekly' && <>
        <Text style={styles.text}>{t('Ngày trong tuần','Days of the week')}</Text>
        <View style={styles.actions}>{[1,2,3,4,5,6,0].map(day => {
          const defaultDay = new Date(plan.date + 'T00:00:00Z').getUTCDay();
          const selected = plan.weekdays ?? (Number.isInteger(defaultDay) ? [defaultDay] : []);
          const active = selected.includes(day);
          return <Tap key={day} accessibilityRole="checkbox" accessibilityState={{checked:active}}
            disabled={approved || busy} style={[styles.button,active && styles.primary]}
            onPress={()=>update({weekdays:active ? selected.filter(value=>value!==day) : [...selected,day]})}>
            <Text style={[styles.label,active && {color:UI.bg}]}>{weekdays[day]}</Text>
          </Tap>;
        })}</View>
      </>}
      <Text style={styles.text}>{t('Múi giờ IANA','IANA time zone')}</Text>
      <TextInput editable={!approved && !busy} style={styles.input} value={plan.zone} maxLength={100} autoCapitalize="none" autoCorrect={false}
        accessibilityLabel={t('Múi giờ IANA','IANA time zone')} onChangeText={zone=>update({zone})}/>
      <View style={styles.actions}>{(['five',15,30] as const).map(goal =>
        button(goalLabel(goal), () => { update({goal}); setGoalReviewed(true); }, approved, plan.goal===goal && goalReviewed))}</View>
      {plan.timing!=='once' && <TextInput editable={!approved && !busy} style={styles.input} value={Number.isNaN(plan.limit)?'':String(plan.limit)} keyboardType="number-pad"
        accessibilityLabel={t('Số lần tối đa','Maximum runs')} onChangeText={s=>update({limit:s?Number(s):NaN})}/>}
      {plan.timing!=='once' && <>
        <Text style={styles.text}>{t('Ngày dừng (tuỳ chọn)','End date (optional)')}</Text>
        <TextInput editable={!approved && !busy} style={styles.input} value={plan.endDate ?? ''} maxLength={10}
          placeholder="YYYY-MM-DD" accessibilityLabel={t('Ngày dừng YYYY-MM-DD','End date YYYY-MM-DD')}
          onChangeText={endDate=>update({endDate:endDate || undefined})}/>
      </>}
      <Text style={styles.text}>{t('Một lần hoặc tối đa 14 lần, hết hạn sau 30 ngày. Lần trễ quá 10 phút sẽ được bỏ qua. Khoảng lặp 15–1440 phút.','Once or up to 14 runs. Expires after 30 days. Runs over 10 minutes late are skipped. Intervals are 15–1440 minutes.')}</Text>
      <Text style={styles.text}>{t('Nguồn nhạc','Music source')} · {plan.source
        ? (playlists.find(item=>item.id===plan.source?.playlistId)?.name ?? t('Cần chọn lại','Select again'))
        : t('Đã thích','Liked')}</Text>
      {button(t('Chọn nguồn','Choose source'),()=>setSourcePicker(value=>!value),approved)}
      {sourcePicker && !approved && <View style={styles.actions}>
        {button(t('Đã thích','Liked'),()=>{update({source:undefined});setSourcePicker(false);})}
        {playlists.filter(p=>!p.isSystem).map(p=><Tap key={p.id} accessibilityRole="button" style={styles.button}
          onPress={()=>{update({source:{playlistId:p.id,updatedAt:p.updatedAt}});setSourcePicker(false);}}>
          <Text style={styles.label}>{p.name}</Text></Tap>)}
      </View>}
      <Text style={styles.text}>{t('Soạn nháp tại máy khi app đang mở · Trang chủ và Lịch DJ · 0 cuộc gọi AI','Draft on device while the app is open · Home and DJ schedules · 0 AI calls')}</Text>
      {djRemindersSupported() && <>
        {button(plan.reminderLanguage ? t('Tắt nhắc mở HolySic','Turn off reminders')
          : t('Nhắc mở HolySic','Remind me to open HolySic'),()=>void toggleNotification('reminderLanguage'),approved,!!plan.reminderLanguage)}
        <Text style={styles.text}>{t('iOS giữ tối đa 14 lời nhắc gần nhất cho các lịch đã bật. Mở app để kiểm tra và soạn nếu kỳ vẫn còn hợp lệ.',
          'iOS holds up to 14 upcoming reminders across opted-in schedules. Open the app to check and draft if the run is still eligible.')}</Text>
      </>}
      {djReadyAlertsSupported() && <>
        {button(plan.readyAlertLanguage ? t('Tắt báo bản nháp sẵn sàng','Turn off draft-ready alerts')
          : t('Báo khi bản nháp sẵn sàng','Notify when the draft is ready'),
          ()=>void toggleNotification('readyAlertLanguage'),approved,!!plan.readyAlertLanguage)}
        <Text style={styles.text}>{t('Nếu bạn rời app khi đang soạn, iOS có thể cho HolySic ít giây để hoàn tất. Chỉ báo khi đã có bản nháp.',
          'If you leave while a draft is being prepared, iOS may give HolySic a few seconds to finish. An alert requires a completed draft.')}</Text>
      </>}
      {reminderAccessIssue && <>
          <Text style={styles.text}>{t('Lịch vẫn dùng được. Kiểm tra quyền thông báo của HolySic trong Cài đặt iOS.',
            'Schedules still work. Check HolySic notification access in iOS Settings.')}</Text>
          {button(t('Mở Cài đặt iOS','Open iOS Settings'),openDjReminderSettings)}
      </>}
      <Text style={styles.text}>{t('Lịch chỉ tạo nháp. Bạn tự chọn khi nào lưu hoặc phát.','The schedule creates drafts. You choose when to save or play.')}</Text>
      <Text style={styles.text}>{previewable && next !== null
        ? t('Lần tới','Next run')+' · '+showTime(next,plan.zone)+(plan.limit>1 && after && withinMusicSchedule(plan,now+30*DAY,after)
          ? '\n'+t('Lần kế','Following run')+' · '+showTime(after,plan.zone) : '')
        : t('Kiểm tra ngày, giờ, ngày dừng và số lần. Lần đầu phải trong 30 ngày tới.','Check the dates, time and run limit. The first run must be within 30 days.')}</Text>
      {!goalReviewed && <Text style={styles.text}>{t('Chọn số bài hoặc thời lượng có hỗ trợ để tiếp tục.','Select a supported length to continue.')}</Text>}
      <View style={styles.actions}>
        {button(t('Huỷ','Cancel'),closeForm)}
        {button(t('Cho phép','Approve'), () => {
          void transact(async current => {
            if (!await musicSchedulingEnabled()) throw new Error('AI disabled');
            const anchor = Date.now();
            const approvedPlan = plan.timing === 'once' ? {...plan, endDate:undefined, limit:1} : plan;
            const at = validMusicPlan(approvedPlan) ? nextMusicOccurrence(approvedPlan,anchor,anchor) : null;
            if (at === null || !withinMusicSchedule(approvedPlan,anchor+30*DAY,at) ||
                (plan.source && !scheduleSourceTracks(plan,[],(await readScheduleMusic(false,true)).playlists)) ||
                (editing ? !current.some(item=>item.id===editing.id && item.rev===editing.rev) : current.length>=7)) throw new Error('Stale plan');
            const row:MusicSchedule = {...approvedPlan,
              id:editing?.id ?? `${anchor}-${Math.random().toString(36).slice(2)}`, rev:(editing?.rev??0)+1,
              anchor, nextAt:at, expires:anchor+30*DAY, paused:false, runs:0, receipt:undefined, history:undefined};
            return editing ? current.map(item=>item.id===editing.id?row:item) : [...current,row];
          },t('Đã lưu lịch trên máy.','Schedule saved on this device.'),()=>setApproved(true));
        },!goalReviewed || !previewable || !readable || approved,true)}
        {approved && button(t('Đóng bản duyệt','Close review'),closeForm)}
      </View>
    </View> : button(t('Tạo lịch','New schedule'),()=>{setGoalReviewed(true);setPlan(newMusicPlan());},!readable || rows.length>=7,true)}
    {!!notice && <Text accessibilityLiveRegion="polite" style={styles.text}>{notice}</Text>}
    {readable && initialDraft && !rows.some(row=>row.id===initialDraft.id && row.receipt?.at===initialDraft.at &&
      (initialDraft.anchor === undefined || (initialDraft.anchor === row.anchor && !row.paused)) &&
      row.receipt.state==='ready' && row.receipt.trackIds.length > 0 && tracksFor(row).length===row.receipt.trackIds.length) &&
      <Text accessibilityLiveRegion="polite" style={styles.text}>{t('Bản nháp bạn mở đã thay đổi. Xem lịch mới nhất bên dưới.','The draft you opened changed. Review the current schedules below.')}</Text>}
    {rows.map(row=>{
      const selected = tracksFor(row);
      const receiptStatus = row.receipt?.state==='ready' ? expiredDraft(row) ? t('Bản nháp hết hạn','Draft expired') : (selected.length && selected.length===row.receipt.trackIds.length
        ? t('Có bản nháp','Draft ready') : t('Nguồn nhạc đã đổi','Music source changed')) :
        row.receipt ? outcome(row.receipt.state) : '';
      const history = row.history?.filter(event=>event.checkedAt >= now-30*DAY) ?? [];
      const change = (fn:(item:MusicSchedule)=>MusicSchedule | undefined, message:string) =>
        void transact(async current => {
          const live = current.find(item=>item.id===row.id);
          if (!live || live.rev!==row.rev) throw new Error('Schedule changed');
          const updated = fn(live);
          return current.flatMap(item=>item.id!==row.id?[item]:updated?[{...updated,rev:item.rev+1}]:[]);
        },message);
      return <View style={styles.card} key={row.id}>
        <Text style={styles.heading}>{label(row.timing)} · {goalLabel(row.goal)}</Text>
        <Text style={styles.text}>{row.paused?t('Đã tạm dừng','Paused'):row.nextAt===null?t('Đã kết thúc','Finished'):showTime(row.nextAt,row.zone)} · {row.zone}</Text>
        {djRemindersSupported() && row.reminderLanguage && !row.paused && row.nextAt !== null &&
          <Text style={styles.text}>{t('Đã chọn lời nhắc iOS','iOS reminders selected')}</Text>}
        {djReadyAlertsSupported() && row.readyAlertLanguage && !row.paused && row.nextAt !== null &&
          <Text style={styles.text}>{t('Đã chọn báo bản nháp sẵn sàng','Draft-ready alerts selected')}</Text>}
        <Text style={styles.text}>{t('Nguồn','Source')} · {row.source
          ? (playlists.find(item=>item.id===row.source?.playlistId && item.updatedAt===row.source.updatedAt)?.name ??
            t('Cần duyệt lại','Review required')) : t('Đã thích','Liked')} · {row.runs}/{row.limit}
          {row.endDate ? ' · '+t('Dừng ngày','Ends on')+' '+row.endDate : ''}</Text>
        {!!row.receipt && <Text style={styles.text}>{receiptStatus} · {showTime(row.receipt.at,row.zone)}</Text>}
        <View style={styles.actions}>
          {row.receipt?.state==='ready' && selected.length > 0 && selected.length===row.receipt.trackIds.length &&
            button(t('Xem bản nháp','View draft'),()=>setExpanded(expanded?.id===row.id && expanded.at===row.receipt?.at ? undefined : {id:row.id,at:row.receipt!.at}))}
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
          {button(t('Sửa','Edit'),()=>{setEditing(row);setPlan(row);setGoalReviewed(true);setApproved(false);scroll.current?.scrollTo({y:0});})}
          {remove===row.id ? button(t('Xác nhận xoá','Confirm delete'),()=>change(()=>undefined,t('Đã xoá lịch.','Schedule deleted.'))) :
            button(t('Xoá','Delete'),()=>setRemove(row.id))}
        </View>
        {openHistory === row.id && [...history].reverse().map(event=>
          <View key={event.at+'-'+event.checkedAt} style={styles.historyRow}>
            <Text style={styles.label}>{outcome(event.state)}</Text>
            <Text style={styles.text}>{t('Kỳ dự kiến','Scheduled')} · {showTime(event.at,row.zone)}</Text>
            <Text style={styles.text}>{t('App kiểm lúc','Checked')} · {showTime(event.checkedAt,row.zone)}</Text>
          </View>)}
        {expanded?.id===row.id && expanded.at===row.receipt?.at &&
          (expanded.anchor === undefined || (expanded.anchor === row.anchor && !row.paused)) && row.receipt?.state==='ready' &&
          selected.length > 0 && selected.length===row.receipt.trackIds.length && <>
          {selected.map((track,index)=>track && <Text key={track.id} style={styles.text}>{index+1}. {track.title} · {track.artist}</Text>)}
          {!row.paused && (row.receipt.saveState==='saved' ? <Text style={styles.text}>{t('Đã lưu playlist','Playlist saved')}</Text> :
            button(row.receipt.saveState==='pending' ? t('Kiểm tra đã lưu','Check playlist save') : t('Lưu playlist','Save playlist'),()=>{
              if (saving.current) return;
              saving.current=true;setBusy(true);setNotice('');
              void saveScheduledDraft(row,musicSchedulingEnabled,track=>liveBlocked.current(track))
                .then(()=>setNotice(t('Đã lưu playlist.','Playlist saved.')))
                .catch(()=>setNotice(t('Chưa xác nhận lưu playlist.','Playlist save could not be confirmed.')))
                .finally(()=>{saving.current=false;setBusy(false);});
            }))}
        </>}
      </View>;
    })}
  </ScrollView>;
}

const styles = themedSheet(() => ({
  body:{padding:14,gap:12}, heading:{color:UI.text,fontWeight:'700',fontSize:16},
  text:{color:UI.text2,fontSize:13,lineHeight:20}, label:{color:UI.text,fontSize:13,fontWeight:'600'},
  card:{padding:12,borderWidth:1,borderColor:UI.fg(.17),borderRadius:14,gap:9},
  historyRow:{paddingTop:7,borderTopWidth:1,borderColor:UI.fg(.12)},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:7}, primary:{backgroundColor:UI.gold},
  button:{minHeight:42,justifyContent:'center',paddingHorizontal:10,borderRadius:10,backgroundColor:UI.fg(.09)},
  disabled:{opacity:.48}, input:{color:UI.text,minHeight:43,borderRadius:8,paddingHorizontal:9,minWidth:95,borderWidth:1,borderColor:UI.fg(.22)},
}));
