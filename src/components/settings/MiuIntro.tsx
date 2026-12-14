import React,{useEffect,useRef,useState} from 'react';
import {Ionicons} from '@expo/vector-icons';
import {Platform,ScrollView,Text,TextInput,useWindowDimensions,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {DISPLAY_SERIF} from '../../constants/theme';
import {T,useUi} from '../../theme/ui';
import {useHolySic} from '../../context/HolySicContext';
import {activeRole,validRoleStyle,ROLE_STYLE_LIMIT} from '../../services/ai-dj/roles';
import {onDjRoleChange} from '../../services/ai-dj/roleStore';
import {onMixStorageEvent} from '../../services/ai-dj/mixStorageEvents';
import {useAiDjEntries} from '../../services/ai-dj/entryVisibility';
import {introBrief,introSample,type Focus,type IntroDraft,type IntroRecord,type Take} from '../../services/ai/miuIntro';
import {introSending,readMiuIntro,watchMiuIntro} from '../../services/ai/miuIntroStore';
import {openMiuIntro,changeTake,requestMiuDraft,undoIntroVoice,updateIntro,useIntroVoice,type IntroView} from '../../services/ai/miuIntroJourney';
import {Tap} from '../ui/Tap';
import {SheetModal} from '../ui/SheetModal';
import {MiuLearning} from './MiuLearning';
import {MiuSoundcheck} from './MiuSoundcheck';

type Props={vi:boolean;roles?:boolean;hasNotes?:boolean;disabled?:boolean};
const labels=(vi:boolean)=>(a:string,b:string)=>vi?a:b;

// The invitation never opens itself, and only lives in setup. A declined or
// finished sound check stays out of the hub; Roles remains its quiet way back.
export function MiuIntroDoor({vi,roles,hasNotes,disabled}:Props){
  const ui=useUi(),t=labels(vi),enabled=useAiDjEntries();
  const [state,set]=useState<{row?:IntroRecord}>();
  const [open,show]=useState(false);
  useEffect(()=>{
    let epoch=0;
    const refresh=()=>{
      const ticket=++epoch;
      void readMiuIntro().then(row=>{if(ticket===epoch)set({row});},()=>{if(ticket===epoch)set(undefined);});
    };
    refresh();const off=watchMiuIntro(refresh);
    return ()=>{++epoch;off();};
  },[]);
  const stage=state?.row?.body.stage;
  if(!enabled||(!open&&!roles&&(!state||stage==='accepted'||stage==='dismissed')))return null;
  const title=stage==='accepted'?t('Cách trò chuyện đã chọn','Your conversation style'):
    stage==='ready'?t('Xem tiếp bản Miu đã viết','Review Miu’s draft'):
    stage==='pending'?t('Kiểm tra lượt viết trước','Check the previous draft request'):
    stage==='sample'||stage==='local'||stage==='consent'?t('Tiếp tục làm quen với Miu','Continue getting to know Miu'):
    t('Miu thử trò chuyện theo ý bạn nhé?','Can Miu try your style?');
  return <>
    <Tap accessibilityRole="button" testID="miu-intro-open" disabled={disabled} accessibilityLabel={title}
      style={{flexDirection:'row',alignItems:'center',gap:11,minHeight:54,borderTopWidth:1,borderColor:ui.border,paddingVertical:10,opacity:disabled ? .55 : 1}}
      onPress={()=>show(true)}>
      <Ionicons name="musical-note-outline" color={T.gold} size={19}/>
      <View style={{flex:1,gap:3}}>
        <Text style={{fontSize:16,fontWeight:'600',color:ui.text}}>{title}</Text>
        <Text style={{fontSize:13,color:ui.text2}}>{stage==='pending'||stage==='ready'?
          t('Mở lại không gửi thêm yêu cầu.','Opening this sends no new request.'):
          t('Thử trên máy, không tốn token.','Try it on this device. No tokens needed.')}</Text>
      </View>
      <Ionicons name="chevron-forward" color={ui.text2} size={16}/>
    </Tap>
    {open&&<SheetModal visible title={t('Cùng Miu','With Miu')} wrapTitle closeLabel={t('Đóng và giữ bản nháp','Close and keep draft')} onClose={()=>show(false)}>
      <Studio vi={vi} hasNotes={hasNotes} close={()=>show(false)}/>
    </SheetModal>}
  </>;
}
function Studio({vi,hasNotes,close}:Props&{close:()=>void}){
  const ui=useUi(),t=labels(vi),{width,fontScale}=useWindowDimensions(),insets=useSafeAreaInsets();
  const {history}=useHolySic();
  const [view,set]=useState<IntroView>();
  const [busy,working]=useState<'opening'|'send'|'save'|'update'>();
  const [problem,notify]=useState(''),[stale,retired]=useState(false);
  const [editing,edit]=useState<string>(),[unsaved,keep]=useState<IntroDraft>();
  const [live,other]=useState(false),[previous,showPrevious]=useState(false),[editingSaved,restart]=useState(false);
  const [fresh,stamp]=useState(0),[menu,toggle]=useState(false);
  const controller=useRef<AbortController|null>(null),alive=useRef(true),lock=useRef(false);
  const scroll=useRef<ScrollView>(null);
  const jump=()=>requestAnimationFrame(()=>scroll.current?.scrollTo({y:0,animated:false}));
  const refresh=async()=>{
    const next=await openMiuIntro(vi);
    const pending=next.draft.stage==='pending'&&await introSending();
    if(!alive.current)return;
    set(next);other(pending);keep(undefined);edit(undefined);retired(false);restart(false);showPrevious(false);
  };
  const act=async(kind:NonNullable<typeof busy>,task:()=>Promise<void>)=>{
    if(lock.current)return;
    lock.current=true;working(kind);notify('');
    try{await task();}
    catch(error){
      if(!alive.current)return;
      const code=(error as {code?:string})?.code;
      if(code==='intro_changed'||kind==='opening'){
        retired(true);set(undefined);keep(undefined);edit(undefined);
        notify(t('Thiết lập đã đổi hoặc chưa đọc được. Mở lại để kiểm tra vai trò và nơi nhận.','Setup changed or is unavailable. Reopen to check the role and destination.'));
      }else if(kind==='send'){
        try{await refresh();}catch{retired(true);set(undefined);}
        const message=code==='unauthorized'?t('Hãy kiểm tra API key.','Check your API key.'):
          code==='provider_format_mismatch'?t('Kiểm tra định dạng API trong Kết nối & mô hình.','Check the API format in Connection & model.'):
          code==='context_too_small'?t('Cửa sổ ngữ cảnh quá nhỏ.','The context window is too small.'):
          code==='intro_preflight'?t('Chưa gửi. Miu không lưu được mốc để tiếp tục.','Not sent. Miu couldn’t save a checkpoint.'):
          code==='intro_active'?t('Một cửa sổ khác đang chờ bản viết.','Another window is waiting for the draft.'):
          code==='cancelled'?t('Đã dừng.','Stopped.'):t('Chưa nhận được bản viết.','No draft received.');
        notify(message);
      }else notify(t('Chưa lưu được. Giữ nguyên cửa sổ này và thử lại.','Not saved. Keep this window open and try again.'));
      jump();
    }finally{lock.current=false;controller.current=null;if(alive.current)working(undefined);}
  };
  useEffect(()=>{
    alive.current=true;
    void act('opening',refresh);
    const changed=()=>{
      if(lock.current)return;
      retired(true);keep(undefined);edit(undefined);set(undefined);
      notify(t('Thiết lập đã thay đổi ở nơi khác. Mở lại để xem bản mới nhất.','Setup changed elsewhere. Reopen to see the latest version.'));
    };
    const stop=watchMiuIntro(changed),roles=onDjRoleChange(changed);
    const off=onMixStorageEvent(e=>{
      if(!e.key||e.key==='@holysic/ai/custom_provider_v1'||e.key==='@holysic/ai/settings_v1')changed();
    });
    // An authorized generation can finish into its checkpoint after dismissal.
    // An explicit Stop, a revoked grant or an offline event cancels instead.
    return ()=>{alive.current=false;stop();roles();off();};
  },[vi]);
  const body={fontSize:15,lineHeight:22,color:ui.text} as const;
  const small={fontSize:14,lineHeight:20,color:ui.text2} as const;
  const h1={fontFamily:DISPLAY_SERIF,fontSize:width<350?25:29,color:ui.text,letterSpacing:-.5} as const;
  const rule={height:1,backgroundColor:ui.border,marginVertical:5};
  const action=(id:string,label:string,run:()=>void,primary=false,disabled=false)=>
    <Tap key={id} testID={'miu-intro-'+id} accessibilityRole="button" accessibilityLabel={label} onPress={run}
      disabled={disabled||!!busy} style={{minHeight:48,paddingHorizontal:primary?14:4,paddingVertical:9,alignItems:'center',
        justifyContent:'center',backgroundColor:primary?T.gold:'transparent',borderRadius:16,opacity:disabled||busy ? .58 : 1}}>
      <Text style={{fontSize:16,textAlign:'center',fontWeight:'600',color:primary?ui.bg:id==='dismiss'?ui.text2:T.gold}}>{label}</Text>
    </Tap>;
  const content=()=>{
    if(!view||stale)return busy==='opening'?<Text style={small}>{t('Đang mở…','Opening…')}</Text>:
      action('refresh',t('Mở lại','Reopen'),()=>void act('opening',refresh));
    const {draft,book,saved,name}=view;
    const current=activeRole(book,undefined,view.recipient);
    const hint=name&&vi?name+' ơi, ':name?name+', ':'';
    const apply=(style:string)=>void act('save',async()=>{
      const next=await useIntroVoice(view,style);
      set(next);edit(undefined);restart(false);stamp(v=>v+1);
      if(next.receiptMissing)notify(t('Đã lưu vai trò. Chỉ có thể hoàn tác nhanh trước khi đóng.','Role saved. Quick undo only available until you close.'));
      jump();
    });
    const choose=(take:Take,stage:'sample'|'local'|'consent'='sample')=>void act('update',async()=>{
      const next=await changeTake(view,take,stage);
      set({...next,saved:undefined});edit(undefined);showPrevious(false);stamp(v=>v+1);
      if(stage!==draft.stage)jump();
    });
    const dismiss=()=>void act('update',async()=>{await updateIntro(view,{stage:'dismissed'});close();});
    const send=()=>void act('send',async()=>{
      const owner=new AbortController();controller.current=owner;jump();
      const res=await requestMiuDraft(view,owner);
      if(!alive.current)return;
      set(res.view);keep(res.unsaved);showPrevious(false);stamp(v=>v+1);jump();
    });
    const done=!!saved&&!editingSaved;
    const remote=unsaved??draft;
    const ready=remote.stage==='ready';
    const audition=remote.stage==='sample';
    const sending=busy==='send'||live;
    const review=remote.stage==='consent'||remote.stage==='pending';
    const brief=introBrief(draft);
    const topics:readonly [Focus,string,React.ComponentProps<typeof Ionicons>['name']][]=[
      ['song',t('Một bài','One song'),'musical-note-outline'],['album',t('Trọn album','Full album'),'disc-outline'],
      ['lyrics',t('Lời bài hát','Lyrics'),'text-outline'],['discover',t('Khám phá','Discovery'),'compass-outline'],
    ];
    const topic=topics.find(([id])=>id===draft.focus)!;
    const sample=()=>{
      const heading=hint+(name?t('thử nhịp này nhé?','how does this feel?'):t('Thử nhịp này nhé?','How does this feel?'));
      const reason=book.roles.length?t('Vai trò của bạn vẫn còn. Miu thử một cách khác nhé?','Your roles are still here. Try a different approach?'):
        hasNotes?t('Ghi chú bạn đã lưu vẫn ở đây. Mình chỉ thử cách trò chuyện thôi.','Your notes are safe. This is just a conversation sample.'):
        view.showHistory&&history.length?t('Thử cách Miu gợi nhạc trước. Lịch sử nghe không gửi đi trong bước này.','Try a recommendation style. This step sends no listening history.'):
        view.prefs.playerStyle==='TYPOGRAPHY'&&draft.focus==='lyrics'?
          t('Bạn chọn kiểu phát nổi bật lời bài hát. Mình thử bắt đầu từ câu chữ nhé?','Your player puts words up front. Shall we start with the lyrics?'):
        view.prefs.startTab==='search'&&draft.focus==='discover'?
          t('Bạn chọn mở Tìm kiếm trước. Miu thử bắt đầu bằng một khám phá mới nhé?','You start in Search. How about a little discovery?'):
          t('Chọn cách Miu gợi nhạc. Thử ngay trên máy, không gửi gì đi.','Try how Miu suggests music. This example stays on your device.');
      return <>
        <Text accessibilityRole="header" style={h1}>{heading}</Text>
        <Text style={small}>{reason}</Text>
        <View style={{gap:11,paddingVertical:8}}>
          <Text style={[small,{fontStyle:'italic',alignSelf:'flex-end'}]}>{t('“Tối nay nghe gì nhỉ?”','“What should we play tonight?”')}</Text>
          <Text style={[body,{fontSize:18,lineHeight:26}]} accessibilityLiveRegion="polite" testID="miu-intro-sample">{introSample(draft)}</Text>
        </View>
        <View style={{flexDirection:width<310||fontScale>1.4?'column':'row',gap:3,backgroundColor:ui.field,borderRadius:15,padding:4}}>
          {(['short','story'] as const).map(value=>{
            const selected=draft.rhythm===value,label=value==='short'?t('Ngắn gọn','Keep it short'):t('Kể thêm','Tell me more');
            return <Tap key={value} testID={'miu-intro-'+value} accessibilityRole="button" accessibilityState={{selected}}
              accessibilityLabel={label} disabled={!!busy} onPress={()=>{if(!selected)choose({...draft,rhythm:value});}}
              style={{minHeight:44,padding:6,flexGrow:1,flexBasis:width<310||fontScale>1.4?'auto':0,
                justifyContent:'center',alignItems:'center',borderRadius:11,backgroundColor:selected?ui.text:'transparent'}}>
              <Text style={{fontSize:15,fontWeight:'600',color:selected?ui.bg:ui.text}}>{label}</Text>
            </Tap>;
          })}
        </View>
        <Tap testID="miu-intro-focus" accessibilityRole="button" accessibilityState={{expanded:menu}}
          onPress={()=>toggle(!menu)} style={{flexDirection:'row',alignItems:'center',gap:9,minHeight:47,paddingHorizontal:5}}>
          <Ionicons name={topic[2]} color={T.gold} size={20}/>
          <Text style={[small,{flex:1}]}>{t('Gợi ý trước','Suggest first')}</Text>
          <Text style={[body,{fontWeight:'600',flexShrink:1}]}>{topic[1]}</Text>
          <Ionicons name={menu?'chevron-up':'chevron-down'} size={17} color={ui.text2}/>
        </Tap>
        {menu&&<View style={{borderTopWidth:1,borderColor:ui.border,paddingHorizontal:6}}>
          {topics.map(([id,label,icon])=><Tap key={id} testID={'miu-intro-'+id} accessibilityRole="button"
            accessibilityLabel={label} accessibilityState={{selected:id===draft.focus}} disabled={!!busy}
            onPress={()=>{toggle(false);if(id!==draft.focus)choose({...draft,focus:id});}}
            style={{minHeight:48,flexDirection:'row',alignItems:'center',gap:10,paddingVertical:5}}>
            <Ionicons name={icon} size={18} color={ui.icon}/><Text style={[body,{flex:1}]}>{label}</Text>
            {id===draft.focus&&<Ionicons name="checkmark" size={20} color={T.gold}/>}
          </Tap>)}
        </View>}
        {action('local',t('Xem vai trò trên máy','Preview local role'),()=>choose(draft,'local'),true)}
        {action('review',t('Nhờ AI viết riêng…','Ask AI to customize…'),()=>choose(draft,'consent'))}
      </>;
    };
    const destination=<View style={{gap:2}}>
      <Text selectable style={[body,{fontWeight:'600'}]} testID="miu-intro-model">{view.model}</Text>
      <Text selectable style={small} testID="miu-intro-receiver">{view.where}</Text>
    </View>;
    const quote=(value:string)=><Text style={[body,{borderLeftWidth:2,borderColor:T.gold,paddingLeft:13}]} selectable>{value}</Text>;
    const label=done?t('Miu đã sẵn sàng','Miu is ready'):sending?t('Miu đang viết…','Miu is writing…'):ready?t('Bản Miu viết cho bạn','Miu’s draft for you'):
      review?t('Nhờ Miu viết riêng?','Ask Miu to write a custom version?'):!audition?t('Giọng của Miu','Miu’s voice'):'';
    return <>
      <View style={{alignItems:'center'}}>
        <MiuSoundcheck focus={draft.focus} wide={width>=350} saved={done} stamp={[fresh,draft.stage,draft.focus,sending,done].join(':')}/>
      </View>
      {!!label&&<Text accessibilityLiveRegion="polite" accessibilityRole="header" style={h1}>{label}</Text>}
      {view.stale&&<Text style={{...small,color:ui.danger}}>{view.uncertain?
        t('Thiết lập đã đổi. Lượt trước có thể đã tốn token. Không tự gửi lại.','Setup changed. The previous request may have used tokens. No automatic retry.'):
        t('Thiết lập đã đổi. Bản trước không được chuyển sang đây.','Setup changed. The previous draft was not brought over.')}</Text>}
      {done?<>
        <Text style={body}>{t('Đã lưu vai trò “','Saved “')+current?.name+t('” làm mặc định. Chat có vai trò riêng vẫn giữ nguyên.','” as default. Chats with a separate role are unchanged.')}</Text>
        {current&&quote(current.style)}
        <Text style={small}>{view.sharesName?t('Chat có quyền dùng tên bạn đã chọn.','Chat can use your chosen name.'):
          t('Tên trong lời chào không được gửi kèm vai trò.','Your greeting name is not part of this role.')}</Text>
        <View style={rule}/>
        <MiuLearning vi={vi} compact/>
        {action('finish',t('Xong','Done'),close,true)}
        {action('undo',t('Hoàn tác vai trò','Undo role'),()=>void act('save',async()=>{
          await undoIntroVoice(view);await refresh();notify(t('Đã hoàn tác.','Undone.'));jump();
        }))}
        {action('again',t('Thử cách khác','Try another style'),()=>{restart(true);jump();})}
      </>:sending?<>
        <Text style={body}>{live?t('Lượt viết đang chạy ở một cửa sổ khác.','Another window is waiting for this draft.'):
          t('Bạn có thể đóng màn hình này. Khi nhận được, bản nháp sẽ được giữ trên máy.','You can close this screen. A completed draft will be kept on this device.')}</Text>
        {destination}
        {live?action('refresh',t('Kiểm tra lại','Refresh'),()=>void act('opening',refresh)):
          <Tap testID="miu-intro-stop" accessibilityRole="button" onPress={()=>controller.current?.abort()} style={{minHeight:46,justifyContent:'center'}}>
            <Text style={{color:T.gold,fontWeight:'600'}}>{t('Dừng','Stop')}</Text></Tap>}
      </>:review?<>
        <Text style={body}>{t('Gửi đúng lời nhờ dưới đây một lần để viết vai trò. Có thể tốn token.','Send this brief once to draft a role. This may use tokens.')}</Text>
        {destination}
        {quote(brief)}
        <Text style={small}>{t('Không gửi tên, lịch sử nghe, ghi chú, vai trò cũ hay nội dung trò chuyện.','No name, listening history, notes, previous role or messages.')}</Text>
        {draft.stage==='pending'&&<Text style={{...body,fontWeight:'600'}}>{t('Lượt trước chưa có kết quả đã lưu và có thể đã tính token. Gửi lại sẽ là một lượt mới.','No saved result from the last request. It may have been billed. Retrying is a new request.')}</Text>}
        {action('send',draft.stage==='pending'?t('Gửi lại một lần','Retry once'):t('Gửi một lần','Send once'),send,true)}
        {action('back',t('Không gửi, quay lại','Go back without sending'),()=>choose(draft))}
      </>:audition?sample():<>
        {ready?<><Text style={small}>{t('Chưa dùng trong Chat. Đọc và sửa trước khi chọn.','Not in Chat yet. Read and edit before applying.')}</Text>
          {quote(remote.style!)}
          {action('compare',previous?t('Ẩn bản ban đầu','Hide original'):t('So với lời nhờ ban đầu','Compare with original brief'),()=>showPrevious(!previous))}
          {previous&&quote(brief)}
          {unsaved&&<>
            <Text style={{...body,color:ui.danger}}>{t('Đã nhận bản viết nhưng chưa lưu được. Đừng đóng trang.','Draft received, but not saved. Keep this open.')}</Text>
            {action('retry-storage',t('Lưu lại bản nháp, không gửi lại','Retry saving without sending'),()=>void act('save',async()=>{
              const next=await updateIntro(view,unsaved);set(next);keep(undefined);
            }),true)}
          </>}</>:null}
        {!unsaved&&<>
          <View style={rule}/>
          {!ready&&<Text style={small}>{t('Vai trò sẽ dùng trong Chat','What Chat will use')}</Text>}
          {editing!==undefined?<TextInput multiline testID="miu-intro-text" value={editing} onChangeText={edit}
            accessibilityLabel={t('Sửa vai trò','Edit role')} editable={!busy} maxLength={ROLE_STYLE_LIMIT}
            style={{...body,fontSize:16,minHeight:116,padding:13,borderColor:ui.borderStrong,borderWidth:1,borderRadius:12,textAlignVertical:'top'}}/>:
            !ready?quote(brief):null}
          {editing!==undefined&&validRoleStyle(editing)&&<Text style={small}>{t('Chỉnh sửa chưa lưu. Khi đóng, Miu chỉ giữ bản gốc.','Unsaved edits. Closing keeps the original draft only.')}</Text>}
          {editing!==undefined&&!validRoleStyle(editing)&&<Text style={{...small,color:ui.danger}}>{t('Nhập lời nhắn hợp lệ, không chứa khóa bí mật.','Use nonempty wording without keys or secrets.')}</Text>}
          {current&&<Text style={small}>{t('Thay mặc định “','Replaces “')+current.name+t('”. Vai trò cũ vẫn được giữ.','” as default. The old role stays in your library.')}</Text>}
          <Text style={small}>{t('Lưu trên máy. Khi bạn nhắn trong Chat dùng mặc định, vai trò sẽ gửi kèm đến:','Saved on this device. When you message a chat using the default, this wording goes to:')}</Text>
          {destination}
          {action('apply',t('Dùng làm mặc định','Use as default'),()=>apply(editing??remote.style??brief),true,editing!==undefined&&!validRoleStyle(editing))}
          {editing===undefined?<>
            {action('edit',t('Tự sửa lời nhắn','Edit wording'),()=>edit(remote.style??brief))}
            {action('back',ready?t('Bỏ bản viết, chọn lại','Discard draft and start over'):t('Chọn lại','Change the sample'),()=>choose(draft))}
          </>:action('cancel-edit',t('Huỷ sửa','Cancel edit'),()=>edit(undefined))}
        </>}
      </>}
      {!done&&!sending&&!ready&&editing===undefined&&action('dismiss',audition?t('Để sau','Not now'):t('Bỏ qua và xoá bản nháp','Skip and discard draft'),dismiss)}
    </>;
  };
  return <ScrollView testID="miu-intro-sheet" ref={scroll} keyboardShouldPersistTaps="handled"
    automaticallyAdjustKeyboardInsets keyboardDismissMode={Platform.OS==='web'?'none':'on-drag'}
    contentContainerStyle={{paddingHorizontal:width<350?16:23,paddingTop:8,gap:10,paddingBottom:24+insets.bottom,width:'100%',maxWidth:540,alignSelf:'center'}}>
    {!!problem&&<Text accessibilityRole="alert" style={{...body,color:ui.danger}}>{problem}</Text>}
    {content()}
  </ScrollView>;
}
