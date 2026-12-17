import React,{useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {NextPlan} from '../../services/ai-dj/nextPlan';
import type {AppendStatus} from '../../services/ai-dj/playlistAppend';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Props={plan:NextPlan;vi:boolean;applied:boolean;stale:boolean;disabled:boolean;
  apply:()=>Promise<AppendStatus>;open:()=>void};

export function DjNextPlan({plan,vi,applied,stale,disabled,apply,open}:Props){
  const tr=(v:string,e:string)=>vi?v:e;
  const claimed=useRef(false);
  const [pending,setPending]=useState(false),[failed,setFailed]=useState(false);
  const submit=async()=>{
    if(stale||disabled||claimed.current)return;
    claimed.current=true;setPending(true);setFailed(false);
    try{setFailed(await apply()!=='applied');}
    finally{setPending(false);claimed.current=false;}
  };
  const openQueue=<Tap accessibilityRole="button" style={s.link} onPress={open} disabled={pending||disabled}>
    <Text style={s.action}>{tr('Xem hàng chờ','View queue')}</Text>
  </Tap>;
  if(stale&&!pending)return <View style={s.root}>
    <Text style={s.detail}>{applied?tr('Hàng chờ đã đổi. Không thể hoàn tác an toàn.','Queue changed. Undo is no longer safe.'):
      tr('Thứ tự hoặc cách phát đã đổi. Hãy nhờ Miu xếp lại.','Playback changed. Ask Miu to review the new order.')}</Text>{openQueue}
  </View>;
  return <View testID="dj-next-plan" style={s.root}>
    {!applied&&<>
      <View style={s.heading}>
        <Ionicons name="list" size={18} color={UI.gold}/>
        <Text accessibilityRole="header" style={s.title}>{tr('Sau bài đang nghe','After this track')}</Text>
      </View>
      {plan.choices.map(({position,index},i)=>{
        const track=plan.window.queue[index],sec=Math.floor(track.durationSec||0);
        const meta=[track.artist,track.album,track.isLive?tr('Đài trực tiếp','Live stream'):'',
          sec>0&&!track.durationEstimated?Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0'):''].filter(Boolean).join(' · ');
        return <View key={index} style={s.row}>
          {plan.choices.length>1&&<Text style={s.number}>{String(i+1).padStart(2,'0')}</Text>}
          <View style={s.track}>
            <Text style={s.title}>{track.title}</Text>
            {!!meta&&<Text style={s.detail}>{meta}</Text>}
            <Text style={s.position}>{tr('Vị trí cũ','Previous position')} #{position}</Text>
          </View>
        </View>;
      })}
      <Text style={s.detail}>{tr('Các bài còn lại giữ nguyên thứ tự.','Other tracks keep their order.')}</Text>
    </>}
    {failed&&<Text accessibilityLiveRegion="polite" style={s.detail}>
      {tr('Chưa thay đổi. Kiểm tra lại hàng chờ hoặc dung lượng trống.','No change. Check the queue or available storage.')}
    </Text>}
    <View style={s.actions}>
      <Tap testID={applied?'dj-next-undo':'dj-next-apply'} accessibilityRole="button" onPress={()=>void submit()}
        disabled={disabled||pending||stale} style={[s.link,!applied&&s.button,(disabled||pending)&&{opacity:.6}]}>
        <Text style={[s.action,!applied&&{color:UI.bg}]}>{pending?tr('Đang cập nhật…','Updating…'):applied?
          tr('Hoàn tác','Undo'):tr('Đưa lên phát tiếp','Move up next')}</Text>
      </Tap>
      {openQueue}
    </View>
  </View>;
}
const s=themedSheet(()=>({
  root:{gap:7,padding:12,minWidth:0,borderRadius:18,borderWidth:1,borderColor:UI.fg(.11),backgroundColor:UI.fg(.035)},
  heading:{flexDirection:'row',gap:8,alignItems:'center',paddingBottom:2},
  row:{flexDirection:'row',gap:9,alignItems:'flex-start',paddingVertical:7,borderTopWidth:1,borderTopColor:UI.fg(.09)},
  track:{flex:1,minWidth:0,gap:2},
  number:{fontSize:14,lineHeight:21,fontWeight:'600',fontVariant:['tabular-nums'],color:UI.gold},
  position:{fontSize:12,lineHeight:17,fontVariant:['tabular-nums'],color:UI.text2},
  title:{flexShrink:1,fontSize:15,lineHeight:21,fontWeight:'600',color:UI.text},
  detail:{fontSize:13,lineHeight:19,color:UI.text2,flexShrink:1},
  actions:{flexDirection:'row',flexWrap:'wrap',gap:6,alignItems:'center'},
  link:{minHeight:44,paddingVertical:7,paddingHorizontal:6,maxWidth:'100%',alignItems:'center',justifyContent:'center'},
  button:{paddingHorizontal:15,borderRadius:14,backgroundColor:UI.gold},
  action:{fontSize:14,lineHeight:20,fontWeight:'600',textAlign:'center',color:UI.gold,flexShrink:1},
}));
