import React,{useState} from 'react';
import {Platform,StyleSheet,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {fitInk,inkFor} from '../../services/ui/signature';
import {DraftSleeve} from './DjRoomPrint';
import {RecordCaption,RecordIndex,recordingNote,reviewClock,exactDuration,r} from './DjRecordReview';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {fittedPins} from '../../services/ai-dj/fitSelection';
import {measureProposal} from '../../services/ai-dj/proposalTiming';
import type {AiDjAgentProposal} from '../../services/ai-dj/agent';
import type {AiDjConfirmAction} from '../../services/ai-dj/confirmProposal';

export {exactDuration} from './DjRecordReview';

// An open destination selector renders these same recordings with checkboxes.
export const DjMixSelection=React.createContext<((open:boolean)=>void)|null>(null);

type Props={schedule?:(track:AiDjAgentProposal['tracks'][number],stillOpen:()=>boolean)=>Promise<boolean>;inlineDestination?:React.ReactNode;initiallyEditing?:boolean;sharedPreview?:boolean;vi:boolean;ink?:string;proposal:AiDjAgentProposal;status:(a:AiDjConfirmAction)=>string;accept:(a:AiDjConfirmAction)=>void;dismiss:()=>void;children:React.ReactNode;editor?:(close:()=>void)=>React.ReactNode};

export function AiDjMixCard({vi,ink,proposal,schedule,inlineDestination,status,accept,dismiss,children,editor,initiallyEditing=false,sharedPreview=false}:Props){
 const [all,setAll]=useState(false),[more,setMore]=useState(false),[editing,setEditing]=useState(initiallyEditing);
 const [selecting,setSelecting]=useState(false);
 const editButton=React.useRef<View>(null),moreButton=React.useRef<View>(null),board=React.useRef<View>(null);
 const id=React.useId();
 const t=(v:string,e:string)=>vi?v:e;
 const sheet=UI.sheet,defaultInk=UI.gold;
 const [accent,actionInk]=React.useMemo(()=>{
   const selected=ink?fitInk(ink,sheet):defaultInk;
   return [selected,inkFor(selected)] as const;
 },[ink,sheet,defaultInk]);
 const {tracks,timedMix}=proposal;
 const n=tracks.length, visible=all?tracks:tracks.slice(0,2);
 const pins=fittedPins(tracks);
 const timing=measureProposal(tracks);
 const length=!timing?'':timing.unknown?t('Chưa rõ tổng thời lượng','Duration incomplete'):timing.estimatedCount?
   t('Khoảng ','About ')+reviewClock(timing.known+timing.estimate):reviewClock(timing.known);
 const count=n+' '+t('bài',n===1?'track':'tracks');
 const primary:AiDjConfirmAction=timedMix?'save':'queue';
 const normal={queue:t('Thêm cuối hàng chờ','Add to end of queue'),play:t('Phát bản mix','Play this mix'),save:t('Lưu playlist','Save playlist')};
 const done={queue:t('Đã thêm','Added'),play:t('Đã phát','Played'),save:t('Đã tạo playlist','Playlist created')};
 // A disclosure in the transcript, not a new modal. Escape backs out one layer.
 const disclosureKeys=Platform.OS==='web'&&more?{onKeyUp:(e:React.KeyboardEvent)=>{
   if(e.key!=='Escape'||e.defaultPrevented)return;
   e.preventDefault();e.stopPropagation();setMore(false);moreButton.current?.focus?.();
 }}:{};

 function action(a:AiDjConfirmAction,isPrimary=false){
  const state=status(a),disabled=state!=='ready';
  const label=state==='done'?done[a]:state==='busy'?t('Đang xử lý…','Working…'):state==='unknown'?a==='queue'?t('Chưa xác nhận đã xếp','Queue unconfirmed'):t('Chưa xác nhận','Unconfirmed'):normal[a];
  const hint=state==='ready'?(a==='queue'?t('Chỉ thêm bản chưa có, giữ bài đang phát','Append only missing recordings without changing playback'):
    a==='play'?t('Bắt đầu bài đầu tiên và thay hàng chờ bằng bản mix','Start the first track and replace the queue with this mix'):
      t('Tạo playlist mới, không phát nhạc','Create a new playlist without starting playback')):a==='queue'&&state==='unknown'?t('Dùng Kiểm tra lại ở dưới','Use Check again below'):undefined;
  return <Tap key={a} accessibilityLabel={label} testID={'dj-mix-'+a} accessibilityRole="button" accessibilityState={{disabled,busy:state==='busy'}} disabled={disabled}
    accessibilityHint={hint} onPress={()=>accept(a)} style={[isPrimary?[r.button,r.primary,s.grow,{backgroundColor:accent}]:s.menuItem,disabled&&s.dim]}>
    <Ionicons name={state==='done'?'checkmark':state==='busy'?'time-outline':a==='queue'?'list':a==='save'?'bookmark-outline':'play-outline'}
      size={16} color={isPrimary?actionInk:UI.text2}/>
    <Text style={[r.buttonText,!isPrimary&&s.menuText,isPrimary&&{color:actionInk}]}>{label}</Text>
   </Tap>;
 }
 const inEditor=editing&&!!editor;
 const hasDestination=!!inlineDestination;
 const showTracks=!(hasDestination&&selecting);
 function editMode(active:boolean){
   setEditing(active);
   if(Platform.OS==='web')requestAnimationFrame(()=>(active?board:editButton).current?.focus?.());
 }
 const editorKeys=Platform.OS==='web'&&inEditor?{onKeyUp:(e:React.KeyboardEvent)=>{
   // The initial focus lives on this wrapper, before moving into the editor.
   if(e.key!=='Escape'||e.defaultPrevented)return;
   e.preventDefault();e.stopPropagation();editMode(false);
 }}:{};
 const editLabel=sharedPreview?t('Chọn và nghe thử','Choose & sample'):t('Chọn bài và chỉnh cùng DJ','Choose tracks and edit with DJ');
 return <View testID="dj-mix-card" style={r.card}>
   {inEditor&&<View ref={board} {...editorKeys} tabIndex={Platform.OS==='web'?-1:undefined}>
     {editor(()=>editMode(false))}
   </View>}
   {/* Destination keeps an undo proof even when temporarily viewing the editor. */}
   <View style={inEditor&&s.hide} accessibilityElementsHidden={inEditor}
     importantForAccessibility={inEditor?'no-hide-descendants':'auto'} aria-hidden={inEditor}>
     <View style={[r.band,s.jacket]}>
       <DraftSleeve tracks={tracks} small={false}/>
       <View aria-hidden style={[r.spine,s.spine,{backgroundColor:accent}]}/>
       <View style={r.caption}>
         <Text accessibilityRole="header" style={r.paperTitle}>{t('Bản mix nháp','Mix preview')}</Text>
         <Text style={r.count}>{[count,length].filter(Boolean).join(' · ')}</Text>
       </View>
     </View>

     {showTracks&&n>0&&<View nativeID={id+'-tracks'} style={r.list}>
       {visible.map((track,i)=>{
         const time=exactDuration(track);
         return <View key={track.id+':'+i} style={r.row} testID={'dj-mix-record-'+i}>
           <RecordIndex n={i+1} marked={pins?.includes(i)} vi={vi} track={track} folio/>
           <RecordCaption title={track.title} detail={recordingNote(track,vi)}>
             {time&&time.length>5&&<Text style={r.count} testID={'dj-row-time-'+i}>{time}</Text>}
           </RecordCaption>
           {time&&time.length<=5&&<Text style={[r.count,s.time]} testID={'dj-row-time-'+i}>{time}</Text>}
         </View>;
       })}
     </View>}

     <View style={r.footer}>
       <View style={[r.tools,s.trackTools]}>
         {showTracks&&n>2&&<Tap feedback="opacity" accessibilityRole="button" testID="dj-mix-tracklist" aria-controls={id+'-tracks'}
           aria-expanded={all} accessibilityState={{expanded:all}} onPress={()=>setAll(v=>!v)} style={r.button}>
           <Text style={[r.buttonText,s.muted]}>{all?t('Thu gọn danh sách','Collapse tracklist'):t('Xem cả '+n+' bài','View all '+n+' tracks')}</Text>
           <Ionicons name={all?'chevron-up':'chevron-down'} size={14} color={UI.text2}/>
         </Tap>}
         {!!editor&&<Tap ref={editButton} feedback="opacity" testID="dj-draft-edit" accessibilityRole="button" accessibilityLabel={editLabel}
           onPress={()=>editMode(true)} accessibilityHint={t('Chọn, giữ vị trí hoặc nghe thử từng bài','Select, pin or sample individual tracks')} style={r.button}>
           <Ionicons name="options-outline" size={17} color={accent}/>
           <Text style={[r.buttonText,{color:accent}]}>{sharedPreview?editLabel:t('Chọn bài','Choose tracks')}</Text>
         </Tap>}
       </View>
       <DjMixSelection.Provider value={setSelecting}>{inlineDestination}</DjMixSelection.Provider>
       {sharedPreview&&primary!=='save'&&action('save')}
       <View {...disclosureKeys} style={s.actionLine}>
         {!hasDestination&&action(primary,true)}
         <Tap ref={moreButton} feedback="opacity" testID="dj-mix-options" accessibilityRole="button"
           accessibilityLabel={t('Tuỳ chọn bản mix','Mix options')} aria-controls={id+'-options'}
           aria-expanded={more} accessibilityState={{expanded:more}} onPress={()=>setMore(v=>!v)} style={hasDestination?s.menuItem:[r.button,s.more,more&&s.moreOpen]}>
           <Ionicons name="ellipsis-horizontal" color={more?UI.gold:UI.text} size={21}/>
           {hasDestination&&<Text style={r.detail}>{t('Tuỳ chọn bản mix','Mix options')}</Text>}
         </Tap>
       </View>
       <View {...disclosureKeys} testID="dj-mix-disclosure" nativeID={id+'-options'} style={[s.details,!more&&s.hide]}
         accessibilityElementsHidden={!more} importantForAccessibility={more?'auto':'no-hide-descendants'} aria-hidden={!more}>
         {proposal.note?<Text style={r.detail}>{proposal.note}</Text>:null}
         {hasDestination&&action(primary)}
         {(['play','save'] as const).filter(a=>a!==primary&&(!sharedPreview||a!=='save')).map(a=>action(a))}
         {more&&!!schedule&&<PickLater vi={vi} tracks={tracks} schedule={schedule}/>}
         {children}
         <Tap feedback="opacity" accessibilityRole="button" accessibilityLabel={t('Bỏ qua đề xuất nhạc','Dismiss music preview')}
           style={s.menuItem} onPress={dismiss}>
           <Ionicons name="close-outline" size={16} color={UI.text2}/><Text style={r.detail}>{t('Bỏ qua đề xuất','Dismiss preview')}</Text>
         </Tap>
       </View>
     </View>
   </View>
 </View>;
}

function PickLater({vi,tracks,schedule}:{vi:boolean;tracks:AiDjAgentProposal['tracks'];schedule:NonNullable<Props['schedule']>}){
 const [open,setOpen]=useState(false),[stale,setStale]=useState(false),[checking,setChecking]=useState(false);
 const pending=React.useRef(false),generation=React.useRef(0),trigger=React.useRef<View>(null);
 const id=React.useId();
 function toggle(){generation.current++;setOpen(x=>!x);setStale(false)}
 const keys=Platform.OS==='web'&&open?{onKeyUp:(e:React.KeyboardEvent)=>{
   if(e.key!=='Escape'||e.defaultPrevented)return;
   e.preventDefault();e.stopPropagation();toggle();trigger.current?.focus?.();
 }}:{};
 React.useLayoutEffect(()=>()=>{generation.current++},[tracks]);
 async function select(track:typeof tracks[number]){
   if(pending.current)return;
   pending.current=true;setChecking(true);
   const ticket=++generation.current;
   const current=()=>ticket===generation.current;
   try{const ok=await schedule(track,current);if(current())setStale(!ok)}catch{if(current())setStale(true)}finally{pending.current=false;setChecking(false)}
 }
 return <View {...keys}>
   <Tap ref={trigger} feedback="opacity" accessibilityRole="button" aria-expanded={open} aria-controls={id}
     accessibilityState={{expanded:open}} testID="dj-mix-later" style={s.menuItem} onPress={toggle}>
     <Ionicons name="time-outline" size={16} color={UI.text2}/>
     <Text style={[r.buttonText,s.menuText,s.grow]}>{vi?'Hẹn phát một bài':'Schedule a track'}</Text>
     <Ionicons name={open?'chevron-up':'chevron-down'} size={15} color={UI.text2}/>
   </Tap>
   {open&&<View nativeID={id} style={s.scheduleRows}>
     <Text accessibilityLiveRegion="polite" style={r.detail}>{checking?
        (vi?'Đang kiểm tra bản thu…':'Checking the recording…'):
        (vi?'Chọn bản thu để xem lại giờ hẹn.':'Pick a recording to review its schedule.')}</Text>
     {tracks.map((track,i)=><Tap key={i} testID={'dj-mix-later-'+i} accessibilityRole="button"
       accessibilityLabel={[track.title,recordingNote(track,vi)].filter(Boolean).join(' · ')}
       disabled={checking} onPress={()=>void select(track)} style={r.row}>
       <RecordIndex n={i+1} vi={vi}/><RecordCaption title={track.title} detail={recordingNote(track,vi)}/>
       <Ionicons name="chevron-forward" size={16} color={UI.text2}/>
     </Tap>)}
     {stale&&<Text accessibilityRole="alert" style={r.detail}>{vi?'Bản nháp đã đổi. Hãy mở lại.':'The draft changed. Open it again.'}</Text>}
   </View>}
 </View>;
}

const s=themedSheet(()=>({
 jacket:{backgroundColor:UI.fg(.028)},
 spine:{opacity:.62},
 hide:{display:'none'},
 dim:{opacity:.65},
 grow:{flex:1,minWidth:0},
 time:{fontSize:12,maxWidth:'29%',textAlign:'right'},
 muted:{color:UI.text2},
 trackTools:{justifyContent:'space-between'},
 actionLine:{flexDirection:'row',alignItems:'center',gap:8},
 more:{paddingHorizontal:0,width:44,backgroundColor:UI.fg(.064),borderRadius:10},
 moreOpen:{backgroundColor:UI.fg(.119)},
 details:{borderTopWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.16),paddingTop:6,gap:2},
 menuItem:{minHeight:44,minWidth:0,flexDirection:'row',alignItems:'center',paddingLeft:2,gap:8},
 menuText:{textAlign:'left'},
 scheduleRows:{paddingLeft:8,marginLeft:8,borderLeftWidth:1,borderColor:UI.fg(.16),gap:1},
}));
