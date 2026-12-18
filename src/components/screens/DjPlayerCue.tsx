import React,{useRef,useState} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {cueMessage,destination,isSeek,type PlayerPlan,type CueResult} from '../../services/ai-dj/playerPlan';
import {reviewClock,r} from './DjRecordReview';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Outcome=Exclude<CueResult['status'],'preview'>|'received';

// A printed map of verified positions on this exact recording. It isn't a
// progress bar or interactive seek rail and never needs a playback clock.
function CueRuler({duration,targets}:{duration:number;targets:readonly number[]}){
 const points=targets.filter(t=>Number.isFinite(t)&&t>=0&&t<duration);
 if(!Number.isFinite(duration)||duration<=0||!points.length)return null;
 return <View testID="dj-cue-ruler" style={s.ruler} pointerEvents="none" aria-hidden accessibilityElementsHidden
   importantForAccessibility="no-hide-descendants">
   <View style={s.line}>
     {points.map(at=><View key={at} style={[s.mark,{left:`${(at/duration)*100}%`}]}/>)}
   </View>
   <View style={s.ends}><Text style={r.count}>0:00</Text><Text style={r.count}>{reviewClock(duration)}</Text></View>
 </View>;
}

export function DjPlayerCue({plan,album,vi,disabled,apply,open}:{
 plan:PlayerPlan;album?:string;vi:boolean;disabled:boolean;apply:(at?:number)=>Promise<Outcome>;open:()=>void;
}){
 const busy=useRef(false),[status,set]=useState<Outcome|'checking'>();
 const {cue,source}=plan,{action,amount}=cue;
 const pick=(v:string,e:string)=>vi?v:e;
 const seek=isSeek(cue);
 const duration=source.reading.durationSec??0;
 const absolute=action==='seek'||action==='from_end'?destination(cue,0,duration):undefined;
 const request=async(at?:number)=>{
   if(disabled||busy.current||plan.claimed)return;
   busy.current=true;set('checking');
   try{set(await apply(at));}catch{set('changed');}
   finally{busy.current=false;}
 };
 const label=action==='sleep'?pick('Dừng sau ','Stop in ')+amount+pick(' phút',' min'):
   action==='cancel_sleep'?pick('Tắt hẹn giờ ngủ','Cancel sleep timer'):
   action==='end_of_track'?pick('Dừng khi hết bài','Stop at track end'):
   action==='lyric'?pick('Tua đến ','Seek to ')+reviewClock(plan.selected??0):
   absolute!==undefined?pick('Tua đến ','Seek to ')+reviewClock(absolute):
   (action==='back'?pick('Lùi ','Back '):pick('Tiến ','Forward '))+reviewClock(amount);
 const checking=status==='checking',blocked=disabled||checking;
 const received=status==='received'||(!status&&plan.claimed);
 const preview=!received&&(!status||checking);
 const points=absolute!==undefined?[absolute]:preview?plan.positions?.slice(0,6):plan.selected!==undefined?[plan.selected]:undefined;
 return <View style={r.card} testID="dj-cue">
   <View style={r.band}>
     <View style={s.stamp}><Ionicons name={received?'checkmark':seek?'locate-outline':'moon-outline'} size={19} color={UI.gold} aria-hidden/></View>
     <View style={r.caption}>
       <Text accessibilityRole="header" style={r.paperTitle}>{seek?pick('Mốc tua','Listening cue'):pick('Hẹn giờ ngủ','Sleep timer')}</Text>
       <Text style={r.detail}>{[source.title,source.artist,album].filter(Boolean).join(' · ')}</Text>
     </View>
   </View>
   <View style={r.footer}>
     {(preview||received)&&points&&<CueRuler duration={duration} targets={points}/>}
     {received?<Text accessibilityLiveRegion="polite" style={r.trackTitle}>
       {label+' · '+pick('Đã gửi tới trình phát','Sent to player')}
     </Text>:status&&!checking?<Text accessibilityLiveRegion="polite" style={r.detail}>{cueMessage(status,vi)}</Text>:null}
     {preview&&!seek&&source.timer!=='off'&&action!=='cancel_sleep'&&
       <Text style={r.detail}>{pick('Thay hẹn giờ ngủ hiện tại','Replaces the current sleep timer')}</Text>}
     {preview&&action==='from_end'&&<Text style={r.detail}>
       {pick('Còn ','Leave ')+reviewClock(amount)+pick(' đến cuối bài',' before the end')}
     </Text>}
     {preview&&(action==='back'||action==='forward')&&<Text style={r.detail}>
       {pick('Tính từ vị trí khi bạn chạm.','Relative to playback when you apply.')}
     </Text>}
     {preview&&plan.positions&&<Text style={[r.detail,s.lyric]}>
       {cue.occurrence===-1?pick('Lần cuối · ','Last occurrence · '):cue.occurrence?pick('Lần ','Occurrence ')+cue.occurrence+' · ':
         plan.positions.length>6?pick('Sáu mốc đầu · ','First six times · '):''}{'“'+cue.phrase+'”'}
     </Text>}
     {checking&&!!plan.positions?.length&&<Text accessibilityLiveRegion="polite" style={r.detail}>
       {pick('Đang kiểm tra mốc…','Checking this cue…')}
     </Text>}
     <View style={[r.tools,blocked&&s.dim]}>
       {preview&&plan.positions?.slice(0,6).map(at=>
         <Tap key={at} testID="dj-lyric-target" accessibilityRole="button" disabled={blocked}
           accessibilityLabel={pick('Tua đến ','Seek to ')+reviewClock(at)} style={[r.button,s.time]}
           onPress={()=>void request(at)}><Text style={[r.buttonText,r.accent,s.digits]}>{reviewClock(at)}</Text></Tap>)}
       {preview&&!plan.positions&&<Tap testID="dj-cue-apply" accessibilityRole="button" disabled={blocked}
         accessibilityState={{disabled:blocked,busy:checking}} style={[r.button,r.primary]} onPress={()=>void request()}>
         <Text style={[r.buttonText,r.inverse]}>{checking?pick('Đang kiểm tra…','Checking…'):label}</Text>
       </Tap>}
       <Tap testID="dj-cue-open" accessibilityRole="button" feedback="opacity" style={r.button} onPress={open} disabled={blocked}>
         <Text style={[r.buttonText,r.accent]}>{pick('Xem trình phát','View player')}</Text>
       </Tap>
     </View>
   </View>
 </View>;
}
const s=themedSheet(()=>({
 stamp:{width:39,height:39,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:UI.fg(.16),borderRadius:6},
 dim:{opacity:.65},
 ruler:{paddingTop:7,marginHorizontal:4,gap:6},
 line:{height:StyleSheet.hairlineWidth,backgroundColor:UI.fg(.23)},
 mark:{position:'absolute',top:-4,width:2,height:9,borderRadius:1,backgroundColor:UI.gold},
 ends:{flexDirection:'row',alignItems:'baseline',justifyContent:'space-between',gap:8},
 lyric:{color:UI.text,borderLeftWidth:2,borderColor:UI.fg(.16),paddingLeft:8},
 time:{borderWidth:1,borderColor:UI.fg(.18),backgroundColor:UI.fg(.036),borderRadius:9},
 digits:{fontVariant:['tabular-nums']},
}));
