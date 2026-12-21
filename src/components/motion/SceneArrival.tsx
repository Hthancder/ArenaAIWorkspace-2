import React,{useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,Platform,StyleSheet} from 'react-native';
import {sceneMotion,type MotionLevel} from '../../services/ui/sceneMotion';

type Props = React.PropsWithChildren<{
  id:string; level:MotionLevel; active?:boolean; initial?:boolean; inline?:boolean;
}>;

/** The incoming surface alone moves. Never key or duplicate its contents:
 * all drafts, playback and the previous tab's scroll position survive. */
export function SceneArrival({id,level,active=true,initial=false,inline=false,children}:Props) {
  const scene=sceneMotion(level);
  const previous=useRef(initial && active);
  const [phase]=useState(()=>new Animated.Value(1));
  const [moving,move]=useState(false);
  const style=useMemo(()=>({
    opacity:phase.interpolate({inputRange:[0,1],outputRange:[scene.fadeFrom,1]}),
    transform:scene.rise ? [{translateY:phase.interpolate({inputRange:[0,1],outputRange:[scene.rise,0]})}] : undefined,
  }),[phase,scene]);
  useLayoutEffect(()=>{
    const enter=active&&!previous.current;
    previous.current=active;
    if(!enter||!scene.tabMs) {
      phase.setValue(1);move(false);
      return;
    }
    phase.setValue(0);
    move(true);
    let live=true;
    const arrival=Animated.timing(phase,{
      toValue:1,duration:scene.tabMs,easing:Easing.out(Easing.quad),
      useNativeDriver:Platform.OS!=='web',isInteraction:false,
    });
    // Do not consume the effect while a newly opened tab is still mounting.
    // Keep the first paint legible; presentation never delays navigation.
    const frame=requestAnimationFrame(()=>{
      if(live)arrival.start(({finished})=>{if(finished&&live)move(false)});
    });
    return ()=>{live=false;cancelAnimationFrame(frame);arrival.stop()};
  },[active,scene,phase]);
  return <Animated.View testID={id} style={[
    !inline&&StyleSheet.absoluteFill,!active&&styles.hidden,moving&&style,
  ]}>{children}</Animated.View>;
}
const styles=StyleSheet.create({hidden:{display:'none'}});
