import React from 'react';
import {View,Text,StyleSheet} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {LinearGradient} from 'expo-linear-gradient';
import Svg,{Path,Circle} from 'react-native-svg';
import {ArtworkImage} from '../ArtworkImage';
import {SpectrumBars} from './SpectrumBars';

// A static tuning dial fits even when a station only supplies a tiny favicon.
// The horizontal meter below is the sole moving layer and requires actual samples.
const ticks=Array.from({length:81},(_,i)=>{
  const a=(i-40)*Math.PI/60;
  const end=i%10===0?75:i%5===0?81:87;
  const pt=(r:number)=>[150+Math.sin(a)*r,139-Math.cos(a)*r].map(x=>x.toFixed(2)).join(' ');
  return 'M'+pt(92)+'L'+pt(end);
}).join(' ');
export const RadioCover=React.memo(function RadioCover({art,size,color,active,station}:{
  art:string;size:number;color:string;active:boolean;station:string;
}){
  return <LinearGradient colors={['#272439','#12101d','#080910']} style={{width:size,height:size,alignItems:'center'}} start={{x:0,y:0}} end={{x:.6,y:1}}>
    <LinearGradient colors={[color,'transparent']} style={[StyleSheet.absoluteFill,{opacity:.32}]} start={{x:0,y:0}} end={{x:.7,y:.85}}/>
    <Svg style={StyleSheet.absoluteFill} width={size} height={size} viewBox="0 0 300 300">
      <Circle cx={150} cy={139} r={112} fill="none" stroke="#ffffff21"/>
      <Circle cx={150} cy={139} r={103} fill="#09091452" stroke="#ffffff30"/>
      <Path d={ticks} stroke="#fff2d9" strokeWidth={1.4} opacity={.81} strokeLinecap="round"/>
      <Circle cx={150} cy={139} r={59} stroke="#ffffff24" fill="#ffffff09"/>
      <Circle cx={150} cy={139} r={49} stroke="#ffffff26" fill="#171522"/>
      <Path d="M150 36V71" stroke="#ff806b" strokeWidth={3} strokeLinecap="round"/>
    </Svg>
    <View style={{position:'absolute',top:size*.33,width:size*.266,height:size*.266,borderRadius:size*.133,
      overflow:'hidden',alignItems:'center',justifyContent:'center'}}>
      {art?<ArtworkImage source={{uri:art}} fallbackSeed={station} style={StyleSheet.absoluteFill}/>:<Ionicons name="radio-outline" size={size*.14} color="#faf2dc"/>}
    </View>
    <Text maxFontSizeMultiplier={1.1} style={{position:'absolute',bottom:'25%',color:'#ffe9ca',fontSize:10,fontWeight:'700',letterSpacing:3}}>RADIO</Text>
    <View style={{position:'absolute',bottom:'7%',width:'84%',height:46,justifyContent:'flex-end'}}>
      {active?<SpectrumBars bars={28} height={38} radio isPlaying color={color} colorHigh="#ffba84" peaks/>:
        <View style={{height:2,backgroundColor:'#ffffff38'}}/>}
    </View>
  </LinearGradient>
});
