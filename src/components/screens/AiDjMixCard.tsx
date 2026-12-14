import React,{useState} from 'react';
import {Image,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {Tap} from '../ui/Tap';
import {measureProposal} from '../../services/ai-dj/proposalTiming';
import type {AiDjAgentProposal} from '../../services/ai-dj/agent';
import type {AiDjConfirmAction} from '../../services/ai-dj/confirmProposal';

type Props={initiallyEditing?:boolean;sharedPreview?:boolean;vi:boolean;proposal:AiDjAgentProposal;status:(a:AiDjConfirmAction)=>string;accept:(a:AiDjConfirmAction)=>void;dismiss:()=>void;children:React.ReactNode;editor?:(close:()=>void)=>React.ReactNode};
export function AiDjMixCard({vi,proposal,status,accept,dismiss,children,editor,initiallyEditing=false,sharedPreview=false}:Props){
 const [all,setAll]=useState(false),[more,setMore]=useState(false),[editing,setEditing]=useState(initiallyEditing);
 const t=(v:string,e:string)=>vi?v:e;
 const {tracks,timedMix}=proposal;
 const n=tracks.length, visible=all?tracks:tracks.slice(0,2);
 const timing=measureProposal(tracks);
 const length=timing&&!timing.estimatedCount&&!timing.unknown?`${Math.floor(timing.known/60)}:${String(timing.known%60).padStart(2,'0')}`:undefined;
 const primary:AiDjConfirmAction=timedMix?'save':'queue';
 const normal={queue:t('Thêm cuối hàng chờ','Add to end of queue'),play:t('Phát','Play'),save:t('Lưu playlist','Save playlist')};
 const done={queue:t('Đã thêm','Added'),play:t('Đã phát','Played'),save:t('Đã tạo playlist','Playlist created')};
 function action(a:AiDjConfirmAction,isPrimary=false){const state=status(a),disabled=state!=='ready';
  const label=state==='done'?done[a]:state==='unknown'?t('Chưa xác nhận','Unconfirmed'):normal[a];
  return <Tap key={a} accessibilityLabel={label} testID={'dj-mix-'+a} accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled}
    accessibilityHint={a==='queue'?t('Nối sau toàn bộ hàng chờ, không đổi bài đang phát','Append after the existing queue without changing playback'):undefined}
    onPress={()=>accept(a)} style={[isPrimary?s.primary:s.menuItem,disabled&&{opacity:.7}]}>
    <Ionicons name={state==='done'?'checkmark':a==='queue'?'list':a==='save'?'bookmark-outline':'play-outline'} size={15} color={isPrimary?UI.bg:UI.text2}/>
    <Text style={[s.action,{color:isPrimary?UI.bg:UI.text}]}>{label}</Text>
   </Tap>;
 }
 if(editing&&editor)return <View testID="dj-mix-card" style={s.card}>{editor(()=>setEditing(false))}</View>;
 const editLabel=sharedPreview?t('Chọn và nghe thử','Choose & sample'):t('Chọn bài & chỉnh cùng DJ','Choose tracks & edit with DJ');
 const edit=editor?<Tap testID="dj-draft-edit" accessibilityRole="button" accessibilityLabel={sharedPreview?editLabel:t('Chọn bài và chỉnh cùng DJ','Choose tracks and edit with DJ')} onPress={()=>setEditing(true)} style={s.menuItem}>
   <Ionicons name="options-outline" size={16} color={UI.gold}/><Text style={[s.action,{color:UI.gold}]}>{editLabel}</Text>
 </Tap>:null;
 return <View testID="dj-mix-card" style={s.card}>
   <View style={s.heading}>
     <Text accessibilityRole="header" style={s.title}>{t('Bản mix nháp','Mix preview')}</Text>
     <Text style={s.duration}>{n+' '+t('bài',n===1?'track':'tracks')}{length?'  ·  '+length:''}</Text>
   </View>
   {visible.map((track,i)=><View key={track.id+':'+i} style={s.track}>
    {/^(file|content):\/\//i.test(track.artworkUrl||'')?<Image accessible={false} source={{uri:track.artworkUrl}} accessibilityIgnoresInvertColors style={s.art}/>:<Text style={s.number}>{i+1}</Text>}
    <View style={s.trackCopy}><Text numberOfLines={all?undefined:2} style={s.trackTitle}>{track.title}</Text><Text numberOfLines={all?undefined:1} style={s.artist}>{sharedPreview?[track.artist,track.album].filter(Boolean).join(' · '):track.artist}</Text></View>
   </View>)}
   {n>2&&<Tap accessibilityRole="button" testID="dj-mix-tracklist" aria-expanded={all} accessibilityState={{expanded:all}} onPress={()=>setAll(v=>!v)} style={s.trackToggle}>
     <Text style={s.artist}>{all?t('Thu gọn danh sách','Collapse tracklist'):t('Xem cả '+n+' bài','View all '+n+' tracks')}</Text><Ionicons name={all?'chevron-up':'chevron-down'} size={14} color={UI.text2}/></Tap>}
   {(all||sharedPreview)&&edit}
   {sharedPreview&&primary!=='save'&&action('save')}
   <View style={s.actionLine}>{action(primary,true)}
    <Tap testID="dj-mix-options" accessibilityRole="button" accessibilityLabel={t('Tuỳ chọn bản mix','Mix options')} aria-expanded={more} accessibilityState={{expanded:more}} onPress={()=>setMore(v=>!v)} style={s.more}><Ionicons name="ellipsis-horizontal" color={UI.text} size={20}/></Tap></View>
   <View style={[s.details,!more&&{display:'none'}]} accessibilityElementsHidden={!more} importantForAccessibility={more?'auto':'no-hide-descendants'} aria-hidden={!more}>
    {!all&&!sharedPreview&&edit}
    {proposal.note?<Text style={s.artist}>{proposal.note}</Text>:null}
    {(['play','save'] as const).filter(a=>a!==primary&&(!sharedPreview||a!=='save')).map(a=>action(a))}
    {children}
    <Tap accessibilityRole="button" accessibilityLabel={t('Bỏ qua đề xuất nhạc','Dismiss music preview')} style={s.menuItem} onPress={dismiss}><Ionicons name="close-outline" size={15} color={UI.text2}/><Text style={s.artist}>{t('Bỏ qua đề xuất','Dismiss preview')}</Text></Tap>
   </View>
 </View>;
}
const s=themedSheet(()=>({
 card:{backgroundColor:UI.fg(.052),borderRadius:18,paddingHorizontal:15,paddingVertical:13,gap:4},
 heading:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',flexWrap:'wrap',
   columnGap:10,rowGap:4,paddingBottom:10,borderBottomColor:UI.fg(.11),borderBottomWidth:1,marginBottom:2},
 title:{color:UI.text,fontSize:16,lineHeight:23,fontWeight:'700',letterSpacing:-.2,flexShrink:1},
 duration:{color:UI.text2,fontSize:13,lineHeight:18,fontVariant:['tabular-nums'],flexShrink:1},
 track:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:4},
 art:{width:36,height:36,borderRadius:6,backgroundColor:UI.fg(.07)},
 number:{minWidth:20,fontSize:14,color:UI.text2,textAlign:'center',fontVariant:['tabular-nums']},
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
