import React,{memo} from 'react';
import {Animated,View} from 'react-native';
import {Circle,Ellipse,G,Path,Rect} from 'react-native-svg';
import {useHolySic} from '../../context/HolySicContext';
import {MiuAtDesk,MiuReach} from '../screens/DjMiu';
import {useMiuContact} from '../screens/useMiuContact';
import {ease,motionTrack,MiuLayer} from '../screens/miuMotion';

// Miu actually reaches the mixer. The strip's position is a presentation
// setting, not a fake percentage or a claim about the person's mood.
export const MiuFader=memo(function MiuFader({stamp,voice}:{stamp:string;voice?:'brief'|'depth'}){
  const {ambient,prefs}=useHolySic();
  const {show,progress}=useMiuContact(stamp,!ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off');
  return show?<Fader progress={progress} voice={voice}/>:null;
});

const Fader=memo(function Fader({progress,voice}:{progress:Animated.Value;voice?:'brief'|'depth'}){
  const unit=114/290;
  const ink='#302030',gold='#F9C969',paper='#FFF0CB';
  const tx=voice==='brief'?183:voice==='depth'?249:218;
  const track=motionTrack(progress,t=>{
    const gaze=ease(t,0,.16)-ease(t,.73,.95);
    const press=ease(t,.27,.33)-ease(t,.56,.65);
    const moving=ease(t,.31,.57);
    const stretch=ease(t,.1,.32)-ease(t,.61,.93);
    const blink=ease(t,.68,.74)-ease(t,.77,.84);
    const knob=184+(tx-184)*moving+3*press*Math.sin(Math.PI*moving);
    const x=123+stretch*(knob-123), y=137-18*stretch-75*stretch*(1-stretch)+press*3;
    return {gaze,lean:stretch,press,blink,x,y,knob};
  });
  return <View testID="miu-fader" accessible={false} pointerEvents="none" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" aria-hidden style={{width:114,height:68}}>
    <MiuLayer unit={unit} x={141} y={151} w={270} h={25}>
      <Ellipse cx={141} cy={151} rx={131} ry={10} fill="#150C21" opacity={.22}/>
    </MiuLayer>
    <MiuAtDesk unit={unit} x={4} y={5} track={track} travel={12} look={.88}/>
    <MiuLayer unit={unit} x={218} y={112} w={130} h={82}>
      <Rect x={157} y={85} width={123} height={64} rx={13} fill="#BD6846" stroke={ink} strokeWidth={5}/>
      <Rect x={157} y={77} width={123} height={63} rx={13} fill={paper} stroke={ink} strokeWidth={5}/>
      {[0,1,2,3,4,5,6].map(i=><Rect key={i} x={178+i*12} y={101-[5,8,12,17,13,9,5][i]}
        width={7} height={[5,8,12,17,13,9,5][i]} rx={2} fill={178+i*12<=tx?'#D35B3D':ink} opacity={178+i*12<=tx?1:.36}/>)}
      <Path d="M177 118H260" stroke={ink} strokeWidth={7} strokeLinecap="round"/>
    </MiuLayer>
    <MiuLayer unit={unit} x={184} y={118} w={36} h={36} dx={track(p=>p.knob-184)} dy={track(p=>p.press*2)}>
      <Circle cx={184} cy={118} r={13} fill={gold} stroke={ink} strokeWidth={4}/>
      <Circle cx={184} cy={118} r={4} fill={ink}/>
    </MiuLayer>
    <MiuReach unit={unit} track={track} x={111} y={132}/>
  </View>;
});
