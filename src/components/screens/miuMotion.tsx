// All poses are authored in artwork units. Build the small timelines once,
// not in a timer or a render loop: only transform and opacity cross to the
// UI thread. The same tracks run on the web driver for the Expo preview.
import React from 'react';
import {Animated, Easing, Platform} from 'react-native';
import Svg from 'react-native-svg';

export const motionDriver={useNativeDriver:Platform.OS!=='web',isInteraction:false};
export function playhead(value:Animated.Value,duration:number){
  return Animated.timing(value,{toValue:1,duration,easing:Easing.linear,...motionDriver});
}
export type Signal=number|Animated.Value|Animated.AnimatedInterpolation<number>;
export function sum(a:Signal,b:Signal):Signal{
  return a===0?b:b===0?a:typeof a==='number'&&typeof b==='number'?a+b:Animated.add(a,b);
}
export function times(a:Signal,b:Signal):Signal{
  return a===0||b===0?0:a===1?b:b===1?a:typeof a==='number'&&typeof b==='number'?a*b:Animated.multiply(a,b);
}

export function ease(t:number,from:number,to:number){
  const x=Math.max(0,Math.min(1,(t-from)/(to-from)));
  return x*x*(3-2*x);
}

// Convert a contact sketch (reach, tip, return) to synchronized keyframes.
// Flat runs stay at their endpoints and need no intermediate graph nodes.
export function motionTrack<T>(value:Animated.Value,pose:(fraction:number)=>T,count=48){
  const points=Array.from({length:count+1},(_,i)=>pose(i/count));
  return (select:(p:T)=>number):Signal=>{
    const data=points.map(p=>select(p));
    if(data.every(n=>n===data[0]))return data[0];
    const inputRange:number[]=[],outputRange:number[]=[];
    data.forEach((n,i)=>{
      if(i&&i<count&&data[i-1]===n&&n===data[i+1])return;
      inputRange.push(i/count);outputRange.push(n);
    });
    return value.interpolate({inputRange,outputRange,extrapolate:'clamp'});
  };
}
export type Track<T>=ReturnType<typeof motionTrack<T>>;

type Props={
  unit:number;x:number;y:number;w:number;h:number;
  dx?:Signal;dy?:Signal;angle?:Signal;sx?:Signal;sy?:Signal;opacity?:Signal;
  children?:React.ReactNode; overlay?:React.ReactNode; testID?:string;
};

// A tight SVG layer with an explicit pivot (x,y); nested overlays inherit
// motion. No animated width/layout, SVG path rebuilding or JS frame listeners.
export const MiuLayer=React.memo(function MiuLayer({
  unit,x,y,w,h,dx=0,dy=0,angle=0,sx=1,sy=1,opacity=1,children,overlay,testID,
}:Props){
  const left=x-w/2,top=y-h/2;
  const rotate=typeof angle==='number'?`${angle}deg` as const:
    angle.interpolate({inputRange:[-360,360],outputRange:['-360deg','360deg']});
  return <Animated.View pointerEvents="none" testID={testID} style={{
    position:'absolute',left:left*unit,top:top*unit,width:w*unit,height:h*unit,
    opacity,transform:[{translateX:times(dx,unit)},{translateY:times(dy,unit)},
      {rotate},{scaleX:sx},{scaleY:sy}],
  }}>
    {children&&<Svg width="100%" height="100%" preserveAspectRatio="none"
      viewBox={[left,top,w,h].join(' ')}>{children}</Svg>}
    {overlay}
  </Animated.View>;
});


// Unlike a looping sequence of two timings, a single symmetric curve
// doesn't wait for a JS acknowledgement at each turning point.
export function useBarWave(active:boolean,duration:number,levels:number[][]){
  const [value]=React.useState(()=>new Animated.Value(0));
  React.useEffect(()=>{
    value.setValue(0);
    if(!active)return;
    const loop=Animated.loop(playhead(value,duration));
    loop.start();
    return ()=>loop.stop();
  },[value,active,duration]);
  return React.useMemo(()=>levels.map(outputRange=>value.interpolate({
    inputRange:outputRange.map((_,i)=>i/(outputRange.length-1)),outputRange,
  })),[value,levels]);
}
