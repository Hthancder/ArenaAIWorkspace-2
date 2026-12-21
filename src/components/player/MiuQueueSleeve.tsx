// The real new queue sleeve and Miu's paw share a single native playhead.
// The cover stays in its cell, beneath the same title/gesture target.
import React,{memo} from 'react';
import {Animated} from 'react-native';
import type {ListeningArrival} from '../../hooks/useListeningDj';
import {MiuAtDesk,MiuReach} from '../screens/DjMiu';
import {useMiuContact} from '../screens/useMiuContact';
import {ease,motionTrack} from '../screens/miuMotion';

function corner(t:number){return ease(t,0,.25)-ease(t,.57,.94);}
export function sleeveTilt(value:Animated.Value){
  const track=motionTrack(value,corner);
  return {transform:[
    {translateX:track(t=>t*9)},
    {translateY:track(t=>t*10)},
    {rotate:motionTrackDegrees(value)},
    {scale:track(t=>1-.47*t)},
  ]};
}
function motionTrackDegrees(value:Animated.Value){
  const inputRange=Array.from({length:49},(_,i)=>i/48);
  return value.interpolate({inputRange,outputRange:inputRange.map(t=>corner(t)*9+'deg')});
}

export function MiuQueueSleeve({arrival,value,motion}:{
  arrival:ListeningArrival;value:Animated.Value;motion:boolean;
}){
  const {show,progress}=useMiuContact(arrival.id,motion,arrival.at,value);
  return show&&motion?<Peek progress={progress}/>:null;
}
const Peek=memo(function Peek({progress}:{progress:Animated.Value}){
  const track=motionTrack(progress,t=>{
    const tip=corner(t);
    const look=ease(t,.14,.33)-ease(t,.68,.84);
    const press=ease(t,.41,.55)-ease(t,.55,.7);
    const blink=ease(t,.52,.57)-ease(t,.62,.68);
    return {lean:look,gaze:look,press,blink,x:123+3*look,y:114-14*look+5*press,tip};
  });
  return <Animated.View testID="miu-queue-sleeve" pointerEvents="none" accessible={false} aria-hidden
    importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={{position:'absolute',left:-6,top:-6,width:56,height:56,opacity:track(p=>p.tip),
      transform:[{translateY:track(p=>1.5*(1-p.tip))}]}}>
    <MiuAtDesk unit={.25} x={3} y={1} scale={.94} travel={3} track={track}/>
    <MiuReach unit={.25} track={track} x={102} y={122}/>
  </Animated.View>;
});
