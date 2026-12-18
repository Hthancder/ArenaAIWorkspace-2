import React, {useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T, themedSheet} from '../../theme/ui';
import {withAlpha} from '../../theme/colorMath';
import {Tap} from '../ui/Tap';

type Props = {
  vi:boolean; user:boolean; expanded:boolean; disabled:boolean; count:number;
  leading?:React.ReactNode; hasUnsent?:boolean; reveal?:(node:View)=>void;
  toggle:(restoreFocus:()=>void)=>void;
  rephrase?:(kind:'brief'|'depth')=>void;
  fork?:()=>void; copy?:()=>void; remember?:()=>void; edit?:()=>void; rewind?:()=>void;
};
// An author line, not a second mascot or a focus stop. The actions are
// adjacent to the speaker instead of taking a column out of a whole answer.
export function DjTurnByline({vi,user,children}:{vi:boolean;user?:boolean;children?:React.ReactNode}){
  return <View style={[s.byline,children!=null&&s.bylineActions]}>
    <View style={s.author}>
      {!user&&<View style={s.authorDot} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/>}
      <Text testID={user?"dj-thread-author-self":"dj-thread-author-miu"} style={[s.authorText,user&&s.selfText]}>
        {user?(vi?'Bạn':'You'):'Miu'}
      </Text>
    </View>
    {children}
  </View>;
}

