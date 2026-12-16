import React,{useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Animated,Easing,Platform,Pressable,StyleSheet,Text,View,type StyleProp,type ViewStyle} from 'react-native';
import {LinearGradient} from 'expo-linear-gradient';
import {Ionicons} from '@expo/vector-icons';
import {PlaybackClock} from '../../services/audio/playbackClock';
import {VOCAL_CURTAIN_SECONDS} from '../../services/playback/ending';
const idle=()=>()=>{};

const stops=(phase:Animated.Value,inputRange:number[],outputRange:number[]) =>
  phase.interpolate({inputRange,outputRange,extrapolate:'clamp'});

export type CurtainReading={revealed:boolean;line?:number;reveal:()=>void};

// Reader intent belongs to this playback occurrence and exact lyric sheet,
// not whichever surface happens to mount. Only subscribe after deliberate
// reveal; rewind (including from the compact player) revokes it.
export function useCurtainReading(occurrence:number,owner:object|null,cue:{at:number;line:number}|null):CurtainReading {
  const at=cue?.at??null;
  const [entry,setEntry]=useState<{occurrence:number;owner:object;at:number}>();
  const inScope=entry?.occurrence===occurrence&&entry.owner===owner?entry:undefined;
  const revealed=!!inScope&&inScope.at===at;
  useEffect(()=>{
    if(!inScope)return;
    const reset=()=>{
      if(PlaybackClock.get()<inScope.at)
        setEntry(current=>current===inScope?undefined:current);
    };
    reset();
    return PlaybackClock.subscribe(reset);
  },[inScope]);
  const reveal=useCallback(()=>{
    if(at!==null&&owner&&PlaybackClock.get()>=at)setEntry({occurrence,owner,at});
  },[occurrence,owner,at]);
  const line=revealed?cue?.line:undefined;
  return useMemo(()=>({revealed,line,reveal}),[revealed,line,reveal]);
}

export const pastLyricsLabel=(vi:boolean)=>vi?'Đoạn nhạc kết':'Instrumental outro';
export const readLyricsLabel=(vi:boolean)=>vi?'Đọc lại lời':'Read the lyrics again';
export const lyricCurtainSheet=(phase:Animated.Value)=>stops(phase,[0,.18,.55,.65],[1,1,.18,0]);

// A momentary veil on the lyric surface, not the artwork or the transport.
// Once it reaches the center both drapes dissolve, leaving the same backdrop.
export function LyricCurtain({phase,height,vi,preview=false,compact=false}:{
  phase:Animated.Value;height:number;vi:boolean;preview?:boolean;compact?:boolean;
}) {
  return <View pointerEvents="none" testID={preview?'lyric-curtain-preview':'lyric-curtain-visual'} style={styles.frame}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {height>0&&<>
      <Animated.View style={[styles.drapeGroup,{opacity:stops(phase,[0,.18,.55,.67,.92],[0,.66,1,.9,0])}]}>
        {[-1,1].map(side=><Animated.View key={side} testID={side<0?'lyrics-curtain-drape-top':'lyrics-curtain-drape-bottom'} style={[styles.drape,{
          top:side===1?'50%':0,transform:[{translateY:stops(phase,[0,.12,.57,1],[side*(height/2+2),side*height*.38,0,0])}],
        }]}>
          <LinearGradient colors={['#100d1728','#120e1ae6','#211925']}
            locations={[0,.73,1]} start={{x:0,y:side===1?1:0}} end={{x:0,y:side===1?0:1}} style={StyleSheet.absoluteFill}/>
        </Animated.View>)}
        <Animated.View style={[styles.seam,{
          opacity:stops(phase,[.4,.56,.64,.81],[0,.25,1,0]),
          transform:[{scaleX:stops(phase,[.4,.56,.71],[.92,.65,.12])}],
        }]}>
          <LinearGradient colors={['#eec89e00','#ffe2bda6','#eec89e00']} start={{x:0,y:0}} end={{x:1,y:0}} style={StyleSheet.absoluteFill}/>
        </Animated.View>
      </Animated.View>
      <Animated.View style={[styles.frame,styles.restStyle,compact&&styles.compactRest,{opacity:stops(phase,[.57,.82,1],[0,.88,1]),
        transform:[{translateY:stops(phase,[.57,1],[3,0])}]}]}>
        <View style={styles.eyebrow}>
          <View style={styles.rule}/>
          <Ionicons name="musical-notes-outline" color="#edceb4" size={compact?13:15}/>
          <View style={styles.rule}/>
        </View>
        <Text testID="lyrics-outro-label" style={[styles.restLabel,compact&&{fontSize:preview?13:14,flexShrink:1}]}>{pastLyricsLabel(vi)}</Text>
        {!preview&&compact&&<Ionicons name="arrow-undo-outline" color="#bfb0c5" size={13}/>}
        {!preview&&!compact&&<Text style={styles.link}>{readLyricsLabel(vi)}</Text>}
      </Animated.View>
    </>}
  </View>;
}


