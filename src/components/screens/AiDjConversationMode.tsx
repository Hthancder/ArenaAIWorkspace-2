import React,{useEffect,useRef,useState} from 'react';
import {ScrollView,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {Tap} from '../ui/Tap';
import {T,useUi} from '../../theme/ui';
import {validDjRoleId,type ConversationMode,type DjRoleId} from '../../services/ai-dj/conversationMode';
import {activeRole,effectiveRole,ROLE_NAME_LIMIT,ROLE_STYLE_LIMIT,validRoleText,type DjRole,type DjRoleBook,type DjRoleChange,type RoleText} from '../../services/ai-dj/roles';
import {onDjRoleChange,readDjRoles,saveDjRoleChange} from '../../services/ai-dj/roleStore';
import {djRoleTarget,draftDjRole} from '../../services/ai-dj/roleDraft';

export interface RolePreview extends RoleText { readonly original?:DjRoleId;readonly revision?:DjRoleId }
type Editor=RoleText & { readonly id?:DjRoleId };
type Props={
  vi:boolean; mode?:ConversationMode; disabled?:boolean;
  apply?:(next:ConversationMode)=>Promise<boolean>;
  onClose?:()=>void; preview?:RolePreview; onSaved?:()=>void;
};

const legacyLabel=(vi:boolean,mode:ConversationMode)=>mode==='quick'?(vi?'Chọn nhanh':'Quick picks'):
  mode==='guide'?(vi?'Hướng dẫn nghe':'Listening guide'):undefined;
export function responseStyleLabel(vi:boolean,mode:ConversationMode){
  return legacyLabel(vi,mode)??(mode==='neutral'?(vi?'Không dùng':'Off'):validDjRoleId(mode)?(vi?'Riêng':'Custom'):(vi?'Mặc định':'Default'));
}

/** The same role library lives behind Chat → ⋯ and the existing AI settings door.
 * No persistent role strip next to the composer. Roles are not system prompts. */
export function AiDjConversationMode({vi,mode='standard',disabled=false,apply,onClose,preview,onSaved}:Props){
  const ui=useUi(),text=(a:string,b:string)=>vi?a:b;
  const [book,setBook]=useState<DjRoleBook>();
  const [target,setTarget]=useState<Awaited<ReturnType<typeof djRoleTarget>>>();
  const [editor,setEditor]=useState<Editor>();
  const [brief,setBrief]=useState(''),[ask,setAsk]=useState(false),[before,setBefore]=useState<string>();
  const [confirming,setConfirming]=useState(false),[note,notify]=useState('');
  const [busy,setBusy]=useState<'save'|'draft'>(),[failed,setFailed]=useState(false),[epoch,reload]=useState(0);
  const controller=useRef<AbortController|null>(null),writing=useRef(false),alive=useRef(false);
  const scroll=useRef<ScrollView>(null);
  const imported=useRef(false);
  const locked=disabled||!!busy;
  const top=()=>requestAnimationFrame(()=>scroll.current?.scrollTo({y:0,animated:false}));
  const start=(row?:Editor)=>{
    setEditor(row&&{name:row.name,style:row.style,id:row.id});
    setBefore(undefined);setAsk(false);setBrief('');setConfirming(false);notify('');top();
  };
  useEffect(()=>{
    alive.current=true;
    let current=true;
    const load=async()=>{
      try{
        const [live,endpoint]=await Promise.all([readDjRoles(),djRoleTarget()]);
        if(!current)return;
        setBook(live);setTarget(endpoint);setFailed(false);
        if(preview&&!imported.current){
          imported.current=true;
          const original=live.roles.find(r=>r.id===preview.original);
          if(preview.original&&(!original||original.revision!==preview.revision||
            activeRole(live,mode,endpoint?.recipient)?.id!==preview.original)){
            notify(text('Vai trò đã thay đổi. Hãy nhờ DJ soạn lại.','The role changed. Ask the DJ for a new draft.'));
          }else{
            start({name:preview.name,style:preview.style,id:original?.id});
            notify(text('DJ đã soạn bản nháp. Chưa lưu.','DJ draft. Not saved yet.'));
          }
        }
      }catch{if(current)setFailed(true);}
    };
    const off=onDjRoleChange(()=>{
      if(writing.current)return;
      controller.current?.abort();setEditor(undefined);setBook(undefined);setBusy(undefined);
      notify(text('Danh sách vừa thay đổi. Đã tải lại.','The role library changed and was refreshed.'));
      void load();
    });
    void load();
    return ()=>{current=false;alive.current=false;controller.current?.abort();off();};
  },[epoch]);
  const helper={color:ui.text2,fontSize:14} as const;
  const heading={color:ui.text,fontSize:19,fontWeight:'700'} as const;
  const field={color:ui.text,backgroundColor:ui.field,borderRadius:12,paddingHorizontal:12,paddingVertical:11,minHeight:46,fontSize:16} as const;
  const row={flexDirection:'row',alignItems:'center',gap:8,flexWrap:'wrap'} as const;
  const button=(label:string,action:()=>void,kind:'main'|'danger'|'link'='link',off=false)=>
    <Tap accessibilityRole="button" accessibilityLabel={label} disabled={off} onPress={action}
      style={{minHeight:44,paddingHorizontal:kind==='main'?14:5,paddingVertical:9,borderRadius:13,justifyContent:'center',
        backgroundColor:kind==='main'?T.gold:'transparent',maxWidth:'100%',opacity:off?0.48:1}}>
      <Text style={{fontSize:15,fontWeight:'600',color:kind==='danger'?ui.danger:kind==='main'?ui.bg:T.gold}}>{label}</Text>
    </Tap>;
  if(failed)return <View style={{padding:14,gap:6}}>
    <Text style={helper}>{text('Chưa đọc được vai trò. Không có dữ liệu nào bị ghi đè.','Roles are unavailable. Nothing was overwritten.')}</Text>
    {button(text('Thử lại','Retry'),()=>reload(v=>v+1))}
  </View>;
  if(!book)return <Text style={helper}>{text('Đang mở vai trò…','Opening roles…')}</Text>;
  const current=effectiveRole(book,mode);
  const applied=activeRole(book,mode,target?.recipient);
  const defaultRole=effectiveRole(book);
  const old=editor?.id?book.roles.find(r=>r.id===editor.id):undefined;
  const legacy=legacyLabel(vi,mode);
  const commit=async(change?:DjRoleChange,next?:ConversationMode)=>{
    if(locked||writing.current)return;
    writing.current=true;setBusy('save');notify('');
    try{
      if(change&&(change.type==='use'||(change.type==='save'&&(change.asDefault||old?.recipient&&old.recipient===change.recipient))) &&
        (!target||(await djRoleTarget())?.recipient!==target.recipient)){
        notify(text('Nơi nhận đã đổi. Mở lại Vai trò trước khi chọn.','Recipient changed. Reopen Roles before choosing.'));return;
      }
      if(!alive.current)return;
      const updated=change?await saveDjRoleChange(book,change):book;
      if(!alive.current)return;
      setBook(updated);
      if(next&&apply){
        if(!await apply(next)){notify(text('Chưa đổi vai trò cho cuộc trò chuyện này.','The role for this chat was not changed.'));return;}
        onClose?.();return;
      }
      start();
      if(change?.type==='save'){
        onSaved?.();
        notify(change.asDefault
          ? (apply&&mode!=='standard'&&mode!==updated.defaultId
            ?text('Đã đặt mặc định. Cuộc trò chuyện này vẫn dùng lựa chọn riêng.','Default saved. This chat still uses its own choice.')
            :text('Đã lưu và đặt làm mặc định.','Saved as default.'))
          :text('Đã lưu vai trò trên máy.','Role saved on device.'));
      }else if(change?.type==='remove')notify(text('Đã xoá vai trò. Tin nhắn cũ vẫn còn.','Role deleted. Past messages are unchanged.'));
      else if(change)notify(text('Đã cập nhật mặc định.','Default updated.'));
    }catch{
      notify(text('Chưa lưu được. Kiểm tra dung lượng hoặc tải lại vai trò.','Not saved. Check storage or reload roles.'));
    }finally{writing.current=false;if(alive.current)setBusy(undefined);}
  };
  const save=(asDefault:boolean)=>{
    if(!editor)return;
    if(!validRoleText(editor)){notify(text('Nhập tên và mô tả, không kèm khoá hoặc mật khẩu.','Enter a name and description without keys or passwords.'));return;}
    if(book.roles.some(r=>r.id!==editor.id&&r.name.normalize().toLowerCase()===editor.name.trim().normalize().toLowerCase())){
      notify(text('Tên này đã được dùng. Chọn tên khác.','That name is taken. Choose another.'));return;
    }
    void commit({type:'save',id:editor.id,value:editor,asDefault,recipient:target?.recipient});
  };
  const draft=async()=>{
    if(!target||!editor||!brief.trim()||locked||controller.current)return;
    const task=new AbortController();controller.current=task;notify('');setBusy('draft');
    try{
      const style=await draftDjRole(vi,brief,editor.style,target.recipient,book.revision,task.signal);
      if(task.signal.aborted||!alive.current)return;
      setBefore(editor.style);setEditor({...editor,style});setAsk(false);top();
      notify(text('DJ đã soạn bản nháp. Chưa lưu.','DJ draft. Not saved yet.'));
    }catch{if(!task.signal.aborted&&alive.current)notify(text('DJ chưa soạn được. Nội dung cũ vẫn còn.','The DJ couldn’t draft this. Your wording is unchanged.'));}
    finally{if(controller.current===task){controller.current=null;if(alive.current)setBusy(undefined);}}
  };
  const choice=(id:ConversationMode,label:string,detail?:string,role?:DjRole)=>{
    const selected=apply?mode===id:(defaultRole?.id??'standard')===id;
    const off=locked||!!role&&!target;
    return <View key={id} style={{flexDirection:'row',alignItems:'center',minHeight:50,borderBottomWidth:1,borderBottomColor:ui.border,gap:6}}>
      <Tap accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{checked:selected,disabled:off}} disabled={off}
        style={{minHeight:46,paddingVertical:10,flex:1,flexDirection:'row',alignItems:'center',gap:11,opacity:off?0.65:1}}
        onPress={()=>{
          if(role&&target)void commit({type:'use',id:role.id,recipient:target.recipient,asDefault:!apply},apply?role.id:undefined);
          else if(apply)void commit(undefined,id);
          else void commit({type:'clearDefault'});
        }}>
        <Ionicons name={selected?'checkmark-circle':'ellipse-outline'} size={20} color={selected?T.gold:ui.text3}/>
        <View style={{flex:1,gap:3}}>
          <Text style={{color:ui.text,fontWeight:'600',fontSize:16}}>{label}</Text>
          {!!detail&&<Text numberOfLines={2} style={helper}>{detail}</Text>}
        </View>
      </Tap>
      {role&&<Tap accessibilityRole="button" accessibilityLabel={text('Chỉnh sửa ','Edit ')+label} disabled={locked}
        style={{width:44,minHeight:46,alignItems:'center',justifyContent:'center'}} onPress={()=>start(role)}>
        <Ionicons name="pencil-outline" size={19} color={ui.text2}/>
      </Tap>}
    </View>;
  };
  const notice=note?<Text accessibilityLiveRegion="polite" style={{color:T.gold,fontSize:14}}>{note}</Text>:null;
  const body=<View style={{gap:12}}>
    {editor ? <>
      <Text style={heading} accessibilityRole="header">{old?text('Chỉnh vai trò','Edit role'):text('Tạo vai trò','New role')}</Text>
      <TextInput accessibilityLabel={text('Tên vai trò','Role name')} placeholder={text('Tên vai trò','Role name')} style={field}
        editable={!locked} placeholderTextColor={ui.text3} maxLength={ROLE_NAME_LIMIT} value={editor.name} onChangeText={name=>setEditor({...editor,name})}/>
      <TextInput accessibilityLabel={text('Mô tả vai trò','Role description')} placeholder={text('Ví dụ: Xưng em, gọi anh. Giải thích như một người chơi cello, có ví dụ ngắn.','For example: Talk like a cellist. Explain things with short examples.')}
        style={[field,{minHeight:124,maxHeight:280,textAlignVertical:'top'}]} multiline editable={!locked} placeholderTextColor={ui.text3}
        maxLength={ROLE_STYLE_LIMIT} value={editor.style} onChangeText={style=>setEditor({...editor,style})}/>
      {old?.recipient&&old.recipient!==target?.recipient&&<Text style={helper}>{text('Lưu trên máy sẽ ngắt liên kết với nơi nhận cũ.','Saving locally disconnects this role from its previous recipient.')}</Text>}
      {old?.recipient&&old.recipient===target?.recipient&&<Text style={helper}>{text('Lưu thay đổi sẽ áp dụng cho các chat dùng vai trò này, không sửa tin cũ.','Changes apply to chats using this role, not to past messages.')}</Text>}
      {notice}
      {ask ? <>
        <TextInput accessibilityLabel={text('Yêu cầu cho DJ','Role brief')} placeholder={text('Bạn muốn DJ thay đổi điều gì?','What should the DJ change?')}
          style={[field,{minHeight:80,textAlignVertical:'top'}]} multiline editable={!locked} placeholderTextColor={ui.text3}
          value={brief} maxLength={420} onChangeText={setBrief}/>
        <Text style={helper}>{text('Chỉ gửi yêu cầu và mô tả đang sửa tới ','Only the brief and current description go to ')}{target?.label}.</Text>
        <View style={row}>
          {busy==='draft'?button(text('Dừng soạn','Stop drafting'),()=>{controller.current?.abort();controller.current=null;setBusy(undefined);}):
            button(text('Soạn bản nháp','Draft role'),()=>void draft(),'main',locked||!brief.trim())}
          {button(text('Quay lại','Back'),()=>setAsk(false),'link',locked)}
        </View>
      </> : confirming ? <>
        <Text style={helper}>{text('Xoá vai trò này ở mọi cuộc trò chuyện? Những chat chọn riêng vai trò này sẽ không dùng vai trò nào.','Delete this role everywhere? Chats that selected it directly will use no role.')}</Text>
        <View style={row}>{button(text('Xác nhận xoá','Confirm deletion'),()=>old&&void commit({type:'remove',id:old.id}),'danger',locked)}
          {button(text('Giữ lại','Keep'),()=>setConfirming(false),'link',locked)}</View>
      </> : <>
        <View style={row}>
          {!!target&&button(text('Nhờ DJ soạn','Ask DJ to draft'),()=>setAsk(true),'link',locked)}
          {before!==undefined&&button(text('Hoàn tác bản nháp','Undo draft'),()=>{setEditor({...editor,style:before});setBefore(undefined);notify('');},'link',locked)}
        </View>
        {!!target&&<Text style={helper}>{text('Khi dùng, chỉ mô tả được thêm vào yêu cầu Chat tới ','When active, only the description is added to Chat requests to ')}{target.label}.</Text>}
        <View style={row}>{button(text('Lưu vai trò','Save role'),()=>save(false),'main',locked)}
          {!!target&&button(text('Lưu làm mặc định','Save as default'),()=>save(true),'link',locked)}
          {button(text('Huỷ','Cancel'),()=>start(),'link',locked)}
          {old&&button(text('Xoá vai trò','Delete role'),()=>setConfirming(true),'danger',locked)}
        </View>
      </>}
    </> : <>
      <Text style={heading} accessibilityRole="header">{apply?text('Vai trò trong chat này','Role for this chat'):text('Vai trò mặc định','Default role')}</Text>
      <Text style={helper}>{apply?text('Chọn riêng ở đây hoặc theo mặc định cho mọi chat.','Choose an override or follow your default.'):
        text('Dùng cho chat mới và các chat không chọn riêng.','Used in new chats and chats without an override.')}</Text>
      {target?<Text style={helper}>{text('Khi chọn, mô tả sẽ được gửi cùng tin nhắn tới ','When selected, the description accompanies messages to ')}{target.label}.</Text>:
        <Text style={helper}>{text('Bạn vẫn có thể soạn trên máy. Kết nối DJ để dùng vai trò.','You can write roles locally. Connect the DJ to use one.')}</Text>}
      {notice}
      {!!legacy&&<Text style={{color:T.gold}}>{text('Đang giữ lựa chọn cũ: ','Previous choice retained: ')}{legacy}</Text>}
      {!!current&&!applied&&!!target&&<Text style={helper}>{text('Nơi nhận đã thay đổi. Hãy chọn lại vai trò để dùng với nơi nhận mới.','Recipient changed. Select a role again to use it with this recipient.')}</Text>}
      <View>
        {apply&&choice('standard',text('Theo mặc định','Follow default'),defaultRole?.name??text('Chưa chọn mặc định','Not set yet'))}
        {choice(apply?'neutral':'standard',text('Không dùng vai trò','No role'))}
        {book.roles.map(role=>choice(role.id,role.name,role.style,role))}
      </View>
      <View style={row}>
        {button(text('Tạo vai trò','New role'),()=>start({name:'',style:''}),'main',locked)}
        {apply&&mode!=='standard'&&validDjRoleId(mode)&&!current&&<Text style={helper}>{text('Vai trò cũ đã bị xoá.','The previous role was deleted.')}</Text>}
      </View>
    </>}
  </View>;
  return apply?<ScrollView ref={scroll} style={{flex:1}} keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:17,paddingBottom:36}}>{body}</ScrollView>:body;
}
