// This is the *actual* first new queue sleeve, not a second image rendered for
// a celebration. It stays in its cell, beneath the same title/gesture target.
import React,{useLayoutEffect} from 'react';
import {Animated,View} from 'react-native';
import Svg,{G,Path} from 'react-native-svg';
import type {ListeningArrival} from '../../hooks/useListeningDj';
import {MiuAtDesk,MiuPaw} from '../screens/DjMiu';
import {ease,useMiuContact} from '../screens/useMiuContact';

export function sleeveTilt(value:Animated.Value){
  return {transform:[
    {translateX:value.interpolate({inputRange:[0,1],outputRange:[0,9]})},
    {translateY:value.interpolate({inputRange:[0,1],outputRange:[0,10]})},
    {rotate:value.interpolate({inputRange:[0,1],outputRange:['0deg','9deg']})},
    {scale:value.interpolate({inputRange:[0,1],outputRange:[1,.53]})},
  ]};
}

export function MiuQueueSleeve({arrival,value,motion}:{
  arrival:ListeningArrival;value:Animated.Value;motion:boolean;
}){
  const {t}=useMiuContact(arrival.id,motion,arrival.at);
  // Peek from behind the cover, turn the corner under the paw, then slide
  // the cover flush over the deck. Both objects use the same clock.
  const tip=ease(t,0,.25)-ease(t,.57,.94);
  const look=ease(t,.14,.33)-ease(t,.68,.84);
  const press=ease(t,.41,.55)-ease(t,.55,.7);
  const blink=ease(t,.52,.57)-ease(t,.62,.68);
  useLayoutEffect(()=>{value.setValue(tip);},[value,tip]);
  useLayoutEffect(()=>()=>value.setValue(0),[value]);
  if(t>=.94)return null;
  return <View testID="miu-queue-sleeve" pointerEvents="none" accessible={false} aria-hidden
    importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={{position:'absolute',left:-6,top:-6,width:56,height:56,opacity:tip}}>
    <Svg width={56} height={56} viewBox="0 0 224 224">
      <G transform={'translate('+(3+3*look)+' '+(1+6*(1-tip))+') scale(.94)'}>
        <MiuAtDesk lean={look} gaze={look} lookDown={look} press={press} blink={blink}/>
        <Path d={'M105 129Q117 139 128 '+(119-15*look+6*press)} stroke="#292136"
          fill="none" strokeLinecap="round" strokeWidth={18}/>
        <MiuPaw x={128} y={119-15*look+6*press}/>
      </G>
    </Svg>
  </View>;
}
