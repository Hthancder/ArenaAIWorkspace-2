import React, {useLayoutEffect, useRef, useState} from 'react';
import {Animated,Easing,Platform,StyleSheet,View} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {audioEngine} from '../../services/audio/audioEngine';
import {PlaybackClock} from '../../services/audio/playbackClock';
import {continuesAlbum,useHolySic} from '../../context/HolySicContext';
import {canFinish,closingAt,lyricCurtainDuration,type EndingBlock,type EndSurface} from '../../services/playback/ending';
const driver={isInteraction:false,useNativeDriver:Platform.OS!=='web'};

// Keep the reason shown in the picker and the actual play gate together.
// A crossfade setting alone doesn't imply an overlap: the final song in
// an ordinary queue, sleep-at-end and single repeats have a real close.
export function useEndingBlock():EndingBlock {
  const {currentTrack:track,repeatMode,shuffle,queue,queueIndex,sleepEndOfTrack,prefs,durationSec}=useHolySic();
  const next=shuffle || repeatMode==='ONE' || sleepEndOfTrack ? undefined :
    queue[queueIndex+1] ?? (repeatMode==='ALL'?queue[0]:undefined);
  const continuous=React.useMemo(()=>!!track && !!next && track.id!==next.id &&
    (continuesAlbum(track,next) || (!!track.albumId && track.albumId===next.albumId &&
      track.source===next.source)),[track,next]);
  if (!track || track.isLive || track.source==='radio') return 'live';
  if (!canFinish(durationSec,track.durationSec,false,false,0)) return 'duration';
  const overlap = audioEngine.jukeboxTailOverlap();
  if (overlap) return 'jukebox';
  // Mirror the transport: a common album ID alone doesn't cancel an
  // armed crossfade. When there is no overlap, album styles stay quiet.
  const upcoming = !shuffle ? queue[queueIndex+1] : undefined;
  const cf = overlap === false || continuesAlbum(track,upcoming) ? 0 : prefs.crossfadeSec;
  if (!prefs.bitPerfect && !sleepEndOfTrack && repeatMode!=='ONE' && cf>0 && durationSec>cf*2+5 &&
      (queueIndex+1<queue.length || repeatMode==='ALL' || prefs.autoPlaySimilar)) return 'overlap';
  return continuous ? 'gapless' : null;
}

export function useLyricCurtainDuration(block:EndingBlock) {
  const {durationSec,prefs}=useHolySic();
  return lyricCurtainDuration(durationSec,block,prefs.crossfadeSec,audioEngine.jukeboxTailStart());
}

// No timer and no setState on audio ticks. Only interpolate the short interval
// between reports. A seek out of the ending restores the art immediately.
export function useClosing(enabled:boolean,playing:boolean,duration:number,row?:string) {
  const [value]=useState(()=>new Animated.Value(0));
  const last=useRef(row);
  useLayoutEffect(()=>{
    const changed=last.current!==row;
    last.current=row;
    value.setValue(0);
    // Never hold a half-closed shutter through pause, errors, buffering or an
    // editor hold. No callbacks here can advance a track, replay or emit a cue.
    if(!enabled || !playing) return;
    let anim:Animated.CompositeAnimation|undefined;
    const sample=()=>{
      const position=PlaybackClock.get();
      const now=closingAt(position,duration);
      if(!now){
        if(anim){anim.stop();anim=undefined;value.setValue(0)}
        return;
      }
      anim?.stop();
      const rate=PlaybackClock.rate();
      const dt=Math.min(.24,Math.max(0,(duration-position)/rate));
      value.setValue(now);
      anim=Animated.timing(value,{...driver,toValue:closingAt(Math.min(duration,position+dt*rate),duration),
        duration:Math.max(60,dt*1000),easing:Easing.linear});
      anim.start();
    };
    // A newly selected row must not inherit a stale report from its predecessor.
    if(!changed)sample();
    const off=PlaybackClock.subscribe(sample);
    return ()=>{off();anim?.stop()};
  },[enabled,playing,duration,row,value]);
  return value;
}

export function CoverEnding({value,effect,full=true,sheet=false}:{value:Animated.Value;effect:EndSurface;full?:boolean;sheet?:boolean}){
  if(effect==='iris')return <Aperture value={value} full={full} sheet={sheet}/>;
  if(effect==='off'||effect==='settle'||effect==='sleeve'||effect==='lyric-dim')return null;
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFill,{bottom:full?0:'22%',overflow:'hidden',alignItems:'center',justifyContent:'center'}]}>
    {effect==='fade' ? <Animated.View testID="ending-fade" style={[StyleSheet.absoluteFill,{backgroundColor:'#090811',
      opacity:value.interpolate({inputRange:[0,.65,1],outputRange:[0,.38,.78]})}]}/> :
      <View style={{width:'100%',aspectRatio:1}}><Ripple value={value}/></View>}
  </View>;
}

export function Ripple({value}:{value:Animated.Value}) {
  return <Animated.View pointerEvents="none" testID="ending-ripple" style={[StyleSheet.absoluteFill,{
    borderRadius:999,borderWidth:2,borderColor:'#fff6e3',backgroundColor:'#ffe9ff26',
    opacity:value.interpolate({inputRange:[0,.12,.48,.97,1],outputRange:[0,.12,.8,0,0]}),
    transform:[{scale:value.interpolate({inputRange:[0,1],outputRange:[.05,1.2]})}],
  }]}/>;
}

export function Aperture({value,full=false,sheet=false}:{value:Animated.Value;full?:boolean;sheet?:boolean}) {
  const [height,setHeight]=useState(0);
  return <View pointerEvents="none" testID="cinema-ending" onLayout={e=>setHeight(e.nativeEvent.layout.height)}
    style={[StyleSheet.absoluteFill,{bottom:full?0:'22%',overflow:'hidden'}]}>
    {height>0 && <>
      {[-1,1].map(side=><Animated.View key={side} testID={side<0?'iris-top':'iris-bottom'}
        style={{position:'absolute',left:0,right:0,top:side<0?0:'50%',height:'50%',
          backgroundColor:sheet?'transparent':'#09080e',
          opacity:sheet?value.interpolate({inputRange:[0,.2,.7,1],outputRange:[0,.18,.9,1]}):1,
          transform:[{translateY:value.interpolate({inputRange:[0,1],outputRange:[side*(height/2+1),side*1.5]})}]}}>
        {/* The lyric sheet floats over artwork, not a rectangular cinema frame.
            Feather the outer edges and draw only a hairline of light as they meet. */}
        {sheet&&<LinearGradient colors={['#0b081200','#0a0713a6','#09070efa','#181322']}
          locations={[0,.58,.97,1]} start={{x:0,y:side<0?0:1}} end={{x:0,y:side<0?1:0}}
          style={StyleSheet.absoluteFill}/>}
      </Animated.View>)}
      <Animated.View style={{position:'absolute',top:'50%',marginTop:-1,left:0,right:0,height:2,
        opacity:value.interpolate({inputRange:[0,.76,1],outputRange:[0,0,1]}),
        transform:[{scaleX:value.interpolate({inputRange:[0,.75,1],outputRange:[1,1,.4]})}]}}>
        <LinearGradient colors={['#ffd7a000','#fff1c3','#ffd7a000']} start={{x:0,y:0}} end={{x:1,y:0}} style={{flex:1}}/>
      </Animated.View>
    </>}
  </View>;
}
