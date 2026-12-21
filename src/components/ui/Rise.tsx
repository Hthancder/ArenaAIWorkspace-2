import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, Platform} from 'react-native';
import type {HolySicPreferences} from '../../constants/preferences';

type Level = NonNullable<HolySicPreferences['motionFx']>;
const ENTRY = {
  off: {rows:0, distance:0, time:0, stagger:0},
  low: {rows:4, distance:3, time:140, stagger:18},
  medium: {rows:6, distance:7, time:210, stagger:22},
  high: {rows:8, distance:10, time:260, stagger:26},
} satisfies Record<Level,{rows:number;distance:number;time:number;stagger:number}>;

/** Animate only the leading edge as a list arrives. Keep the same row and
 * focus during settling or when motion is turned off mid-flight. */
export function Rise({index, level, children}:React.PropsWithChildren<{index:number;level:Level}>) {
  const first = useRef({index, style:ENTRY[level]}).current;
  const skip = level === 'off' || first.index >= first.style.rows;
  const [progress] = useState(()=>new Animated.Value(skip?1:0));
  const [settled,setSettled] = useState(skip);
  useEffect(()=>{
    if(skip){setSettled(true);return;}
    if(settled)return;
    const enter=Animated.timing(progress,{
      toValue:1,duration:first.style.time,delay:first.index*first.style.stagger,
      easing:Easing.out(Easing.cubic),useNativeDriver:Platform.OS!=='web',isInteraction:false,
    });
    enter.start(({finished})=>{if(finished)setSettled(true);});
    return ()=>enter.stop();
  },[skip,settled,progress,first]);
  return <Animated.View style={skip||settled?undefined:{
    opacity:progress,
    transform:[{translateY:progress.interpolate({inputRange:[0,1],outputRange:[first.style.distance,0]})}],
  }}>{children}</Animated.View>;
}
