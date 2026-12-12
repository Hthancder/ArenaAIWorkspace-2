import React,{useState} from 'react';
import {ScrollView,View,Text} from 'react-native';
import {Tap} from '../ui/Tap';
import {T as UI} from '../../theme/ui';
import type {ConversationMode} from '../../services/ai-dj/conversationMode';
const modes=['standard','quick','guide'] as const;
const labels={standard:['Cân bằng','Balanced'],quick:['Chọn nhanh','Quick picks'],guide:['Hướng dẫn nghe','Listening guide']} as const;
const details={standard:['Trả lời ngắn gọn như thường lệ.','Short, conversational answers.'],quick:['Ưu tiên một lựa chọn và một điểm so sánh.','Lead with one pick and a brief contrast.'],guide:['Giải thích điểm khác biệt và gợi ý điều để lắng nghe.','Explain a difference and suggest what to listen for.']} as const;
export function responseStyleLabel(vi:boolean,mode:ConversationMode){
  return labels[mode][vi?0:1];
}

export function AiDjConversationMode({vi,mode,disabled,apply,onClose}:{vi:boolean;mode:ConversationMode;disabled:boolean;apply:(next:ConversationMode)=>Promise<boolean>;onClose:()=>void}){
  const [choice,choose]=useState(mode),[saving,mark]=useState(false),[notice,say]=useState('');
  const locked=disabled||saving, l=vi?0:1;
  const commit=async(next:ConversationMode)=>{
    if(locked)return;
    mark(true);
    const ok=await apply(next);
    mark(false);
    if(ok)onClose();
    else say(vi?'Chưa lưu được. Kiểm tra lại và thử lại.':'Not saved. Review and try again.');
  };
  const button=(title:string,fn:()=>void,off:boolean)=><Tap accessibilityRole="button" accessibilityLabel={title} disabled={off}
    onPress={fn} style={{paddingHorizontal:12,minHeight:44,justifyContent:'center',opacity:off?0.5:1}}>
    <Text style={{color:UI.gold,fontWeight:'600'}}>{title}</Text></Tap>;
  return <ScrollView style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:16,gap:8}}>
    <Text accessibilityRole="header" style={{color:UI.text,fontSize:18,fontWeight:'700'}}>{vi?'Cách DJ trả lời':'DJ response style'}</Text>
    <Text style={{color:UI.text2}}>{vi?'Áp dụng cho các câu trả lời tiếp theo trong hội thoại này.':'Applies to future replies in this conversation.'}</Text>
    {modes.map(m=><Tap key={m} accessibilityRole="radio" accessibilityState={{checked:choice===m,disabled:locked}} accessibilityLabel={labels[m][l]} disabled={locked}
      onPress={()=>choose(m)} style={{padding:12,gap:4,borderRadius:12,borderWidth:1,borderColor:choice===m?UI.gold:UI.fg(0.16)}}>
      <Text style={{color:choice===m?UI.gold:UI.text,fontWeight:'600'}}>{labels[m][l]}</Text><Text style={{color:UI.text2}}>{details[m][l]}</Text></Tap>)}
    {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:UI.text2}}>{notice}</Text>}
    <View style={{flexDirection:'row',flexWrap:'wrap'}}>{button(vi?'Áp dụng':'Apply',()=>void commit(choice),locked)}{button(vi?'Đặt lại':'Reset',()=>void commit('standard'),locked)}{button(vi?'Hủy':'Cancel',onClose,saving)}</View>
  </ScrollView>;
}
