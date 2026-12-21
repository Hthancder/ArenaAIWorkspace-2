import React,{useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {NextPlan} from '../../services/ai-dj/nextPlan';
import type {AppendStatus} from '../../services/ai-dj/playlistAppend';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {RecordCaption,RecordIndex,recordingNote,exactDuration,r} from './DjRecordReview';

type Props={plan:NextPlan;vi:boolean;applied:boolean;stale:boolean;disabled:boolean;
 apply:()=>Promise<AppendStatus>;open:()=>void};

export function DjNextPlan({plan,vi,applied,stale,disabled,apply,open}:Props){
 const tr=(v:string,e:string)=>vi?v:e;
 const claimed=useRef(false);
 const [pending,setPending]=useState(false),[failed,setFailed]=useState(false);
 const current=plan.window.queue[plan.window.index];
 const submit=async()=>{
   if(stale||disabled||claimed.current)return;
   claimed.current=true;setPending(true);setFailed(false);
   try{setFailed(await apply()!=='applied');}
   catch{setFailed(true);}
   finally{setPending(false);claimed.current=false;}
 };
 const openQueue=<Tap accessibilityRole="button" feedback="opacity" style={r.button} onPress={open} disabled={pending||disabled}>
   <Text style={[r.buttonText,r.accent]}>{tr('Xem hàng chờ','View queue')}</Text>
 </Tap>;
 if(stale&&!pending)return <View style={[r.card,r.footer]}>
   <Text style={r.detail}>{applied?tr('Hàng chờ đã đổi. Không thể hoàn tác an toàn.','Queue changed. Undo is no longer safe.'):
     tr('Thứ tự hoặc cách phát đã đổi. Hãy nhờ Miu xếp lại.','Playback changed. Ask Miu to review the new order.')}</Text>{openQueue}
 </View>;
 return <View testID="dj-next-plan" style={r.card}>
   <View style={r.band}>
     <View style={s.stamp}><Ionicons name={applied?'checkmark':'list'} size={20} color={UI.gold} aria-hidden/></View>
     <View style={r.caption}>
       <Text accessibilityRole="header" style={r.paperTitle}>{applied?tr('Đã xếp phát tiếp','Up next updated'):tr('Sau bài đang nghe','After this track')}</Text>
       {!applied&&<Text style={r.detail}>{tr('Đề xuất đưa '+plan.choices.length+' lượt lên',plan.choices.length+(plan.choices.length===1?' proposed move':' proposed moves'))}</Text>}
     </View>
   </View>
   {!applied&&<View style={r.list}>
     {!!current&&<View testID="dj-next-anchor" style={[r.row,s.anchor]}>
       <Ionicons name="disc-outline" size={17} color={UI.text2} aria-hidden/>
       <View style={r.caption}>
         <Text style={r.detail}>{tr('Bài hiện tại · giữ nguyên','Current track · unchanged')}</Text>
         <Text style={r.trackTitle}>{current.title}</Text>
         <Text style={r.detail}>{recordingNote(current,vi)}</Text>
       </View>
     </View>}
     {plan.choices.map(({position,index},i)=>{
       const track=plan.window.queue[index],time=exactDuration(track);
       return <View key={index} style={r.row} testID={'dj-next-slot-'+i}>
         <RecordIndex n={i+1} vi={vi}/>
         <RecordCaption title={track.title} detail={recordingNote(track,vi)}>
           <Text style={r.count}>{[tr('Vị trí cũ','Previous position')+' #'+position,time].filter(Boolean).join(' · ')}</Text>
         </RecordCaption>
       </View>;
     })}
   </View>}
   <View style={r.footer}>
     {!applied&&<Text style={r.detail}>{tr('Các bài còn lại giữ nguyên thứ tự.','Other tracks keep their order.')}</Text>}
     {failed&&<Text accessibilityLiveRegion="polite" style={r.detail}>
       {tr('Chưa thay đổi. Kiểm tra lại hàng chờ hoặc dung lượng trống.','No change. Check the queue or available storage.')}
     </Text>}
     <View style={r.tools}>
       <Tap testID={applied?'dj-next-undo':'dj-next-apply'} accessibilityRole="button" onPress={()=>void submit()}
         disabled={disabled||pending||stale} accessibilityState={{busy:pending,disabled:disabled||pending||stale}}
         style={[r.button,!applied&&r.primary,(disabled||pending)&&s.dim]}>
         <Text style={[r.buttonText,applied?r.accent:r.inverse]}>{pending?tr('Đang cập nhật…','Updating…'):applied?
           tr('Hoàn tác','Undo'):tr('Đưa lên phát tiếp','Move up next')}</Text>
       </Tap>{openQueue}
     </View>
   </View>
 </View>;
}
const s=themedSheet(()=>({
 stamp:{width:39,height:39,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:UI.fg(.16),borderRadius:6},
 anchor:{paddingTop:10,paddingBottom:10,paddingLeft:6,borderBottomColor:UI.fg(.18)},
 dim:{opacity:.65},
}));
