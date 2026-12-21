import React,{useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import {Animated,Easing,Platform,type PointerEvent,Pressable,StyleSheet,TextStyle,View} from 'react-native';
import {PlaybackClock} from '../../services/audio/playbackClock';
import {repriseLength} from '../../services/playback/ending';
import {CoverEnding, useClosing} from './Ending';
import {LyricCurtainStage,type CurtainReading} from './LyricCurtain';
import type {VocalTail,CoverEnd} from '../../services/playback/playerLook';
import {SpectrumBars} from './SpectrumBars';

const idle=()=>()=>{};
const native=Platform.OS!=='web';
const range=(v:Animated.Value,inputRange:number[],outputRange:number[])=>
  v.interpolate({inputRange,outputRange,extrapolate:'clamp'});

// Native clock between playback reports. Resync only on a seek, rate change,
// pause or stall. No per-frame React work and no delayed action on another song.
function usePhase(at:number|null,length:number,playing:boolean){
  const [phase]=useState(()=>new Animated.Value(0));
  useLayoutEffect(()=>{
    if(at===null||length<=0){phase.setValue(0);return}
    let anchor=-1,wall=0,speed=0,anim:Animated.CompositeAnimation|undefined;
    const sync=()=>{
      const elapsed=Math.max(0,Math.min(length,PlaybackClock.get()-at));
      const now=Date.now(),rate=playing?PlaybackClock.rate():0;
      if(elapsed===length&&anchor===length)return;
      if(anchor>=0&&speed===rate&&elapsed<length&&Math.abs(anchor+(now-wall)*rate/1000-elapsed)<.12)return;
      anchor=elapsed;wall=now;speed=rate;
      anim?.stop();phase.setValue(elapsed/length);
      if(!rate||elapsed>=length)return;
      anim=Animated.timing(phase,{toValue:1,duration:(length-elapsed)*1000/rate,
        easing:Easing.linear,isInteraction:false,useNativeDriver:native});
      anim.start();
    };
    sync();
    const off=PlaybackClock.subscribe(sync);
    return ()=>{off();anim?.stop()};
  },[phase,at,length,playing]);
  return phase;
}

// Keep complex scripts and long verses in the platform text shaper.
// Individual words move by transforms alone, so the line never reflows.
export function ReprisePhrase({text,type,phase,still=false}:{text:string;type:TextStyle;phase:Animated.Value;still?:boolean}){
  const words=useMemo(()=>{
    const pieces=text.split(/\s+/);
    return pieces.length<=12 && !/[\u0590-\u08ff\n]/.test(text) && text.length<=72 ? pieces : [text];
  },[text]);
  if(still)return <View testID="reprise-line" style={{alignItems:'center',maxWidth:'100%'}}>
    <Animated.Text style={[type,{maxWidth:'100%',textAlign:'center',color:'#fff9ef'}]}>{text}</Animated.Text>
    <View style={{width:32,height:1,marginTop:16,backgroundColor:'#fff9ef63'}}/>
  </View>;
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'center',
    flexWrap:'wrap',columnGap:(type.fontSize??22)*.24,maxWidth:'100%'}}>
    {words.map((word,i)=>{
      const start=.49+.27*i/Math.max(1,words.length-1);
      const dx=(i-(words.length-1)/2)*Math.min(2.8,12/words.length);
      return <Animated.Text key={i} style={[type,{maxWidth:'100%',textAlign:'center',color:'#fff9ef',
        opacity:range(phase,[start,start+.22],[1,.44]),
        transform:[{translateX:range(phase,[.09,.36,start+.2],[0,dx*.38,dx])},
          {translateY:range(phase,[start,start+.22],[0,-4])}],
      }]}>{word}</Animated.Text>;
    })}
  </View>;
}

type Props={
  at:number|null;duration:number;playing:boolean;text:string;type:TextStyle;
  vocalTail?:VocalTail;coverEnd?:CoverEnd;
  align:'left'|'right'|'center';centerY:()=>number|undefined;
  vi:boolean;accent:string;spectrum:boolean;children:React.ReactNode;row?:string;curtainReading?:CurtainReading;
};

export function Reprise(props:Props){
  return props.vocalTail==='curtain'?<CurtainReprise {...props}/>:<ClassicReprise {...props}/>;
}

