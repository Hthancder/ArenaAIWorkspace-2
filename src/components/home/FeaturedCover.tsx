import {QueueMark} from '../ui/QueueMark';
import React from 'react';
import { Text, View, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { DISPLAY_SERIF } from '../../constants/theme';
import { ArtworkImage } from '../ArtworkImage';
import { Tap } from '../ui/Tap';
import { useCoverPanel } from './useCoverTint';
import type { CoverStyle } from '../../services/home/homeFeature';

export function FeaturedCover({ mode, size, vi, title, artist, uri, trackId, label, replay, onOpen, onEdit, onQueue }: {
  vi?:boolean; size?: 'low'|'medium'|'high';
  mode: CoverStyle; title: string; artist: string; uri: string; trackId?: string; label: string;
  onQueue?: () => void; replay?: boolean; onOpen?: () => void; onEdit?: () => void;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const panel = useCoverPanel(uri, '#38232c', trackId);
  const strip=height<390 && width>=480;
  const narrow = width < 360 || fontScale > 1.25 || strip;
  const kind = narrow ? 'compact' : !uri && mode === 'cinema' ? 'editorial' : mode;
  const cinema = kind === 'cinema', vinyl = kind === 'vinyl', compact = kind === 'compact';
  const delta=size==='low'?-1:size==='high'?1:0;
  // Keep a full, uncropped sleeve instead of a tiny thumbnail on narrow phones.
  const side = strip ? 52 : compact ? (fontScale > 1.25 ? 60 : 80+delta*8) : vinyl?(onQueue && width<410?86:120):120+delta*16;
  const art = <ArtworkImage trackId={trackId} source={{uri}} fallbackSeed={title}
    style={cinema ? StyleSheet.absoluteFillObject : {width:side,height:side,borderRadius:vinyl?3:9}} />;
  return (
    <View testID={'hs-personal-home-'+kind} style={{marginHorizontal:narrow?16:20, marginVertical:strip?3:12, overflow:'hidden',
      backgroundColor:panel,borderRadius:compact?14:20}}>
    <Tap delayLongPress={450} disabled={!onOpen} onPress={onOpen} onLongPress={onEdit}
      accessibilityRole="button" accessibilityLabel={[label,title,artist].filter(Boolean).join(', ')}
      style={{paddingRight:onQueue && !cinema ? (compact?44:50) : 0}}>
      {cinema && <>
        {art}
        <LinearGradient colors={['#000a','#0001','#000d','#000e']} locations={[0,.32,.77,1]}
          style={StyleSheet.absoluteFill}/>
      </>}
      <View style={{flexDirection:'row', alignItems:'center', padding:strip?5:compact?10:16,paddingVertical:strip?4:compact?10:vinyl?20+delta*10:16,gap:12}}>
        {!cinema && !vinyl && art}
        <View style={{flex:1,minWidth:0}}>
          <Text style={[styles.label,cinema && !!onQueue && {paddingRight:48}]}>{label}</Text>
          <View style={{height:cinema?114+delta*38:strip?0:compact?4:12}}/>
          <View style={{flexDirection:'row',alignItems:'center',gap:6}}>
            <View style={{flex:1}}>
              <Text numberOfLines={2} style={{color:'#fffaf2',fontFamily:DISPLAY_SERIF,
                fontSize:strip?18:compact?20:cinema?28:22,letterSpacing:-.5}}>{title}</Text>
              {!!artist && <Text numberOfLines={1} style={styles.artist}>{artist}</Text>}
            </View>
            {!onQueue && !vinyl && fontScale <= 1.25 && <Action replay={replay} />}
          </View>
          {!onQueue && (vinyl || fontScale > 1.25) && <View style={{marginTop:8}}><Action replay={replay}/></View>}
        </View>
        {vinyl && <View style={{width:side+Math.round(side*.28),justifyContent:'center'}}>
          <View style={[styles.disc,{width:side,height:side,overflow:'hidden'}]}>
            {[110,98,86,74].map(n=><View key={n} style={{position:'absolute',width:n,height:n,
              borderRadius:n/2,borderWidth:1,borderColor:'#fff2'}}/>)}
            <View style={{width:42,height:42,borderRadius:21,backgroundColor:'#efc687'}}/>
          </View>
          {art}
        </View>}
      </View>
    </Tap>
    {onQueue && <Tap accessibilityRole="button" accessibilityLabel={!vi ? 'Add to queue, '+title : 'Thêm vào hàng chờ, '+title}
      onPress={onQueue} style={{position:'absolute',right:compact?6:10,top:compact?6:10,width:46,height:46,alignItems:'center',justifyContent:'center'}}>
      <LinearGradient colors={['#fff9ed','#eadcc7']} style={{width:38,height:38,borderRadius:19,alignItems:'center',justifyContent:'center',
        borderWidth:1,borderColor:'#fffafaaf',shadowColor:'#000',shadowOpacity:.25,shadowRadius:6,shadowOffset:{width:0,height:3}}}>
        <QueueMark color="#312520" size={21}/>
      </LinearGradient>
    </Tap>}
    </View>
  );
}
function Action({replay}:{replay?:boolean}) {
  return <View style={styles.action}><Ionicons name={replay?'play':'chevron-forward'} size={20} color="#21151a"/></View>;
}
const styles=StyleSheet.create({
  disc:{position:'absolute',right:0,width:120,height:120,borderRadius:60,backgroundColor:'#111115',justifyContent:'center',alignItems:'center'},
  action:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:'#fff3de'},
  label:{fontSize:11,fontWeight:'700',letterSpacing:1,color:'#fff0d5',textTransform:'uppercase'},
  artist:{fontSize:13,color:'#f4e3de',marginTop:3},
});
