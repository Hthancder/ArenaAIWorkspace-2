import React, {useLayoutEffect, useRef, useState} from 'react';
import {Animated,Easing,Platform,StyleSheet,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {PlaybackClock} from '../../services/audio/playbackClock';
import {closingAt, type EndSurface} from '../../services/playback/ending';
const driver={isInteraction:false,useNativeDriver:Platform.OS!=='web'};

// No timer and no setState on audio ticks. Only interpolate the short interval
// between reports. A seek out of the ending restores the art immediately.
export function useClosing(enabled:boolean,playing:boolean,duration:number,row?:string) {
  const [value]=useState(()=>new Animated.Value(0));
  const last=useRef(row);
  useLayoutEffect(()=>{
    const changed=last.current!==row;
    last.current=row;
    value.setValue(0);
    // Never hold a half-closed shutter through pause, errors, buffering or an
    // editor hold. No callbacks here can advance a track, replay or emit a cue.
    if(!enabled || !playing) return;
    let anim:Animated.CompositeAnimation|undefined;
    const sample=()=>{
      const position=PlaybackClock.get();
      const now=closingAt(position,duration);
      if(!now){
        if(anim){anim.stop();anim=undefined;value.setValue(0)}
        return;
      }
      anim?.stop();
      const rate=PlaybackClock.rate();
      const dt=Math.min(.24,Math.max(0,(duration-position)/rate));
      value.setValue(now);
      anim=Animated.timing(value,{...driver,toValue:closingAt(Math.min(duration,position+dt*rate),duration),
        duration:Math.max(60,dt*1000),easing:Easing.linear});
      anim.start();
    };
    // A newly selected row must not inherit a stale report from its predecessor.
    if(!changed)sample();
    const off=PlaybackClock.subscribe(sample);
    return ()=>{off();anim?.stop()};
  },[enabled,playing,duration,row,value]);
  return value;
}

export function CoverEnding({value,effect,full=true}:{value:Animated.Value;effect:EndSurface;full?:boolean}){
  if(effect==='iris')return <Aperture value={value} full={full}/>;
  if(effect==='off'||effect==='settle'||effect==='sleeve'||effect==='lyric-dim')return null;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill,{bottom:full?0:'22%',overflow:'hidden',alignItems:'center',justifyContent:'center'}]}>
    {effect==='fade' ? <Animated.View testID="ending-fade" style={[StyleSheet.absoluteFill,{backgroundColor:'#090811',
      opacity:value.interpolate({inputRange:[0,.65,1],outputRange:[0,.38,.78]})}]}/> :
      <View style={{width:'100%',aspectRatio:1}}><Ripple value={value}/></View>}
  </View>;
}

export function Ripple({value}:{value:Animated.Value}) {
  return <Animated.View pointerEvents="none" testID="ending-ripple" style={[StyleSheet.absoluteFill,{
    borderRadius:999,borderWidth:2,borderColor:'#fff6e3',backgroundColor:'#ffe9ff26',
    opacity:value.interpolate({inputRange:[0,.12,.48,.97,1],outputRange:[0,.12,.8,0,0]}),
    transform:[{scale:value.interpolate({inputRange:[0,1],outputRange:[.05,1.2]})}],
  }]}/>;
}

export function Aperture({value,full=false}:{value:Animated.Value;full?:boolean}) {
  const [height,setHeight]=useState(0);
  return <View pointerEvents="none" testID="cinema-ending" onLayout={e=>setHeight(e.nativeEvent.layout.height)}
    style={[StyleSheet.absoluteFill,{bottom:full?0:'22%',overflow:'hidden'}]}>
    {height>0 && <>
      {[-1,1].map(side=><Animated.View key={side} testID={side<0?'iris-top':'iris-bottom'}
        style={{position:'absolute',left:0,right:0,top:side<0?0:'50%',height:'50%',backgroundColor:'#09080e',
          transform:[{translateY:value.interpolate({inputRange:[0,1],outputRange:[side*(height/2+1),side*1.5]})}]}}/>)}
      <Animated.View style={{position:'absolute',top:'50%',marginTop:-1,left:0,right:0,height:2,
        opacity:value.interpolate({inputRange:[0,.76,1],outputRange:[0,0,1]}),
        transform:[{scaleX:value.interpolate({inputRange:[0,.75,1],outputRange:[1,1,.4]})}]}}>
        <LinearGradient colors={['#ffd7a000','#fff1c3','#ffd7a000']} start={{x:0,y:0}} end={{x:1,y:0}} style={{flex:1}}/>
      </Animated.View>
    </>}
  </View>;
}
