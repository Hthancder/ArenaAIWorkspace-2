import type {Track} from '../../types/music';
import type {MotionLevel} from '../../services/ui/sceneMotion';
import React,{memo} from 'react';
import {Animated,StyleSheet,View,type ViewStyle,type StyleProp} from 'react-native';
import {ArtworkImage,useArtworkUri} from '../ArtworkImage';
import {SleeveFace} from './SleeveFace';
import {useArtworkReveal} from './useArtworkReveal';

type Props={trackId:string;recording?:Track;uri?:string;title:string;vi:boolean;motion:boolean;level?:MotionLevel;side:number;style?:StyleProp<ViewStyle>};

export const PlayerSleeve=memo(function PlayerSleeve({uri,trackId,recording,...props}:Props){
  const resolved=useArtworkUri(uri,trackId,recording);
  return <ExactSleeve key={JSON.stringify([trackId,resolved])} uri={resolved} trackId={trackId} recording={recording} {...props}/>;
});

function ExactSleeve({trackId,recording,uri='',title,motion,style,side,level}:Props){
  const {unavailable,showMatte,appearance,scale,loaded,failed}=useArtworkReveal({uri,motion,level});
  return <View testID="player-sleeve" accessible={false} pointerEvents="none"
    style={[StyleSheet.absoluteFill,style,{overflow:'hidden'}]}>
    {(!uri||unavailable)
      ?<SleeveFace side={side} seed={trackId||title} id="player-sleeve-unavailable"/>
      :<>
        {showMatte&&<SleeveFace side={side} waiting id="player-sleeve-matte"/>}
        <Animated.View style={[StyleSheet.absoluteFill,{opacity:appearance,transform:[{scale}]}]} testID="player-sleeve-image">
          <ArtworkImage source={{uri}} trackId={trackId} recording={recording} fallbackSeed={title}
            onLoad={loaded} onError={failed} fadeDuration={0} accessible={false}
            style={StyleSheet.absoluteFill}/>
        </Animated.View>
      </>}
  </View>;
}
