import React, {memo, useId, useState} from 'react';
import {Image, StyleSheet, View} from 'react-native';
import Svg, {Circle, Defs, LinearGradient, Path, RadialGradient, Rect, Stop} from 'react-native-svg';
import {deviceArtwork} from '../../services/audio/devicePlayback';
import type {Track} from '../../types/music';

// Local artwork only. The printed landscape also covers a missing or unreadable image.
const inks = [
  ['#342941','#c86b61','#ffcd91','#ffefbc','#b55d53','#753c4b','#301f35'],
  ['#132840','#527e94','#f4c59f','#fbe8cd','#618895','#335468','#132839'],
  ['#423558','#ae7596','#f6b9a6','#ffe0bf','#a16780','#674360','#302441'],
];

const Landscape = memo(function Landscape({variant, detail}:{variant:number;detail:boolean}) {
  const id='sky'+useId().replace(/[^\w]/g,'');
  const [top,middle,horizon,sun,far,mid,near]=inks[variant%inks.length];
  const style=variant%3;
  const x=[67,32,52][style];
  return <Svg viewBox="0 0 100 100" width="100%" height="100%">
    <Defs>
      <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
        <Stop offset="0" stopColor={top}/><Stop offset=".39" stopColor={middle}/>
        <Stop offset=".62" stopColor={horizon}/><Stop offset="1" stopColor={mid}/>
      </LinearGradient>
    </Defs>
    <Rect width={100} height={100} fill={'url(#'+id+')'}/>
    {style===1 ? <>
      <Circle cx={27} cy={26} r={8} fill={sun}/>
      <Path d="M0 26L17 43 22 41 48 58 75 48 87 38 100 30V100H0Z" fill={far}/>
      <Path d="M0 39L29 52 48 59 66 58 88 46 100 43V100H0Z" fill={mid}/>
      <Path d="M46 59Q86 58 49 66Q28 70 60 74Q92 78 61 100H19Q65 81 44 78Q0 69 43 64Q73 60 46 59Z" fill={horizon}/>
      <Path d="M0 46L10 58 21 62 32 65 14 67 0 78ZM100 48L88 54 75 64 67 68 89 72 100 78ZM0 82L20 84 0 96ZM100 83L79 100H100Z" fill={near}/>
    </> : style===2 ? <>
      <Circle cx={55} cy={51} r={24} fill={sun}/>
      <Path d="M0 55L28 49 60 59 83 50 100 45V100H0Z" fill={far}/>
      <Path d="M0 54Q16 50 42 62T100 58V100H0Z" fill={mid}/>
      <Path d="M0 82Q23 75 47 75T100 61V100H0Z" fill={near}/>
      <Path d="M68 71l4 -11 2 6 4 -15 4 15 5 -11 4 11z" fill={near}/>
    </> : <>
    <Circle cx={x} cy={41} r={12} fill={sun}/>
    {detail && <Path d="M0 28l29 -2 -17 2 30 1 -42 1ZM51 33l30 -2 -8 2 27 -1v1ZM61 47l39 -3v2Z" fill={sun} opacity={.19}/>}
    <Path d="M0 36L9 42 19 40 22 42 25 41 44 50 52 49 60 52 77 45 85 46 100 38V62H0Z" fill={far}/>
    <Path d="M0 43L15 49 22 48 45 56 53 56 60 58 79 51 87 52 100 47V62H0Z" fill={mid}/>
    <Path d="M0 51L16 54 24 57 43 59 52 62H0ZM100 53L87 56 78 59 64 62H100Z" fill={near}/>
    <Path d={'M'+x+' 62m-3 0h6l-4 1h-1zm-2 2h11l-6 1zm-2 3h10l-8 1zm3 3h9l-11 1zm-3 4h14l-10 1zm2 4h9l-15 1z'} fill={sun} opacity={.83}/>
    <Path d="M0 65Q13 66 25 71L41 74 28 75 0 73ZM100 68L88 71 77 72 100 73Z" fill={mid}/>
    <Path d="M0 71L19 76 30 82 52 88 65 89 81 80 93 78 100 75V100H0Z" fill={near}/>
    {detail && <>
      <Path d="M18 35q2 -1 4 1q1 -3 4 -3M28 30q1 -1 3 0q1 -2 3 -2M16 29q1 0 2 1l2 -2" stroke={near} strokeWidth=".7" fill="none"/>
      <Path d="M2 0V100M3 0V100" stroke={sun} strokeWidth=".4" opacity=".33"/>
    </>}
    </>}
  </Svg>;
});

