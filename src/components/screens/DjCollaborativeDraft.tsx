import {fitInk,inkFor} from '../../services/ui/signature';
// All selections are local. The player and Library are untouched until their dedicated controls.
import React,{useEffect,useRef,useState} from 'react';
import {Platform,Text,TextInput,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import type {AiDjAgentProposal} from '../../services/ai-dj/agent';
import type {Track} from '../../types/music';
import {fittedPins} from '../../services/ai-dj/fitSelection';
import {useMiuEcho,type Picks} from './useMiuEcho';
import {DjDraftAudition} from './DjDraftAudition';
import {r,RecordCaption,recordingNote,exactDuration} from './DjRecordReview';
import type {DjDraftRevision as Revision} from '../../services/ai-dj/draftRevision';
type Props={picks?:Picks;vi:boolean;ink?:string;active:boolean;proposal:AiDjAgentProposal;close:()=>void;canRevise:boolean;
  validateReplacement?:(t:Track,plan:Revision)=>Promise<boolean>;validateSample:(t:Track)=>Promise<boolean>;save:(indices:readonly number[])=>Promise<void>;saveState:(indices:readonly number[])=>string;
  revise:(kept:readonly number[],text:string,signal:AbortSignal)=>Promise<Revision>;
  apply:(expected:AiDjAgentProposal,next:readonly Track[])=>Promise<AiDjAgentProposal|undefined>;
};
const description=(t:Track)=>[t.artist,t.album].filter(Boolean).join(' · ');
// RN Web's generic checkbox Pressable does not toggle on Space. A native web
// button gives Space/Enter/click a single activation and exposes checked state.
function PickRow({label,id,checked,disabled,press,children}:{label:string;id:string;checked:boolean;disabled:boolean;press:()=>void;children:React.ReactNode}){
 if(Platform.OS==='web')return <button type="button" role="checkbox" data-testid={id} aria-label={label} aria-checked={checked}
   disabled={disabled} onClick={press} style={{display:'flex',flex:1,minWidth:0,background:'transparent',border:0,padding:0,textAlign:'left',cursor:disabled?'default':'pointer'}}>
   <View style={s.check}>{children}</View></button>;
 return <Tap testID={id} accessibilityRole="checkbox" accessibilityState={{checked,disabled}} aria-checked={checked}
   disabled={disabled} accessibilityLabel={label} onPress={press} style={s.check}>{children}</Tap>;
}
export function DjCollaborativeDraft({picks,vi,ink,active,proposal,close,canRevise,validateSample,validateReplacement,save,saveState,revise,apply}:Props){
 const tr=(v:string,e:string)=>vi?v:e;
 const sheet=UI.sheet,defaultInk=UI.gold;
 const [accent,actionInk]=React.useMemo(()=>{
   const selected=ink?fitInk(ink,sheet):defaultInk;
   return [selected,inkFor(selected)] as const;
 },[ink,sheet,defaultInk]);
 const reviseButton=useRef<View>(null),prompt=useRef<TextInput>(null);
 const {echo,verify}=useMiuEcho(picks,proposal.tracks,active);
 const [suggested,byMiu]=useState<{proof:typeof echo;group:'same'|'rest'}>();
 const [manual,setManual]=useState<readonly number[]>(()=>fittedPins(proposal.tracks)??[]),[detail,setDetail]=useState(false),[text,setText]=useState('');
 const using=!!echo&&suggested?.proof===echo;
 const kept=using?echo![suggested!.group]:manual;
 const setKept=(value:readonly number[]|((xs:readonly number[])=>readonly number[]))=>{
   byMiu(undefined);setManual(typeof value==='function'?value(kept):value);
 };
 const [plan,setPlan]=useState<Revision>(),[msg,setMsg]=useState(''),[working,setWorking]=useState(false);
 const [undo,setUndo]=useState<{current:AiDjAgentProposal;before:readonly Track[]}>();
 const ctl=useRef<AbortController|undefined>(undefined),owner=useRef(proposal),alive=useRef(true),claim=useRef(false);
 const current=useRef({active,proposal});current.current={active,proposal};
 const cancel=()=>{ctl.current?.abort();ctl.current=undefined;claim.current=false;setWorking(false);};
 useEffect(()=>{alive.current=true;return()=>{alive.current=false;ctl.current?.abort();};},[]);
 useEffect(()=>{if(owner.current!==proposal){owner.current=proposal;cancel();setKept(fittedPins(proposal.tracks)??[]);setPlan(undefined);setUndo(undefined);setMsg('');}},[proposal]);
 useEffect(()=>{if(!active){cancel();setPlan(undefined);}},[active]);
 const live=(p:AiDjAgentProposal)=>alive.current&&current.current.active&&current.current.proposal===p;
 const stale=()=>tr('Bản nháp hoặc nguồn đã đổi. Mở lại danh sách trước khi tiếp tục.','The draft or its sources changed. Reopen it before continuing.');
 const action=(id:string,label:string,onPress:()=>void,disabled=false,em=false,ref?:React.Ref<View>)=><Tap key={id} ref={ref} testID={id} accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress}
   style={[s.button,em&&[s.primary,{backgroundColor:accent}],disabled&&{opacity:.52}]}><Text style={[s.buttonText,{color:em?actionInk:accent}]}>{label}</Text></Tap>;
 const toggle=(i:number)=>{if(claim.current||plan)return;setKept(xs=>xs.includes(i)?xs.filter(n=>n!==i):[...xs,i].sort((a,b)=>a-b));setMsg('');};
 const choose=async(group:'same'|'rest')=>{
   if(!echo||claim.current||plan||kept.length)return;
   claim.current=true;setWorking(true);
   try{
     const ok=await verify();
     if(!live(proposal))return;
     if(!ok){setMsg(stale());return;}
     byMiu({proof:echo,group});setMsg('');
   }finally{if(alive.current){claim.current=false;setWorking(false);}}
 };
 const ask=async()=>{
   const instruction=text.trim();if(claim.current||!active||!canRevise||!instruction||kept.length>=proposal.tracks.length)return;
   const ref=proposal,c=new AbortController();claim.current=true;ctl.current=c;setWorking(true);setMsg('');setPlan(undefined);
   try{
     if(using&&(!await verify()||!live(ref))){if(live(ref))setMsg(stale());return;}
     const result=await revise(kept,instruction,c.signal);
     if(c.signal.aborted||!live(ref))return;
     if(result.changes.length&&result.tracks.length===ref.tracks.length)setPlan(result);
     else setMsg(result.status==='unavailable'?tr('Nguồn nhạc chưa sẵn sàng. Danh sách cũ vẫn nguyên.','Source unavailable. Your draft is unchanged.'):
       tr('Chưa có bài thay phù hợp. Bạn có thể đổi lời nhắn hoặc giữ bản cũ.','No suitable replacements yet. Change the request or keep this draft.'));
   }catch{if(!c.signal.aborted&&live(ref))setMsg(tr('DJ chưa thể đưa ra bản sửa. Danh sách cũ vẫn nguyên.','DJ could not prepare a revision. Your draft is unchanged.'));}
   finally{if(ctl.current===c&&alive.current){ctl.current=undefined;claim.current=false;setWorking(false);}}
 };
 const change=async(revert=false)=>{
   if(!active||claim.current||(!revert&&!plan)||(revert&&undo?.current!==proposal))return;
   claim.current=true;setWorking(true);const old=proposal;const rows=revert?undo!.before:plan!.tracks;
   try{const next=await apply(old,rows);if(!alive.current)return;
     if(!next){setPlan(undefined);setMsg(stale());return;}
     owner.current=next;setUndo(revert?undefined:{current:next,before:old.tracks});setPlan(undefined);setDetail(false);setText('');
     setMsg(revert?tr('Đã trở về bản nháp trước.','Previous draft restored.'):tr('Đã sửa bản nháp. Playlist và hàng chờ vẫn nguyên.','Draft updated. Playlists and queue are unchanged.'));
   }finally{if(alive.current){claim.current=false;setWorking(false);}}
 };
 const saveOnly=async()=>{
   if(!active||claim.current||!kept.length||plan||saveState(kept)!=='ready')return;
   claim.current=true;setWorking(true);try{
     if(using&&(!await verify()||!live(proposal))){if(live(proposal))setMsg(stale());return;}
     await save(kept);
   }finally{if(alive.current){claim.current=false;setWorking(false);}}
 };
 const closeBoard=()=>{cancel();close();};
 const dismissRevision=()=>{
   setPlan(undefined);setMsg(tr('Không áp dụng bản sửa.','Revision discarded.'));
   if(Platform.OS==='web')requestAnimationFrame(()=>prompt.current?.focus());
 };
 const boardKeys=Platform.OS==='web'?{onKeyUp:(event:React.KeyboardEvent)=>{
   if(event.key!=='Escape'||event.defaultPrevented)return;
   event.preventDefault();event.stopPropagation();
   if(working){
     if(ctl.current){cancel();setMsg(tr('Đã dừng chờ. Bản nháp không đổi.','Stopped waiting. Your draft is unchanged.'));}
   }else if(plan)dismissRevision();
   else if(detail){setDetail(false);requestAnimationFrame(()=>reviseButton.current?.focus());}
   else closeBoard();
 }}:{};
 const n=kept.length,total=proposal.tracks.length,state=saveState(kept);
 return <View testID="dj-collab-board" {...boardKeys}>
   <View style={[r.band,s.editorBand]}>
     <View style={r.caption}>
       <Text accessibilityRole="header" style={r.paperTitle}>{tr('Cùng chỉnh bản mix','Shape this mix')}</Text>
       <Text style={r.detail}>{total+tr(' bản thu',total===1?' recording':' recordings')}</Text>
     </View>
     <Tap testID="dj-draft-close" feedback="opacity" accessibilityRole="button" accessibilityLabel={tr('Đóng phần chỉnh bản nháp','Close draft editor')}
       onPress={closeBoard} style={s.icon}><Ionicons name="close" size={21} color={UI.text2}/></Tap>
   </View>
   <View style={s.board}>
   <View style={[s.heading,s.selectionRail]}>
     <Text accessibilityLiveRegion="polite" testID="dj-selected-count" style={[s.count,{color:accent}]}>
       {tr('Đã chọn ','Selected ')+n+'/'+total}
     </Text>
     <View style={s.railSpacer}/>
     {!plan&&action('dj-pick-all',n===total?tr('Bỏ chọn','Clear selection'):tr('Chọn tất cả','Select all'),
       ()=>{setKept(n===total?[]:proposal.tracks.map((_,i)=>i));setMsg('');},working||!active)}
   </View>
   {echo&&!plan&&!detail?<View testID="miu-echo" style={s.echo}>
     <Text style={s.echoTitle}>{tr('Bản thu bạn đã chọn','Recordings you picked')}</Text>
     <Text style={s.hint}>{tr('Miu đối chiếu với hai lần lưu gần đây trên máy. Chỉ chọn để xem, không đổi hàng chờ.','Matched against two recent saves on this device. Selecting won’t change the queue.')}</Text>
     {!n?<View style={s.choices}>
       {action('miu-echo-same',tr('Chọn '+echo.same.length+' bản trùng','Pick '+echo.same.length+' matching'),()=>void choose('same'),working)}
       {action('miu-echo-rest',tr('Chọn '+echo.rest.length+' bản còn lại','Pick the other '+echo.rest.length),()=>void choose('rest'),working)}
     </View>:using&&action('miu-echo-clear',tr('Bỏ chọn','Clear selection'),()=>setKept([]),working)}
   </View>:<Text style={s.hint}>{tr('Việc chọn hoặc nghe thử không lưu playlist hay đổi hàng chờ.','Picking or sampling does not save a playlist or change the queue.')}</Text>}
   <DjDraftAudition vi={vi} active={active&&!working&&!plan} tracks={proposal.tracks} validate={validateSample}>{control=>
     <View>{proposal.tracks.map((t,i)=>{
       const chosen=kept.includes(i),match=!!echo?.same.includes(i)&&!plan&&!detail;
       const time=exactDuration(t),meta=recordingNote(t,vi);
       return <View key={i+':'+t.id} testID={'dj-edit-record-'+i} style={[s.row,chosen&&[s.chosen,{borderLeftColor:accent}]]}>
        <PickRow id={'dj-pick-'+i} checked={chosen} disabled={!active||working||!!plan}
          label={(i+1)+'. '+t.title+' · '+meta+(match?tr(' · Trùng bản thu',' · Matching recording'):'')} press={()=>toggle(i)}>
          <Ionicons name={chosen?'checkbox':'square-outline'} size={19} color={chosen?accent:UI.text2}/>
          <RecordCaption title={t.title} detail={[meta,time].filter(Boolean).join(' · ')}>
            {match&&<Text style={s.count}>{tr('Trùng bản thu','Matching recording')}</Text>}
          </RecordCaption>
        </PickRow>{control(t,i)}
       </View>;
     })}</View>}
   </DjDraftAudition>
   {!plan&&n>0&&action('dj-save-selection',state==='done'?tr('Đã lưu lựa chọn này','Selection saved'):state==='unknown'?tr('Chưa xác nhận · xem biên nhận trong Chat','Unconfirmed · check receipt in Chat'):tr('Lưu '+n+' bài thành playlist mới','Save '+n+(n===1?' song':' songs')+' as new playlist'),()=>void saveOnly(),working||state!=='ready',true)}
   {!plan&&!detail&&action('dj-revise-open',tr('Nhờ DJ đổi phần còn lại','Ask DJ to revise the rest'),()=>{setDetail(true);setMsg('');if(Platform.OS==='web')requestAnimationFrame(()=>prompt.current?.focus());},
     working||!canRevise||n===total,false,reviseButton)}
   {!canRevise&&<Text style={s.hint}>{tr('Bản có thời lượng hoặc bài kết cố định: bạn vẫn có thể chọn và lưu riêng.','For a timed mix with a fixed closer, you can still pick songs to save separately.')}</Text>}
   {detail&&!plan&&<View style={s.revision}>
     <Text style={s.section}>{tr('Bạn muốn thay đổi gì?','What would you change?')}</Text>
     <Text style={s.hint}>{tr('Bài đã chọn giữ nguyên vị trí. DJ nhận lời nhắn và số bài cần đổi để tìm trong danh mục công khai, không nhận danh sách bạn chọn.','Your picks stay in place. DJ uses your brief and the replacement count to search the public catalogue, not your selected track list.')}</Text>
     <TextInput ref={prompt} testID="dj-revision-text" accessibilityLabel={tr('Lời nhắn chỉnh bản mix','Mix revision request')} style={s.input} multiline editable={!working} value={text} maxLength={600}
        placeholder={tr('Ví dụ: phần còn lại nhẹ hơn, ít lời hơn','For example: make the rest quieter, with fewer vocals')} placeholderTextColor={UI.text2} onChangeText={setText}/>
     {working?<>{!!ctl.current&&action('dj-revision-stop',tr('Dừng lượt chỉnh','Stop revision'),()=>{cancel();setMsg(tr('Đã dừng chờ. Bản nháp không đổi.','Stopped waiting. Your draft is unchanged.'));})}</>:
       action('dj-request-revision',tr('Gửi DJ · đổi '+(total-n)+' bài','Ask DJ · replace '+(total-n)),()=>void ask(),!text.trim()||n===total||!active)}
     {working&&<Text accessibilityLiveRegion="polite" style={s.hint}>{tr('Đang chờ đề xuất thay bài…','Waiting for a revision…')}</Text>}
   </View>}
   {plan&&<View testID="dj-revision-diff" style={s.revision}>
     <Text accessibilityRole="header" style={s.section}>{tr('Bản sửa để bạn duyệt','Review proposed changes')}</Text>
     <Text style={s.hint}>{tr('Đổi được '+plan.changes.length+'/'+plan.requested+' vị trí. Chưa áp dụng.','Can replace '+plan.changes.length+' of '+plan.requested+' slots. Not applied yet.')}</Text>
     <DjDraftAudition vi={vi} active={active&&!working&&!!validateReplacement}
       tracks={plan.changes.map(c=>c.after)} validate={t=>validateReplacement?.(t,plan)??Promise.resolve(false)}>{sample=>
       <View>{plan.changes.map((c,j)=><View key={c.index} style={[s.change,s.heading]}>
         <View style={s.track}>
           <Text style={r.detail}>{'#'+(c.index+1)+' · '+c.before.title+' · '+description(c.before)}</Text>
           <Text style={r.trackTitle}>{'→ '+c.after.title}</Text><Text style={r.detail}>{description(c.after)}</Text>
         </View>
         {!!validateReplacement&&<View testID={'dj-draft-plan-sample-'+c.index}>{sample(c.after,j)}</View>}
       </View>)}</View>}
     </DjDraftAudition>
     {action('dj-apply-revision',tr('Áp dụng vào bản nháp','Apply to draft'),()=>void change(),working,true)}
     {action('dj-discard-revision',tr('Giữ bản cũ','Keep current draft'),dismissRevision,working)}
   </View>}
   {!plan&&undo?.current===proposal&&action('dj-revision-undo',tr('Hoàn tác lần chỉnh','Undo this revision'),()=>void change(true),working)}
   {!!msg&&<Text accessibilityLiveRegion="polite" style={s.hint}>{msg}</Text>}
   </View>
 </View>;
}
const s=themedSheet(()=>({
 echo:{paddingVertical:5,gap:5,borderTopWidth:1,borderTopColor:UI.fg(.12)},echoTitle:{color:UI.text,fontSize:14,fontWeight:'600'},
 choices:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',marginHorizontal:-6},
 editorBand:{borderTopLeftRadius:(UI.radius??12)-1,borderTopRightRadius:(UI.radius??12)-1,paddingVertical:8},
 selectionRail:{borderBottomWidth:1,borderColor:UI.fg(.10),paddingBottom:2},
 railSpacer:{flex:1,minWidth:0},
 board:{gap:8,minWidth:0,padding:12},heading:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:7},
 icon:{minHeight:44,minWidth:44,alignItems:'center',justifyContent:'center'},hint:{color:UI.text2,fontSize:12.5,lineHeight:18},
 row:{minWidth:0,flexDirection:'row',alignItems:'center',borderBottomWidth:1,borderColor:UI.fg(.105)},
 chosen:{backgroundColor:UI.fg(.044),borderLeftWidth:2,borderRadius:6},
 check:{flex:1,minWidth:0,minHeight:52,paddingVertical:7,paddingLeft:5,flexDirection:'row',alignItems:'center',gap:8},
 track:{flex:1,minWidth:0},
 count:{fontSize:13,color:UI.gold,fontWeight:'700'},button:{maxWidth:'100%',minHeight:44,justifyContent:'center',borderRadius:9,paddingHorizontal:10},buttonText:{color:UI.gold,fontSize:14,lineHeight:20,fontWeight:'600'},
 primary:{alignItems:'center'},revision:{gap:6,padding:10,borderWidth:1,borderColor:UI.gold+'55',borderRadius:12},section:{color:UI.text,fontSize:15,fontWeight:'700'},
 input:{backgroundColor:UI.fg(.06),borderRadius:8,padding:9,color:UI.text,minHeight:52},change:{borderLeftWidth:2,borderColor:UI.gold+'60',paddingLeft:8}
}));
