import React,{useEffect,useImperativeHandle,useRef,useState} from 'react';
import {Keyboard,Platform,ScrollView,Text,TextInput,View} from 'react-native';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {describeScheduleJob,usesTracks} from '../../services/ai-dj/scheduleJob';
import {forecastMusicRuns,type MusicSchedule} from '../../services/ai-dj/musicSchedule';
import {previewScheduleChange,previewScheduleIntent,scheduleStamp,type ScheduleEditIntent,type ScheduleEditPreview} from '../../services/ai-dj/scheduleEdit';
import {interpretScheduleEdit,saveReviewedSchedule} from '../../services/ai-dj/scheduleEditStore';

export function ScheduleEditReview({vi,rows,initial,target,readable,sourceName,refresh,close,done,requestBack}:{
 requestBack?:React.Ref<(leaveProposal?:()=>void)=>void>;vi:boolean;rows:MusicSchedule[];initial?:ScheduleEditIntent;target?:MusicSchedule;readable:boolean;
 sourceName:(r:MusicSchedule)=>string|undefined;refresh:()=>Promise<void>;close:()=>void;done:(rows:MusicSchedule[],synced:boolean,id:string)=>void;
}){
 const t=(v:string,e:string)=>vi?v:e;
 const [picked,pick]=useState(target);
 const [refinement,setRefinement]=useState('');
 const row=rows.find(r=>r.id===picked?.id&&r.anchor===picked?.anchor);
 const [preview,setPreview]=useState<ScheduleEditPreview|undefined>(()=>target&&initial?previewScheduleIntent(target,initial):undefined);
 const [ask,setAsk]=useState(''),[busy,setBusy]=useState(false),[note,setNote]=useState('');
 const pending=useRef<AbortController|null>(null),active=useRef(true),saving=useRef(false);
 useEffect(()=>{active.current=true;return()=>{active.current=false;pending.current?.abort();};},[]);
 const closeNow=()=>{if(saving.current)return;pending.current?.abort();close();};
 const [discard,setDiscard]=useState<{leave:()=>void}>();
 const keepEditing=useRef<View>(null),scroll=useRef<ScrollView>(null);
 useImperativeHandle(requestBack,()=>(leaveProposal?:()=>void)=>{
  if(saving.current)return;
  Keyboard.dismiss();
  if(discard){setDiscard(undefined);return;}
  const leave=leaveProposal??closeNow;
  if(ask.trim()||refinement||!initial&&preview||pending.current){
   setDiscard({leave});
  }else leave();
 });
 useEffect(()=>{
  if(!discard)return;
  scroll.current?.scrollTo({y:0,animated:false});
  if(Platform.OS!=='web')return;
  const frame=requestAnimationFrame(()=>keepEditing.current?.focus());
  return ()=>cancelAnimationFrame(frame);
 },[discard]);
 const [failed,setFailed]=useState(false);
 const stale=!!picked&&(!row||scheduleStamp(picked)!==scheduleStamp(row)||!readable||!sourceName(row)||failed);
 const mode=(r:MusicSchedule)=>({once:t('Một lần','Once'),daily:t('Mỗi ngày','Daily'),weekly:t('Mỗi tuần','Weekly'),interval:t('Lặp','Repeat')})[r.timing];
 const goal=(g:MusicSchedule['goal'])=>g==='five'?t('5 bài','5 songs'):g+t(' phút',' min');
 const hour=(r:MusicSchedule)=>r.timing==='interval'?r.interval+t(' phút',' min'):r.time;
 const nextLabel=(at:number,r:MusicSchedule)=>new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:r.zone}).format(at)+' · '+r.zone;
 const btn=(label:string,onPress:()=>void,disabled=false,id?:string,primary=false,ref?:React.Ref<View>)=><Tap key={label} ref={ref} accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} testID={id} style={[S.button,primary&&S.primary,disabled&&S.dim]}><Text style={[S.label,primary&&{color:UI.bg}]}>{label}</Text></Tap>;
 function choose(r:MusicSchedule){
  if(busy||!sourceName(r))return;pick(r);setRefinement('');setFailed(false);setAsk('');setNote('');
  const p=initial?previewScheduleIntent(r,initial):undefined;setPreview(p);
  if(initial&&!p)setNote(t('Đề xuất không đổi được lịch này. Bạn có thể nói rõ thay đổi khác.','This proposal does not change this schedule. Try another change.'));
 }
 async function suggest(){
  if(!row||stale||pending.current||saving.current||!ask.trim())return;
  const ac=new AbortController();pending.current=ac;setBusy(true);setNote('');
  try{const response=await interpretScheduleEdit(ask.trim(),vi,ac.signal);
    if(ac.signal.aborted||!active.current)return;
    if(!response.intent){setNote(response.reply);return;}
    const basis=preview?{...row,...preview.changes}:row;
    const delta=previewScheduleIntent(basis,response.intent);
    const p=delta&&previewScheduleChange(row,{...preview?.changes,...delta.changes});
    if(!p){setNote(t('Thay đổi này không phù hợp hoặc không làm lịch thay đổi.','This change does not apply or leaves the schedule unchanged.'));return;}
    setPreview(p);setRefinement(ask.trim());setAsk('');
  }catch{if(!ac.signal.aborted&&active.current)setNote(t('Chưa nhận được đề xuất. Kiểm tra kết nối DJ hoặc dùng trình sửa lịch. Lịch chưa đổi.','No proposal received. Check the DJ connection or use the manual editor. No change was made.'));}
  finally{if(pending.current===ac){pending.current=null;if(active.current)setBusy(false);}}
 }
 async function save(){
  if(!preview||stale||busy||saving.current||ask.trim())return;
  saving.current=true;setBusy(true);setNote('');
  try{const result=await saveReviewedSchedule(preview,()=>active.current);
   if(active.current)done(result.rows,result.synced,preview.target.id);
  }catch{if(active.current){setFailed(true);setPreview(undefined);void refresh();setNote(t('Chưa xác nhận thay đổi. Đọc lại lịch hiện tại trước khi thử.','The change could not be confirmed. Review the current schedule before retrying.'));}}
  finally{saving.current=false;if(active.current)setBusy(false);}
 }
 const projected=preview && row ? forecastMusicRuns({...row,...preview.changes},row.anchor,preview.nextAt,row.expires,row.runs) : [];
 const remaining=row ? (preview?.changes.limit??row.limit)-row.runs : 0;
 const aliveRows=rows.filter(r=>r.nextAt!==null&&r.runs<r.limit&&r.expires>Date.now());
 return <ScrollView ref={scroll} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={S.body} testID="dj-schedule-edit-review">
  <Text style={S.eyebrow}>{t('LỊCH DJ','DJ SCHEDULE')}</Text>
  <Text accessibilityRole="header" style={S.title}>{t('Sửa lịch cùng DJ','Adjust a schedule with DJ')}</Text>
  {discard?<View style={S.card} testID="dj-schedule-discard-review">
    <Text accessibilityRole="header" style={S.heading}>{t('Bỏ phần đang sửa?','Discard your edits?')}</Text>
    <Text style={S.copy}>{t('Lịch đã lưu không thay đổi.','Your saved schedules will not change.')}</Text>
    <View style={S.actions}>
      {btn(t('Tiếp tục sửa','Keep editing'),()=>setDiscard(undefined),false,undefined,true,keepEditing)}
      {btn(t('Bỏ thay đổi','Discard changes'),()=>{pending.current?.abort();discard.leave();})}
    </View>
  </View>:<>
  {refinement&&!stale?<Text testID="dj-schedule-last-instruction" style={S.copy}>{t('Lời chỉnh mới nhất: ','Latest adjustment: ')+refinement}</Text>:initial&&<Text style={S.copy}>{initial.evidence}</Text>}
  {!picked?<><Text style={S.copy}>{t('Chọn đúng lịch muốn đổi. Chưa có thay đổi nào được lưu.','Choose the exact schedule to adjust. No changes have been saved.')}</Text>
    {readable&&aliveRows.map((r,i)=><View key={r.id} style={S.card}><Text style={S.heading}>{mode(r)} · {hour(r)}</Text>
      {!!r.recording&&<Text style={S.copy}>{r.recording.title} · {r.recording.artist}</Text>}
      <Text style={S.copy}>{r.job?describeScheduleJob(r.job,vi):goal(r.goal)}{usesTracks(r.job)?' · '+(sourceName(r)??t('Nguồn đã đổi','Source changed')):''} · {r.zone}{r.paused?t(' · Tạm dừng',' · Paused'):''}</Text>
      {r.job&&<Text style={S.copy}>{r.job.instruction}</Text>}
      {r.nextAt!==null&&<Text style={S.copy}>{t('Kỳ dự kiến','Occurrence')} · {nextLabel(r.nextAt,r)}</Text>}
      {btn(t('Chọn lịch ','Choose schedule ')+(i+1),()=>choose(r),!sourceName(r),'dj-schedule-target-'+i)}</View>)}
    {readable&&!aliveRows.length&&<Text style={S.copy}>{t('Không có lịch còn kỳ chạy để sửa.','There is no schedule with remaining runs to adjust.')}</Text>}
  </>:stale?<><Text accessibilityLiveRegion="polite" style={S.copy}>{t('Lịch đã thay đổi hoặc không còn khả dụng. Đề xuất cũ không thể áp dụng.','The schedule changed or is unavailable. This proposal cannot be applied.')}</Text>
    {btn(t('Chọn lại lịch','Choose a schedule again'),()=>{if(busy)return;setBusy(true);void refresh().then(()=>{if(active.current){pick(undefined);setRefinement('');setFailed(false);setPreview(undefined);setNote('');setAsk('');}}).finally(()=>{if(active.current)setBusy(false);});},busy)}</>:row&&<>
    <Text style={S.heading}>{mode(row)} · {hour(row)}{usesTracks(row.job)?' · '+sourceName(row):''}</Text>
    {!!row.job&&<View style={S.card}>
      <Text style={S.heading}>{describeScheduleJob(row.job,vi)}</Text>
      {row.recording&&<Text style={S.heading}>{row.recording.title} · {row.recording.artist}</Text>}
      <Text style={S.copy}>{row.job.instruction}</Text>
      <Text style={S.copy}>{t('Chỉnh thời gian ở đây. Để đổi yêu cầu hoặc nguồn, chọn Quản lý → Sửa.',
        'Adjust timing here. To change the request or source, choose Manage → Edit.')}</Text>
    </View>}
    {!!preview&&<View style={S.card} testID="dj-schedule-change-diff">
      <Text style={S.eyebrow}>{t('CHỈ THAY ĐỔI','ONLY THESE CHANGES')}</Text>
      {preview.changes.time&&<Text style={S.heading}>{t('Giờ','Time')}: {row.time} → {preview.changes.time}</Text>}
      {preview.changes.interval&&<Text style={S.heading}>{t('Khoảng lặp','Interval')}: {row.interval} → {preview.changes.interval} {t('phút','min')}</Text>}
      {preview.changes.limit!==undefined&&<>
        <Text style={S.heading}>{t('Tổng số lần','Total runs')}: {row.limit} → {preview.changes.limit}</Text>
        <Text style={S.copy}>{row.runs}{t(' đã chạy · Còn ',' used · ')}{preview.changes.limit-row.runs}{t(' lần',' remaining')}</Text>
      </>}
      {preview.changes.goal&&<Text style={S.heading}>{t('Bản nháp','Draft')}: {goal(row.goal)} → {goal(preview.changes.goal)}</Text>}
      <Text style={S.copy}>{row.paused?t('Vẫn tạm dừng. Kỳ dự kiến nếu tiếp tục','Remains paused. Eligible occurrence if resumed'):t('Lần tới sau khi áp dụng','Next run after applying')}: {nextLabel(preview.nextAt,row)}</Text>
      {!!projected.length&&projected.length<remaining&&<Text style={S.copy}>{t('Trước hạn dừng chỉ còn ','Only ')+projected.length+'/'+remaining+t(' lần chạy theo lịch này.',' runs fit before the schedule ends.')}</Text>}
      <Text style={S.copy}>{t('Giữ nguyên nguồn, lịch sử, số lần đã chạy và thông báo.','Source, run history, used runs and notification choices stay as they are.')}</Text>
    </View>}
    <Text style={S.copy}>{preview?t('Muốn chỉnh thêm? Chỉ dẫn tiếp theo sẽ sửa đề xuất này.','Want to adjust further? Your next instruction revises this proposal.'):row.job?t('Đổi giờ, khoảng lặp hoặc số lần? Ví dụ: chỉ chạy thêm 2 lần.','Change time, interval or run count? Try: run just twice more.'):t('Bạn muốn đổi điều gì? Ví dụ: dời muộn 30 phút, hoặc soạn nhạc 15 phút.','What should change? Try: move it 30 minutes later, or prepare 15 minutes of music.')}</Text>
    <TextInput accessibilityLabel={t('Thay đổi bạn muốn','Requested schedule change')} value={ask} onChangeText={v=>{setAsk(v);setNote('');}} editable={!busy} maxLength={500}
     placeholder={t('Dời muộn 30 phút…','Move it 30 minutes later…')} placeholderTextColor={UI.text3} style={S.input}/>
    <Text style={S.copy}>{t('Chỉ lời nhắn này được gửi cho AI; lịch ở trên máy.','Only this instruction goes to AI; schedule details stay on device.')}</Text>
    <View style={S.actions}>{!!ask.trim()&&btn(busy?t('Đang chờ DJ…','Waiting for DJ…'):t('Đề xuất thay đổi','Suggest change'),()=>void suggest(),busy,'dj-schedule-ask',true)}
      {!!preview&&btn(row.recording?t('Cập nhật lịch phát','Update playback schedule'):t('Áp dụng thay đổi','Apply changes'),()=>void save(),busy||!!ask.trim(),'dj-schedule-edit-apply',true)}</View>
  </>}
  {!!note&&<Text accessibilityLiveRegion="polite" style={S.copy}>{note}</Text>}
  <View style={S.actions}>{btn(t('Bỏ thay đổi','Discard changes'),closeNow,saving.current,'dj-schedule-edit-discard')}</View>
  </>}
 </ScrollView>;
}
const S=themedSheet(()=>({body:{padding:14,gap:12},card:{padding:12,gap:7,borderRadius:14,backgroundColor:UI.fg(.055)},eyebrow:{fontSize:11,fontWeight:'700',color:UI.gold},title:{fontSize:21,fontWeight:'700',color:UI.text},heading:{fontSize:15,fontWeight:'700',color:UI.text},copy:{fontSize:13,lineHeight:20,color:UI.text2},input:{minWidth:0,maxWidth:'100%',borderWidth:1,borderColor:UI.fg(.22),borderRadius:11,paddingHorizontal:10,minHeight:44,color:UI.text},actions:{flexDirection:'row',flexWrap:'wrap',gap:8},button:{maxWidth:'100%',minHeight:44,paddingHorizontal:12,justifyContent:'center',alignSelf:'flex-start',borderRadius:10,backgroundColor:UI.fg(.1)},primary:{backgroundColor:UI.gold},dim:{opacity:.45},label:{fontSize:13,fontWeight:'600',color:UI.text}}));
