// Shared visual grammar for in-chat music reviews. These labels are a view
// of the exact existing tracks, not album matches, art requests or actions.
import React,{useState} from 'react';
import {Image,Platform,StyleSheet,Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {T as UI,themedSheet} from '../../theme/ui';
import {measureProposal} from '../../services/ai-dj/proposalTiming';
import type {Track} from '../../types/music';

export function reviewClock(sec:number){
 const time=Math.max(0,Math.floor(sec));
 const m=Math.floor(time/60),s=String(time%60).padStart(2,'0');
 return m>=60?Math.floor(m/60)+':'+String(m%60).padStart(2,'0')+':'+s:m+':'+s;
}
export function exactDuration(track:Track){
 const timing=measureProposal([track]);
 if(!timing||timing.estimatedCount||timing.unknown||!timing.known)return;
 return reviewClock(timing.known);
}
export function recordingNote(track:Track,vi:boolean){
 return [track.artist,track.album,track.isLive?(vi?'Đài trực tiếp':'Live stream'):''].filter(Boolean).join(' · ');
}
export const RecordCaption=({title,detail,children}:{
 title:string;detail?:string;children?:React.ReactNode;
})=><View style={r.caption}>
 <Text style={r.trackTitle}>{title}</Text>
 {!!detail&&<Text style={r.detail}>{detail}</Text>}
 {children}
</View>;

export function RecordIndex({n,marked,vi,track,folio=false}:{n:number;marked?:boolean;vi:boolean;track?:Track;folio?:boolean}){
 const [missing,setMissing]=useState<string>();
 // Preserve an already local sleeve on device without asking for artwork
 // from a provider just because the listener opened a conversation.
 // Saved copies can retain their catalogue source id. Only the existing
 // local artwork handle matters here; never resolve a remote thumb.
 const uri=Platform.OS!=='web'&&track&&/^(file|content):\/\//i.test(track.artworkUrl)?
   track.artworkUrl:undefined;
 return <View
  {...(marked?{testID:'dj-held-slot-'+(n-1),accessible:true,accessibilityLabel:(vi?'Giữ vị trí ':'Pinned at ')+n}:{})}
  style={[r.index,folio&&(!uri||uri===missing)&&!marked&&r.folioIndex,marked&&r.pinned]}>
  {uri&&uri!==missing&&<Image accessible={false} style={r.thumb} accessibilityIgnoresInvertColors
    source={{uri}} onError={()=>setMissing(uri)}/>}
  <Text style={[r.number,marked&&r.accent]}>{String(n).padStart(2,'0')}</Text>
  {marked&&<Ionicons name="pin" size={11} color={UI.gold} aria-hidden/>}
 </View>;
}
const longWord=Platform.OS==='web'?{overflowWrap:'anywhere'} as const:undefined;
export const r=themedSheet(()=>({
 card:{minWidth:0,borderRadius:UI.radius??18,borderWidth:1,borderColor:UI.fg(.12),backgroundColor:UI.sheet,gap:0},
 band:{minWidth:0,flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:12,paddingVertical:12,
   backgroundColor:UI.fg(.038),borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.16),
   borderTopLeftRadius:(UI.radius??18)-1,borderTopRightRadius:(UI.radius??18)-1},
 spine:{alignSelf:'stretch',width:1,backgroundColor:UI.fg(.14)},
 paperTitle:{color:UI.text,fontSize:23,lineHeight:28,letterSpacing:-.56,fontWeight:'600',
   fontFamily:Platform.OS==='web'?'Georgia, serif':Platform.OS==='ios'?'Georgia':'serif',...longWord},
 caption:{flex:1,minWidth:0,gap:2},
 trackTitle:{color:UI.text,fontSize:15,lineHeight:20,fontWeight:'600',flexShrink:1,...longWord},
 accent:{color:UI.gold},
 detail:{color:UI.text2,fontSize:13,lineHeight:18,flexShrink:1,...longWord},
 count:{color:UI.text2,fontSize:13,lineHeight:18,fontVariant:['tabular-nums'],flexShrink:1,...longWord},
 list:{minWidth:0,paddingHorizontal:12},
 row:{flexDirection:'row',alignItems:'center',minWidth:0,gap:9,paddingVertical:9,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:UI.fg(.13)},
 footer:{minWidth:0,gap:7,paddingHorizontal:12,paddingVertical:10},
 index:{minWidth:29,maxWidth:'25%',minHeight:28,paddingHorizontal:4,paddingVertical:2,alignItems:'center',justifyContent:'center',
    alignSelf:'flex-start',backgroundColor:UI.fg(.048),borderRadius:4,gap:1},
 folioIndex:{backgroundColor:'transparent',paddingHorizontal:0,minWidth:20},
 thumb:{width:32,height:32,borderRadius:3,marginTop:2},
 pinned:{backgroundColor:UI.dark?'#FCD34D17':'#A1620715'},
 number:{color:UI.text2,fontVariant:['tabular-nums'],fontSize:11,lineHeight:15,fontWeight:'600',textAlign:'center',...longWord},
 button:{minWidth:44,minHeight:44,maxWidth:'100%',paddingHorizontal:9,paddingVertical:7,flexDirection:'row',
   gap:6,alignItems:'center',justifyContent:'center'},
 primary:{backgroundColor:UI.gold,borderRadius:10},
 buttonText:{color:UI.text,fontSize:14,lineHeight:19,fontWeight:'600',flexShrink:1,textAlign:'center',...longWord},
 inverse:{color:UI.bg},
 tools:{minWidth:0,flexDirection:'row',flexWrap:'wrap',alignItems:'center',gap:4},
}));
