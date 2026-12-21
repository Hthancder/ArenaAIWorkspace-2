import React,{memo,useId} from 'react';
import {StyleSheet,View} from 'react-native';
import Svg,{Circle,Defs,G,LinearGradient,Path,Rect,Stop} from 'react-native-svg';
import {printFor} from '../../services/artwork/soundPrint';

// Static woodcut plates. Batch the fine strokes into one path per ink and
// skip them at thumbnail scale. Nothing subscribes to the playback clock.
const water=Array.from({length:36},(_,i)=>{
  const w=Math.round((44-i*.92)*(1+.22*Math.cos(i*4)));
  const x=Math.round(Math.sin(i*7)*i*.34);
  return 'M'+(x-w)+' '+(185+i*2.7).toFixed(1)+'h'+(w*2);
}).join('');
const contours=Array.from({length:29},(_,i)=>
  'M-8 '+(188+i*6)+'C95 '+(163+i*5)+' 132 '+(320+i*2)+' 332 '+(205+i*3)).join('');
const swell=Array.from({length:20},(_,i)=>
  'M-5 '+(300+i*2)+'C126 '+(289+i*3)+' 159 '+(163+i*4)+' 325 '+(184+i*6)).join('');
const stars='M38 68h2m31-25h1m10 73h2m135-63h2m54 28h2m20-55h1M142 23h1M258 116h1M25 134h1M190 48h1';
const birds='M0 0q5 -2 10 3q3 -7 13 -8q-8 3 -12 11q-4 -5 -11 -6M23 17q5 -2 9 1q2 -4 9 -5q-6 2 -8 7q-5 -3 -10 -3M41 -11q3 0 5 1q2 -3 5 -3q-3 1 -5 5Z';
const hills=[
  'M-4 130Q40 135 84 158T214 178Q298 152 324 118V185H-4Z',
  'M-4 96L49 140 76 126 129 157 178 144 196 150 285 100 325 118V326H-4Z',
  'M-4 138Q70 106 132 147T266 136L325 110V326H-4Z',
];
const ridge=[
  'M-4 151Q36 153 110 183H-4ZM185 183Q243 176 325 154V183Z',
  'M-4 183L42 154 78 169 120 147 199 190 275 144 325 123V324H-4Z',
  'M-4 167Q36 122 113 165T267 155Q302 124 325 128V324H-4Z',
];
export const SoundPrint=memo(function SoundPrint({seed,small=false,banner=false}:{
  seed:string;small?:boolean;banner?:boolean;
}){
  const id='sky'+useId().replace(/[^a-zA-Z0-9]/g,'');
  const {colors,scene,mirror,sun,radius,horizon}=printFor(seed);
  const [night,dusk,day,far,near,ink,paper]=colors;
  // The right-hand print of the wide mix sleeve shares the square's horizon.
  const x=banner?185:sun, y=banner?130:horizon, r=banner?58:radius;
  const lake=scene===0;
  const arch=scene===2;
  const summit=scene===1;
  const discX=arch?162:x,discY=arch?142:y;
  return <View testID={banner?'mix-print':'sound-print'} pointerEvents="none" accessible={false}
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}>
    <Svg width="100%" height="100%" viewBox="0 0 320 320" preserveAspectRatio={banner?'none':'xMidYMid slice'} accessible={false}>
      <Defs>
        <LinearGradient id={id} x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={night}/><Stop offset="34%" stopColor={dusk}/>
          <Stop offset="57%" stopColor={day}/><Stop offset="100%" stopColor={near}/>
        </LinearGradient>
      </Defs>
      <Rect width="320" height="320" fill={'url(#'+id+')'}/>
      <G transform={mirror&&!banner?'translate(320 0) scale(-1 1)':undefined}>
        {!small&&<>
          <Path d={stars} stroke={paper} strokeWidth={1.5} strokeLinecap="round" opacity={.8}/>
          <Circle cx={discX} cy={discY} r={r+16} stroke={paper} strokeWidth={.65} opacity={.44} fill="none"/>
          <Circle cx={discX} cy={discY} r={r+34} stroke={paper} strokeWidth={.6} opacity={.25} fill="none"/>
        </>}
        <Circle cx={discX} cy={discY} r={arch?37:r} fill={paper}/>
        {summit&&<Circle cx={x+19} cy={y-14} r={r*.88} fill={night}/>}
        <Path fill={far} d={hills[scene]}/>
        <Path fill={near} d={ridge[scene]}/>
        {!small&&<>
          <Path d={birds} fill={ink} transform={banner?'translate(231 102)':'translate(200 88)'}/>
          {lake&&<G>
            <Path d={water} transform={'translate('+x+' 0)'} fill="none" stroke={paper} strokeWidth={1.4}/>
            <Path d="M188 219h30l-6 5h-19Zm14-2v-31l-12 31Zm2-26v26h12Z"
              transform="translate(8 47) scale(.71)" fill={ink}/>
          </G>}
        </>}
        {lake&&<G>
        <Path d="M-8 188C95 163 132 320 332 205V328H-8Z" fill={ink}/>
        {!small&&<Path d={contours} fill="none" stroke={day} opacity={.54} strokeWidth={1}/>}
        <Path d="M-5 300C126 289 159 163 325 184V328H-5Z" fill={ink}/>
        {!small&&<Path d={swell} fill="none" stroke={day} opacity={.72} strokeWidth={1}/>}
        </G>}
        {arch&&<G>
          <Path d="M0 0H320V320H0ZM64 320H256V142A96 96 0 0 0 64 142Z" fill={ink} fillRule="evenodd"/>
          {!small&&<Path d="M49 320V142A111 111 0 0 1 271 142V320M38 320V142A122 122 0 0 1 282 142V320"
            fill="none" stroke={day} strokeWidth={1.4}/>}
          <Path d="M64 206H256V320H64Z" fill={dusk}/>
          <Path d="M64 320V206H222V221H203V237H184V254H165V272H146V292H127V320Z" fill={ink}/>
          <Path d="M256 206L222 221H203V237H184V254H165V272H146V292H127V320H256Z" fill={far}/>
          <Path d="M256 206L206 233L256 219ZM256 232L186 252L256 244ZM256 257L166 271L256 269ZM256 284L145 292H256Z" fill={paper} opacity={.7}/>
        </G>}
        {summit&&<G>
          <Path d="M0 224L64 167L111 187L193 94L239 158L257 144L320 207V320H0Z" fill={ink}/>
          <Path d="M193 94L158 171L190 152L176 193L217 158Z M64 167L33 218L62 194L80 198Z" fill={day}/>
          <Path d="M0 242Q120 206 179 248T320 204V320H0Z" fill={near}/>
          <Path d="M0 310L178 248L231 255L320 193V320H0Z" fill={ink}/>
          {!small&&<Path d={swell} transform="translate(0 8)" fill="none" stroke={day} strokeWidth={1} opacity={.68}/>}
        </G>}
      </G>
    </Svg>
  </View>;
});
