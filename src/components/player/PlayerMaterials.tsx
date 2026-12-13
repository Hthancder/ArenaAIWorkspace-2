import React from 'react';
import { Animated, StyleSheet, View } from 'react-native';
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

// The rim stays attached to the photograph. Its two highlights move as a single
// layer under the existing device tilt signal, without another sensor subscription.
export function Lens({size,tilt,children}:{size:number;tilt?:Animated.Value;children:React.ReactNode}){
  const rim=Math.max(4,size*.046);
  return <View style={{width:size,height:size,borderRadius:size/2,shadowColor:'#080613',shadowOffset:{width:0,height:16},shadowOpacity:.38,shadowRadius:19}}>
    <LinearGradient colors={['#ffffffeb','#ffffff36','#08081362','#ffffff9c','#ffffff18']} locations={[0,.25,.54,.84,1]}
      start={{x:.16,y:.05}} end={{x:.9,y:.95}} style={{flex:1,padding:rim,borderRadius:size/2,borderWidth:1,borderColor:'#ffffff70'}}>
      <View style={{flex:1,borderRadius:size/2,overflow:'hidden',backgroundColor:'#17121d'}}>
        {children}
        <View style={[StyleSheet.absoluteFill,{borderWidth:1.5,borderColor:'#ffffff65',borderRadius:size/2}]}/>
      </View>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill,tilt&&{transform:[{rotate:tilt.interpolate({
        inputRange:[-1,1],outputRange:['-23deg','23deg'],extrapolate:'clamp'})}]}]}>
        <Svg width="100%" height="100%" viewBox="0 0 300 300">
          <Path fill="#ffffffc4" d="M12 100 A146 146 0 0 1 137 4 Q41 25 12 100"/>
          <Path fill="#ffffffc5" d="M179 292 A145 145 0 0 0 284 206 Q246 268 179 292"/>
          <Path fill="#ffffff20" d="M31 94 A132 132 0 0 1 248 62 Q163 40 31 94"/>
          <Path fill="none" stroke="#ffffff66" strokeWidth="1.4" d="M47 241 A138 138 0 0 0 150 287"/>
        </Svg>
      </Animated.View>
    </LinearGradient>
  </View>;
}
