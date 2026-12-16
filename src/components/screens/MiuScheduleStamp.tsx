// A small desk calendar on the *confirmed* schedule row. Never a second
// clock, never “today” substituted for a missing or invalid occurrence.
import React,{memo,useMemo} from 'react';
import {Animated,View} from 'react-native';
import {Circle,Ellipse,G,Path,Rect,Text as SvgText} from 'react-native-svg';
import {useHolySic} from '../../context/HolySicContext';
import {musicCalendarDate} from '../../services/ai-dj/musicSchedule';
import {MiuAtDesk,MiuReach} from './DjMiu';
import {useMiuContact} from './useMiuContact';
import {ease,motionTrack,MiuLayer} from './miuMotion';

type Props={at:number; zone:string; vi:boolean; kind:'pin'|'draft'|'letter'; stamp:string};
const months=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const ink='#2D2131',paper='#FFF0C6',gold='#FFC65A';

const Calendar=memo(function Calendar({day,month}:{day:string;month:string}){
  return <>
    <Rect x={169} y={37} width={103} height={103} rx={16} fill="#AE6C42" stroke={ink} strokeWidth={5}/>
    <Rect x={169} y={32} width={103} height={101} rx={15} fill={paper} stroke={ink} strokeWidth={4}/>
    <Path d="M171 65V47Q171 34 184 34H257Q270 34 270 47V65Z" fill="#F58060"/>
    {[185,256].map(x=><G key={x}>
      <Circle cx={x} cy={44} r={6.2} fill={ink}/>
      <Path d={'M'+x+' 43V26'} stroke={gold} strokeLinecap="round" strokeWidth={7}/>
    </G>)}
    <SvgText x={221} y={57} fill={ink} fontWeight="800" fontSize={23} textAnchor="middle">{month}</SvgText>
    <SvgText x={223} y={119} fill={ink} fontWeight="800" fontSize={56} textAnchor="middle">{day}</SvgText>
  </>;
});

export const MiuScheduleStamp=memo(function MiuScheduleStamp({at,zone,vi,kind,stamp}:Props){
  const {prefs,ambient}=useHolySic();
  const date=useMemo(()=>{
    if(!Number.isFinite(at)||at<=0||!zone)return;
    try{
      const value=musicCalendarDate(at,zone);
      const month=Number(value.slice(5,7));
      return {day:value.slice(-2),month:vi?'T'+month:months[month-1]};
    }catch{return;}
  },[at,zone,vi]);
  const motion=!ambient.reduceMotion&&!ambient.lowPower&&prefs.motionFx!=='off';
  const {progress,show}=useMiuContact(stamp&&date?'schedule-'+kind+'-'+stamp:'',motion);
  return show&&date&&stamp?<Stamp progress={progress} date={date} kind={kind}/>:null;
});

const Stamp=memo(function Stamp({progress,date,kind}:{
  progress:Animated.Value;date:{day:string;month:string};kind:Props['kind'];
}){
  const unit=1/3;
  const draft=kind==='draft', letter=kind==='letter';
  // Eyes lead. The near paw travels in an arc; the weighted page gives
  // under it and springs back. A ready mix is drawn *out* as a record.
  const track=motionTrack(progress,t=>{
    const gaze=ease(t,0,.12)-ease(t,.68,.89);
    const reach=ease(t,.15,.43)-ease(t,.55,.9);
    const press=ease(t,.37,.46)-ease(t,.47,.59);
    const rock=press-.32*(ease(t,.49,.58)-ease(t,.61,.78));
    const blink=ease(t,.7,.79)-ease(t,.82,.94);
    const lift=4*reach*(1-reach);
    const x=123+59*reach, y=136-18*reach-21*lift+4*press;
    return {gaze,lean:reach,press,blink,x,y,rock,t};
  });
  const stampScale=track(p=>.02+.98*ease(p.t,.41,.49));
  const size=track(p=>.01+.99*ease(p.t,.42,.57));
  const itemX=track(p=>p.x-123),itemY=track(p=>p.y-136);
  const turn=track(p=>9-p.lean*21);
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" aria-hidden testID={'miu-calendar-'+kind}
    style={{width:94,height:56,flexShrink:0}}>
    <MiuLayer unit={unit} x={145} y={149} w={254} h={20}>
      <Ellipse cx={145} cy={149} rx={124} ry={9} fill="#211B26" opacity={.23}/>
    </MiuLayer>
    <MiuAtDesk unit={unit} x={1} y={6} scale={.97} travel={8} track={track} look={.88}/>
    <MiuLayer unit={unit} x={221} y={85} w={124} h={130}
      dx={track(p=>-3.2*p.rock)} dy={track(p=>4*p.rock)} angle={track(p=>-3.7*p.rock)}>
      <Calendar {...date}/>
    </MiuLayer>
    {!draft&&!letter&&<MiuLayer unit={unit} x={178} y={121} w={44} h={44} sx={stampScale} sy={stampScale}>
      <G transform="translate(178 121)">
          <Circle r={19} fill={ink} stroke={paper} strokeWidth={3.5}/>
          <Path d="M-9 0L-2 7L10 -7" stroke={gold} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none"/>
      </G>
    </MiuLayer>}
    {draft&&<MiuLayer unit={unit} x={123} y={130} w={56} h={70} dx={itemX} dy={itemY} angle={turn} sx={size} sy={size}>
      <G transform="translate(123 130)">
        <Path d="M-23 -22H23V23H-23Z" fill={gold} stroke={ink} strokeWidth={3} strokeLinejoin="round"/>
        <Circle cx={3} cy={-10} r={20} fill={ink} stroke="#E5B5A1" strokeWidth={2}/>
        <Circle cx={3} cy={-10} r={7} fill="#FD8665"/>
        <Path d="M-22 -6L0 3L22 -6V21H-22Z" fill="#F08060"/>
      </G>
    </MiuLayer>}
    {letter&&<MiuLayer unit={unit} x={123} y={118} w={56} h={74} dx={itemX}
      dy={track(p=>p.y-136-8*p.lean)} angle={turn} sx={size} sy={size}
      overlay={<>
        <MiuLayer unit={unit} x={28} y={37} w={44} h={40} dy={track(p=>-14*ease(p.t,.58,.77))}>
          <G transform="translate(28 37)">
          <Rect x={-18} y={-16} width={36} height={34} rx={3} fill={paper} stroke={ink} strokeWidth={2.5}/>
          <Path d="M-11 -7H10M-11 0H5" stroke="#AC634B" strokeWidth={3} strokeLinecap="round"/>
          </G>
        </MiuLayer>
        <MiuLayer unit={unit} x={28} y={37} w={56} h={48}>
          <G transform="translate(28 37)">
        <Path d="M-23 -11L0 4L23 -11V17Q23 22 18 22H-18Q-23 22 -23 17Z" fill="#F08060" stroke={ink} strokeWidth={3} strokeLinejoin="round"/>
        <Circle cy={6} r={5} fill={gold} stroke={ink} strokeWidth={2}/>
          </G>
        </MiuLayer>
      </>}>
      <Rect x={99} y={100} width={48} height={40} rx={5} fill="#F8A97A" stroke={ink} strokeWidth={3}/>
    </MiuLayer>}
    <MiuReach unit={unit} track={select=>track(p=>select({...p,y:p.y+((draft||letter)?9*ease(p.t,.44,.6):0)}))}/>
  </View>;
});