function CurtainReprise({at,duration,playing,vi,children,coverEnd='auto',row,curtainReading}:Props){
  const closing=useClosing(coverEnd!=='off',playing,duration,row);
  return <LyricCurtainStage at={at} playing={playing} vi={vi} row={row} reading={curtainReading}
    sheetStyle={{opacity:coverEnd==='auto'?range(closing,[0,1],[1,.4]):1}}
    overlay={coverEnd!=='auto'&&coverEnd!=='off'&&playing&&<CoverEnding sheet effect={coverEnd} value={closing}/>}>
    {children}
  </LyricCurtainStage>;
}
function ClassicReprise({at,duration,playing,text,type,align,centerY,vi,accent,spectrum,children,vocalTail='reprise',coverEnd='auto',row}:Props){
  const passed=useSyncExternalStore(at===null?idle:PlaybackClock.subscribe,
    ()=>at!==null&&PlaybackClock.get()>=at,()=>false);
  const [reading,read]=useState(false);
  const [box,measure]=useState({height:0,width:0});
  const [line,size]=useState({height:0,width:0});
  const touchY=useRef(0);
  const still=vocalTail==='line';
  const eligible=passed&&!reading&&vocalTail!=='off'&&!!text&&box.height>=112;
  // If a whole verse would be clipped, keep the user's scrollable lyrics.
  const show=eligible&&line.height>0&&line.height+(still?24:58)<=box.height;
  const phase=usePhase(show?at:null,at===null?0:repriseLength(at,duration),playing);
  // Only the solo line needs a measured vocal end. The recording clock
  // still owns its last 1.15 s if the sheet has no end tag or too little coda.
  // Let someone reading the sheet keep control, including an oversized verse.
  const finish=!reading && coverEnd!=='off';
  const explicit=finish && coverEnd!=='auto';
  const closing=useClosing(finish,playing,duration,row);
  const closeWord=coverEnd==='auto'?range(closing,[0,1],[1,.4]):
    coverEnd==='iris'?range(closing,[.28,.95],[1,0]):1;
  useLayoutEffect(()=>{if(!passed)read(false)},[passed]);
  const reveal=()=>read(true);
  const side=align==='left'?-1:align==='right'?1:0;
  const x=side*Math.max(0,(box.width-line.width)/2-20);
  const y=Math.min(box.height*.35,Math.max(-box.height*.35,(centerY()??box.height*.33)-box.height/2+18));
  const ease=[0,.055,.095,.153,.215,.263];
  const glide=(delta:number)=>range(phase,ease,[delta,delta,delta*.917,delta*.47,delta*.085,0]);
  const hint=vi?'Vuốt hoặc chạm để đọc lại lời':'Swipe or tap to read the lyrics again';
  return <View style={styles.frame} onLayout={e=>measure(e.nativeEvent.layout)}>
    <Animated.View testID="lyrics-sheet" style={{flex:1,opacity:show ?
      range(phase,[0,.018,.042],[1,1,0]) : closeWord}}
      pointerEvents={show?'none':'auto'} accessibilityElementsHidden={show}
      importantForAccessibility={show?'no-hide-descendants':'auto'}
      {...(Platform.OS==='web'&&show?{inert:true}:{})}>
      {children}
    </Animated.View>
    {eligible&&<Pressable style={styles.stage} pointerEvents={show?'auto':'none'}
      testID={show?'lyrics-reprise':undefined} accessible={show}
      accessibilityRole="button" accessibilityLabel={text} accessibilityHint={hint}
      accessibilityElementsHidden={!show} importantForAccessibility={show?'auto':'no-hide-descendants'}
      onPress={reveal}
      onTouchStart={e=>{touchY.current=e.nativeEvent.touches[0]?.pageY??e.nativeEvent.pageY}}
      onTouchMove={e=>{if(Math.abs((e.nativeEvent.touches[0]?.pageY??e.nativeEvent.pageY)-touchY.current)>10)reveal()}}
      {...(Platform.OS==='web'?{
        onPointerDown:(e:PointerEvent)=>{touchY.current=e.nativeEvent.pageY},
        onPointerMove:(e:PointerEvent)=>{if(e.nativeEvent.buttons&&Math.abs(e.nativeEvent.pageY-touchY.current)>10)reveal()},
      }:{})}>
      <Animated.View pointerEvents="none" onLayout={e=>size(e.nativeEvent.layout)}
        style={{maxWidth:'100%',opacity:show?Animated.multiply(range(phase,[0,.027,.05],[0,0,1]),
          closeWord):0,transform:still?undefined:[{translateX:glide(x)},{translateY:glide(y)},
            {scale:range(phase,[0,.055,.155,.28,1],[1,1,1.03,1,.97])}]}}>
        <ReprisePhrase text={text} phase={phase} type={type} still={still}/>
      </Animated.View>
      {!still&&<Animated.View pointerEvents="none" style={{marginTop:14,height:22,justifyContent:'center',
        opacity:Animated.multiply(range(phase,[.10,.25,.62],[0,.58,.86]),coverEnd==='auto'?range(closing,[0,1],[1,0]):1)}}>
        {show&&spectrum&&playing&&<SpectrumBars quietLine isPlaying bars={25} height={18}
          color="#fff0d5" colorHigh={accent}/>}
      </Animated.View>}
    </Pressable>}
    {explicit && <CoverEnding sheet effect={coverEnd} value={closing}/>}
  </View>;
}
const styles=StyleSheet.create({
  frame:{flex:1,overflow:'hidden'},
  stage:{...StyleSheet.absoluteFillObject,...(Platform.OS==='web'?{touchAction:'none' as const}:{}),alignItems:'center',justifyContent:'center',paddingHorizontal:18},
});
