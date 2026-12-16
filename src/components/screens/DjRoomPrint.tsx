// Local printed artwork. Never load an album cover just for opening a chat.
// The tiny sleeve's palette depends only on the ordered tracks, never on a
// message, user identity or day. No separate animation loop beside Miu.
import React from 'react';
import {View} from 'react-native';
import Svg,{Circle,Defs,Ellipse,G,LinearGradient,Path,RadialGradient,Rect,Stop} from 'react-native-svg';
import {T as UI,useUi} from '../../theme/ui';

export function ListeningStage({children}:{children:React.ReactNode}){
  useUi();
  const id='room'+React.useId().replace(/[^a-z0-9]/gi,'');
  const ink=UI.dark?'#FFB872':'#BD5A23';
  return <View testID="dj-listening-stage" style={{alignSelf:'stretch',height:162,alignItems:'center',justifyContent:'center'}}>
    <View style={{position:'absolute',width:'100%',height:162,maxWidth:354}} pointerEvents="none"
      aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 354 162">
        <Defs>
          <RadialGradient id={id+'halo'} cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor="#E48635" stopOpacity={.27}/>
            <Stop offset=".62" stopColor="#E48635" stopOpacity={.09}/>
            <Stop offset="1" stopColor="#E48635" stopOpacity={0}/>
          </RadialGradient>
          <LinearGradient id={id+'ink'} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0" stopColor={ink} stopOpacity={0}/>
            <Stop offset=".22" stopColor={ink} stopOpacity={.44}/>
            <Stop offset=".78" stopColor={ink} stopOpacity={.44}/>
            <Stop offset="1" stopColor={ink} stopOpacity={0}/>
          </LinearGradient>
        </Defs>
        <Ellipse cx={177} cy={85} rx={165} ry={82} fill={'url(#'+id+'halo)'}/>
        <G fill="none" stroke={'url(#'+id+'ink)'} strokeWidth={.9}>
          {[0,1,2,3,4].map(i=><Path key={i} d={'M0 '+(70+i*8)+' C54 '+(28+i*11)+' 93 '+(125-i)+' 164 '+(90+i*6)+
            ' S265 '+(30+i*6)+' 354 '+(82+i*7)}/>)}
        </G>
        <G fill={ink} opacity={.84}>
          <Path d="M65 60v23c-6-1-12 2-12 6 0 6 14 4 14-4V67l15-3v14c-6-1-11 2-11 6 0 6 13 4 13-4V55Z"/>
          <Path d="M286 36v25c-6 0-11 2-11 6 0 6 13 4 13-4V44c4 2 7 3 8 8 4-9-8-11-8-16Z"/>
          <Circle cx={46} cy={109} r={1.6}/><Circle cx={309} cy={52} r={1.6}/>
          <Circle cx={265} cy={99} r={2.1}/><Circle cx={89} cy={40} r={1.8}/>
        </G>
        <Ellipse cx={177} cy={139} rx={86} ry={13} fill="none" stroke={ink} strokeOpacity={.2}/>
        <Ellipse cx={177} cy={139} rx={110} ry={19} fill="none" stroke={ink} strokeOpacity={.09}/>
      </Svg>
    </View>
    {children}
  </View>;
}

const inks=[
  ['#FFC86D','#FFEFC0','#EB7662','#873F5B','#31243D'],
  ['#84D3D8','#F8FCC1','#50A9AF','#285E70','#203149'],
  ['#CCB2F6','#FFE6BD','#E4869F','#954979','#38234C'],
  ['#B4DCA2','#FFF1A7','#97B377','#45645D','#163D40'],
] as const;
export const DraftSleeve=React.memo(function DraftSleeve({tracks,small}:{
  tracks:readonly {id:string}[];small:boolean;
}){
  let seed=0;
  for(const track of tracks){
    for(let i=0;i<track.id.length;i++)seed=(seed*31+track.id.charCodeAt(i))>>>0;
    seed=(seed*31+13)>>>0;
  }
  const [sky,sun,haze,land,ink]=inks[(seed>>>4)%inks.length];
  const x=17+seed%19;
  return <View testID="dj-draft-print" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Svg width={small?52:74} height={small?40:56} viewBox="0 0 76 58">
      <Circle cx={48} cy={29} r={27} fill="#211F29" stroke="#747179" strokeWidth={.8}/>
      {[24,21,19,16,14].map(r=><Circle key={r} cx={48} cy={29} r={r} fill="none" stroke="#4A4652" strokeWidth={.65}/>)}
      <Path d="M48 29L62 7Q66 10 69 14ZM48 29L70 42L65 49Z" fill="#FFF" opacity={.17}/>
      <Circle cx={48} cy={29} r={10} fill={haze}/><Circle cx={48} cy={29} r={8} fill={sky}/>
      <Rect x={3} y={3} width={54} height={54} fill="#09080B" opacity={.6} rx={3}/>
      <Rect x={1} y={1} width={54} height={54} fill={sky} rx={3}/>
      <Circle cx={x} cy={22} r={12} fill={sun}/>
      <Path d="M1 29Q12 18 24 25T44 22L55 19V53H1Z" fill={haze}/>
      <Path d="M1 19Q12 22 22 29T42 30L55 26V48H1Z" fill={land}/>
      <Path d="M1 35H55V45H1Z" fill={haze}/>
      <Path d="M16 35H40L22 37L38 38L24 39L31 40L22 42L27 39L15 38L28 37Z" fill={sun}/>
      <Path d="M1 31Q13 33 27 44L36 41L55 35V52Q55 55 52 55H4Q1 55 1 52Z" fill={ink}/>
      <Path d="M9 7H19M9 9H14M46 48H50" stroke={ink} strokeWidth={1.2}/>
      <Path d="M40 13Q42 11 44 13Q45 10 48 10M33 16Q35 15 36 16Q37 14 39 14" fill="none" stroke={ink} strokeWidth={.8} strokeLinecap="round"/>
      <Path d="M5 1V55" stroke={ink} strokeOpacity={.2}/>
      <Rect x={1} y={1} width={54} height={54} fill="none" stroke="#FFF" strokeOpacity={.35} strokeWidth={.75} rx={3}/>
    </Svg>
  </View>;
});
