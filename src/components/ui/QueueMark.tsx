import React from 'react';
import Svg,{Path} from 'react-native-svg';

// A single outline so the + always clears the list, including at large text sizes.
export function QueueMark({color,size=23}:{color:string;size?:number}){
  return <Svg width={size} height={size} viewBox="0 0 24 24" pointerEvents="none">
    <Path d="M3 5H20 M3 11H13 M3 17H10 M17.5 12.5V21 M13.25 16.75H21.75"
      fill="none" stroke={color} strokeWidth={2} strokeLinecap="round"/>
  </Svg>;
}
