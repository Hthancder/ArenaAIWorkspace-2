// The instruction is the listener's own brief. Only the reviewed, typed fields
// are executable. Moving between outcomes never turns a note into a command.
import React, {useState} from 'react';
import {Platform, Text, TextInput, View} from 'react-native';
import {linkedScheduleSong} from '../../services/ai-dj/scheduleLink';
import {ScheduledTrackPicker} from './ScheduledTrackPicker';
import {Ionicons} from '@expo/vector-icons';
import {T as UI, themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import type {MusicSchedulePlan} from '../../services/ai-dj/musicSchedule';
import {scheduleJobLabel, usesTracks as usesTrackSource, type ScheduleJob} from '../../services/ai-dj/scheduleJob';

type Kind = ScheduleJob['kind'] | 'quick';
const icons = {play:'play-circle-outline',quick:'musical-notes-outline',mix:'options-outline',recap:'stats-chart-outline',compare:'albums-outline',note:'reader-outline'} as const;
export const isMix = (job?:ScheduleJob) => !job || job.kind==='mix';

// React Native Web handles Enter but not Space on a checkbox Pressable.
export function checkboxKeys(busy:boolean,toggle:()=>void){
  return Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent)=>{
    if(e.key===' '){e.preventDefault();if(!e.repeat&&!busy)toggle();}
  }}:{};
}

function fresh(kind:Kind, instruction:string):ScheduleJob|undefined {
  switch(kind) {
    case 'quick': return;
    case 'mix': return {kind,instruction,count:5};
    case 'recap': return {kind,instruction,days:7,count:5,order:'frequent'};
    case 'compare': return {kind,instruction};
    case 'play': return {kind,instruction};
    case 'note': return {kind,instruction};
  }
}

