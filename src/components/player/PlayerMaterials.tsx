import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Path } from 'react-native-svg';

// The grooves are a single static path. No clock, bitmap or per-frame SVG updates.
const grooves = Array.from({length:46},(_,i)=>{
  const r=47+i*1.69;
  return i%10===2?'':`M${128-r} 128a${r} ${r} 0 1 0 ${r*2} 0a${r} ${r} 0 1 0 ${-r*2} 0`;
}).join('');
export const VinylEdge=React.memo(function VinylEdge({size}:{size:number}){
  return <View pointerEvents="none" style={{position:'absolute',right:0,top:'2%',width:size,height:size,
    borderRadius:size/2,backgroundColor:'#09090b',overflow:'hidden',borderWidth:1,borderColor:'#ffffff36'}}>
    <LinearGradient colors={['#09090b','#18171b','#48464a','#151518','#08080a','#201f24','#68656a','#1a191e','#070709']}
      locations={[0,.18,.26,.31,.49,.68,.77,.81,1]} start={{x:0,y:0}} end={{x:.23,y:1}} style={StyleSheet.absoluteFill}/>
    <Svg style={StyleSheet.absoluteFill} width={size-2} height={size-2} viewBox="0 0 256 256">
      <Path d={grooves} stroke="#b8b1aa" strokeWidth=".64" fill="none" opacity={.26}/>
      <Path d="M1 128a127 127 0 1 0 254 0a127 127 0 1 0 -254 0" stroke="#fff" strokeWidth=".7" fill="none" opacity={.34}/>
    </Svg>
  </View>;
});

export const SleeveFold=React.memo(function SleeveFold(){
  return <LinearGradient pointerEvents="none" style={StyleSheet.absoluteFill} start={{x:0,y:0}} end={{x:1,y:0}}
    colors={['#00000042','#ffffff40','#00000018','#00000000','#00000000','#ffffff20','#00000021']}
    locations={[0,.008,.017,.032,.96,.993,1]}/>;
});
