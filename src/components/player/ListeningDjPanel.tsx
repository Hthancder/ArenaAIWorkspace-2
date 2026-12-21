// Local listening suggestions live in Up Next, not in a second player.
// A peek never opens the pane, touches transport, or claims a model ran.
import React,{useEffect,useRef,useState} from 'react';
import {Animated,Platform,ScrollView,StyleSheet,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import type {ListeningDj} from '../../hooks/useListeningDj';
import type {DjAction} from '../../services/ai-dj/djCompanion';
import type {ArtworkPalette} from '../../constants/theme';
import {formatTimeSec} from '../HolySicIcons';
import {Tap} from '../ui/Tap';
import {DjMiu} from '../screens/DjMiu';
import {playhead} from '../screens/miuMotion';
import {useDjAppearance,useDjForeground,useDjScreenReader} from '../screens/useDjAppearance';

function useCompanion(motion:boolean){
  const {mascot,ready,failed}=useDjAppearance();
  const foreground=useDjForeground(),reader=useDjScreenReader();
  const show=ready&&!failed&&mascot;
  return {show,animate:show&&motion&&foreground&&!reader};
}

// Pure decoration in the footprint of the existing Queue icon. In a compact,
// icons-only toolbar the list stays identifiable throughout the greeting.
export function ListeningMark({id,seen,motion,size,color}:{
  id:string;seen:React.RefObject<string>;motion:boolean;size:number;color:string;
}){
  const {animate}=useCompanion(motion);
  // One native envelope, including the hold: a busy JS thread must not
  // strand the greeting over the user's queue icon.
  const [position]=useState(()=>new Animated.Value(0));
  const motionStyle=React.useMemo(()=>{
    const lift=position.interpolate({
      inputRange:[0,.04,.10,.14,.86,.90,.96,1],outputRange:[0,.18,.82,1,1,.82,.18,0],
    });
    return {
      icon:{opacity:lift.interpolate({inputRange:[0,1],outputRange:[1,0]})},
      cat:{opacity:lift,transform:[{translateY:lift.interpolate({inputRange:[0,1],outputRange:[5,0]})}]},
    };
  },[position]);
  const [peek,setPeek]=useState(false);
  useEffect(()=>{
    if(!animate||seen.current===id)return;
    seen.current=id;
    position.setValue(0);
    const enter=playhead(position,1720);
    setPeek(true);
    enter.start(({finished})=>{if(finished)setPeek(false);});
    return ()=>{enter.stop();position.setValue(0);setPeek(false);};
  },[animate,id,seen,position]);
  return <View pointerEvents="none" testID="listening-dj-mark" aria-hidden accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" style={{justifyContent:'center',alignItems:'center'}}>
    <Animated.View style={motionStyle.icon}>
      <Ionicons name="list" size={size} color={color}/>
      <View style={s.dot}/>
    </Animated.View>
    {animate&&peek&&<Animated.View style={[{position:'absolute',top:-7,left:-7},motionStyle.cat]}>
      <DjMiu size={32} action="review" animate flourish={0}/>
    </Animated.View>}
  </View>;
}

function Companion({action,motion,size,flourish=0}:{action:DjAction;motion:boolean;size:number;flourish?:number}){
  const {show,animate}=useCompanion(motion);
  return show?<DjMiu size={size} action={action} animate={animate} flourish={flourish}/>:null;
}

type Props={dj:ListeningDj;motion:boolean;vi:boolean;palette:ArtworkPalette};
function trackCount(n:number,vi:boolean){return n+(vi?' bài':n===1?' track':' tracks');}

export function ListeningRow({dj,motion,vi,palette,open,button}:Props&{open:()=>void;button:React.RefObject<View|null>}){
  const n=trackCount(dj.tracks.length,vi);
  if(dj.phase==='ready'&&dj.tracks.length)return <Tap ref={button} feedback="opacity" testID="listening-dj-open"
    accessibilityRole="button" accessibilityLabel={vi?'Xem '+n+' gợi ý từ nhạc trên máy':'Review '+n+' suggested from this device'}
    style={s.row} onPress={open}>
    <Companion action="review" size={48} motion={motion}/>
    <View style={s.copy}>
      <Text style={s.title}>{vi?'Gợi ý nối tiếp':'Suggested next'}</Text>
      <Text style={s.detail}>{n+(vi?' trên máy':' on this device')}</Text>
    </View>
    <Ionicons name="chevron-forward" size={18} color={palette.accent}/>
  </Tap>;
  let text:string,action:DjAction;
  switch(dj.phase){
    case 'choosing':action='fitting';text=vi?'Đang chọn nhạc trên máy…':'Picking from this device…';break;
    case 'applying':action='mix';text=vi?'Đang thêm vào cuối hàng chờ…':'Adding to the end of the queue…';break;
    case 'added':action='complete';text=vi?'Đã thêm '+trackCount(dj.count,true)+' vào cuối hàng chờ':'Added '+trackCount(dj.count,false)+' at the end';break;
    case 'stale':action='interrupted';text=vi?'Gợi ý này không còn phù hợp.':'This suggestion is no longer available.';break;
    case 'failed':action='failed';text=vi?'Chưa xác nhận được. Xem lại hàng chờ trước khi thêm.':'Not confirmed. Check the queue before adding again.';break;
    default:return null;
  }
  return <View style={s.row} testID={dj.phase==='added'?'listening-dj-receipt':'listening-dj-state'}>
    {dj.phase!=='added'&&<Companion action={action} motion={motion} size={48}/>}
    {dj.phase==='added'&&<Ionicons name="checkmark" color={palette.accent} size={21}/>}
    <Text style={[s.copy,s.title]} accessibilityLiveRegion={dj.phase==='choosing'?'none':'polite'}>{text}</Text>
  </View>;
}

function reason(source:ListeningDj['source'],vi:boolean){
  switch(source){
    case 'album':return vi?'Bài đầu cùng album với bài đang nghe.':'The first pick is from the same album.';
    case 'artist':return vi?'Bài đầu cùng nghệ sĩ với bài đang nghe.':'The first pick is by the same artist.';
    case 'mix':return vi?'Bài đầu cùng thể loại với bài đang nghe.':'The first pick shares the current genre.';
    default:return vi?'Chọn từ nhạc đã có trên máy.':'Chosen from music on this device.';
  }
}

export type ListeningDraft={id:string;ids:readonly string[]};
// A draft is bound to one offer, not to row offsets or a song title. Rotation
// may remount the pane in another column; it must not reselect omitted rows.
export function ListeningReview({dj,motion,vi,palette,draft,back,compact}:Props&{
  draft:React.RefObject<ListeningDraft|null>;back:()=>void;compact:boolean;
}){
  const [selected,setSelected]=useState(()=>draft.current?.id===dj.id?draft.current.ids:dj.tracks.map(t=>t.id));
  const [gesture,setGesture]=useState<DjAction>('listening');
  const backButton=useRef<View>(null);
  useEffect(()=>{if(Platform.OS==='web')backButton.current?.focus();},[]);
  const ids=dj.tracks.filter(t=>selected.includes(t.id)).map(t=>t.id);
  const change=(id:string)=>{
    const kept=ids.includes(id);
    const next=kept?ids.filter(i=>i!==id):[...ids,id];
    draft.current={id:dj.id,ids:next};
    setSelected(next);
    setGesture(kept?'fitting':'cue');
  };
  return <ScrollView testID="listening-dj-review" contentContainerStyle={s.page} style={{flex:1}}
    keyboardShouldPersistTaps="handled">
    <Tap testID="listening-dj-back" accessibilityRole="button" accessibilityLabel={vi?'Quay lại hàng chờ':'Back to queue'} ref={backButton} feedback="opacity" style={s.back} onPress={back}>
      <Ionicons name="chevron-back" color={palette.accent} size={18}/>
      <Text style={[s.link,{color:palette.accent}]}>{vi?'Hàng chờ':'Up Next'}</Text>
    </Tap>
    <View style={[s.lead,compact&&{paddingBottom:5}]}>
      <Companion action={gesture} flourish={ids.length} size={compact?62:76} motion={motion}/>
      <View style={s.copy}>
        <Text accessibilityRole="header" style={[s.heading,compact&&{fontSize:18}]}>{vi?'Gợi ý nối tiếp':'Suggested next'}</Text>
        <Text style={s.detail}>{reason(dj.source,vi)}</Text>
      </View>
    </View>
    {dj.tracks.map((track,index)=>{
      const picked=ids.includes(track.id);
      const time=!track.durationEstimated&&Number.isFinite(track.durationSec)&&track.durationSec>0?formatTimeSec(track.durationSec):null;
      const info=[track.artist,track.album,time].filter(Boolean).join(' · ');
      const toggle=()=>change(track.id);
      return <Tap key={track.id} testID={'listening-dj-track-'+index} accessibilityRole="checkbox"
        accessibilityLabel={[track.title,info].filter(Boolean).join(' · ')} accessibilityState={{checked:picked}}
        aria-checked={picked} onPress={toggle} feedback="opacity" style={[s.pick,compact&&s.tightPick]}
        {...(Platform.OS==='web'?{onKeyDown:(e:React.KeyboardEvent)=>{
          if(e.key===' '){e.preventDefault();e.stopPropagation();if(!e.repeat)toggle();}
        }}:{})}>
        <Text style={s.number}>{String(index+1).padStart(2,'0')}</Text>
        <View style={s.copy}>
          <Text style={s.title}>{track.title}</Text>
          {!!info&&<Text style={s.detail}>{info}</Text>}
        </View>
        <Ionicons name={picked?'checkmark-circle':'ellipse-outline'} color={picked?palette.accent:'#ffffff88'} size={23}/>
      </Tap>;
    })}
    <Tap testID="listening-dj-apply" accessibilityRole="button" accessibilityState={{disabled:!ids.length}}
      disabled={!ids.length} feedback="opacity" style={[s.add,{backgroundColor:palette.accent},compact&&{marginTop:6},!ids.length&&{opacity:.5}]}
      onPress={()=>{if(ids.length&&dj.phase==='ready')dj.apply(ids);}}>
      <Text style={[s.label,{color:palette.onAccent}]}>{ids.length?
        (vi?'Thêm '+trackCount(ids.length,true)+' vào cuối hàng chờ':'Add '+trackCount(ids.length,false)+' to queue end'):
        (vi?'Chọn bài để thêm':'Select tracks to add')}</Text>
    </Tap>
    <View style={s.secondary}>
      <Tap testID="listening-dj-dismiss" accessibilityRole="button" feedback="opacity" style={s.action}
        accessibilityLabel={vi?'Bỏ qua gợi ý lần này':'Dismiss this suggestion'} onPress={dj.dismiss}>
        <Text style={s.link}>{vi?'Bỏ qua':'Dismiss'}</Text>
      </Tap>
      <Tap testID="listening-dj-snooze" accessibilityRole="button" feedback="opacity" style={s.action}
        accessibilityLabel={vi?'Ẩn gợi ý trong 1 giờ':'Snooze suggestions for one hour'} onPress={dj.snooze}>
        <Text style={s.link}>{vi?'Ẩn gợi ý 1 giờ':'Snooze for 1 hour'}</Text>
      </Tap>
    </View>
  </ScrollView>;
}

const s=StyleSheet.create({
  dot:{position:'absolute',top:-2,right:-4,width:8,height:8,borderRadius:4,backgroundColor:'#ffcd69',borderColor:'#30212c',borderWidth:1},
  row:{flexDirection:'row',alignItems:'center',gap:10,minHeight:54,paddingVertical:5,paddingRight:5,
    borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#ffffff24',marginTop:6,marginBottom:3},
  copy:{flex:1,minWidth:0,gap:2},
  title:{fontWeight:'700',color:'white',fontSize:15},
  detail:{color:'#ffffffc9',fontSize:13},
  page:{paddingBottom:12},
  back:{minHeight:44,alignSelf:'flex-start',flexDirection:'row',alignItems:'center',gap:4,paddingRight:12},
  lead:{flexDirection:'row',alignItems:'center',gap:12,paddingBottom:12},
  heading:{fontSize:20,fontWeight:'800',letterSpacing:-.35,color:'white'},
  pick:{flexDirection:'row',gap:10,minHeight:55,alignItems:'center',paddingVertical:8,paddingRight:3,
    borderTopWidth:StyleSheet.hairlineWidth,borderTopColor:'#ffffff24'},
  tightPick:{minHeight:44,paddingVertical:4},
  number:{color:'#ffffffba',fontSize:13,fontWeight:'600',fontVariant:['tabular-nums']},
  label:{fontWeight:'700',textAlign:'center',fontSize:15},
  add:{marginTop:12,minHeight:46,paddingHorizontal:14,paddingVertical:10,borderRadius:16,justifyContent:'center'},
  secondary:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-evenly',paddingTop:4},
  action:{justifyContent:'center',minHeight:44,paddingHorizontal:8},
  link:{fontSize:14,fontWeight:'600',color:'#ffffffe0',flexShrink:1},
});
