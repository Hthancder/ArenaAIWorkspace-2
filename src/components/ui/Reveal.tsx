import React, {useEffect, useState} from 'react';
import {Animated, Easing, Platform, type ViewStyle} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';

export function Reveal({children, style}: React.PropsWithChildren<{style?: ViewStyle}>) {
  const {ambient,prefs} = useHolySic();
  const still = ambient.reduceMotion || ambient.lowPower || prefs.motionFx === 'off';
  const [progress] = useState(()=>new Animated.Value(still?1:0));
  const [settled,setSettled] = useState(still);
  useEffect(() => {
    if (still) {
      setSettled(true);
      return;
    }
    if(settled)return;
    const enter = Animated.timing(progress, {
      toValue: 1, duration: 210, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    enter.start(({finished})=>{if(finished)setSettled(true);});
    return () => enter.stop();
  }, [progress, still, settled]);
  const translateY = progress.interpolate({inputRange:[0,1], outputRange:[9,0]});
  return <Animated.View style={[style, !still && !settled && {opacity:progress, transform:[{translateY}]}]}>
    {children}
  </Animated.View>;
}
