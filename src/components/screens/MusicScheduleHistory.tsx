import React, { useEffect, useState } from 'react';
import { AppState, Platform, ScrollView, Text, View } from 'react-native';
import { useHolySic } from '../../context/HolySicContext';
import { T as UI, themedSheet } from '../../theme/ui';
import { aiSettingsRepository } from '../../services/ai/appRuntime';
import { scheduleSourceTracks, SCHEDULE_DRAFT_TTL, type MusicSchedule, type MusicScheduleOutcome } from '../../services/ai-dj/musicSchedule';
import { readMusicSchedules, SCHEDULE_PREFERENCES_KEY, watchMusicSchedules } from '../../services/ai-dj/musicScheduleStore';
import { musicSchedulingEnabled } from '../../services/ai-dj/useMusicScheduleRunner';
import {ScheduleJobResultView} from './ScheduleJobResultView';
import {scheduleJobLabel, type ScheduleJobResult} from '../../services/ai-dj/scheduleJob';
import { readScheduleHistoryDraft,readScheduleJobResult } from '../../services/ai-dj/scheduleHistoryRead';
import { scheduleHistoryHits,
  type ScheduleHistoryQuery, type ScheduleHistoryRange, type ScheduleHistoryRef } from '../../services/ai-dj/scheduleHistory';
import type { Track } from '../../types/music';
import { Tap } from '../ui/Tap';

