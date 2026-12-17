import React,{useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {cueMessage,destination,isSeek,type PlayerPlan,type CueResult} from '../../services/ai-dj/playerPlan';
import {formatTimeSec} from '../HolySicIcons';
import {T,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Outcome=Exclude<CueResult['status'],'preview'>|'received';
export function DjPlayerCue({plan,vi,disabled,apply,open}:{
  plan:PlayerPlan;vi:boolean;disabled:boolean;apply:(at?:number)=>Promise<Outcome>;open:()=>void;
}){
  const busy=useRef(false),[status,set]=useState<Outcome|'checking'>();
  const {cue,source}=plan,{action,amount}=cue;
  const pick=(v:string,e:string)=>vi?v:e;
  const request=async(at?:number)=>{
    if(disabled||busy.current||plan.claimed)return;
    busy.current=true;set('checking');
    try{set(await apply(at));}catch{set('changed');}
    finally{busy.current=false;}
  };
  const label=action==='sleep'?pick('Dừng sau ','Stop in ')+amount+pick(' phút',' min'):
    action==='cancel_sleep'?pick('Tắt hẹn giờ ngủ','Cancel sleep timer'):
    action==='end_of_track'?pick('Dừng khi hết bài','Stop at track end'):
    action==='lyric'?pick('Tua đến ','Seek to ')+formatTimeSec(plan.selected??0):
    action==='seek'||action==='from_end'?pick('Tua đến ','Seek to ')+formatTimeSec(destination(cue,0,source.reading.durationSec)):
    (action==='back'?pick('Lùi ','Back '):pick('Tiến ','Forward '))+formatTimeSec(amount);
  const checking=status==='checking',blocked=disabled||checking;
  const received=status==='received'||(!status&&plan.claimed);
  const summary=received?label+' · '+pick('Đã gửi tới trình phát','Sent to player'):
    status&&!checking?cueMessage(status,vi):[source.title,source.artist].filter(Boolean).join(' · ');
  return <View style={s.body} testID="dj-cue" accessibilityLiveRegion="polite">
    <View style={s.heading}>
      <Ionicons name={isSeek(cue)?'play-skip-forward-outline':'moon-outline'} size={17} color={T.gold}/>
      <Text style={s.title}>{summary}</Text>
    </View>
    {!status&&!plan.claimed&&!isSeek(cue)&&source.timer!=='off'&&action!=='cancel_sleep'&&
      <Text style={s.note}>{pick('Thay hẹn giờ ngủ hiện tại','Replaces the current sleep timer')}</Text>}
    {!status&&!received&&action==='from_end'&&<Text style={s.note}>
      {pick('Còn ','Leave ')+formatTimeSec(amount)+pick(' đến cuối bài',' before the end')}
    </Text>}
    {!status&&!received&&plan.positions&&<Text style={s.note}>
      {cue.occurrence===-1?pick('Lần cuối · ','Last occurrence · '):cue.occurrence?pick('Lần ','Occurrence ')+cue.occurrence+' · ':
        plan.positions.length>6?pick('Sáu mốc đầu · ','First six times · '):''}{'“'+cue.phrase+'”'}
    </Text>}
    {checking&&!!plan.positions?.length&&<Text accessibilityLiveRegion="polite" style={s.note}>
      {pick('Đang kiểm tra mốc…','Checking this cue…')}
    </Text>}
    <View style={[s.buttons,blocked&&{opacity:.6}]}>
      {!received&&(!status||checking)&&plan.positions?.slice(0,6).map(at=>
        <Tap key={at} testID="dj-lyric-target" accessibilityRole="button" disabled={blocked}
          accessibilityLabel={pick('Tua đến ','Seek to ')+formatTimeSec(at)} style={[s.link,s.time]}
          onPress={()=>void request(at)}><Text style={s.text}>{formatTimeSec(at)}</Text></Tap>)}
      {!received&&(!status||checking)&&!plan.positions&&<Tap testID="dj-cue-apply" accessibilityRole="button" disabled={blocked}
        style={[s.link,s.confirm]} onPress={()=>void request()}>
        <Text style={[s.text,{color:T.bg}]}>{checking?pick('Đang kiểm tra…','Checking…'):label}</Text>
      </Tap>}
      <Tap testID="dj-cue-open" accessibilityRole="button" style={s.link} onPress={open} disabled={blocked}>
        <Text style={s.text}>{pick('Xem trình phát','View player')}</Text>
      </Tap>
    </View>
  </View>;
}
const s=themedSheet(()=>({
  body:{padding:12,borderWidth:1,borderColor:T.fg(.11),borderRadius:18,backgroundColor:T.fg(.035),gap:8,minWidth:0},
  heading:{flexDirection:'row',alignItems:'center',gap:8},
  title:{color:T.text,fontSize:15,fontWeight:'600',flexShrink:1,lineHeight:21},
  note:{color:T.text2,fontSize:13,lineHeight:18},
  buttons:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:8},
  link:{alignItems:'center',justifyContent:'center',maxWidth:'100%',minHeight:44,paddingHorizontal:8,paddingVertical:6},
  time:{paddingHorizontal:14,borderColor:T.fg(.22),borderWidth:1,borderRadius:14},
  confirm:{paddingHorizontal:16,backgroundColor:T.gold,borderRadius:14},
  text:{color:T.gold,fontWeight:'600',fontVariant:['tabular-nums'],fontSize:14,textAlign:'center',lineHeight:20},
}));
