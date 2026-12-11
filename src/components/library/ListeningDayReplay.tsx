// Local-only review shared by Library and an explicitly opened dated chat result.
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {Platform,Text,TextInput,View} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {projectLocalDayReplay,type LocalDayReplay} from '../../services/ai-dj/localDayReplay';
import {onAiDjErase} from '../../services/ai-dj/erasure';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Props={day?:string;onClose:()=>void;assertCurrent?:()=>Promise<void>};
type Stage='pick'|'review'|'done'|'stale';
const timeFormat=(vi:boolean)=>new Intl.DateTimeFormat(vi?'vi-VN':'en-GB',{hour:'2-digit',minute:'2-digit',hour12:false});
const localToday=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
/** Ordinary queue entry when songs were appended before a player existed. Never autoplay. */
export function StartQueuedPlayback(){
  const {currentTrack,queue,jumpToQueueIndex,prefs}=useHolySic();
  if(currentTrack||!queue.length)return null;
  return <Tap testID="replay-start-queued" accessibilityRole="button" style={s.button} onPress={()=>jumpToQueueIndex(0)}>
    <Text style={s.label}>{prefs.language==='vi'?`Phát hàng chờ đã xếp (${queue.length})`:`Play queued tracks (${queue.length})`}</Text>
  </Tap>;
}
export function ListeningDayReplay({day,onClose,assertCurrent}:Props){
  const {history,isBlocked,prefs,appendDayReplaySelection,readListeningDayReplay}=useHolySic();
  const vi=prefs.language==='vi',say=(v:string,e:string)=>vi?v:e;
  const [date,setDate]=useState(day??localToday),[preview,setPreview]=useState<LocalDayReplay|null>(null);
  const [selected,setSelected]=useState<readonly string[]>([]),[stage,setStage]=useState<Stage>('pick'),[busy,setBusy]=useState(false);
  const token=useRef(0),locked=useRef(false),consumed=useRef(false);
  const live=useRef({readListeningDayReplay,history,isBlocked,assertCurrent,onClose});live.current={readListeningDayReplay,history,isBlocked,assertCurrent,onClose};
  const observedHistory=useRef(history); const observedBlock=useRef(isBlocked);
  const reset=useCallback(()=>{++token.current;consumed.current=false;locked.current=false;setBusy(false);setSelected([]);setPreview(null);setStage('pick');},[]);
  const stale=useCallback(()=>{reset();setStage('stale');},[reset]);
  const check=async()=>{await live.current.assertCurrent?.();};
  const load=useCallback(async(value:string)=>{
    reset();const mine=token.current;locked.current=true;setBusy(true);
    try{await live.current.assertCurrent?.();if(mine!==token.current)return;
      const result=await live.current.readListeningDayReplay(value,async()=>{await live.current.assertCurrent?.();return mine===token.current;});
      if(mine!==token.current)return;
      observedHistory.current=live.current.history;observedBlock.current=live.current.isBlocked;setPreview(result);
    }catch{if(mine===token.current)stale();}finally{if(mine===token.current){locked.current=false;setBusy(false);}}
  },[reset,stale]);
  useEffect(()=>{if(day!==undefined){setDate(day);void load(day);}return()=>{++token.current;};},[day,load]);
  useEffect(()=>{
    const off=onAiDjErase(()=>{reset();live.current.onClose();});
    const changed=(e:StorageEvent)=>{if(e.key===null||e.key==='@holysic/history_v1'||e.key==='@holysic/preferences_v1')stale();};
    if(Platform.OS==='web'&&typeof window!=='undefined')window.addEventListener('storage',changed);
    return()=>{off();if(Platform.OS==='web'&&typeof window!=='undefined')window.removeEventListener('storage',changed);};
  },[stale,reset]);
  // A mounted sheet must not continue displaying tracks just deleted or blocked in this app.
  useEffect(()=>{
    if(!preview?.dateLabel||stage==='done'||stage==='stale'||(observedHistory.current===history&&observedBlock.current===isBlocked))return;
    observedHistory.current=history;observedBlock.current=isBlocked;
    const fresh=projectLocalDayReplay(preview.dateLabel,history,isBlocked);
    if(fresh.playCount!==preview.playCount||fresh.status!==preview.status||fresh.rows.length!==preview.rows.length||
      fresh.rows.some((r,i)=>{const p=preview.rows[i];return r.key!==p.key||r.playedAt!==p.playedAt||r.track.id!==p.track.id||r.track.title!==p.track.title||r.track.artist!==p.track.artist;}))stale();
  },[preview,stage,history,isBlocked,stale]);
  const clock=React.useMemo(()=>timeFormat(vi),[vi]);
  const rows=preview?.rows??[],chosen=rows.filter(r=>selected.includes(r.key));
  const change=(k:string)=>{if(locked.current||consumed.current)return;setSelected(old=>old.includes(k)?old.filter(x=>x!==k):[...old,k]);};
  const advance=async(commit:boolean)=>{
    if(!preview||!selected.length||locked.current||consumed.current)return;
    locked.current=true;setBusy(true);const mine=token.current;
    try{await check();if(mine!==token.current)return;
      if(!commit){setStage('review');return;}
      const ok=await appendDayReplaySelection(preview,selected,async()=>{await check();return mine===token.current;});
      if(mine!==token.current)return;
      if(ok){consumed.current=true;setStage('done');}else stale();
    }catch{if(mine===token.current)stale();}finally{if(mine===token.current){locked.current=false;setBusy(false);}}
  };
  const button=(id:string,label:string,fn:()=>void,disabled=false)=><Tap testID={id} accessibilityRole="button" disabled={disabled} onPress={fn} style={[s.button,disabled&&{opacity:0.45}]}><Text style={s.label}>{label}</Text></Tap>;
  return <View testID="replay-panel" style={s.box}>
    <Text style={s.heading}>{say('Nghe lại theo ngày','Replay a listening day')}</Text>
    <Text style={s.text}>{say('Chỉ dùng lịch sử trên máy. Không gửi danh sách cho AI.','Uses this device’s history. The list is not sent to AI.')}</Text>
    {day===undefined?<View style={s.stack}><TextInput testID="replay-date" accessibilityLabel={say('Ngày nghe, YYYY-MM-DD','Listening date, YYYY-MM-DD')} placeholder="YYYY-MM-DD" value={date} autoCapitalize="none" autoCorrect={false} onChangeText={v=>{reset();setDate(v);}} onSubmitEditing={()=>void load(date)} style={s.field}/>
      {button('replay-load',say('Xem ngày này','View this day'),()=>void load(date),busy||stage==='done')}
    </View>:<Text style={s.heading}>{day}</Text>}
    {stage==='stale'&&<Text accessibilityLiveRegion="polite" style={s.text}>{say('Lịch sử, quyền hoặc bản xem trước đã thay đổi. Chưa thêm bài nào. Hãy mở lại.','History, permissions or the preview changed. Nothing was added. Open it again.')}</Text>}
    {preview&&stage!=='stale'&&<>
      <Text style={s.text} accessibilityLiveRegion="polite">{preview.status==='invalid_date'?say('Ngày không hợp lệ. Nhập dạng YYYY-MM-DD.','Invalid date. Use YYYY-MM-DD.'):
        preview.status==='future'?say('Ngày này chưa đến.','This date is in the future.'):preview.status==='unavailable'?say('Không đọc được lịch sử trên máy.','Device history is unavailable.'):
        preview.status==='partial'&&!rows.length?say('Lịch sử của ngày này có thể đã hết thời hạn lưu; không còn lượt nghe phù hợp.','This day may be beyond retained history; no eligible plays remain.'):preview.status==='empty'?say('Không có lượt nghe phù hợp trong lịch sử còn lưu.','No eligible plays in the retained history.'):
        (preview.status==='partial'?say('Lịch sử lưu trên máy có thể không đầy đủ. ','Retained history may be incomplete. '):'')+
        (preview.playCount>rows.length?say(`Hiển thị ${rows.length} lượt đầu trong ${preview.playCount} lượt còn lưu.`,`Showing the first ${rows.length} of ${preview.playCount} retained plays.`):
          say(`${rows.length} lượt nghe còn lưu.`,`${rows.length} retained plays.`))}</Text>
      {stage==='pick'&&rows.map((r,i)=>{const checked=selected.includes(r.key),label=`${i+1}. ${r.track.title} · ${r.track.artist} · ${clock.format(r.playedAt)}`;return <Tap key={r.key} testID={'replay-pick-'+i} accessibilityRole="checkbox" accessibilityState={{checked}} aria-checked={checked} accessibilityLabel={label} onPress={()=>change(r.key)} style={[s.button,checked&&s.checked]}><Text style={s.label}>{checked?'☑':'☐'} {label}</Text></Tap>;})}
      {stage==='pick'&&rows.length>0&&button('replay-review',say(`Xem trước (${selected.length})`,`Review (${selected.length})`),()=>void advance(false),!selected.length||busy)}
      {stage==='review'&&<><Text style={s.heading}>{say('Thứ tự thêm vào cuối hàng chờ','Order to append to the queue')}</Text>
        {chosen.map((r,i)=><Text key={r.key} style={s.text}>{i+1}. {r.track.title} · {r.track.artist} · {clock.format(r.playedAt)}</Text>)}
        {button('replay-edit',say('Sửa lựa chọn','Edit selection'),()=>setStage('pick'),busy)}
        {button('replay-add',say(`Thêm ${chosen.length} lượt vào hàng chờ`,`Add ${chosen.length} plays to queue`),()=>void advance(true),busy)}</>}
      {stage==='done'&&<Text testID="replay-done" accessibilityLiveRegion="polite" style={s.heading}>{say(`Đã thêm ${chosen.length} lượt vào cuối hàng chờ.`,`Added ${chosen.length} plays to the end of your queue.`)}</Text>}
    </>}
    {stage==='done'&&<StartQueuedPlayback/>}
    {button('replay-close',say('Đóng danh sách','Close replay'),()=>{reset();onClose();})}
  </View>;
}
const s=themedSheet(()=>({box:{padding:12,gap:8,borderRadius:12,backgroundColor:UI.fg(0.06)},stack:{gap:6},heading:{color:UI.text,fontSize:16,fontWeight:'700'},text:{color:UI.text2,fontSize:13},label:{color:UI.text,fontSize:14},button:{padding:10,minHeight:42,justifyContent:'center',borderRadius:9,borderWidth:1,borderColor:UI.fg(0.2)},checked:{borderColor:UI.gold},field:{padding:10,color:UI.text,borderWidth:1,borderColor:UI.fg(0.3),borderRadius:8}}));
