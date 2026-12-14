// A small desk calendar on the *confirmed* schedule row. Never a second
// clock, never “today” substituted for a missing or invalid occurrence.
import React,{memo,useMemo} from 'react';
import {View} from 'react-native';
import Svg,{Circle,Ellipse,G,Path,Rect,Text as SvgText} from 'react-native-svg';
import {useHolySic} from '../../context/HolySicContext';
import {musicCalendarDate} from '../../services/ai-dj/musicSchedule';
import {MiuAtDesk,MiuPaw} from './DjMiu';
import {ease,useMiuContact} from './useMiuContact';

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
  const {t,show}=useMiuContact(stamp&&date?'schedule-'+kind+'-'+stamp:'',motion);
  if(!show||!date||!stamp)return null;
  const draft=kind==='draft', letter=kind==='letter';
  // Eyes lead. The near paw travels in an arc; the weighted page gives
  // under it and springs back. A ready mix is drawn *out* as a record.
  const gaze=ease(t,0,.12)-ease(t,.68,.89);
  const reach=ease(t,.15,.43)-ease(t,.55,.9);
  const press=ease(t,.37,.46)-ease(t,.47,.59);
  const rock=press-.32*(ease(t,.49,.58)-ease(t,.61,.78));
  const blink=ease(t,.7,.79)-ease(t,.82,.94);
  const lift=4*reach*(1-reach);
  const x=123+59*reach, y=136-18*reach-21*lift+4*press;
  return <View pointerEvents="none" accessible={false} accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" aria-hidden testID={'miu-calendar-'+kind}
    style={{width:94,height:56,flexShrink:0}}>
    <Svg width={94} height={56} viewBox="0 0 282 168">
      <Ellipse cx={145} cy={149} rx={124} ry={9} fill="#211B26" opacity={.23}/>
      <G transform={'translate('+(1+8*reach)+' 6) scale(.97)'}>
        <MiuAtDesk lean={reach} gaze={gaze} lookDown={.88*gaze} press={press} blink={blink}/>
      </G>
      <G transform={'translate(0 '+(4*rock)+') rotate('+(-3.7*rock)+' 221 135)'}>
        <Calendar {...date}/>
        {!draft&&!letter&&<G transform={'translate(178 121) scale('+(.02+.98*ease(t,.41,.49))+')'}>
          <Circle r={19} fill={ink} stroke={paper} strokeWidth={3.5}/>
          <Path d="M-9 0L-2 7L10 -7" stroke={gold} strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" fill="none"/>
        </G>}
      </G>
      <Path d={'M112 131Q'+(129+8*reach)+' '+(145+6*reach)+' '+x+' '+y} stroke={ink} strokeLinecap="round" strokeWidth={21} fill="none"/>
      {draft&&<G transform={'translate('+x+' '+(y-6)+') rotate('+(9-reach*21)+') scale('+(.01+.99*ease(t,.42,.57))+')'}>
        <Path d="M-23 -22H23V23H-23Z" fill={gold} stroke={ink} strokeWidth={3} strokeLinejoin="round"/>
        <Circle cx={3} cy={-10} r={20} fill={ink} stroke="#E5B5A1" strokeWidth={2}/>
        <Circle cx={3} cy={-10} r={7} fill="#FD8665"/>
        <Path d="M-22 -6L0 3L22 -6V21H-22Z" fill="#F08060"/>
      </G>}
      {letter&&<G transform={'translate('+x+' '+(y-18-8*reach)+') rotate('+(9-reach*21)+') scale('+(.01+.99*ease(t,.42,.57))+')'}>
        <Rect x={-24} y={-18} width={48} height={40} rx={5} fill="#F8A97A" stroke={ink} strokeWidth={3}/>
        <G transform={'translate(0 '+(-14*ease(t,.58,.77))+')'}>
          <Rect x={-18} y={-16} width={36} height={34} rx={3} fill={paper} stroke={ink} strokeWidth={2.5}/>
          <Path d="M-11 -7H10M-11 0H5" stroke="#AC634B" strokeWidth={3} strokeLinecap="round"/>
        </G>
        <Path d="M-23 -11L0 4L23 -11V17Q23 22 18 22H-18Q-23 22 -23 17Z" fill="#F08060" stroke={ink} strokeWidth={3} strokeLinejoin="round"/>
        <Circle cy={6} r={5} fill={gold} stroke={ink} strokeWidth={2}/>
      </G>}
      <MiuPaw x={x} y={y+((draft||letter)?9*ease(t,.44,.6):0)}/>
    </Svg>
  </View>;
});
