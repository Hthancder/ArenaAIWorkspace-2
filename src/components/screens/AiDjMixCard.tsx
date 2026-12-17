import React,{useState} from 'react';
import {Image,Platform,Text,View,useWindowDimensions} from 'react-native';
import {DraftSleeve} from './DjRoomPrint';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {fittedPins} from '../../services/ai-dj/fitSelection';
import {measureProposal} from '../../services/ai-dj/proposalTiming';
import type {AiDjAgentProposal} from '../../services/ai-dj/agent';
import type {AiDjConfirmAction} from '../../services/ai-dj/confirmProposal';

// An open destination selector renders the same recordings with checkboxes.
// Let the draft hide its read-only list while that selector is actually visible.
export const DjMixSelection=React.createContext<((open:boolean)=>void)|null>(null);

export function exactDuration(track:AiDjAgentProposal['tracks'][number]){
 const timing=measureProposal([track]);
 if(!timing||timing.estimatedCount||timing.unknown||!timing.known)return;
 return Math.floor(timing.known/60)+':'+String(timing.known%60).padStart(2,'0');
}

type Props={schedule?:(track:AiDjAgentProposal['tracks'][number],stillOpen:()=>boolean)=>Promise<boolean>;inlineDestination?:React.ReactNode;initiallyEditing?:boolean;sharedPreview?:boolean;vi:boolean;proposal:AiDjAgentProposal;status:(a:AiDjConfirmAction)=>string;accept:(a:AiDjConfirmAction)=>void;dismiss:()=>void;children:React.ReactNode;editor?:(close:()=>void)=>React.ReactNode};
export function AiDjMixCard({vi,proposal,schedule,inlineDestination,status,accept,dismiss,children,editor,initiallyEditing=false,sharedPreview=false}:Props){
 const [all,setAll]=useState(false),[more,setMore]=useState(false),[editing,setEditing]=useState(initiallyEditing);
 const t=(v:string,e:string)=>vi?v:e;
 const [selecting,setSelecting]=useState(false);
 const editButton=React.useRef<View>(null);
 const moreButton=React.useRef<View>(null);
 const board=React.useRef<View>(null);
 const {tracks,timedMix}=proposal;
 const {width,fontScale}=useWindowDimensions();
 const narrow=width/fontScale<370;
 const n=tracks.length, visible=all?tracks:tracks.slice(0,2);
 const pins=fittedPins(tracks);
 const timing=measureProposal(tracks);
 const length=timing&&!timing.estimatedCount&&!timing.unknown?`${Math.floor(timing.known/60)}:${String(timing.known%60).padStart(2,'0')}`:undefined;
 const primary:AiDjConfirmAction=timedMix?'save':'queue';
 const normal={queue:t('Thêm cuối hàng chờ','Add to end of queue'),play:t('Phát','Play'),save:t('Lưu playlist','Save playlist')};
 const done={queue:t('Đã thêm','Added'),play:t('Đã phát','Played'),save:t('Đã tạo playlist','Playlist created')};
 // This is a disclosure inside the conversation, not a modal. Escape must
 // collapse it before React Native Web can close the whole Chat.
 const disclosureKeys=Platform.OS==='web'&&more?{onKeyUp:(e:React.KeyboardEvent)=>{
   if(e.key!=='Escape'||e.defaultPrevented)return;
   e.preventDefault();e.stopPropagation();setMore(false);moreButton.current?.focus?.();
 }}:{};
 function action(a:AiDjConfirmAction,isPrimary=false){const state=status(a),disabled=state!=='ready';
  const label=state==='done'?done[a]:state==='busy'?t('Đang xử lý…','Working…'):state==='unknown'?a==='queue'?t('Chưa xác nhận đã xếp','Queue unconfirmed'):t('Chưa xác nhận','Unconfirmed'):normal[a];
  return <Tap key={a} accessibilityLabel={label} testID={'dj-mix-'+a} accessibilityRole="button" accessibilityState={{disabled,busy:state==='busy'}} disabled={disabled}
    accessibilityHint={a==='queue'&&state==='unknown'?t('Dùng Kiểm tra lại ở dưới','Use Check again below'):a==='queue'?t('Nối sau toàn bộ hàng chờ, không đổi bài đang phát','Append after the existing queue without changing playback'):undefined}
    onPress={()=>accept(a)} style={[isPrimary?s.primary:s.menuItem,disabled&&{opacity:.7}]}>
    <Ionicons name={state==='done'?'checkmark':state==='busy'?'time-outline':a==='queue'?'list':a==='save'?'bookmark-outline':'play-outline'} size={15} color={isPrimary?UI.bg:UI.text2}/>
    <Text style={[s.action,{color:isPrimary?UI.bg:UI.text}]}>{label}</Text>
   </Tap>;
 }
 const inEditor=editing&&!!editor;
 const hasDestination=!!inlineDestination;
 const showTracks=!(hasDestination&&selecting);
 function editMode(active:boolean){
   setEditing(active);
   if(Platform.OS==='web')requestAnimationFrame(()=>(active?board:editButton).current?.focus?.());
 }
 const editLabel=sharedPreview?t('Chọn và nghe thử','Choose & sample'):t('Chọn bài & chỉnh cùng DJ','Choose tracks & edit with DJ');
 const edit=editor?<Tap ref={editButton} testID="dj-draft-edit" accessibilityRole="button" accessibilityLabel={sharedPreview?editLabel:t('Chọn bài và chỉnh cùng DJ','Choose tracks and edit with DJ')} onPress={()=>editMode(true)} accessibilityHint={t('Chọn, giữ vị trí hoặc nghe thử từng bài','Select, pin or sample individual tracks')} style={sharedPreview?s.menuItem:s.edit}>
   <Ionicons name="options-outline" size={18} color={UI.gold}/><Text style={[s.action,{color:UI.gold}]}>{sharedPreview?editLabel:t('Chọn bài','Choose tracks')}</Text>
 </Tap>:null;
 return <View testID="dj-mix-card" style={s.card}>
   {inEditor&&<View ref={board} tabIndex={Platform.OS==='web'?-1:undefined}>
      {editor(()=>editMode(false))}
   </View>}
   {/* The destination owns an undo proof. Merely browsing the editor must not discard it. */}
   <View style={[s.preview,inEditor&&{display:'none'}]} accessibilityElementsHidden={inEditor}
     importantForAccessibility={inEditor?'no-hide-descendants':'auto'} aria-hidden={inEditor}>
   <View style={[s.heading,!showTracks&&{borderBottomWidth:0,paddingBottom:5}]}>
     <View style={s.identity}>
       <DraftSleeve tracks={tracks} small={narrow}/>
       <View style={s.label}>
         <Text accessibilityRole="header" style={s.title}>{t('Bản mix nháp','Mix preview')}</Text>
         <Text style={s.duration}>{n+' '+t('bài',n===1?'track':'tracks')}{length?'  ·  '+length:''}</Text>
       </View>
     </View>
     {!sharedPreview&&edit}
   </View>
   {showTracks&&visible.map((track,i)=>{
    const time=exactDuration(track);
    // An edition matters when choosing between two releases of the same song.
    const edition=sharedPreview||pins||all||n<=2||tracks.some((other,j)=>j!==i&&other.artist===track.artist&&other.title===track.title);
    return <View key={track.id+':'+i} style={s.track}>
    {/^(file|content):\/\//i.test(track.artworkUrl||'')?<Image accessible={false} source={{uri:track.artworkUrl}} accessibilityIgnoresInvertColors style={s.art}/>:<Text style={s.number}>{String(i+1).padStart(2,'0')}</Text>}
    <View style={s.trackCopy}>
      <Text numberOfLines={all||n<=2?undefined:2} style={s.trackTitle}>{track.title}</Text>
      <Text numberOfLines={all||n<=2?undefined:edition?2:1} style={s.artist}>{edition?[track.artist,track.album].filter(Boolean).join(' · '):track.artist}</Text>
    </View>
    {(pins?.includes(i)||time)&&<View style={s.trackTiming}>
      {pins?.includes(i)&&<View testID={'dj-held-slot-'+i} accessible accessibilityLabel={t('Giữ vị trí ','Pinned at ')+(i+1)}>
        <Ionicons name="pin" size={14} color={UI.gold}/>
      </View>}
      {time&&<Text style={s.duration} testID={'dj-row-time-'+i}>{time}</Text>}
    </View>}
   </View>;})}
   {showTracks&&n>2&&<Tap accessibilityRole="button" testID="dj-mix-tracklist" aria-expanded={all} accessibilityState={{expanded:all}} onPress={()=>setAll(v=>!v)} style={s.trackToggle}>
     <Text style={s.artist}>{all?t('Thu gọn danh sách','Collapse tracklist'):t('Xem cả '+n+' bài','View all '+n+' tracks')}</Text><Ionicons name={all?'chevron-up':'chevron-down'} size={14} color={UI.text2}/></Tap>}
   <DjMixSelection.Provider value={setSelecting}>{inlineDestination}</DjMixSelection.Provider>
   {sharedPreview&&edit}
   {sharedPreview&&primary!=='save'&&action('save')}
   <View {...disclosureKeys} style={s.actionLine}>{!hasDestination&&action(primary,true)}
    <Tap ref={moreButton} testID="dj-mix-options" accessibilityRole="button" accessibilityLabel={t('Tuỳ chọn bản mix','Mix options')} aria-expanded={more} accessibilityState={{expanded:more}} onPress={()=>setMore(v=>!v)} style={hasDestination?s.menuItem:s.more}>
      <Ionicons name="ellipsis-horizontal" color={UI.text} size={20}/>
      {hasDestination&&<Text style={s.artist}>{t('Tuỳ chọn bản mix','Mix options')}</Text>}
    </Tap></View>
   <View {...disclosureKeys} style={[s.details,!more&&{display:'none'}]} accessibilityElementsHidden={!more} importantForAccessibility={more?'auto':'no-hide-descendants'} aria-hidden={!more}>
    {proposal.note?<Text style={s.artist}>{proposal.note}</Text>:null}
    {hasDestination&&action(primary)}
    {(['play','save'] as const).filter(a=>a!==primary&&(!sharedPreview||a!=='save')).map(a=>action(a))}
    {more&&!!schedule&&<PickLater vi={vi} tracks={tracks} schedule={schedule}/>}
    {children}
    <Tap accessibilityRole="button" accessibilityLabel={t('Bỏ qua đề xuất nhạc','Dismiss music preview')} style={s.menuItem} onPress={dismiss}><Ionicons name="close-outline" size={15} color={UI.text2}/><Text style={s.artist}>{t('Bỏ qua đề xuất','Dismiss preview')}</Text></Tap>
   </View>
   </View>
 </View>;
}
function PickLater({vi,tracks,schedule}:{vi:boolean;tracks:AiDjAgentProposal['tracks'];schedule:NonNullable<Props['schedule']>}){
 const [open,setOpen]=useState(false),[stale,setStale]=useState(false),[checking,setChecking]=useState(false);
 const pending=React.useRef(false),generation=React.useRef(0);
 const trigger=React.useRef<View>(null);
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
  <Tap ref={trigger} accessibilityRole="button" aria-expanded={open} accessibilityState={{expanded:open}} testID="dj-mix-later"
    style={s.menuItem} onPress={toggle}>
    <Ionicons name="time-outline" size={16} color={UI.text2}/>
    <Text style={[s.action,{color:UI.text}]}>{vi?'Hẹn phát một bài':'Schedule a track'}</Text>
    <Ionicons name={open?'chevron-up':'chevron-down'} size={15} color={UI.text2}/>
  </Tap>
  {open&&tracks.map((t,i)=><Tap key={i} testID={'dj-mix-later-'+i} accessibilityRole="button"
    disabled={checking} onPress={()=>void select(t)} style={s.menuItem}>
    <Text style={s.number}>{i+1}</Text><View style={s.trackCopy}>
      <Text style={s.trackTitle}>{t.title}</Text>
      <Text style={s.artist}>{[t.artist,t.album].filter(Boolean).join(' · ')}</Text>
    </View><Ionicons name="chevron-forward" size={16} color={UI.text2}/>
  </Tap>)}
  {open&&stale&&<Text accessibilityRole="alert" style={s.artist}>{vi?'Bản nháp đã đổi. Hãy mở lại.':'The draft changed. Open it again.'}</Text>}
 </View>;
}
const s=themedSheet(()=>({
 card:{backgroundColor:UI.fg(.052),borderRadius:UI.radius??21,paddingHorizontal:14,paddingVertical:13,gap:4, borderColor:UI.fg(.08),borderWidth:1},
 preview:{gap:4},
 heading:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:7,
   paddingBottom:11,borderBottomColor:UI.fg(.11),borderBottomWidth:1,marginBottom:3},
 identity:{flexDirection:'row',flexGrow:1,flexShrink:1,flexBasis:150,minWidth:0,alignItems:'center',gap:9},
 label:{flex:1,minWidth:0,gap:1},
 edit:{minWidth:44,minHeight:44,flexShrink:1,flexDirection:'row',gap:5,alignItems:'center',justifyContent:'center',paddingHorizontal:6},
 title:{color:UI.text,fontSize:17.5,lineHeight:23,fontWeight:'700',letterSpacing:-.4,flexShrink:1},
 duration:{color:UI.text2,fontSize:13,lineHeight:18,fontVariant:['tabular-nums'],flexShrink:1},
 track:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:5},
 art:{width:36,height:36,borderRadius:6,backgroundColor:UI.fg(.07)},
 number:{minWidth:21,fontSize:12,color:UI.text2,textAlign:'center',fontVariant:['tabular-nums']},
 trackTiming:{alignItems:'flex-end',gap:3,maxWidth:'31%'},
 trackCopy:{flex:1,minWidth:0},trackTitle:{fontSize:15,lineHeight:21,color:UI.text,fontWeight:'600'},
 artist:{fontSize:13,lineHeight:18,color:UI.text2,flexShrink:1},
 trackToggle:{minHeight:44,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5},
 actionLine:{flexDirection:'row',alignItems:'center',gap:8,marginTop:4},
 primary:{flex:1,minWidth:0,minHeight:44,borderRadius:22,flexDirection:'row',gap:7,justifyContent:'center',
   alignItems:'center',backgroundColor:UI.gold,paddingHorizontal:10,paddingVertical:6},
 action:{fontWeight:'600',fontSize:14,lineHeight:19,flexShrink:1},
 more:{width:44,minHeight:44,borderRadius:22,backgroundColor:UI.fg(.08),alignItems:'center',justifyContent:'center'},
 details:{borderTopWidth:1,borderColor:UI.fg(.14),paddingTop:6,gap:3},menuItem:{minHeight:44,flexDirection:'row',alignItems:'center',gap:8}
}));