// Observe two states of the clock, not all of its ticks. The Animated driver
// handles the movement; a read-ahead gesture or a seek before this cue restores
// the same lyrics subtree (no remount, scroll jump or playback operation).
export function LyricCurtainStage({at,playing,vi,compact=false,row,reading,overlay,sheetStyle,children}:{
  at:number|null;playing:boolean;vi:boolean;compact?:boolean;row?:string;reading?:CurtainReading;
  overlay?:React.ReactNode;sheetStyle?:StyleProp<ViewStyle>;children:React.ReactNode;
}) {
  const [height,setHeight]=useState(0);
  const [phase]=useState(()=>new Animated.Value(0));
  const [restored,setRestored]=useState<{at:number;row?:string}>();
  const pausedSettled=useRef<{at:number;row?:string}|null>(null);
  const start=height>=(compact?38:112)?at:null;
  const passed=useSyncExternalStore(start===null?idle:PlaybackClock.subscribe,
    ()=>start!==null&&PlaybackClock.get()>=start,()=>false);
  const show=passed&&(reading ? !reading.revealed : restored?.at!==start||restored?.row!==row);
  useLayoutEffect(()=>{if(!passed){setRestored(undefined);pausedSettled.current=null}},[passed]);
  const touch=useRef(0);
  const reveal=()=>{if(start!==null){if(reading)reading.reveal();else setRestored({at:start,row})}};
  useLayoutEffect(()=>{
    if(start===null||!show){phase.setValue(0);return}
    if(!playing){pausedSettled.current={at:start,row};phase.setValue(1);return}
    if(pausedSettled.current?.at===start&&pausedSettled.current.row===row){phase.setValue(1);return}
    let elapsed=-1,syncedAt=0,rate=0,anim:Animated.CompositeAnimation|undefined;
    const sync=()=>{
      const dt=Math.min(VOCAL_CURTAIN_SECONDS,Math.max(0,PlaybackClock.get()-start));
      const nextRate=PlaybackClock.rate();
      const now=Date.now();
      if(dt===VOCAL_CURTAIN_SECONDS&&elapsed===VOCAL_CURTAIN_SECONDS)return;
      if(dt<VOCAL_CURTAIN_SECONDS&&elapsed>=0&&rate===nextRate&&
         Math.abs(elapsed+(now-syncedAt)/1000*rate-dt)<.1)return;
      elapsed=dt;rate=nextRate;syncedAt=now;
      anim?.stop();
      phase.setValue(dt/VOCAL_CURTAIN_SECONDS);
      if(!(rate>0)||dt>=VOCAL_CURTAIN_SECONDS)return;
      anim=Animated.timing(phase,{toValue:1,duration:(VOCAL_CURTAIN_SECONDS-dt)*1000/rate,
        easing:Easing.inOut(Easing.cubic),isInteraction:false,useNativeDriver:Platform.OS!=='web'});
      anim.start();
    };
    sync();
    const off=PlaybackClock.subscribe(sync);
    return ()=>{off();anim?.stop()};
  },[phase,playing,row,show,start]);
  return <View style={compact?styles.fitStage:styles.stage} onLayout={e=>setHeight(e.nativeEvent.layout.height)}>
    <Animated.View style={[compact?undefined:styles.sheet,sheetStyle,show&&{opacity:lyricCurtainSheet(phase)}]}
      pointerEvents={show?'none':'auto'} testID="lyrics-sheet" accessibilityElementsHidden={show}
      importantForAccessibility={show?'no-hide-descendants':'auto'}
      {...(Platform.OS==='web'&&show?{inert:true}:{})}>
      {children}
    </Animated.View>
    {overlay}
    {show&&<Pressable testID={compact?'full-lyric-curtain':'lyrics-curtain'}
      style={styles.frame} accessibilityRole="button"
      accessibilityLabel={compact?(vi?'Hiện lại phụ đề':'Show subtitles again'):readLyricsLabel(vi)}
      accessibilityHint={pastLyricsLabel(vi)} onPress={reveal}
      {...(!compact?{
        onTouchStart:(e:import('react-native').GestureResponderEvent)=>{touch.current=e.nativeEvent.pageY},
        onTouchMove:(e:import('react-native').GestureResponderEvent)=>{if(Math.abs(e.nativeEvent.pageY-touch.current)>10)reveal()},
      }:{})}>
      <LyricCurtain phase={phase} height={height} vi={vi} compact={compact}/>
    </Pressable>}
  </View>;
}

const styles=StyleSheet.create({
  stage:{flex:1,overflow:'hidden'},
  fitStage:{overflow:'hidden'},
  sheet:{flex:1},
  frame:{...StyleSheet.absoluteFillObject,overflow:'hidden'},
  drapeGroup:{...StyleSheet.absoluteFillObject},
  drape:{position:'absolute',left:0,right:0,height:'50%'},
  seam:{position:'absolute',top:'50%',left:0,right:0,height:StyleSheet.hairlineWidth},
  restStyle:{alignItems:'center',justifyContent:'center',gap:5,paddingHorizontal:12},
  compactRest:{flexDirection:'row',gap:7},
  eyebrow:{flexDirection:'row',alignItems:'center',gap:7},
  rule:{height:StyleSheet.hairlineWidth,width:15,backgroundColor:'#edceb469'},
  restLabel:{color:'#fbf2e9',fontSize:16,fontWeight:'600',textAlign:'center'},
  link:{color:'#ded0e4',fontSize:13,lineHeight:18,textAlign:'center',marginTop:4},
});
