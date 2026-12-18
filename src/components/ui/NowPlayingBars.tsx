// The music row keeps a recognisable play/pause cue without motion. Only
// the visible, playing row animates, and only when motion is enabled.
import React, {useEffect,useState} from 'react';
import {Animated,Easing,Platform,View} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';
import {useOnScreen} from '../../services/appActivity';
import {usePlayerCovering} from '../../services/ui/playerStack';
import {useTabSeen} from '../../services/ui/tabSeen';

const BARS=[
  {lo:.3,hi:1,ms:420,play:.76},
  {lo:.45,hi:.75,ms:360,play:1},
  {lo:.25,hi:.95,ms:480,play:.58},
];

export function NowPlayingBars({playing,color,size=16}:{playing:boolean;color:string;size?:number}) {
  const {ambient,prefs}=useHolySic();
  const [vals]=useState(()=>BARS.map(bar=>new Animated.Value(bar.lo)));
  const covered=usePlayerCovering(), appActive=useOnScreen(), tabSeen=useTabSeen();
  const animate=playing&&!covered&&appActive&&tabSeen&&
    !ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off';
  useEffect(()=>{
    if(!animate)return;
    const loops=vals.map((v,i)=>{
      const b=BARS[i];
      v.setValue(b.lo);
      const timing=(toValue:number,duration:number)=>Animated.timing(v,{
        toValue,duration,easing:Easing.inOut(Easing.sin),useNativeDriver:Platform.OS!=='web',isInteraction:false,
      });
      return Animated.loop(Animated.sequence([timing(b.hi,b.ms),timing(b.lo,b.ms*.9)]));
    });
    const timers=loops.map((loop,i)=>setTimeout(()=>loop.start(),i*90));
    return ()=>{
      timers.forEach(clearTimeout);
      loops.forEach(loop=>loop.stop());
    };
  },[animate,vals]);

  const w=Math.max(2,Math.round(size/6));
  const bar={width:w,borderRadius:w/2,backgroundColor:color};
  return <View testID="now-playing-bars" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    pointerEvents="none" style={{width:size,height:size,flexDirection:'row',alignItems:'flex-end',gap:w*.7}}>
    {vals.map((value,i)=>animate?<Animated.View key={i} style={{...bar,height:size,
      transform:[{translateY:value.interpolate({inputRange:[0,1],outputRange:[size/2,0]})},{scaleY:value}],
    }}/>:<View key={i} style={{...bar,height:size*(playing?BARS[i].play:BARS[i].lo)}}/>)}
  </View>;
}