export const QuickCover=memo(function QuickCover({uri,variant,size}:{uri:string;variant:number;size:number}) {
  const [broken,setBroken]=useState('');
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={{width:size,height:size,borderRadius:size>60?6:8,overflow:'hidden'}}>
    {uri && uri!==broken
      ? <Image accessible={false} source={{uri}} resizeMode="cover" style={StyleSheet.absoluteFill} onError={()=>setBroken(uri)}/>
      : <Landscape variant={variant} detail={size>60}/>}
    <View style={[StyleSheet.absoluteFill,{borderRadius:size>60?6:8,borderWidth:1,borderColor:'#ffffff24'}]}/>
  </View>;
});

const Record=memo(function Record({size,color}:{size:number;color:string}) {
  const id='grooves'+useId().replace(/[^\w]/g,'');
  return <Svg width={size} height={size} viewBox="0 0 100 100" style={{position:'absolute',right:0}}>
    <Defs><LinearGradient id={id} x1="25%" y1="0%" x2="75%" y2="100%">
      <Stop offset="0" stopColor="#111119"/><Stop offset=".35" stopColor="#16151b"/>
      <Stop offset=".45" stopColor="#4c4549"/><Stop offset=".51" stopColor="#25232b"/>
      <Stop offset=".65" stopColor="#101016"/><Stop offset="1" stopColor="#1b191f"/>
    </LinearGradient></Defs>
    <Circle cx={50} cy={50} r={49} fill={'url(#'+id+')'} stroke="#51494c" strokeWidth=".7"/>
    {Array.from({length:19},(_,i)=><Circle key={i} cx={50} cy={50} r={21+i*1.45} fill="none"
      stroke={i%5===3?'#08080c':'#ffffff'} strokeOpacity={i%5===3 ? .7 : .12} strokeWidth={i%5===3 ? .8 : .28}/>)}
    <Circle cx={50} cy={50} r={17} fill={color}/>
    <Circle cx={50} cy={50} r={14} fill="none" stroke="#211118" strokeOpacity=".38" strokeWidth=".6"/>
    <Circle cx={50} cy={50} r={2.7} fill="#18161e"/>
  </Svg>;
});

export function QuickSleeve({track,size,tint}:{track?:Track;size:number;tint:string}) {
  const id='wash'+useId().replace(/[^\w]/g,'');
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={{height:size+28,alignItems:'center',justifyContent:'center'}}>
    <Svg width="100%" height={size*1.65} style={{position:'absolute',top:0}}>
      <Defs><RadialGradient id={id} cx="50%" cy="45%" rx="55%" ry="45%">
        <Stop offset="0" stopColor={tint} stopOpacity=".35"/><Stop offset="1" stopColor={tint} stopOpacity="0"/>
      </RadialGradient></Defs>
      <Rect width="100%" height="100%" fill={'url(#'+id+')'}/>
    </Svg>
    <View style={{width:size*1.61,justifyContent:'center'}}>
      <Record size={size*.975} color={tint}/>
      <View style={{width:size,shadowColor:'#08050b',shadowOpacity:.46,shadowOffset:{width:3,height:6},shadowRadius:8}}>
        <QuickCover uri={track?deviceArtwork(track):''} size={size} variant={0}/>
      </View>
    </View>
  </View>;
}
