import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import React from 'react';
import {StyleSheet,Text,View} from 'react-native';

export function SleeveFace({side,title,vi,waiting=false,id,status}:{side:number;title?:string;vi:boolean;waiting?:boolean;id?:string;status?:string}) {
  const disc=Math.round(side*(waiting?.36:.42));
  return <View testID={id} pointerEvents="none" accessible={false}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.matte,!waiting&&{paddingBottom:side*.13}]}>
    <LinearGradient colors={waiting?['#26232d','#17151d','#15131a']:['#2d2732','#1e1a24','#15131a']}
      locations={[0,.58,1]} start={{x:0,y:0}} end={{x:1,y:1}} style={StyleSheet.absoluteFill} />
    <View style={[styles.matteDisc,{width:disc,height:disc}]}>
      {!waiting&&<View style={[styles.matteOrbit,{width:disc*.76,height:disc*.76}]}/>}
      <Ionicons name="musical-note-outline" color="#d8cbd480" size={Math.round(Math.min(28,side*.11))}/>
    </View>
    {!waiting&&<View style={[styles.sleeveCaption,{left:side*.12,right:side*.12,bottom:side*.07}]}>
      <Text maxFontSizeMultiplier={1.25} numberOfLines={1}
        style={[styles.sleeveKicker,{fontSize:Math.min(11,side*.059)}]}>{status??(vi?'BÌA MẶC ĐỊNH':'DEFAULT SLEEVE')}</Text>
      {!!title&&<Text maxFontSizeMultiplier={1.25} numberOfLines={1}
        style={[styles.sleeveTitle,{fontSize:Math.min(16,side*.09)}]}>{title}</Text>}
    </View>}
  </View>;
}

const styles=StyleSheet.create({
  matte: { ...StyleSheet.absoluteFillObject, alignItems:'center', justifyContent:'center' },
  matteDisc: { borderRadius: 9999, borderColor:'#e5cce42d', borderWidth: StyleSheet.hairlineWidth,
    backgroundColor:'#cbb1ce07', alignItems:'center', justifyContent:'center' },
  matteOrbit:{position:'absolute',borderWidth:StyleSheet.hairlineWidth,borderRadius:9999,borderColor:'#e5cce42d'},
  sleeveCaption:{position:'absolute',alignItems:'center',gap:3},
  sleeveKicker:{color:'#d2b0bd',fontWeight:'600',letterSpacing:1.2,textAlign:'center'},
  sleeveTitle:{color:'#f1e8e7',fontWeight:'600',textAlign:'center'},
});
