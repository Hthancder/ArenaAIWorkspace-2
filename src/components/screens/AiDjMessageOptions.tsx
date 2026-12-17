import React, {useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T, themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';

type Props = {
  vi:boolean; user:boolean; prose?:boolean; expanded:boolean; disabled:boolean; count:number;
  leading?:React.ReactNode; hasUnsent?:boolean; reveal?:(node:View)=>void;
  toggle:(restoreFocus:()=>void)=>void;
  rephrase?:(kind:'brief'|'depth')=>void;
  copy?:()=>void; remember?:()=>void; edit?:()=>void; rewind?:()=>void;
};
export function AiDjMessageOptions(p:Props){
  const trigger=useRef<View>(null),panel=useRef<View>(null);
  const label=p.user?(p.vi?'Tuỳ chọn tin nhắn':'Message options'):(p.vi?'Tuỳ chọn câu trả lời':'Reply options');
  // Only the first line of the activity shares a row with the menu. Leave
  // the entire width for titles, source excerpts and large type below it.
  const activity=!p.user&&!p.prose&&!!p.leading;
  return <View style={s.wrap}>
    <View style={s.header}>{p.leading?<View style={s.leading}>{p.leading}</View>:null}
    <Tap ref={trigger} accessibilityRole="button" accessibilityState={{expanded:p.expanded,disabled:p.disabled}}
      accessibilityLabel={label} style={[s.more,p.prose&&s.proseMenu,activity&&s.receiptMenu]} disabled={p.disabled}
      onPress={()=>p.toggle(()=>trigger.current?.focus?.())}>
      <Ionicons name="ellipsis-horizontal" size={17} color={p.expanded?T.gold:T.text2}/>
    </Tap></View>
    {p.expanded&&<View ref={panel} collapsable={false} style={s.panel} testID="dj-message-actions"
      onLayout={()=>{if(panel.current)p.reveal?.(panel.current);}}>
      <MenuActions {...p} dismiss={()=>p.toggle(()=>trigger.current?.focus?.())}/>
    </View>}
  </View>;
}
// Changing an old turn already warns about losing its suffix. Replacing a
// separate unsent draft or attachment is a second decision, not part of that
// permission. Closing the menu drops the confirmation with this component.
function MenuActions(p:Props&{dismiss:()=>void}){
  const [pending,setPending]=useState<'edit'|'rewind'>();
  const confirm=useRef<View>(null);
  if(pending&&p.hasUnsent&&p[pending])return (
    <View ref={confirm} collapsable={false} onLayout={()=>{if(confirm.current)p.reveal?.(confirm.current);}}>
      <Text accessibilityLiveRegion="polite" style={s.question}>{p.vi
        ?'Bỏ bản nháp đang soạn và xoá '+p.count+' tin nhắn từ đây?'
        :'Discard your draft and remove '+p.count+' messages from here on?'}</Text>
      <Action icon="return-down-back-outline" text={p.vi?'Giữ bản nháp':'Keep draft'} run={p.dismiss}/>
      <Action icon={pending==='edit'?'pencil':'play-back-outline'}
        text={pending==='edit'?(p.vi?'Bỏ nháp và sửa':'Discard draft and edit'):(p.vi?'Bỏ nháp và quay lại':'Discard draft and rewind')}
        run={()=>p[pending]?.()}/>
    </View>
  );
  return <>
      {p.copy&&<Action icon="copy-outline" text={p.vi?'Sao chép văn bản':'Copy text'} run={p.copy}/>}
      {p.rephrase&&<>
        <Action icon="remove-outline" text={p.vi?'Tóm gọn':'Sum it up'} run={()=>p.rephrase?.('brief')}/>
        <Action icon="add-outline" text={p.vi?'Giải thích kỹ hơn':'Explain further'} run={()=>p.rephrase?.('depth')}/>
      </>}
      {p.remember&&<Action icon="bookmark-outline" text={p.vi?'Nhớ điều này':'Remember this'} label={p.vi?'Lưu câu này vào điều DJ nhớ':'Keep this as a note'} run={p.remember}/>}
      {(p.edit||p.rewind)&&<Text style={s.note}>{p.vi
        ? `Xoá vĩnh viễn ${p.count} tin nhắn từ đây. Khi quay lại, DJ tiếp tục yêu cầu trước (nếu còn). Playlist, hàng chờ và ghi chú giữ nguyên.`
        : `Permanently remove ${p.count} messages from here on. Rewind resumes the previous request, if any. Playlists, queue and notes stay intact.`}</Text>}
    {p.edit&&<Action icon="pencil" text={p.vi?'Sửa và gửi lại':'Edit and resend'}
      run={()=>p.hasUnsent?setPending('edit'):p.edit?.()}/>}
    {p.rewind&&<Action icon="play-back-outline" text={p.vi?'Quay lại trước tin nhắn':'Rewind before message'}
      run={()=>p.hasUnsent?setPending('rewind'):p.rewind?.()}/>}
  </>;
}
function Action({icon,text,label,run}:{icon:keyof typeof Ionicons.glyphMap;text:string;label?:string;run:()=>void}){
  return <Tap accessibilityRole="button" accessibilityLabel={label??text} style={s.action} onPress={run}>
    <Ionicons name={icon} size={15} color={T.text2}/><Text style={s.name}>{text}</Text>
  </Tap>;
}
const s=themedSheet(()=>({
  wrap:{alignSelf:'stretch'},
  header:{flexDirection:'row',alignItems:'flex-start',justifyContent:'flex-end',gap:3},
  leading:{flex:1,minWidth:0,alignSelf:'center'},
  more:{alignSelf:'flex-start',minHeight:44,minWidth:44,justifyContent:'center',alignItems:'center'},
  receiptMenu:{position:'absolute',right:0,top:0},
  proseMenu:{marginTop:-9},
  panel:{backgroundColor:T.fg(0.04),borderRadius:10,padding:6,gap:1},
  question:{fontWeight:'600',fontSize:14,lineHeight:20,color:T.text,padding:7},
  action:{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,paddingHorizontal:7},
  name:{color:T.text,fontSize:13,flexShrink:1},note:{color:T.text2,fontSize:12,lineHeight:17,paddingHorizontal:7,paddingTop:8,borderTopColor:T.fg(0.12),borderTopWidth:1},
}));
