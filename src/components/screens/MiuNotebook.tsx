// The page lifts as Miu follows a particular memory. A glance, not a success
// animation: the row is read-only until the listener actually acts.
import React,{memo} from 'react';
import {Animated,View} from 'react-native';
import {Circle,Ellipse,G,Path,Rect} from 'react-native-svg';
import {useHolySic} from '../../context/HolySicContext';
import {MiuAtDesk,MiuReach} from './DjMiu';
import {useMiuContact} from './useMiuContact';
import {ease,motionTrack,MiuLayer} from './miuMotion';

export const MiuNotebook=memo(function MiuNotebook({stamp}:{stamp:string}){
  const {prefs,ambient}=useHolySic();
  const {show,progress}=useMiuContact(stamp,!ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off');
  return show?<Notebook progress={progress}/>:null;
});

const Notebook=memo(function Notebook({progress}:{progress:Animated.Value}){
  const unit=96/282;
  const ink='#302032',cream='#FFF0C9',amber='#FFC858',coral='#EE8262';
  const track=motionTrack(progress,t=>{
    const gaze=ease(t,.01,.14)-ease(t,.72,.93);
    const lean=ease(t,.1,.32)-ease(t,.63,.87);
    const press=ease(t,.26,.34)-ease(t,.55,.66);
    const turn=ease(t,.33,.59),arc=Math.sin(Math.PI*turn);
    const blink=ease(t,.73,.8)-ease(t,.83,.89);
    const x=120+(197-30*turn-120)*lean;
    const y=136-26*lean-20*arc-48*lean*(1-lean);
    return {gaze,lean,press,blink,x,y,turn,arc};
  });
  const pageLift=track(p=>3*p.press);
  return <View testID="miu-notebook" accessible={false} pointerEvents="none" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" aria-hidden style={{width:96,height:58,flexShrink:0}}>
    <MiuLayer unit={unit} x={140} y={151} w={270} h={25}>
      <Ellipse cx={141} cy={151} rx={127} ry={10} fill="#160D23" opacity={.22}/>
    </MiuLayer>
    <MiuAtDesk unit={unit} x={5} y={5} track={track}/>
    <MiuLayer unit={unit} x={207} y={104} w={152} h={126} dy={pageLift} angle={-6}
      overlay={<MiuLayer unit={unit} x={76} y={59} w={108} h={108}
        sx={track(p=>1-2*p.turn)} sy={track(p=>1+.12*p.arc)} dy={track(p=>-6*p.arc)}>
        <G transform="translate(76 59)">
          <Path d="M0 -35Q24 -54 50 -40V30Q24 18 0 37Z" fill={cream} stroke="#C17850" strokeWidth={2.8}/>
          <Path d="M19 -11L20 -30L34 -34V-17" fill="none" stroke={ink} strokeWidth={3} strokeLinecap="round"/>
          <Ellipse cx={15} cy={-10} rx={6} ry={4} fill={ink}/><Ellipse cx={30} cy={-16} rx={6} ry={4} fill={ink}/>
          <Path d="M14 8H38M14 18H31" stroke="#B46A44" strokeWidth={3} strokeLinecap="round"/>
        </G>
      </MiuLayer>}>
        <Rect x={148} y={66} width={118} height={81} rx={10} fill={coral} stroke={ink} strokeWidth={5}/>
        <Path d="M151 64Q177 50 207 65Q236 50 263 64V134Q233 123 207 137Q176 123 151 134Z" fill={cream} stroke={ink} strokeWidth={4}/>
        <Circle cx={237} cy={92} r={20} fill={ink}/><Circle cx={237} cy={92} r={9} fill={amber}/><Circle cx={237} cy={92} r={3} fill={ink}/>
        <Path d="M227 76Q220 81 220 88M247 107L251 103" stroke={cream} strokeWidth={2} strokeLinecap="round" fill="none"/>
        <Path d="M164 82L190 82M164 95L187 95M164 108L180 108" stroke="#AD6743" strokeWidth={4} strokeLinecap="round"/>
        <Path d="M207 65V137" stroke="#BD8056" strokeWidth={2.5}/><Path d="M211 124H220V151L215 146L211 151Z" fill="#CE4953"/>
    </MiuLayer>
    <MiuReach unit={unit} track={track} x={117} y={141}/>
  </View>;
});
