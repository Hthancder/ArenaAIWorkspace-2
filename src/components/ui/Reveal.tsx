import React, {useEffect, useRef} from 'react';
import {Animated, Easing, Platform, type ViewStyle} from 'react-native';
import {useHolySic} from '../../context/HolySicContext';

export function Reveal({children, style}: React.PropsWithChildren<{style?: ViewStyle}>) {
  const {ambient} = useHolySic();
  const still = ambient.reduceMotion || ambient.lowPower;
  const progress = useRef(new Animated.Value(still ? 1 : 0)).current;
  useEffect(() => {
    if (still) {
      progress.setValue(1);
      return;
    }
    const enter = Animated.timing(progress, {
      toValue: 1, duration: 210, easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    enter.start();
    return () => enter.stop();
  }, [progress, still]);
  const translateY = progress.interpolate({inputRange:[0,1], outputRange:[9,0]});
  return <Animated.View style={[style, !still && {opacity:progress, transform:[{translateY}]}]}>
    {children}
  </Animated.View>;
}
