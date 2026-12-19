// Local printed artwork. Never load an album cover just for opening a chat.
// The tiny sleeve's palette depends only on the ordered tracks, never on a
// message, user identity or day. No separate animation loop beside Miu.
import React from 'react';
import {View} from 'react-native';
import Svg,{Circle,G,Path,Rect} from 'react-native-svg';
import {T as UI,useUi} from '../../theme/ui';

/** One local printed sleeve. The cover and foil are static; the only moving
 * artwork here is the opt-in Miu that its owner supplied as a child. */
export const ListeningStage=React.memo(function ListeningStage({children}:{children:React.ReactNode}){
  useUi();
  const dark=UI.dark, press=dark?'#16151B':'#ECE2D4';
  const ring=dark?'#7A6C5F':'#9E8872';
  return <View testID="dj-listening-stage" style={{flex:1,minHeight:0,alignItems:'center',justifyContent:'center'}}>
    <View style={{position:'absolute',top:0,right:0,bottom:0,left:0}} pointerEvents="none"
      aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width="100%" height="100%" viewBox="0 0 360 153" preserveAspectRatio="xMidYMid slice">
        <Rect x={0} y={0} width={360} height={153} fill={press}/>
        <Path d="M0 108H360V153H0Z" fill={dark?'#29201D':'#D8BC9A'} opacity={.52}/>
        <Path d="M0 110H360" stroke={ring} strokeWidth={.55} opacity={.32}/>
        <G rotation={-13} origin="180,86">
          <Circle cx={180} cy={86} r={86} fill={dark?'#211E24':'#31282C'} stroke={ring} strokeWidth={.65}/>
          {[81,77,71,64,58,49,42].map((r,i)=><Circle key={r} cx={180} cy={86} r={r}
            fill="none" stroke="#CAB396" strokeWidth={i%2===0 ? .72 : .44} strokeOpacity={.24}/>)}
          <Path d="M180 86L124 26A82 82 0 0 1 147 12zM180 86l58 59a82 82 0 0 1-28 13z"
            fill="#FFDEB3" opacity={.12}/>
          <Circle cx={180} cy={86} r={25} fill="#DBA761"/><Circle cx={180} cy={86} r={20} fill="#F4D5A1"/>
          <Circle cx={180} cy={86} r={2.5} fill="#211E24"/>
        </G>
        <Path d="M17 17H72M17 21H59M17 25H41M324 130H344M331 135H344"
          fill="none" stroke={ring} opacity={.64} strokeWidth={.8}/>
        <Path d="M333 16v13m-6-6.5h12M24 129h16m-8-8v16" stroke={ring} opacity={.52} strokeWidth={.7}/>
        <Path d="M27 87h12m-12 2.5h4m2 0h6m-12 3h12" stroke={ring} opacity={.46} strokeWidth={.6}/>
      </Svg>
    </View>
    {children}
  </View>;
});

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
