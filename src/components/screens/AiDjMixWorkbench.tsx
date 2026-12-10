// Recipes retain criteria, not a transcript or a frozen mix. This surface owns no network
// effect: every transfer is an explicit press, scoped by the stage and grant displayed.
import React,{useCallback,useEffect,useRef,useState} from 'react';
import {AppState,ScrollView,Text,TextInput,View} from 'react-native';
import {SheetModal} from '../ui/SheetModal';
import {Tap} from '../ui/Tap';
import {T as UI,themedSheet} from '../../theme/ui';
import {MIX_VIBES,type MixCriteria,type MixRecipe,type MixWorkspace} from '../../services/ai-dj/mixWorkspace';
import {mixWorkbench as api} from '../../services/ai-dj/mixWorkbench';

type Grant=Awaited<ReturnType<typeof api.grant>>;
const DEFAULT:MixCriteria={vibe:'jazz',count:4};
const VIBE_VI:Record<MixCriteria['vibe'],string>={jazz:'Jazz',acoustic:'Acoustic',ambient:'Ambient',classical:'Cổ điển',electronic:'Điện tử',soul:'Soul'};
const COUNTS=[3,4,5,6,7,8] as const;
const MINUTES=[undefined,10,15,20,30] as const;
type Selection=Pick<MixRecipe,'id'|'revision'>;
type Confirm={kind:'discard'|'delete';id:string;revision:string};
function Action({id,text,onPress,disabled=false,selected=false,primary=false,danger=false}:{id?:string;text:string;onPress:()=>void;disabled?:boolean;selected?:boolean;primary?:boolean;danger?:boolean}){
  return <Tap testID={id} accessibilityRole="button" accessibilityState={{disabled,selected}} disabled={disabled} onPress={onPress}
    style={[s.action,selected&&s.selected,primary&&s.primary,disabled&&{opacity:.42}]}>
    <Text style={[s.btn,selected&&{color:UI.gold},primary&&{color:UI.inv},danger&&{color:UI.danger}]}>{text}</Text></Tap>;
}
export function AiDjMixWorkbench({vi,onClose,onOpenSettings}:{vi:boolean;onClose:()=>void;onOpenSettings:()=>void}){
  const t=(a:string,b:string)=>vi?a:b;
  const [ws,setWs]=useState<Awaited<ReturnType<typeof api.read>>>();const [grant,setGrant]=useState<Grant>();
  const [name,setName]=useState(''),[criteria,setCriteria]=useState<MixCriteria>(DEFAULT);
  const [using,setUsing]=useState<Selection>(),[editing,setEditing]=useState<Selection>();
  const [confirm,setConfirm]=useState<Confirm>(),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const scroll=useRef<ScrollView>(null), formY=useRef(0);
  const [expanded,setExpanded]=useState(false);
  const [unreadable,setUnreadable]=useState(false),[pinPreview,setPinPreview]=useState(false);
  const cancelledHere=useRef(false);
  const [running,setRunning]=useState(()=>api.running());
  const live=useRef(true),refreshSeq=useRef(0),op=useRef<AbortController|null>(null);
  const refresh=useCallback(async()=>{
    const seq=++refreshSeq.current; if(live.current)setRunning(api.running());
    const [store,auth]=await Promise.allSettled([api.read(),api.grant()]);
    if(!live.current||seq!==refreshSeq.current)return;
    setGrant(auth.status==='fulfilled'?auth.value:undefined);
    setUnreadable(store.status!=='fulfilled');
    setWs(store.status==='fulfilled'?store.value:undefined);
  },[]);
  const leave=()=>{live.current=false;++refreshSeq.current;};
  useEffect(()=>{
    live.current=true;void refresh();const off=api.subscribe(()=>void refresh());
    const sub=AppState.addEventListener('change',v=>{if(v==='active')void refresh();});
    return ()=>{leave();off();sub.remove();};
  },[refresh]);
  const close=()=>{leave();onClose();};
  const work=async(run:(signal:AbortSignal)=>Promise<unknown>,success:string,kind:'local'|'generate'|'save',done?:()=>void)=>{
    if(op.current||!live.current)return;cancelledHere.current=false;
    const ctl=new AbortController();op.current=ctl;setBusy(true);setNotice('');setConfirm(undefined);
    try{await run(ctl.signal);if(live.current&&!ctl.signal.aborted){setNotice(success);done?.();}}
    catch{if(live.current&&!ctl.signal.aborted&&!cancelledHere.current)setNotice(kind==='local'
      ?t('Không lưu được thay đổi. Kiểm tra tên, giới hạn và phiên bản đang mở rồi thử lại.','Change not saved. Check the name, limits and current version before trying again.')
      :kind==='save'?t('Chưa xác nhận được thao tác lưu. Kiểm tra bản nháp và Thư viện trước khi thử lại.','Save could not be confirmed. Check the draft and your Library before retrying.')
      :t('Chưa hoàn tất. Kiểm tra kết nối và quyền; nếu có bản nháp, bạn có thể tiếp tục bước còn lại.','Not finished. Check the connection and permissions, then continue the remaining draft step if available.'));}
    finally{if(op.current===ctl)op.current=null;if(live.current){await refresh();if(live.current)setBusy(false);}}
  };
  const job=ws?.job,recipes=ws?.recipes??[];
  const selected=using&&recipes.find(x=>x.id===using.id&&x.revision===using.revision);
  const stale=(!!using&&!selected)||!!editing&&!recipes.some(x=>x.id===editing.id&&x.revision===editing.revision);
  const validJob=!!job&&!!grant&&job.recipient===grant.recipient&&job.grantStamp===grant.stamp;
  const [now,setNow]=useState(Date.now());
  useEffect(()=>{if(!job?.busyUntil||job.busyUntil<=Date.now())return;const timer=setTimeout(()=>{setNow(Date.now());void refresh();},job.busyUntil-Date.now()+30);return()=>clearTimeout(timer);},[job?.busyUntil,refresh]);
  useEffect(()=>{if(!job)return;const timer=setTimeout(()=>void refresh(),Math.max(0,job.expiresAt-Date.now())+30);return()=>clearTimeout(timer);},[job?.id,job?.expiresAt,refresh]);
  const leased=!!job?.busyUntil&&job.busyUntil>Math.max(Date.now(),now);
  const resetForm=()=>{setName('');setUsing(undefined);setEditing(undefined);setCriteria(DEFAULT);setPinPreview(false);};
  const choose=(r:MixRecipe,edit:boolean)=>{setCriteria({...r.criteria});setName(r.name);setEditing(edit?r:undefined);setUsing(edit?undefined:r);setConfirm(undefined);setNotice('');setPinPreview(false);requestAnimationFrame(()=>scroll.current?.scrollTo({y:formY.current,animated:true}));};
  const vibeLabel=(v:MixCriteria['vibe'])=>vi?VIBE_VI[v]:v[0].toUpperCase()+v.slice(1);
  const criteriaLabel=(c:MixCriteria)=>vibeLabel(c.vibe)+' · '+c.count+t(' bài',' tracks')+(c.minutes?' · '+c.minutes+t(' phút',' min'):'');
  const chosen=job?.stage==='ready'?job.chosenIds.map(id=>job.candidates.find(c=>c.id===id)):undefined;
  const knownSeconds=chosen?.reduce((sum,c)=>sum+(c?.durationSec??0),0)??0;
  const missing=chosen?.filter(c=>!c?.durationSec).length??0;
  const totalLabel=Math.floor(knownSeconds/60)+':'+String(Math.floor(knownSeconds%60)).padStart(2,'0');
  const recipePin=(c:MixCriteria)=>void work(()=>api.pin(name,c),t('Đã ghim công thức trên máy.','Recipe pinned on this device.'),'local',resetForm);
  const nameInput=<TextInput testID="mix-recipe-name" accessibilityLabel={t('Tên công thức trên máy','Local recipe name')} placeholder={t('Tên công thức (chỉ trên máy)','Recipe name (device only)')} value={name}
    onChangeText={setName} maxLength={48} editable={!busy} placeholderTextColor={UI.text3} style={s.input}/>;
  return <SheetModal visible title={t('Công thức & bản mix nháp','Mix recipes & drafts')} closeLabel={t('Đóng','Close')} onClose={close}>
    <ScrollView ref={scroll} testID="mix-workbench" keyboardShouldPersistTaps="handled" contentContainerStyle={s.page}>
      {running&&<View style={s.box} testID="mix-running"><Text style={s.text}>{t('DJ đang làm việc. Bạn có thể đóng cửa sổ này và dùng phần khác của ứng dụng.','DJ is working. You can close this panel and use another part of the app.')}</Text>
        <Action id="mix-stop" text={t('Dừng lượt đang chạy','Stop current run')} onPress={()=>{cancelledHere.current=true;api.stop();setNotice(t('Đã yêu cầu dừng. Kiểm tra bước còn lại ở bản nháp.','Stop requested. Check the draft for its remaining step.'));}}/></View>}
      {!!notice&&<Text accessibilityLiveRegion="polite" style={s.notice}>{notice}</Text>}
      {ws?.unavailableDraft&&<View testID="mix-withheld" style={s.box}>
        <Text style={s.text}>{ws.blocked?t('Bản nháp có bài không còn hợp lệ. Chưa gửi hay lưu gì.','A track in this draft is no longer eligible. Nothing was sent or saved.'):t('Chưa xác minh được quyền hoặc dữ liệu trên máy. Bản nháp được giữ lại và ẩn nội dung.','Authorization or device data could not be verified. The draft is preserved; its contents are hidden.')}</Text>
        <Action id="mix-recheck" text={t('Kiểm tra lại','Check again')} onPress={()=>void refresh()}/>
        {confirm?.kind==='discard'&&confirm.id===ws.unavailableDraft.id?
          <Action id="mix-confirm-discard" danger text={t('Xác nhận bỏ bản nháp','Confirm discard draft')} onPress={()=>void work(()=>api.discard(ws.unavailableDraft!),t('Đã bỏ bản nháp.','Draft discarded.'),'local',resetForm)}/>:
          <Action id="mix-discard" danger text={t('Bỏ bản nháp','Discard draft')} onPress={()=>setConfirm({kind:'discard',...ws.unavailableDraft!})}/>}
      </View>}
      {unreadable?<View style={s.box}><Text style={s.text}>{t('Không mở được bộ nhớ an toàn. Chưa chạy hay lưu gì.','Secure local storage is unavailable. Nothing was started or saved.')}</Text>
        <Action text={t('Đọc lại trên máy','Reload local data')} onPress={()=>void refresh()}/></View>:!ws?<Text style={s.text}>{t('Đang đọc trên máy…','Reading this device…')}</Text>:<>
      {job&&<View style={s.box} testID={'mix-job-'+job.stage}>
        <Text style={s.kicker}>{t('BẢN MIX NHÁP · TRÊN MÁY','MIX DRAFT · ON THIS DEVICE')}</Text>
        <Text style={s.title}>{criteriaLabel(job.criteria)}</Text>
        <Text style={s.text}>{job.stage==='saving'?t('Playlist này có thể đã được lưu. Hãy kiểm tra Thư viện. Không chạy lại thao tác lưu.','This playlist may already have been saved. Check your Library. The save cannot be replayed.')
          :job.stage==='collecting'?t('1/3 · Tìm bài công khai trên iTunes Việt Nam.','1/3 · Collect public tracks from iTunes Vietnam.')
          :job.stage==='ranking'?t('2/3 · Đã giữ các bài tìm được. Bước còn lại: nhờ AI chọn và xếp thứ tự.','2/3 · Catalogue results retained. Remaining step: ask AI to select and order tracks.')
          :t('3/3 · Danh sách đã sẵn sàng để duyệt. Chưa phát hoặc lưu.','3/3 · Shortlist ready for review. Not played or saved.')}</Text>
        <Text style={s.meta}>{t('Nơi nhận đã duyệt: ','Reviewed endpoint: ')}{job.recipient}</Text>
        {job.stage!=='saving'&&job.candidates.length>0&&<View style={s.rows}>{(job.stage==='ready'?job.chosenIds.map(id=>job.candidates.find(x=>x.id===id)).filter((x):x is NonNullable<typeof x>=>!!x):expanded?job.candidates:job.candidates.slice(0,3)).map((x,i)=>
          <Text key={x.id} style={s.track}>{i+1}. {x.title} · {x.artist}</Text>)}</View>}
        {job.stage==='ranking'&&job.candidates.length>3&&<Action text={expanded?t('Thu gọn','Show fewer'):t('Xem đủ '+job.candidates.length+' bài đã tìm','Show all '+job.candidates.length+' retained tracks')} onPress={()=>setExpanded(!expanded)}/>}
        {chosen&&job.criteria.minutes&&<Text testID="mix-duration-review" style={s.meta}>{t('Mục tiêu: ','Target: ')}{job.criteria.minutes}{t(' phút · Đã xác minh: ',' min · Verified: ')}{totalLabel}{missing?t(' · Chưa biết thời lượng của '+missing+' bài; không thể kết luận đạt mục tiêu.',' · '+missing+(missing===1?' track has an unknown duration; target not confirmed.':' tracks have unknown durations; target not confirmed.')):t(' · Chênh lệch: ',' · Difference: ')+(knownSeconds>=job.criteria.minutes*60?'+':'−')+Math.floor(Math.abs(knownSeconds-job.criteria.minutes*60)/60)+':'+String(Math.floor(Math.abs(knownSeconds-job.criteria.minutes*60)%60)).padStart(2,'0')}</Text>}
        {!validJob&&<Text style={s.notice}>{t('Quyền hoặc nơi nhận đã thay đổi. Bản nháp này không được gửi hay lưu.','Permission or recipient changed. This draft cannot be sent or saved.')}</Text>}
        {leased&&!busy&&!running&&<Text style={s.meta}>{t('Bước này đang do một phiên khác giữ. Chờ hết thời gian khoá trước khi tiếp tục.','Another session holds this step. Wait for its lease before continuing.')}</Text>}
        {job.stage!=='saving'&&<Text style={s.meta}>{job.stage==='ready'?t('Khi lưu, iTunes Việt Nam nhận mã công khai của đúng những bài đã chọn để kiểm tra lại. Sau đó mới tạo một playlist trên máy.','Save checks only these public track IDs with iTunes Vietnam, then creates one local playlist.')
          :job.stage==='collecting'?t('Tiếp tục gửi thể loại đến iTunes Việt Nam, rồi gửi tiêu chí và các lựa chọn công khai đến nơi nhận đã duyệt.','Continue sends the genre to iTunes Vietnam, then criteria and public candidates to the reviewed endpoint.')
          :t('Tiếp tục chỉ gửi tiêu chí, vị trí, tên bài, nghệ sĩ và thời lượng nếu có đến nơi nhận đã duyệt. Không tìm lại danh mục.','Continue sends only criteria, positions, titles, artists and available durations to the reviewed endpoint. No repeated catalogue search.')}</Text>}
        {job.stage==='saving'?null:job.stage==='ready'?<Action id="mix-save" primary text={t('Lưu playlist đã duyệt','Save reviewed playlist')} disabled={busy||running||leased||!validJob}
          onPress={()=>void work(sig=>api.save(job,sig),t('Đã lưu playlist vào Thư viện.','Playlist saved to your Library.'),'save')}/>
          :<Action id="mix-resume" primary text={t('Tiếp tục bước còn lại','Continue remaining step')} disabled={busy||running||leased||!validJob}
            onPress={()=>void work(sig=>api.resume(job,sig),t('Danh sách đã sẵn sàng để duyệt.','Shortlist ready for review.'),'generate')}/>}
        <Text style={s.meta}>{t('Có thể chuyển màn hình trong lúc DJ làm việc. Nếu ứng dụng bị tắt hoặc lượt chạy gián đoạn, bản nháp được giữ tối đa 24 giờ và không tự chạy lại.','You can switch screens while DJ works. If the app is closed or interrupted, the draft stays for up to 24 hours and will not retry automatically.')}</Text>
        {job.stage==='ready'&&(pinPreview?<>{nameInput}<Action id="mix-pin" text={t('Ghim công thức','Pin recipe')} disabled={!name.trim()||busy} onPress={()=>recipePin(job.criteria)}/></>:
          <Action text={t('Ghim tiêu chí thành công thức','Pin these criteria as a recipe')} disabled={busy} onPress={()=>{setName('');setEditing(undefined);setPinPreview(true);}}/>)}
        {confirm?.kind==='discard'&&confirm.id===job.id&&confirm.revision===job.revision?
          <View style={s.wrap}><Action id="mix-confirm-discard" danger text={t('Xác nhận bỏ bản nháp','Confirm discard draft')} onPress={()=>void work(()=>api.discard(job),t('Đã bỏ bản nháp.','Draft discarded.'),'local',resetForm)}/>
          <Action text={t('Giữ lại','Keep draft')} onPress={()=>setConfirm(undefined)}/></View>:
          <Action id="mix-discard" danger text={t('Bỏ bản nháp','Discard draft')} disabled={busy||running} onPress={()=>setConfirm({kind:'discard',id:job.id,revision:job.revision})}/>}
      </View>}
      {((!job&&!ws?.unavailableDraft)||editing)&&<View onLayout={e=>{formY.current=e.nativeEvent.layout.y;}} style={s.box}><Text style={s.kicker}>{t('MIX MỚI','NEW MIX')}</Text>
        <Text style={s.title}>{editing?t('Sửa công thức','Edit recipe'):selected?selected.name:t('Chọn tiêu chí nhạc','Choose music criteria')}</Text>
        <Text style={s.text}>{t('Chỉ dùng danh mục iTunes Việt Nam. Không dùng thư viện, lịch sử nghe hoặc hội thoại của bạn.','Uses only the iTunes Vietnam catalogue, not your library, listening history or chats.')}</Text>
        <View style={s.wrap}>{MIX_VIBES.map(v=><Action key={v} id={'mix-vibe-'+v} text={vibeLabel(v)} selected={v===criteria.vibe} disabled={busy} onPress={()=>{setCriteria({...criteria,vibe:v});setUsing(undefined);}}/>)}</View>
        <Text style={s.label}>{t('Số bài muốn chọn','Requested track count')}</Text>
        <View style={s.wrap}>{COUNTS.map(count=><Action key={count} id={'mix-count-'+count} text={String(count)} selected={count===criteria.count} disabled={busy} onPress={()=>{setCriteria({...criteria,count});setUsing(undefined);}}/>)}</View>
        <Text style={s.label}>{t('Mục tiêu thời lượng (không bắt buộc)','Duration target (optional)')}</Text>
        <View style={s.wrap}>{MINUTES.map(minutes=><Action key={minutes??0} id={'mix-minutes-'+(minutes??'none')}
          text={minutes?minutes+t(' phút',' min'):t('Không đặt','No target')} selected={minutes===criteria.minutes} disabled={busy}
          onPress={()=>{const {minutes:_,...rest}=criteria;setCriteria(minutes?{...rest,minutes}:rest);setUsing(undefined);}}/>)}</View>
        {!selected&&nameInput}<View style={s.wrap}>{editing?<Action id="mix-edit-save" text={t('Lưu thay đổi','Save changes')} disabled={busy||stale||!name.trim()}
          onPress={()=>void work(()=>api.edit(editing.id,editing.revision,name,criteria),t('Đã cập nhật công thức.','Recipe updated.'),'local',resetForm)}/>:
          !selected&&<Action id="mix-pin" text={t('Ghim công thức','Pin recipe')} disabled={busy||!name.trim()} onPress={()=>recipePin(criteria)}/>}
          {(editing||using)&&<Action text={t('Bỏ chọn','Clear selection')} disabled={busy} onPress={resetForm}/>}</View>
        {!editing&&<>
          <Text style={s.label}>{t('Khi tạo bản nghe thử','When you create the preview')}</Text>
          <Text style={s.meta}>{t('iTunes Việt Nam nhận từ khoá: ','iTunes Vietnam receives the search term: ')}{criteria.vibe}{'. '}
          {t('Nơi nhận AI: ','AI recipient: ')}{grant?.recipient??t('chưa được cấp quyền','not authorized')}{'. '}
          {t('Gửi thể loại','Send genre')} {criteria.vibe}, {t('số bài','count')} {criteria.count}{criteria.minutes?t(', mục tiêu '+criteria.minutes+' phút (không bảo đảm)',', target '+criteria.minutes+' minutes (not guaranteed)'):''}{t(', cùng vị trí, tên bài, nghệ sĩ và thời lượng công khai nếu có. Tên công thức không được gửi.',', plus public positions, titles, artists and available durations. The recipe name is never sent.')}</Text>
          <Text style={s.meta}>{t('Nút bên dưới bắt đầu một lượt tìm mới và giữ bản nháp trên máy tối đa 24 giờ. Kết quả có thể trùng lượt trước. Không tự phát hoặc lưu playlist.','The button below starts a fresh search and keeps a local draft for up to 24 hours. Results may overlap an earlier run. No automatic playback or playlist save.')}</Text>
          <Action id="mix-start" primary text={t('Tạo bản nghe thử','Create mix preview')} disabled={busy||running||!grant||stale}
            onPress={()=>{if(grant)void work(sig=>api.start(criteria,grant,sig,using),t('Danh sách đã sẵn sàng để duyệt.','Shortlist ready for review.'),'generate',resetForm);}}/>
          {!grant&&<Action text={t('Mở cài đặt AI & quyền','Open AI & Privacy settings')} onPress={()=>{leave();onOpenSettings();}}/>}
        </>}
        {stale&&<Text style={s.notice}>{t('Công thức đã thay đổi ở nơi khác. Hãy chọn lại.','This recipe changed elsewhere. Select it again.')}</Text>}
      </View>}
      <View style={s.box}><Text style={s.kicker}>{t('CÔNG THỨC ĐÃ GHIM','PINNED RECIPES')}</Text>
        {!recipes.length?<Text style={s.meta}>{t('Chưa ghim công thức nào. Ghim sẽ giữ tiêu chí, không giữ một playlist cũ.','No pinned recipes yet. Pinning keeps the criteria, not a previous playlist.')}</Text>:recipes.map(r=><View testID={'mix-recipe-'+r.id} key={r.id} style={s.recipe}>
          <Text style={s.label}>{r.name}</Text><Text style={s.meta}>{criteriaLabel(r.criteria)}</Text>
          <View style={s.wrap}>{!job&&<Action text={t('Dùng công thức','Use recipe')} disabled={busy} onPress={()=>choose(r,false)}/>}
          <Action text={t('Sửa công thức','Edit recipe')} disabled={busy} onPress={()=>choose(r,true)}/>
          <Action text={t('Xoá công thức','Delete recipe')} disabled={busy} onPress={()=>setConfirm({kind:'delete',id:r.id,revision:r.revision})}/></View>
          {confirm?.kind==='delete'&&confirm.id===r.id&&confirm.revision===r.revision&&<View style={s.wrap}>
            <Action id="mix-confirm-delete" danger text={t('Xác nhận xoá công thức','Confirm delete recipe')} onPress={()=>void work(()=>api.deleteRecipe(r.id,r.revision),t('Đã xoá công thức.','Recipe deleted.'),'local',()=>{if(editing?.id===r.id||using?.id===r.id)resetForm();})}/>
            <Action text={t('Giữ lại','Keep recipe')} onPress={()=>setConfirm(undefined)}/></View>}
        </View>)}
      </View></>}
    </ScrollView></SheetModal>;
}
const s=themedSheet(()=>({
  page:{padding:16,paddingBottom:60,gap:14},box:{padding:15,gap:10,borderRadius:16,borderWidth:1,borderColor:UI.fg(.14),backgroundColor:UI.bg2},
  title:{color:UI.text,fontWeight:'700',fontSize:20},kicker:{color:UI.gold,fontSize:11,fontWeight:'700',letterSpacing:1.1},label:{color:UI.text,fontSize:15,fontWeight:'600'},
  text:{color:UI.text,fontSize:14,lineHeight:21},meta:{color:UI.text2,fontSize:13,lineHeight:19},notice:{color:UI.text,fontSize:14,lineHeight:21,fontWeight:'600'},
  rows:{gap:4},track:{color:UI.text,fontSize:14,lineHeight:21},wrap:{flexDirection:'row',flexWrap:'wrap',gap:6},
  action:{minHeight:44,minWidth:44,paddingHorizontal:10,justifyContent:'center',alignItems:'center',borderRadius:10,backgroundColor:UI.fg(.06)},btn:{color:UI.text,fontWeight:'600',fontSize:13},
  selected:{borderColor:UI.gold,borderWidth:1},primary:{backgroundColor:UI.fg()},input:{color:UI.text,borderColor:UI.fg(.2),borderWidth:1,borderRadius:10,minHeight:44,padding:10,fontSize:15},
  recipe:{paddingTop:8,gap:5,borderTopWidth:1,borderColor:UI.fg(.13)},
}));
