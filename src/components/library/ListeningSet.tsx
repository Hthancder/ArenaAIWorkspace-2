import React,{useMemo,useRef,useState} from 'react';
import {Text,View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useHolySic} from '../../context/HolySicContext';
import {relativeLuminance} from '../../constants/theme';
import {canListen,likedRuntime} from '../../services/library/likedListening';
import {useLocalLibrary} from '../local/LocalLibraryScreen';
import {Tap} from '../ui/Tap';
import {T,themedSheet} from '../../theme/ui';
import type {Track} from '../../types/music';

export function useListeningAvailability(){
  const {downloads,isBlocked,prefs}=useHolySic();
  const {files}=useLocalLibrary();
  return useMemo(()=>canListen(downloads,files,isBlocked),[downloads,files,isBlocked,prefs.blacklist]);
}

// Membership by reference: navigating or serving a different search result
// with the same id must not start an adjacent available track instead.
export function useListeningSet(rows:Track[]){
  const {isOnline,prefs,showToast}=useHolySic();
  const allowed=useListeningAvailability();
  return useMemo(()=>{
    const playable=rows.filter(t=>allowed(t,isOnline));
    const members=new Set(playable);
    const unavailable=()=>showToast(prefs.language==='vi'
      ?isOnline?'Bản này chưa sẵn sàng phát.':'Bản này chưa có trên máy.'
      :isOnline?'This recording isn’t available.':'No offline copy for this recording.');
    return {playable,row:(t:Track)=>({queueContext:playable,onPlay:members.has(t)?undefined:unavailable})};
  },[rows,isOnline,allowed,prefs.language,showToast]);
}

export function ResultPlay({playable,total,heading}:{playable:Track[];total:number;heading?:string}){
  const {prefs,palette,playTrack}=useHolySic();
  const vi=prefs.language==='vi',accent=palette.accent;
  const held=useRef(false),[pending,set]=useState(false);
  const play=async()=>{
    if(!playable.length||held.current)return;
    held.current=true;set(true);
    try{await playTrack(playable[0],playable,0,undefined,undefined,'quick');}
    finally{held.current=false;set(false);}
  };
  const n=playable.length;
  const detail=likedRuntime(playable,vi);
  return <View style={s.line} testID="library-results">
    <Text accessibilityRole={heading?'header':undefined} style={s.note}>{heading?heading+' · '+total:(vi?total+' bài trong thư viện':total+' songs in your library')+(detail&&n===total?' · '+detail:'')}</Text>
    {n>0&&<Tap accessibilityRole="button" testID="play-matches" disabled={pending}
      accessibilityLabel={vi?'Phát '+n+' kết quả':'Play '+n+' matches'}
      style={[s.play,{opacity:pending ? .5 : 1}]} onPress={()=>void play()}>
      <View style={[s.disc,{backgroundColor:accent}]}>
        <Ionicons name="play" color={relativeLuminance(accent)>.18?'#08080B':'#fff'} size={14}/>
      </View>
      <Text style={s.action}>{vi?'Phát '+n+' bài':'Play '+n}</Text>
    </Tap>}
  </View>;
}
const s=themedSheet(()=>({
  line:{paddingHorizontal:16,flexDirection:'row',alignItems:'center',flexWrap:'wrap',columnGap:9,minHeight:46,
    borderBottomWidth:1,borderColor:T.fg(.10),paddingVertical:2},
  note:{flexGrow:1,color:T.text2,fontSize:14,lineHeight:19,maxWidth:'100%'},
  play:{flexDirection:'row',alignItems:'center',gap:8,minHeight:44,paddingVertical:5,maxWidth:'100%'},
  disc:{borderRadius:15,width:30,height:30,alignItems:'center',justifyContent:'center',paddingLeft:2},
  action:{fontSize:14,color:T.text,fontWeight:'600',lineHeight:19,flexShrink:1},
}));