export function MusicScheduleHistory({vi, initial, onClose, backToSchedules=false,onAskDj}: {
  onAskDj?:(text:string)=>void;
  vi: boolean; initial: ScheduleHistoryQuery; backToSchedules?:boolean; onClose: () => void;
}) {
  const {isBlocked, likedTracks, playlists} = useHolySic();
  const [query, setQuery] = useState(initial);
  const [rows, setRows] = useState<MusicSchedule[]>();
  const [unavailable, setUnavailable] = useState(false);
  const [opened, setOpened] = useState<ScheduleHistoryRef>();
  const [detail, setDetail] = useState<{tracks?:Track[];result?:ScheduleJobResult}>();
  const t = (vn:string, en:string) => vi ? vn : en;
  const rangeLabels = {
    today:t('Hôm nay','Today'), yesterday:t('Hôm qua','Yesterday'),
    week:t('7 ngày','7 days'), month:t('30 ngày','30 days'),
  };
  const stateLabels: Record<MusicScheduleOutcome,string> = {
    ready:t('Đã có kết quả','Result recorded'), missed:t('Đã bỏ lỡ','Missed'),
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
        const textResult=!!row?.job&&row.job.kind!=='mix';
        const tracks = stored && opened && !textResult ? await readScheduleHistoryDraft(opened,isBlocked) : undefined;
        const result = stored && opened && textResult ? await readScheduleJobResult(opened,isBlocked,vi) : undefined;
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
  },[opened,isBlocked,likedTracks,playlists,vi]);

  const hits = rows ? scheduleHistoryHits(rows,query) : [];
  const selectedRow = opened && rows?.find(row=>row.id === opened.id && row.anchor === opened.anchor);
  const source = selectedRow && (!selectedRow.job||selectedRow.job.kind==='mix') ? scheduleSourceTracks(selectedRow,likedTracks,playlists) : undefined;
  const tracks = detail?.tracks;
  const showTracks = opened && Date.now() < opened.at + SCHEDULE_DRAFT_TTL && tracks &&
    tracks.every(track=>!isBlocked(track) && source?.some(item=>item.id===track.id));
  const time = (at:number,zone:string) => new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',
    {dateStyle:'medium',timeStyle:'short',timeZone:zone}).format(at);
  const changeRange = (range:ScheduleHistoryRange) => { setOpened(undefined); setDetail(undefined); setQuery({...query,range,date:undefined}); };
  return <ScrollView testID="dj-schedule-history" contentContainerStyle={styles.body}>
    <View style={styles.actions}>
      <Text style={styles.heading}>{t('Kết quả Lịch DJ','DJ schedule results')}</Text>
      <Tap style={styles.action} accessibilityRole="button" onPress={onClose}>
        <Text style={styles.label}>{backToSchedules?t('Về Lịch DJ','Back to DJ schedules'):t('Về Chat','Back to chat')}</Text>
      </Tap>
    </View>
    <View style={styles.actions}>{(Object.keys(rangeLabels) as ScheduleHistoryRange[]).map(range =>
      <Tap key={range} style={[styles.action,!query.date && range===query.range && styles.active]} accessibilityRole="button"
        accessibilityState={{selected:!query.date && range===query.range}} onPress={()=>changeRange(range)}>
        <Text style={styles.label}>{rangeLabels[range]}</Text>
      </Tap>)}</View>
    <Text style={styles.text}>{t('Tối đa 8 kết quả trên máy · Ngày lọc theo giờ thiết bị','Up to 8 results on this device · Dates use device time')}</Text>
    {(query.date || query.state || query.timing) && <View style={styles.actions}>
      <Text style={styles.text}>{[query.date,query.state && stateLabels[query.state],query.timing && timingLabels[query.timing]].filter(Boolean).join(' · ')}</Text>
      <Tap style={styles.action} accessibilityRole="button" onPress={()=>{setOpened(undefined);setDetail(undefined);setQuery({range:query.range});}}>
        <Text style={styles.label}>{t('Bỏ bộ lọc','Clear filters')}</Text>
      </Tap>
    </View>}
    {!hits.length && <Text accessibilityLiveRegion="polite" style={styles.text}>{unavailable
      ? t('Hiện chưa đọc được lịch.','Schedule data is unavailable.')
      : rows ? t('Không có kết quả trong khoảng đã chọn.','No results in the selected range.') : t('Đang đọc…','Loading…')}</Text>}
    {hits.map(({ref,state,timing,goal,zone,recoveredFrom,kind})=>{
      const textResult=kind && kind!=='mix';
      const status=textResult && state!=='missed'
        ? state==='ready'?t('Có kết quả','Result ready'):state==='empty'?t('Không có kết quả','No result'):t('Dữ liệu đã đổi','Data changed')
        : stateLabels[state];
      const selected = opened?.id === ref.id && opened.anchor === ref.anchor && opened.at === ref.at && opened.checkedAt === ref.checkedAt;
      return <View style={styles.card} key={[ref.id,ref.at,ref.checkedAt].join(':')}>
        <Text style={styles.label}>{recoveredFrom===undefined?status:t('Đã chạy bù','Ran manually')} · {timingLabels[timing]} · {kind?scheduleJobLabel(kind,vi):goal==='five'?t('5 bài','5 songs'):goal+t(' phút',' min')}</Text>
        <Text style={styles.text}>{recoveredFrom===undefined?t('Kỳ dự kiến','Scheduled'):t('Chạy bù lúc','Ran manually at')} · {time(ref.at,zone)} · {zone}</Text>
        {recoveredFrom!==undefined && <Text style={styles.text}>{t('Bù cho kỳ','Missed occurrence')} · {time(recoveredFrom,zone)}</Text>}
        {selected && ref.checkedAt !== undefined && <Text style={styles.text}>{t('App kiểm lúc','Checked')} · {time(ref.checkedAt,zone)}</Text>}
        <Tap style={styles.action} accessibilityRole="button" accessibilityState={{expanded:selected}} onPress={()=>{
          setDetail(undefined); setOpened(selected ? undefined : ref);
        }}><Text style={styles.label}>{selected ? t('Ẩn chi tiết','Hide details') : t('Xem chi tiết kỳ','View run details')}</Text></Tap>
        {selected && state==='ready' && textResult && (detail?.result && detail.result.kind===kind && Date.now()<ref.at+SCHEDULE_DRAFT_TTL
          ? <ScheduleJobResultView key={ref.at} result={detail.result} vi={vi} onAskDj={onAskDj}
              readNote={async()=>{
                const checked=await readScheduleJobResult(ref,isBlocked,vi);
                return checked?.kind==='note' && selectedRow?.job?.kind==='note' && JSON.stringify(checked)===JSON.stringify(detail.result)
                  ? selectedRow.job.instruction:undefined;
              }}/>
          : <Text style={styles.text}>{detail?t('Kết quả của kỳ này không còn khả dụng.','This result is no longer available.')
            :t('Đang kiểm kết quả…','Checking result…')}</Text>)}
        {selected && state==='ready' && !textResult && (showTracks
          ? tracks?.map(track=><Text key={track.id} style={styles.text}>{track.title} · {track.artist}</Text>)
          : <Text style={styles.text}>{detail ? t('Bản nháp của kỳ này hiện không còn mở được.','This run’s draft is no longer available.')
            : t('Đang kiểm bản nháp…','Checking draft…')}</Text>)}
      </View>;
    })}
  </ScrollView>;
}

const styles = themedSheet(() => ({
  body:{padding:14,gap:10}, heading:{color:UI.text,fontWeight:'700',fontSize:16},
  text:{color:UI.text2,fontSize:13,lineHeight:20}, label:{color:UI.text,fontSize:13,fontWeight:'600'},
  actions:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:7},
  card:{padding:12,borderRadius:14,borderWidth:1,borderColor:UI.fg(.17),gap:7},
  action:{maxWidth:'100%',alignSelf:'flex-start',minHeight:44,justifyContent:'center',paddingHorizontal:10,borderRadius:10,backgroundColor:UI.fg(.09)},
  active:{borderWidth:1,borderColor:UI.gold},
}));
