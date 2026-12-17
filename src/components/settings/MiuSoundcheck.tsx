import React,{memo} from 'react';
import {Animated,View} from 'react-native';
import {Circle,Ellipse,G,Path,Rect} from 'react-native-svg';
import {useHolySic} from '../../context/HolySicContext';
import {MiuAtDesk,MiuReach} from '../screens/DjMiu';
import {useMiuContact} from '../screens/useMiuContact';
import {ease,motionTrack,MiuLayer} from '../screens/miuMotion';
import type {Focus} from '../../services/ai/miuIntro';

const ink='#291F30',ivory='#FFF2D2';
const labels={album:'#7DCEBD',song:'#FF8C66',lyrics:'#C7A2EA',discover:'#FFD262'};
// Miu cues the little seven-inch, turns it on a change of phrasing,
// and returns it to a sleeve ONLY once an actual role write has succeeded.
export const MiuSoundcheck=memo(function MiuSoundcheck({stamp,focus,saved,wide}:{
  stamp:string;focus:Focus;saved:boolean;wide:boolean;
}){
  const {prefs,ambient}=useHolySic();
  const id=React.useId();
  const {show,progress}=useMiuContact('soundcheck-'+id+'-'+stamp,!ambient.lowPower&&!ambient.reduceMotion&&prefs.motionFx!=='off');
  return show?<Soundcheck progress={progress} focus={focus} saved={saved} wide={wide}/>:null;
});

const Soundcheck=memo(function Soundcheck({progress,focus,saved,wide}:{
  progress:Animated.Value;focus:Focus;saved:boolean;wide:boolean;
}){
  const track=motionTrack(progress,t=>{
    const gaze=ease(t,0,.13)-ease(t,.68,.91);
    const reach=ease(t,.09,.38)-ease(t,.58,.86);
    const press=ease(t,.31,.42)-ease(t,.52,.65);
    const blink=ease(t,.67,.76)-ease(t,.8,.87);
    const put=saved?ease(t,.33,.61):0;
    const spin=ease(t,.34,.74);
    const x=123+reach*(67+22*spin),y=137+reach*(-51+38*put+press*2)-96*reach*(1-reach);
    return {gaze,lean:reach,press,blink,x,y,put,spin};
  });
  const star=track(p=>.04+.96*p.gaze);
  const width=wide?177:145,height=width*.58,unit=width/296;
  const label=labels[focus];
  return <View accessible={false} aria-hidden pointerEvents="none" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" testID="miu-soundcheck" style={{width,height}}>
    <MiuLayer unit={unit} x={145} y={152} w={276} h={24}>
      <Ellipse cx={145} cy={152} rx={134} ry={10} fill="#1F1626" opacity={.22}/>
    </MiuLayer>
    <MiuAtDesk unit={unit} x={4} y={7} track={track} travel={15} look={.57}/>
    <Animated.View style={{position:'absolute',width,height,transform:[
      {translateX:68*unit},{translateY:54*unit},{rotate:saved?'-6deg':'3deg'},
      {translateX:-68*unit},{translateY:-54*unit}]}}>
      <MiuLayer unit={unit} x={217} y={95} w={126} h={124}>
        <Rect x={160} y={45} width={114} height={106} rx={8} fill="#D5845F" stroke={ink} strokeWidth={5}/>
        <Rect x={160} y={39} width={114} height={105} rx={8} fill={ivory} stroke={ink} strokeWidth={4}/>
      </MiuLayer>
      <MiuLayer unit={unit} x={217} y={91} w={102} h={102} dy={track(p=>saved?-25+26*p.put:2*p.press)}
        angle={track(p=>p.spin*150-4)}>
        <G transform="translate(217 91)">
          <Circle r={47} fill={ink} stroke={ivory} strokeWidth={2}/>
          {[28,34,40].map(r=><Circle key={r} r={r} stroke="#675472" fill="none" strokeWidth={1.6}/>)}
          <Path d="M-12 -42A44 44 0 0 1 27 -34L13 -16Q5 -22 -6 -20Z M-32 28A44 44 0 0 0 3 43L1 21L-16 14Z" fill={ivory} opacity={.23}/>
          <Circle r={18} fill={label}/><Circle r={5} fill={ink}/>
          <Path d="M-10 -7Q-3 -15 7 -10" stroke={ivory} strokeWidth={3} fill="none" strokeLinecap="round"/>
        </G>
      </MiuLayer>
      {saved?<MiuLayer unit={unit} x={217} y={119} w={124} h={66}
        opacity={track(p=>p.put)} dy={track(p=>15*(1-p.put))}>
          <Path d="M160 91H274V136Q274 146 264 146H170Q160 146 160 136Z" fill={label} stroke={ink} strokeWidth={4}/>
          <Path d="M180 109H218M180 119H204" stroke={ink} strokeWidth={4} strokeLinecap="round"/>
          <Circle cx={243} cy={118} r={17} fill={ivory}/>
          <Path d="M235 118l6 6 11 -13" fill="none" stroke={ink} strokeWidth={4} strokeLinecap="round" strokeLinejoin="round"/>
      </MiuLayer>:<MiuLayer unit={unit} x={250} y={86} w={54} h={84}>
          <Circle cx={258} cy={58} r={8} fill={label} stroke={ink} strokeWidth={3}/>
          <Path d="M258 58V95L242 111" stroke={ivory} fill="none" strokeLinecap="round" strokeWidth={4}/>
          <Rect x={235} y={105} width={15} height={10} rx={3} fill={label} stroke={ink} strokeWidth={2} transform="rotate(-43 242 110)"/>
      </MiuLayer>}
    </Animated.View>
    <MiuReach unit={unit} track={track} x={112} y={131}/>
    {!saved&&<MiuLayer unit={unit} x={265} y={22} w={40} h={34} sx={star} sy={star}>
      <Path transform="translate(265 22)" d="M-5 -13L-2 -3L8 0L-2 3L-5 12L-8 3L-17 0L-8 -3Z" fill="#F8BA4B"/>
    </MiuLayer>}
  </View>;
});