export function ScheduleJobEditor({vi,plan,request,busy,onChange,children}:{
  vi:boolean; plan:MusicSchedulePlan; request:string; busy:boolean;
  onChange:(change:Partial<MusicSchedulePlan>)=>void; children:React.ReactNode;
}){
  const t=(v:string,e:string)=>vi?v:e;
  const [choosing,setChoosing]=useState(false);
  const {job}=plan;
  const kind:Kind=job?.kind??'quick';
  // Only hold the alternate form values while editing this plan. Switching
  // away from music must not save playlist access or silent notifications.
  const [music,setMusic]=useState<MusicSchedulePlan['source']>(plan.source);
  const [brief,setBrief]=useState(request);
  const [fields,setFields]=useState<Partial<Record<Kind,ScheduleJob>>>({});
  const name=(k:Kind)=>k==='quick'?t('Bản nháp nhanh','Quick draft'):scheduleJobLabel(k,vi);
  const hints:Record<Kind,string>={
    play:t('Chọn bản thu và phát khi đến hẹn','Choose a recording for timed playback'),
    quick:t('5 bài hoặc 15–30 phút','5 tracks, 15 or 30 minutes'),
    mix:t('Chọn số bài, từ cần tìm và loại trừ','Track count, matching words and exclusions'),
    recap:t('Xếp hạng theo số lần, thời lượng hoặc lần gần nhất','Rank by plays, duration or recency'),
    compare:t('Đối chiếu hai bản trong cùng nguồn nhạc','Two recordings from one source'),
    note:t('Giữ một lời nhắc hoặc câu hỏi để gửi sau','Keep a note or question to send later'),
  };
  function choose(next:Kind){
    setChoosing(false);
    if(next===kind||busy)return;
    const source=usesTrackSource(job)?plan.source:music;
    const instruction=job?.instruction??brief;
    setMusic(source);
    setBrief(instruction);
    if(job)setFields(old=>({...old,[kind]:job}));
    const saved=fields[next];
    const value=next==='play'&&!saved ? {...fresh(next,instruction)!,query:job?.query}:saved?{...saved,instruction,historyApproved:undefined}:fresh(next,instruction);
    onChange({job:value,recording:undefined,playApproved:undefined,source:usesTrackSource(value)?source:undefined,
      ...(isMix(value)?{}:{reminderLanguage:undefined,readyAlertLanguage:undefined})});
  }
  const update=(change:Partial<ScheduleJob>)=>{
    if(!job||busy)return;
    // A local history grant is for this scope, not a broader time range.
    const clear=job.kind==='recap' && ('days' in change||'query' in change||'count' in change||'order' in change);
    onChange({job:{...job,...change,...(clear?{historyApproved:undefined}:{})}});
  };
  const consent=()=>update({historyApproved:job?.historyApproved?undefined:true});
  const words=(field:'query'|'versus'|'exclude',label:string,hint:string)=>
    <View style={S.group}><Text style={S.caption}>{label}</Text>
      <TextInput accessible accessibilityLabel={label} autoCorrect={false} editable={!busy} maxLength={80}
        style={S.input} value={job?.[field]??''} placeholder={hint} placeholderTextColor={UI.text3}
        onChangeText={v=>update({[field]:v||undefined})}/></View>;
  const amount=(field:'count'|'days',label:string)=>
    <View style={S.field}><Text style={S.caption}>{label}</Text>
      <TextInput accessibilityLabel={label} keyboardType="number-pad" editable={!busy}
        value={String(job?.[field]??'')} style={S.input} maxLength={2}
        onChangeText={v=>{if(/^\d{0,2}$/.test(v))update({[field]:v?Number(v):undefined});}}/></View>;
  return <View style={S.group} testID="dj-job-editor">
    <Tap accessibilityRole="button" accessibilityState={{expanded:choosing}} accessibilityLabel={t('Chọn tác vụ','Choose task')}
      testID="dj-job-choose" onPress={()=>setChoosing(!choosing)} disabled={busy} style={S.picker}>
      <Ionicons name={icons[kind]} color={UI.gold} size={21}/>
      <View style={S.copy}><Text style={S.caption}>{t('Tác vụ','Task')}</Text><Text style={S.title}>{name(kind)}</Text></View>
      <Ionicons name={choosing?'chevron-up':'chevron-down'} size={17} color={UI.text2}/>
    </Tap>
    {choosing && <View>{(Object.keys(icons) as Kind[]).map(k=>
      <Tap key={k} accessibilityRole="button" accessibilityLabel={name(k)} accessibilityState={{selected:kind===k}}
        disabled={busy} style={S.choice} onPress={()=>choose(k)} testID={'dj-job-'+k}>
        <View style={S.copy}><Text style={S.title}>{name(k)}</Text><Text style={S.text}>{hints[k]}</Text></View>
        {kind===k&&<Ionicons name="checkmark" color={UI.gold} size={20}/>}
      </Tap>)}</View>}
    {job?.kind==='play'&&<>
      <Text style={S.caption}>{t('Bài hát hoặc nghệ sĩ','Song or artist')}</Text>
      <TextInput editable={!busy} autoCorrect={false} maxLength={80} value={job.query??''}
        accessibilityLabel={t('Tìm bản để hẹn giờ','Find a recording to schedule')} testID="dj-play-query"
        style={S.input} placeholder={t('Tên bài, ca sĩ, phiên bản…','Song, artist, edition…')} placeholderTextColor={UI.text3}
        onChangeText={query=>onChange({job:{kind:'play',instruction:query.trim(),query},recording:undefined,playApproved:undefined})}/>
      <ScheduledTrackPicker linkHint={linkedScheduleSong(job)} query={job.query??''} recording={plan.recording} disabled={busy}
        vi={vi} color={UI.text} sub={UI.text2} accent={UI.gold}
        onChange={recording=>onChange({recording,playApproved:undefined,
          ...(recording&&!job.instruction.trim()?{job:{...job,instruction:recording.title}}:{})})}/>
    </>}
    {job && job.kind!=='play' && <>
      <Text style={S.caption}>{job.kind==='note'?t('Nội dung giữ lại','Text to keep'):t('Yêu cầu của bạn','Your request')}</Text>
      <TextInput editable={!busy} multiline textAlignVertical="top" accessibilityLabel={t('Nội dung tác vụ','Task instructions')}
        style={[S.input,S.brief]} testID="dj-job-request" maxLength={500} value={job.instruction}
        placeholder={job.kind==='note'?t('Điều muốn nhắc hoặc câu hỏi cho DJ…','A reminder or a question for DJ…'):t('Bạn muốn xem gì khi đến hẹn?','What do you want to see when this runs?')}
        placeholderTextColor={UI.text3} onChangeText={v=>update({instruction:v})}/>
      {job.kind==='note' ? <Text style={S.text}>{t('Khi đến hẹn, mở lại lời nhắc trong Lịch DJ. Bạn quyết định có gửi cho DJ hay không.',
        'Open the reminder here when due. You decide whether to send it to DJ.')}</Text> :
        <Text style={S.text}>{t('DJ lưu lời dặn trên máy và chỉ chạy theo các mục dưới đây.',
          'DJ keeps your request here and runs only the fields below.')}</Text>}
      {job.kind==='mix'&&<>
        {!!job.query&&<Tap accessibilityRole="button" style={S.option} disabled={busy} onPress={()=>choose('play')}>
          <Text style={[S.title,{color:UI.gold}]}>{t('Muốn phát đúng một bài?','Play a specific song instead?')}</Text>
        </Tap>}
        {amount('count',t('Số bài (1–50)','Tracks (1–50)'))}
        {words('query',t('Tìm đủ các từ (tuỳ chọn)','Match all words (optional)'),t('Tên bài, nghệ sĩ, album…','Track, artist, album…'))}
        {words('exclude',t('Bỏ qua cụm từ (tuỳ chọn)','Exclude phrase (optional)'),t('Ví dụ: live','For example: live'))}
      </>}
      {job.kind==='compare'&&<>
        {words('query',t('Bản thứ nhất','First recording'),t('Tên bài và nghệ sĩ','Title and artist'))}
        {words('versus',t('Bản thứ hai','Second recording'),t('Thêm tên phiên bản nếu cần','Include a version if needed'))}
        <Text style={S.text}>{t('Mỗi bên phải khớp một bản duy nhất. DJ sẽ không đoán nếu trùng tên.',
          'Each side must match a single recording. DJ will not guess between similar names.')}</Text>
      </>}
      {job.kind==='recap'&&<>
        <View style={S.wrap}>
          {amount('days',t('Số ngày (1–90)','Days (1–90)'))}
          {amount('count',t('Số mục (1–8)','Items (1–8)'))}
        </View>
        <Text style={S.caption}>{t('Xếp theo','Rank by')}</Text>
        <View style={S.wrap}>{(['frequent','duration','recent'] as const).map(order=>
          <Tap accessibilityRole="button" key={order} accessibilityState={{selected:order===job.order}}
            aria-pressed={order===job.order} disabled={busy} onPress={()=>{if(job.order!==order)update({order});}}
            style={[S.option,order===job.order&&S.selected]}>
            <Text style={[S.title,order===job.order&&{color:UI.gold}]}>{order==='frequent'?t('Lượt nghe','Plays'):order==='duration'?t('Thời lượng','Duration'):t('Gần nhất','Recent')}</Text>
          </Tap>)}</View>
        {words('query',t('Nghệ sĩ (tuỳ chọn)','Artist (optional)'),t('Tất cả nghệ sĩ','All artists'))}
        <Tap accessibilityRole="checkbox" accessibilityState={{checked:!!job.historyApproved}} testID="dj-job-history-allow"
          aria-checked={!!job.historyApproved} {...checkboxKeys(busy,consent)} disabled={busy} onPress={consent} style={S.consent}>
          <Ionicons size={21} name={job.historyApproved?'checkbox':'square-outline'} color={job.historyApproved?UI.gold:UI.text2}/>
          <View style={S.copy}><Text style={S.title}>{t('Dùng lịch sử nghe cho lịch này','Use listening history for this schedule')}</Text>
            <Text style={S.text}>{t('Chỉ trên máy, tính cả ngày chạy theo giờ thiết bị.','On this device only. Includes the run day in device time.')}</Text></View>
        </Tap>
      </>}
    </>}
    {children}
  </View>;
}
const S=themedSheet(()=>({
  group:{gap:7},picker:{flexDirection:'row',minHeight:48,alignItems:'center',gap:12},
  copy:{flex:1,minWidth:0,gap:3},caption:{color:UI.text2,fontWeight:'600',fontSize:12},
  title:{color:UI.text,fontWeight:'600',fontSize:14},text:{color:UI.text2,fontSize:13,lineHeight:19},
  choice:{borderTopWidth:1,borderColor:UI.fg(.13),minHeight:52,paddingVertical:9,gap:8,flexDirection:'row',alignItems:'center'},
  wrap:{flexDirection:'row',alignItems:'center',gap:7,flexWrap:'wrap'},
  field:{flexGrow:1,flexBasis:115,minWidth:0,maxWidth:'100%',gap:4},
  input:{color:UI.text,maxWidth:'100%',minHeight:44,borderRadius:10,paddingHorizontal:10,minWidth:0,borderWidth:1,borderColor:UI.fg(.2)},
  brief:{minHeight:76,maxHeight:162,paddingVertical:9,fontSize:15,lineHeight:21},
  option:{paddingHorizontal:10,minHeight:44,minWidth:44,maxWidth:'100%',borderRadius:12,backgroundColor:UI.fg(.07),justifyContent:'center'},
  selected:{borderWidth:1,borderColor:UI.gold},consent:{flexDirection:'row',minHeight:48,paddingVertical:6,gap:10,alignItems:'center'},
}));