export function AiDjMessageOptions(p:Props){
  const trigger=useRef<View>(null),panel=useRef<View>(null);
  const label=p.user?(p.vi?'Tuỳ chọn tin nhắn':'Message options'):(p.vi?'Tuỳ chọn câu trả lời':'Reply options');
  return <View style={[s.wrap,p.user&&s.prompt]} testID={p.user?"dj-listener-prompt":undefined}>
    <DjTurnByline vi={p.vi} user={p.user}>
      <Tap ref={trigger} accessibilityRole="button" accessibilityState={{expanded:p.expanded,disabled:p.disabled}}
        accessibilityLabel={label} style={s.more} disabled={p.disabled}
        onPress={()=>p.toggle(()=>trigger.current?.focus?.())}>
        <Ionicons name="ellipsis-horizontal" size={18} color={p.expanded?T.gold:T.text2}/>
      </Tap>
    </DjTurnByline>
    {p.leading}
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
  if(pending&&p[pending])return (
    <View ref={confirm} collapsable={false} onLayout={()=>{if(confirm.current)p.reveal?.(confirm.current);}}>
      <Text accessibilityLiveRegion="polite" style={s.question}>{p.vi
        ?(p.hasUnsent?'Bỏ bản nháp đang soạn và xoá ':'Xoá vĩnh viễn ')+p.count+' tin nhắn từ đây?'
        :(p.hasUnsent?'Discard your draft and remove ':'Permanently remove ')+p.count+' messages from here on?'}</Text>
      <Text style={s.detail}>{pending==='edit'?(p.vi?'Các tin này sẽ mất ngay cả khi bạn chưa gửi bản sửa.':'Messages will be removed even if you never send the edit.'):
        (p.vi?'Miu có thể gửi lại yêu cầu trước. Playlist, hàng chờ và ghi chú vẫn giữ nguyên.':'Miu may resend the previous request. Playlists, queue and notes stay intact.')}</Text>
      <Action icon="return-down-back-outline" text={p.hasUnsent?(p.vi?'Giữ bản nháp':'Keep draft'):(p.vi?'Huỷ':'Cancel')} run={p.dismiss}/>
      <Action id="dj-confirm-cut" danger icon="trash-outline"
        text={pending==='edit'?(p.hasUnsent?(p.vi?'Bỏ nháp và sửa':'Discard draft and edit'):(p.vi?'Xoá và sửa':'Remove and edit')):
          (p.hasUnsent?(p.vi?'Bỏ nháp và quay lại':'Discard draft and rewind'):(p.vi?'Xoá và quay lại':'Remove and rewind'))}
        run={()=>p[pending]?.()}/>
    </View>
  );
  return <>
      {p.fork&&<Tap testID="dj-fork" accessibilityRole="button" style={s.fork} onPress={p.fork}>
        <Ionicons name="git-branch-outline" size={19} color={T.gold}/>
        <View style={{flex:1,gap:3}}>
          <Text style={s.forkName}>{p.user?(p.vi?'Sửa trong cuộc mới':'Edit in a new chat'):(p.vi?'Tiếp tục trong cuộc mới':'Continue in a new chat')}</Text>
          <Text style={s.forkDetail}>{p.vi?'Giữ nguyên hội thoại gốc':'Keep the original conversation'}</Text>
        </View>
        <Ionicons name="chevron-forward" size={15} color={T.text2}/>
      </Tap>}
      {p.copy&&<Action icon="copy-outline" text={p.vi?'Sao chép văn bản':'Copy text'} run={p.copy}/>}
      {p.rephrase&&<>
        <Action icon="remove-outline" text={p.vi?'Tóm gọn':'Sum it up'} run={()=>p.rephrase?.('brief')}/>
        <Action icon="add-outline" text={p.vi?'Giải thích kỹ hơn':'Explain further'} run={()=>p.rephrase?.('depth')}/>
      </>}
      {p.remember&&<Action icon="bookmark-outline" text={p.vi?'Nhớ điều này':'Remember this'} label={p.vi?'Lưu câu này vào điều DJ nhớ':'Keep this as a note'} run={p.remember}/>}
      {(p.edit||p.rewind)&&<Text style={s.note}>{p.vi?'Thay đổi bản gốc':'Change original'}</Text>}
    {p.edit&&<Action icon="pencil" text={p.vi?'Sửa và gửi lại':'Edit and resend'}
      run={()=>setPending('edit')}/>}
    {p.rewind&&<Action icon="play-back-outline" text={p.vi?'Quay lại trước tin nhắn':'Rewind before message'}
      run={()=>setPending('rewind')}/>}
  </>;
}
function Action({icon,text,label,run,id,danger}:{id?:string;danger?:boolean;icon:keyof typeof Ionicons.glyphMap;text:string;label?:string;run:()=>void}){
  return <Tap testID={id} accessibilityRole="button" accessibilityLabel={label??text} style={s.action} onPress={run}>
    <Ionicons name={icon} size={15} color={danger?T.danger:T.text2}/><Text style={[s.name,danger&&{color:T.danger}]}>{text}</Text>
  </Tap>;
}
const s=themedSheet(()=>({
  wrap:{alignSelf:'stretch'},
  prompt:{borderLeftWidth:2,borderLeftColor:withAlpha(T.gold,.46),backgroundColor:withAlpha(T.gold,.035),
    borderTopRightRadius:9,borderBottomRightRadius:9,paddingLeft:12,paddingRight:3,paddingBottom:8},
  byline:{alignSelf:'stretch',minHeight:30,flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8},
  bylineActions:{minHeight:44},
  author:{flex:1,minWidth:0,flexDirection:'row',alignItems:'center',gap:8},
  authorDot:{width:7,height:7,borderRadius:4,backgroundColor:T.gold},
  authorText:{color:T.text,fontSize:14,lineHeight:20,fontWeight:'700',letterSpacing:.12,flexShrink:1},
  selfText:{color:T.text2,fontSize:12,lineHeight:18,fontWeight:'600'},
  more:{alignSelf:'flex-start',minHeight:44,minWidth:44,justifyContent:'center',alignItems:'center'},
  panel:{backgroundColor:T.fg(0.04),borderRadius:10,padding:6,gap:1},
  fork:{flexDirection:'row',alignItems:'center',gap:10,borderRadius:9,padding:11,minHeight:60,backgroundColor:withAlpha(T.gold,.08)},
  forkName:{fontSize:15,fontWeight:'600',color:T.gold},forkDetail:{fontSize:13,color:T.text2},
  detail:{fontSize:13,lineHeight:19,color:T.text2,paddingHorizontal:7,paddingBottom:6},
  question:{fontWeight:'600',fontSize:14,lineHeight:20,color:T.text,padding:7},
  action:{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,paddingHorizontal:7},
  name:{color:T.text,fontSize:13,flexShrink:1},note:{color:T.text2,fontSize:12,lineHeight:17,paddingHorizontal:7,paddingTop:8,borderTopColor:T.fg(0.12),borderTopWidth:1},
}));
