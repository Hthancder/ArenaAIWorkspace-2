import React, {useEffect, useRef, useState} from 'react';
import {AppState, Platform, Text, View} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import {T as UI, themedSheet} from '../../theme/ui';
import {aiOnlineEpoch, sameAiConnection} from '../../services/net/aiAvailability';
import {musicScheduleRequest} from '../../services/ai-dj/musicSchedule';
import type {ScheduleJobResult} from '../../services/ai-dj/scheduleJob';
import {Tap} from '../ui/Tap';

// The provider never receives a scheduled note here. Chat may offer to open
// its empty composer; Settings offers a user-initiated copy instead.
export function ScheduleJobResultView({result,vi,onAskDj,readNote}:{
  result:ScheduleJobResult; vi:boolean; onAskDj?:(text:string)=>void;
  readNote:()=>Promise<string|undefined>;
}){
  const t=(v:string,e:string)=>vi?v:e;
  const [notice,setNotice]=useState('');
  const [pending,setPending]=useState(false);
  const held=useRef(false);
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const send=async()=>{
    if(held.current)return;
    held.current=true;setPending(true);setNotice('');
    const epoch=aiOnlineEpoch();
    const current=()=>active.current && sameAiConnection(epoch) &&
      (AppState.currentState==null || AppState.currentState==='active') && (typeof document==='undefined'||!document.hidden);
    try{
      const text=await readNote();
      if(!current())return;
      if(!text){setNotice(t('Lời nhắn đã đổi. Mở lại kết quả.','The prompt changed. Open the result again.'));return;}
      if(onAskDj){onAskDj(text);return;}
      if(Platform.OS==='web'){
        if(typeof navigator==='undefined'||typeof navigator.clipboard?.writeText!=='function')throw Error('Clipboard unavailable');
        await navigator.clipboard.writeText(text);
      }else if(!await Clipboard.setStringAsync(text))throw Error('Clipboard unavailable');
      if(current())setNotice(t('Đã sao chép. Chưa gửi cho DJ.','Copied. Nothing was sent.'));
    }catch{
      if(current())setNotice(t('Chưa chuyển được. Bạn có thể chọn và sao chép nội dung.','Not transferred. You can select and copy the text.'));
    }finally{
      held.current=false;
      if(active.current)setPending(false);
    }
  };
  return <View testID="dj-job-result" style={S.report}>
    {!!result.summary&&<Text selectable style={S.summary}>{result.summary}</Text>}
    {result.lines.map((line,i)=>{
      // Keep service output intact for unsupported rows and arbitrary notes.
      // A ranked row has a literal ordinal, one title and a metrics line.
      const prefix=(i+1)+'. ';
      if(result.kind==='recap' && line.startsWith(prefix) && line.includes('\n')){
        const split=line.indexOf('\n');
        return <View style={[S.row,S.rank]} key={i}>
          <Text style={S.number}>{i+1}</Text>
          <View style={S.copy}>
            <Text selectable style={S.title}>{line.slice(prefix.length,split)}</Text>
            <Text selectable style={S.summary}>{line.slice(split+1)}</Text>
          </View>
        </View>;
      }
      return <View style={S.row} key={i}><Text selectable style={S.text}>{line}</Text></View>;
    })}
    {result.kind==='note'&&<>
      {musicScheduleRequest(result.lines[0]??'')&&<Text style={S.summary}>{t('Bỏ phần hẹn lịch nếu bạn muốn gửi câu hỏi cho DJ.',
        'Remove the scheduling instruction to ask DJ directly.')}</Text>}
      <Tap accessibilityRole="button" disabled={pending} testID="dj-job-transfer" style={S.action} onPress={()=>void send()}>
        <Text style={S.title}>{onAskDj?t('Đưa vào ô chat','Open in composer'):t('Sao chép lời nhắn','Copy prompt')}</Text>
      </Tap>
      {!!notice&&<Text accessibilityLiveRegion="polite" style={S.text}>{notice}</Text>}
    </>}
  </View>;
}
const S=themedSheet(()=>({
  report:{paddingTop:6,gap:7},row:{borderTopWidth:1,borderColor:UI.fg(.13),paddingTop:7},
  rank:{flexDirection:'row',alignItems:'center',gap:10},copy:{flex:1,minWidth:0,gap:2},
  number:{color:UI.gold,fontSize:17,fontWeight:'700',fontVariant:['tabular-nums']},
  title:{color:UI.text,fontSize:15,fontWeight:'600'},text:{color:UI.text,fontSize:14,lineHeight:21},
  summary:{color:UI.text2,fontSize:13,lineHeight:20},
  action:{borderRadius:12,maxWidth:'100%',minHeight:44,alignSelf:'flex-start',justifyContent:'center',backgroundColor:UI.fg(.10),paddingHorizontal:12},
}));
