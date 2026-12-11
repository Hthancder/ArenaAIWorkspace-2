import React,{useState} from 'react';
import {View,Text} from 'react-native';
import {Tap} from '../ui/Tap';
import {T as UI} from '../../theme/ui';
import type {ConversationMode} from '../../services/ai-dj/conversationMode';
const modes=['standard','quick','guide'] as const;
const labels={standard:['Cân bằng','Balanced'],quick:['Chọn nhanh','Quick picks'],guide:['Hướng dẫn nghe','Listening guide']} as const;
const details={standard:['Trả lời ngắn gọn như thường lệ.','Short, conversational answers.'],quick:['Ưu tiên một lựa chọn và một điểm so sánh.','Lead with one pick and a brief contrast.'],guide:['Giải thích điểm khác biệt và gợi ý điều để lắng nghe.','Explain a difference and suggest what to listen for.']} as const;
export function AiDjConversationMode({vi,mode,disabled,apply}:{vi:boolean;mode:ConversationMode;disabled:boolean;apply:(next:ConversationMode)=>Promise<boolean>}){
 const [open,show]=useState(false),[choice,choose]=useState(mode),[saving,mark]=useState(false),[notice,say]=useState('');
 const l=vi?0:1, locked=disabled||saving, label=vi?'Cách DJ trả lời':'DJ response style';
 const commit=async(next:ConversationMode)=>{if(locked)return;mark(true);const ok=await apply(next);mark(false);if(ok){show(false);say(vi?'Đã lưu cho hội thoại này.':'Saved for this conversation.');}else say(vi?'Chưa lưu được. Kiểm tra lại và thử lại.':'Not saved. Review and try again.');};
 const button=(title:string,fn:()=>void,off=false)=><Tap accessibilityRole="button" accessibilityLabel={title} disabled={off} onPress={fn} style={{padding:8,opacity:off?0.5:1}}><Text style={{color:UI.gold}}>{title}</Text></Tap>;
 return <View style={{paddingHorizontal:12}}>
 {button(label+': '+labels[mode][l],()=>{choose(mode);say('');show(!open);},locked)}
 {open&&<View>
 <Text style={{color:UI.text3}}>{vi?'Chỉ áp dụng cho câu trả lời tiếp theo trong hội thoại này. Không thay đổi quyền chia sẻ.':'Applies to future replies in this chat only. Sharing permissions stay the same.'}</Text>
 {modes.map(m=><Tap key={m} accessibilityRole="radio" accessibilityState={{checked:choice===m,disabled:locked}} accessibilityLabel={labels[m][l]} disabled={locked} onPress={()=>choose(m)} style={{paddingVertical:5}}><Text style={{color:choice===m?UI.gold:UI.text}}>{choice===m?'●':'○'} {labels[m][l]}</Text><Text style={{color:UI.text3}}>{details[m][l]}</Text></Tap>)}
 <View style={{flexDirection:'row',flexWrap:'wrap'}}>{button(vi?'Áp dụng':'Apply',()=>void commit(choice),locked)}{button(vi?'Đặt lại':'Reset',()=>void commit('standard'),locked)}{button(vi?'Hủy':'Cancel',()=>show(false),saving)}</View></View>}
 {!!notice&&<Text accessibilityLiveRegion="polite" style={{color:UI.text3}}>{notice}</Text>}
 </View>;
}
