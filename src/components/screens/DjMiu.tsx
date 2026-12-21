// Miu, the cat at the turntable. Original artwork built from HolySic's gold
// halo, the seven-inch sleeve on the welcome screen and its tangerine label.
// One continuous rig, not a sequence of swapped icons or portrait images.
import React,{memo,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Animated,Easing,Platform,View} from 'react-native';
import {MiuLayer,ease,motionDriver,motionTrack,playhead,sum,times,type Signal,type Track} from './miuMotion';
import {Circle,Defs,Ellipse,G,LinearGradient,Path,RadialGradient,Rect,Stop} from 'react-native-svg';
import {djVoice,type DjAction,type DjBeat,type DjVoice} from '../../services/ai-dj/djCompanion';
import type {DjExpression} from '../../services/ai-dj/djExpression';
import {djRoomTiming,neutralDesk,roomCue,roomPose,type DeskPose} from './djRoomMotion';
import {useRoomMiuCue,useRoomMiuSpeech,type MiuBeatSource} from './miuRoomDriver';

type Direction={action:DjAction;expression?:DjExpression};
const ink='#1B1623',honey='#FFC557',cream='#FFF3D0',coral='#FB8063';
const shine='M0 -10 Q1 -2 8 0 Q1 1 0 10 Q-1 1 -8 0 Q-1 -2 0 -10Z';

const rest={angle:0,x:0,y:0,ear:0,look:0,lift:0,eye:1,wink:0,closed:0,
  brow:0,smile:.4,open:0,blush:.45,heart:0,star:0,tear:0,mic:0,hand:0,play:0,grip:0,align:0};
type Pose=typeof rest;
// Blend speech, app actions and the face on independent channels. No emotions
// are inferred from a word, a tool, a recording or a user's listening habits.
const faces:Record<DjExpression,Partial<Pose>>={
  neutral:{smile:0},
  happy:{closed:1,smile:1,open:.55,blush:1,angle:-4,star:1,ear:4},
  excited:{eye:1.16,smile:1.3,open:1,blush:1,star:1,ear:7,hand:6,y:-3},
  surprised:{eye:1.2,brow:5,smile:0,open:.85,ear:7,y:-2},
  curious:{angle:10,look:2,lift:-2,eye:1.06,brow:3,ear:8,smile:0},
  thoughtful:{angle:-6,look:-2.8,lift:-2.1,eye:.87,brow:-1,smile:-.1},
  playful:{wink:1,smile:1,open:.5,angle:-10,blush:1,ear:6,star:.6},
  sad:{eye:.84,lift:1.8,angle:5,ear:-12,tear:1,brow:-5,smile:-1,blush:.7,y:3},
  empathetic:{angle:7,ear:-6,blush:.8,smile:.32,brow:-4,eye:.86,heart:.7},
  sorry:{angle:-4,ear:-12,brow:-5,smile:-.65,lift:2,y:4,eye:.68},
  warm:{angle:5,eye:.86,smile:1,blush:1,heart:.9},
  calm:{closed:-1,angle:-2,ear:-3,smile:.62,y:1},
  love:{closed:1,angle:-6,blush:1,smile:1,open:.32,heart:1,hand:5},
};
const gestures:Record<DjAction,Partial<Pose>>={
  idle:{},listening:{angle:-5,ear:7,lift:2,look:1},
  preparing:{look:-2,lift:2,angle:-5,ear:4,hand:7},
  waiting:{look:2,lift:-2.3,angle:5,brow:2,smile:0},
  permission:{angle:9,ear:6,brow:3},
  checking:{angle:-5,eye:.84,lift:1.2,smile:0},
  fitting:{angle:3,eye:.94,look:1,lift:2.6,ear:4,hand:2,align:1},
  search:{angle:4,eye:1.06,brow:2,hand:8,grip:1},
  read:{angle:-4,lift:2,ear:-2,smile:0},
  mix:{lift:2,angle:6,ear:3,hand:3,play:1},
  cue:{angle:-9,closed:-1,ear:6,hand:8,play:.8},
  note:{look:2,lift:2,angle:5,hand:4},
  schedule:{look:2.7,lift:-1.5,angle:4,ear:3},
  tool:{lift:2,angle:2,hand:3,play:.7},
  speaking:{mic:1,ear:2},complete:{ear:2},
  review:{angle:-5,ear:5,lift:2,hand:2},
  stopped:{angle:0,ear:-3,closed:-1,smile:0},
  interrupted:{angle:-6,ear:-6,brow:-3,smile:-.35},
  failed:{angle:4,ear:-9,brow:-4,smile:-.6},
  recover:{ear:5,look:2,angle:4,hand:2},
};
function target({action,expression}:Direction):Pose{ return {...rest,...gestures[action],...(expression?faces[expression]:{})}; }

const Paint=memo(function Paint({id}:{id:string}){
  return <Defs>
    <LinearGradient id={id+'gold'} x1="5%" y1="0%" x2="75%" y2="95%">
      <Stop offset="0" stopColor="#FFF5BF"/><Stop offset=".28" stopColor="#FFE27D"/>
      <Stop offset=".58" stopColor="#FFBA40"/><Stop offset="1" stopColor="#D2702A"/>
    </LinearGradient>
    <LinearGradient id={id+'fur'} x1="34%" y1="0%" x2="63%" y2="100%">
      <Stop offset="0" stopColor="#504057"/><Stop offset=".47" stopColor="#30283F"/>
      <Stop offset="1" stopColor="#211A2A"/>
    </LinearGradient>
    <RadialGradient id={id+'pink'} cx="50%" cy="50%" rx="50%" ry="50%">
      <Stop offset="0" stopColor="#FF886D"/><Stop offset="1" stopColor="#FF6978" stopOpacity={0}/>
    </RadialGradient>
  </Defs>;
});

const Ear=memo(function Ear({gold,fur}:{gold:string;fur:string}){
  return <>
    <Path d="M-48 -3 Q-52 -26 -45 -44 Q-42 -51 -36 -48 Q-17 -38 -10 -25 L-31 -5Z"
      fill={fur} stroke={cream} strokeWidth={2.8} strokeLinejoin="round"/>
    <Path d="M-42 -12 Q-45 -24 -41 -40 Q-26 -33 -22 -25Z" fill="#C36456"/>
    <Path d="M-42 -12 Q-45 -24 -40 -35 Q-30 -30 -28 -23 L-34 -25 L-32 -21Z" fill="#FFAA85"/>
    <Path d="M-44 -37 Q-41 -46 -37 -44 L-32 -41" fill="none" stroke={gold} strokeWidth={2} strokeLinecap="round"/>
  </>;
});
const Can=memo(function Can({gold}:{gold:string}){
  return <G transform="translate(-57 5) rotate(9)">
    <Rect x={-11} y={-21} width={24} height={42} rx={9} fill={ink} stroke="#795D48" strokeWidth={1.6}/>
    <Path d="M-10 -18 H-3 Q2 -16 2 0 Q2 15 -4 18 H-9 Q-21 15 -21 0 Q-21 -14 -10 -18" fill={gold} stroke={ink} strokeWidth={2.1}/>
    <Path d="M-15 -11 Q-10 -16 -6 -15" stroke="#FFF9CE" strokeLinecap="round" strokeWidth={2.8} fill="none"/>
    <Ellipse cx={-10} cy={2} rx={6.2} ry={11.4} fill="#7C4631"/>
    <Ellipse cx={-10} cy={1} rx={5.2} ry={10} fill="#352637"/>
    <Path d="M-13 0V3 M-10 -4V6 M-7 -1V4" stroke={honey} strokeWidth={1.6} strokeLinecap="round"/>
    <Path d="M6 -15 Q9 -4 6 11" stroke="#514356" strokeWidth={2.4} fill="none"/>
  </G>;
});

function Label(){return <>
    <Path d="M-21 -52L7 -55L0 0L14 53L-20 51L0 0Z" opacity={.3} fill="#F5DCF4"/>
    <Circle r={23} fill={coral}/><Path d="M-20 -10Q-13 -25 3 -22L8 22Q2 24 -6 22Z" fill={honey}/>
    <Circle r={2.6} fill={cream}/>
</>;}
const Vinyl=memo(function Vinyl({spin}:{spin:boolean}){
  return <G transform="translate(88 139)">
    <Path d="M-57 0Q-57 13 0 13T57 0" fill="#50394A" stroke="#110F19" strokeWidth={2}/>
    <G transform="scale(1 .178)">
      <Circle r={57} stroke={cream} strokeWidth={2} fill="#181621"/>
      {[52,47,41,36,31].map(r=><Circle key={r} r={r} stroke="#5C4B60" strokeWidth={1.3} fill="none"/>)}
      {!spin&&<Label/>}
    </G>
    <Circle cx={0} cy={-1} r={2.6} fill={cream}/>
  </G>;
});
function MiuPaw({x,y}:{x:number;y:number}){
  return <G transform={'translate('+x+' '+y+')'}>
    <Path d="M-13 0Q-11 -13 1 -13Q12 -13 14 -2Q15 7 6 7H-6Q-14 7 -13 0Z" fill="#FFEABD" stroke={ink} strokeWidth={2.8}/>
    <Path d="M-5 5Q-5 2 -3 .5 M4 5Q4 2 5 1" strokeWidth={1.8} strokeLinecap="round" stroke="#C98856" fill="none"/>
  </G>;
}

// Props belong to the action currently reported by the harness. None of
// them indicate success. A single clock also steers the eyes and the paws.
function Gesture({action,expression}:Direction){
  if(action==='search')return <G transform="translate(62 87) rotate(9)">
    <Path d="M-12 13L-27 32" stroke={ink} strokeWidth={11} strokeLinecap="round"/>
    <Path d="M-12 13L-27 32" stroke={honey} strokeWidth={6.5} strokeLinecap="round"/>
    <Circle r={21} stroke={ink} strokeWidth={7} fill="#9CDFFF" fillOpacity={.15}/>
    <Circle r={21} stroke={cream} strokeWidth={4} fill="none"/>
    <Path d="M-14 -6Q-11 -13 -4 -14" stroke="#FFFBED" strokeWidth={3.4}
      strokeLinecap="round" fill="none"/>
  </G>;

  const mark=(()=>{
    switch(action){
      case 'preparing':return <G>
        <Circle cx={-3} cy={2} r={11} strokeWidth={3} fill={ink}/>
        <Circle cx={-3} cy={2} r={2.5} fill={coral} strokeWidth={1}/>
        <Path d="M12 -11V-3L6 6" stroke={cream}/></G>;
      case 'permission':return <Path d="M-7 -6Q-7 -14 1 -14 Q10 -14 8 -6 Q7 -2 0 0 V4 M0 12V12.4"/>;
      case 'read':return <>
        <Path d="M-10 -13H10V13H-10Z" fill={cream} strokeWidth={2}/>
        <Path d="M-5 -6H5M-5 0H5M-5 6H1" stroke="#693F2A" strokeWidth={2.4}/>
        <Path d="M-13 0H13" stroke={coral} strokeWidth={3.2}/>
      </>;
      case 'note':return <G rotation={-7} origin="0,0">
        <Path d="M-13 -10H6V13H-13Z" fill={cream} strokeWidth={2}/>
        <Path d="M-8 7H1" stroke="#895631" strokeWidth={2.5}/>
        <Path d="M-5 4L-4 -3L8 -15L14 -9L2 3Z" fill={coral} stroke={ink}
          strokeWidth={2.3}/>
      </G>;
      case 'schedule':return <><Circle r={13} fill={ink} strokeWidth={3}/><Path d="M0 -8V0L6 3" strokeWidth={3}/></>;
      case 'review':return <G rotation={8} origin="0,0">
        <Rect x={-15} y={-10} width={30} height={20} rx={3} fill={honey} stroke={ink} strokeWidth={2}/>
        <Rect x={-11} y={-7} width={22} height={11} rx={4} fill={ink} stroke="none"/>
        <Circle cx={-6} cy={-1.5} r={3.1} fill={cream} stroke="none"/>
        <Circle cx={6} cy={-1.5} r={3.1} fill={cream} stroke="none"/>
        <Path d="M-6 8H6" stroke="#8F4730" strokeWidth={2.7}/>
      </G>;
      case 'recover':return <Path d="M-9 -1A10 10 0 1 1-3 9M-11 -9L-10 0L-3 -4"/>;
      case 'interrupted':case 'stopped':return <Path d="M-4 -6V6M5 -6V6" strokeWidth={5}/>;
      case 'failed':return <Path d="M1 -10V1 M1 9V9.4" stroke={coral} strokeWidth={5}/>;
      case 'cue':return <G rotation={-12} origin="0,0">
        <Path d="M0 5V-11L10 -8"/><Ellipse cx={-5} cy={7} rx={5} ry={4} fill={honey}/>
        <Path d="M9 -1Q15 2 10 8" strokeWidth={2.8}/>
      </G>;
      case 'mix':case 'tool':return <G rotation={-10} origin="0,0">
        <Path d="M-7 6V-9L8 -13V2"/><Ellipse cx={-10} cy={8} rx={4} ry={3} fill={honey}/><Ellipse cx={5} cy={5} rx={4} ry={3} fill={honey}/>
      </G>;
      case 'checking':return <>
        <Path d="M-11 -6H11M-11 6H11" strokeWidth={3}/>
        <Circle cx={7} cy={-6} r={3.5} fill={cream} strokeWidth={2}/>
        <Circle cx={-7} cy={6} r={3.5} fill={coral} strokeWidth={2}/>
      </>;
      case 'fitting':return <>
        <Path d="M-13 -10V10M13 -10V10" strokeWidth={3}/>
        <Path d="M-7 -5H2" stroke={cream} strokeWidth={5}/>
        <Path d="M-2 5H7" stroke={coral} strokeWidth={5}/>
      </>;
      default:
        if(expression==='surprised')return <Path d="M-5 -12L-4 -2M3 0L11 -9M6 7L15 6"/>;
        if(expression==='thoughtful'||expression==='curious')return <><Circle r={4} fill={honey}/><Circle cx={-10} cy={7} r={1.6}/></>;
        return null;
    }
  })();
  return mark?<G transform="translate(147 27)" stroke={honey} strokeLinecap="round" strokeLinejoin="round" strokeWidth={3.8} fill="none">{mark}</G>:null;
}


// Pose changes ease toward the new state, while breathing stays on a
// separate clock (a model cue must not restart the head or the blink).
function usePose(value:number,animate:boolean,ms=235){
  const [v]=useState(()=>new Animated.Value(value));
  const last=useRef(value);
  useLayoutEffect(()=>{
    const changed=last.current!==value;
    last.current=value;
    if(!animate||!changed){v.setValue(value);return;}
    const move=Animated.timing(v,{toValue:value,duration:ms,easing:Easing.out(Easing.cubic),...motionDriver});
    move.start();return ()=>move.stop();
  },[v,value,animate,ms]);
  return animate?v:value;
}

type Voice={envelope:Animated.Value;width:Animated.Value;power:Animated.Value};
// Only a *visible* beat can open the jaw. Its release is sent to native
// immediately, not by a later JS callback that can stall behind the stream.
function useVoice(beat:DjBeat|undefined,active:boolean,source?:MiuBeatSource):Voice{
  const [voice]=useState(()=>({envelope:new Animated.Value(0),width:new Animated.Value(1),power:new Animated.Value(1)}));
  const previous=useRef<DjVoice|undefined>(undefined);
  const last=useRef<DjBeat|undefined>(undefined);
  const seenSource=useRef<MiuBeatSource|undefined>(undefined);
  const speak=useMemo(()=>(next?:DjBeat)=>{
    if(next?.at===last.current?.at&&next?.shape===last.current?.shape)return;
    last.current=next;
    const now=performance.now();
    const before=previous.current;
    const after=previous.current=djVoice(before,next,now);
    const {envelope,width,power}=voice;
    if(!after){envelope.setValue(0);return;}
    // Don't replace the graph as syllables change. Animate only the two
    // vowel parameters. The falloff lasts 270 ms even for an isolated vowel.
    if(!before||before.shape!==after.shape){
      const amplitude=after.shape==='short'?.65:1;
      const aspect=after.shape==='round'?.67:after.shape==='wide'?1.14:1;
      Animated.timing(width,{toValue:aspect,duration:56,...motionDriver}).start();
      Animated.timing(power,{toValue:amplitude,duration:56,...motionDriver}).start();
    }
    envelope.setValue(after.start===now?0:.25);
    playhead(envelope,Math.round(270*(after.start===now?1:.75))).start();
  },[voice]);
  useLayoutEffect(()=>{
    if(source!==seenSource.current||!active&&!source){seenSource.current=source;last.current=undefined;}
    if(!active)return;
    const update=()=>speak(source?.read());
    const unsubscribe=source?.subscribe(update);
    if(source)update();
    return ()=>{
      unsubscribe?.();previous.current=undefined;
      Object.values(voice).forEach(v=>v.stopAnimation());voice.envelope.setValue(0);
    };
  },[voice,speak,active,source]);
  const at=beat?.at,shape=beat?.shape;
  useLayoutEffect(()=>{
    if(active&&!source)speak(at&&shape?{at,shape}:undefined);
  },[at,shape,active,source,speak]);
  return voice;
}

// Keep the plate, face paint, irises, pupils and jaw in distinct local
// coordinates. A blink or vowel never regenerates the SVG artwork.
type HeadMotion={
  tilt:Signal;bob:Signal;gaze:Signal;drop:Signal;aperture:Signal;
  jaw?:Signal;round?:Signal;
};
function Head({unit,pose:p,move:m,room=false}:{unit:number;pose:Pose;move:HeadMotion;room?:boolean}){
  const id='miu'+useId().replace(/[^a-zA-Z0-9]/g,'');
  const gold='url(#'+id+'gold)',fur='url(#'+id+'fur)';
  const show=(side:number)=>!p.closed&&!(side===1&&p.wink);
  const aperture=times(m.aperture,p.eye);
  const opening=sum(p.open*(1-.68*p.mic),times(m.jaw??0,p.mic*.85));
  const mouthOpen=typeof opening==='number'?Math.min(1,opening*5):
    opening.interpolate({inputRange:[0,.19,1],outputRange:[0,1,1],extrapolate:'clamp'});
  return <MiuLayer testID="miu-head" unit={unit} x={88} y={80} w={176} h={160}
    angle={m.tilt} dy={m.bob} overlay={<>
      {!p.closed&&<MiuLayer testID={room?"miu-room-eyes":undefined} unit={unit} x={88} y={83} w={84} h={42} sy={aperture} overlay={
        <MiuLayer testID={room?"miu-room-gaze":undefined} unit={unit} x={42} y={21} w={80} h={38} dx={m.gaze} dy={m.drop}>
          {[-1,1].map(side=>show(side)&&<G key={side} transform={'translate('+(42+side*23)+' 21)'}>
            <Ellipse cy={-1} rx={8.6} ry={12} fill="#120F1D"/>
            <Circle cx={-3.6} cy={-6.4} r={3.45} fill="#FFFCF1"/>
            <Circle cx={3.3} cy={4} r={1.62} fill="#FFF6DA"/>
          </G>)}
        </MiuLayer>}>
        <Defs><LinearGradient id={id+'eye'} x1="0%" y1="0%" x2="25%" y2="100%">
          <Stop offset="0" stopColor="#FFA645"/><Stop offset=".7" stopColor="#FFDC77"/>
          <Stop offset="1" stopColor="#FFF2C0"/>
        </LinearGradient></Defs>
        {[-1,1].map(side=>show(side)&&<G key={side} transform={'translate('+(88+side*23)+' 83)'}>
          <Ellipse rx={14.5} ry={16.8} fill="#181321"/>
          <Ellipse rx={12.5} ry={14.7} fill={'url(#'+id+'eye)'}/>
          <Path d="M-7 10 Q-3 14 1 13" stroke="#FFFAE9" strokeWidth={1.65} strokeLinecap="round" fill="none"/>
        </G>)}
      </MiuLayer>}
      {(p.mic||p.open)?<MiuLayer testID="miu-jaw" unit={unit} x={88} y={100} w={24} h={40}
        sy={sum(.1,times(opening,.9))} sx={m.round} opacity={mouthOpen}>
        <Path d="M80 100Q88 101 96 100Q95 120.7 88 114Q81 120.7 80 100Z" fill="#100F1B" stroke={cream} strokeWidth={1.7}/>
        <Ellipse cx={88} cy={110} rx={5.1} ry={3.5} fill="#F48579"/>
      </MiuLayer>:null}
    </>}>
    <Paint id={id}/>
    <G transform="translate(88 80)">
      <G transform="translate(-5 -60) rotate(-8)">
        <Ellipse rx={36} ry={9.5} fill="none" stroke="#C6803A" strokeWidth={6}/>
        <Ellipse cy={-1} rx={36} ry={9.5} fill="none" stroke={gold} strokeWidth={4.7}/>
        <Path d="M-25 -8Q-12 -12 3 -10" strokeWidth={2} strokeLinecap="round" stroke={cream} fill="none"/>
      </G>
      <Path d="M-61 0C-65 -68 65 -68 61 0" stroke="#80512A" strokeWidth={12} fill="none"/>
      <Path d="M-61 -2C-65 -70 65 -70 61 -2" stroke={gold} strokeWidth={8.2} fill="none"/>
      {[-1,1].map(side=><G key={side} transform={'scale('+side+' 1) rotate('+(-p.ear)+' -32 -18)'}>
        <Ear gold={gold} fur={fur}/>
      </G>)}
      <Path d="M-52 -5C-49 -31 -20 -38 0 -37C29 -38 51 -22 52 -5Q55 4 51 9L56 17L50 16L53 24Q36 43 0 43Q-36 43 -53 24L-50 16L-56 17L-51 9Q-54 4 -52 -5" fill={fur} stroke="#665264" strokeWidth={2}/>
      <Path d="M-10 -33L-6 -25M0 -34V-23M10 -33L6 -25" stroke="#847087" strokeOpacity={.65} strokeWidth={3.5} strokeLinecap="round"/>
      {[-1,1].map(side=><G key={side}>
        <G transform={'scale('+side+' 1)'}><Can gold={gold}/></G>
        <G transform={'translate('+side*23+' 3)'}>
          <Path d={'M-8 '+(-18-side*p.brow/2)+' Q-3 '+(-21-Math.abs(p.brow)/2)+' 6 '+(-18+side*p.brow/2)}
            stroke="#F8DEB9" strokeOpacity={.85} strokeLinecap="round" strokeWidth={3.3} fill="none"/>
          <Path d={'M-11 2 Q0 '+(p.closed<0?9:-13)+' 11 2'} stroke={cream} strokeLinecap="round" strokeWidth={4.8} fill="none"/>
        </G>
        <Ellipse cx={side*34} cy={21} rx={13.5} ry={7.6} fill={'url(#'+id+'pink)'} opacity={p.blush}/>
        <Path d={'M'+(side*34-4)+' 23l2 -4m3 4l2 -4'} stroke="#FFB28F" strokeWidth={1.65} strokeLinecap="round" opacity={p.blush}/>
      </G>)}
      <G transform="translate(0 14)">
        <Path d="M-4 -3Q0 -5 4 -3Q6 -1 0 3Q-6 -1 -4 -3Z" fill="#FFB38C"/>
        <Path d={'M-11 '+(7-p.smile*3.5)+' Q-6 '+(6+p.smile*6.4)+' 0 5 Q6 '+(6+p.smile*6.4)+' 11 '+(7-p.smile*3.5)}
          stroke={cream} strokeWidth={2.8} strokeLinecap="round" fill="none"/>
      </G>
      {!!p.mic&&<G transform="translate(54 20)">
        <Path d="M0 0Q-3 15 -28 14" fill="none" stroke="#100D18" strokeWidth={6}/>
        <Path d="M0 0Q-3 15 -28 14" fill="none" stroke="#DEC39A" strokeWidth={2.4}/>
        <Rect x={-38} y={8} width={15} height={11} rx={5.5} stroke={ink} strokeWidth={2} fill={gold}/>
      </G>}
      {!!p.tear&&<Path transform="translate(-29 21)" d="M0 -3Q-10 10 0 11Q10 10 0 -3" fill="#80D3F4" stroke="#C1F3FF" strokeWidth={1.2}/>}
    </G>
  </MiuLayer>;
}

function Body({unit}:{unit:number}){
  return <MiuLayer unit={unit} x={88} y={120} w={108} h={42}>
    <Path d="M43 137Q43 108 68 103H108Q135 111 135 137Z" stroke="#C7905D" strokeWidth={2} fill="#30283F"/>
  </MiuLayer>;
}
function Deck({unit,angle,room=false,separateLabel=false}:{unit:number;angle:Signal;room?:boolean;separateLabel?:boolean}){
  const turned=angle!==0||separateLabel;
  return <>
    <MiuLayer unit={unit} x={88} y={139} w={120} h={30}><Vinyl spin={turned}/></MiuLayer>
    {turned&&<MiuLayer unit={unit} x={88} y={139} w={120} h={120} sy={.178}
      overlay={<MiuLayer testID={room?"miu-room-disc":undefined} unit={unit} x={60} y={60} w={120} h={120} angle={angle}>
        <G transform="translate(60 60)"><Label/></G>
      </MiuLayer>}/>}
  </>;
}

function Paw({unit,x,dx=0,dy=0,testID}:{unit:number;x:number;dx?:Signal;dy?:Signal;testID?:string}){
  return <MiuLayer unit={unit} x={x} y={132} w={36} h={34} dx={dx} dy={dy} testID={testID}>
    <MiuPaw x={x} y={132}/>
  </MiuLayer>;
}

type ActionProps=Direction&{size:number;animate:boolean;flourish?:number;room?:boolean;cueKey?:string;allowCue?:boolean};
export const DjMiu=memo(function DjMiu({beat,beats,...props}:ActionProps&{beat?:DjBeat;beats?:MiuBeatSource}){
  const webRoom=Platform.OS==='web'&&!!props.room;
  const talking=props.animate&&props.action==='speaking';
  const voice=useVoice(beat,talking&&!webRoom,beats);
  return <Scene {...props} voice={voice} webBeat={webRoom?beat:undefined} webBeats={webRoom?beats:undefined}/>;
});
const stillCycle={phase:0,beat:0,sway:0,press:0,tip:0,blink:0};
const Scene=memo(function Scene({size,animate,action,expression,flourish,room=false,cueKey='',allowCue=true,voice,webBeat,webBeats}:
  ActionProps&{voice:Voice;webBeat?:DjBeat;webBeats?:MiuBeatSource}){
  const unit=size/176,brief=flourish!==undefined;
  const root=useRef<View>(null);
  const [clock]=useState(()=>new Animated.Value(0)),[accent]=useState(()=>new Animated.Value(0));
  const {current:seen}=useRef({key:''});
  const p=target({action,expression});
  const webRoom=Platform.OS==='web'&&room, nativeRoom=room&&!webRoom;
  const mark=room?action+':'+cueKey:brief?action+':'+flourish:'';
  const plan=room?roomCue(action):undefined;
  useLayoutEffect(()=>{
    if(webRoom)return;
    const previous=seen.key;
    if(nativeRoom){
      seen.key=mark;
      clock.setValue(0);
      if(!animate||!allowCue||!plan||previous===mark||!previous&&action!=='preparing')return;
      const gesture=playhead(clock,plan.ms);
      gesture.start();
      return ()=>gesture.stop();
    }
    clock.setValue(0);
    if(!animate||brief&&previous===mark)return;
    seen.key=mark;
    // The legacy rig is still used outside Chat (player and settings).
    const turn=playhead(clock,brief?1350:4200);
    const loop=brief?turn:Animated.loop(turn);
    loop.start();
    return ()=>loop.stop();
  },[animate,allowCue,brief,mark,clock,seen,plan,nativeRoom,webRoom]);
  useRoomMiuCue(root,webRoom,animate&&allowCue,action,mark,unit);
  useRoomMiuSpeech(root,webRoom&&action==='speaking',animate,webBeats,webBeat);
  useLayoutEffect(()=>{
    if(room)return;
    accent.setValue(0);
    if(!animate||brief||!(action==='complete'||action==='listening'))return;
    const nod=playhead(accent,620);nod.start();
    return ()=>nod.stop();
  },[action,accent,animate,brief,room]);
  const easePose=animate&&!webRoom&&allowCue,settle=room?djRoomTiming.material:undefined;
  const tilt=usePose(p.angle,easePose,settle),bob=usePose(p.y,easePose,settle);
  const gaze=usePose(p.look,easePose,settle),drop=usePose(p.lift,easePose,settle);
  const hand=usePose(p.hand,easePose,settle),grip=usePose(p.grip,easePose,settle);
  const cycle=useMemo(()=>room||!animate?(select:(p:typeof stillCycle)=>number)=>select(stillCycle):motionTrack(clock,t=>{
    const phase=t*2*Math.PI;
    const beat=Math.sin(phase*(brief?1:3));
    const sway=Math.sin(phase*(brief?1:2));
    const press=brief?(ease(t,.01,.18)-ease(t,.18,.41)):0;
    const tip=brief?(ease(t,.22,.45)-ease(t,.45,.8)):0;
    const blink=brief?ease(t,.62,.69)-ease(t,.72,.81):ease(t,.61,.635)-ease(t,.643,.68);
    return {phase,beat,sway,press,tip,blink};
  },72),[room,animate,clock,brief]);
  const phrase=useMemo(()=>nativeRoom&&animate&&allowCue&&plan?motionTrack(clock,t=>roomPose(plan,t),28):
    (read:(p:DeskPose)=>number)=>read(neutralDesk),[nativeRoom,animate,allowCue,plan,clock]);
  const nod=room||!animate?0:accent.interpolate({inputRange:[0,.33,.58,1],outputRange:[0,1,.52,0]});
  const scan=action==='search'||action==='checking'||action==='read'||action==='fitting';
  // A stalled stream parks the jaw. The room animation is not an audio
  // waveform, a confidence signal, or a reconstruction of provider work.
  const release=voice.envelope.interpolate({inputRange:[0,.14,.34,.62,.82,1],outputRange:[0,.8,1,.82,.42,0]});
  const jaw=p.mic&&!webRoom&&animate?times(times(release,voice.power),room?1:cycle(s=>.64-.36*Math.cos(s.phase*21))):0;
  const move:HeadMotion={
    tilt:sum(tilt,sum(cycle(s=>2.9*s.sway+4.6*p.play*s.beat+s.press*8-s.tip*6),sum(times(nod,action==='listening'?-3:0),phrase(s=>s.turn)))),
    bob:sum(bob,sum(cycle(s=>2.45*s.sway+2*p.play*s.beat+3*s.press-2*s.tip),sum(times(nod,action==='complete'?5:-2),phrase(s=>s.lift)))),
    gaze:sum(gaze,sum(cycle(s=>(scan?2.7:.65)*s.beat+3*s.press-2*s.tip),phrase(s=>s.gaze))),
    drop:sum(drop,cycle(s=>(action==='read'?1.3:0)*s.sway+3*s.press)),
    aperture:times(cycle(s=>1-.96*s.blink),phrase(s=>s.eyes)),jaw,round:p.mic&&animate&&!webRoom?voice.width:1,
  };
  const sweep=cycle(s=>s.beat),trim=cycle(s=>p.align*(4+4*s.beat));
  const claw=sum(times(grip,-21),sum(trim,cycle(s=>(p.play*7+p.grip*8)*s.beat)));
  const lift=sum(times(hand,-1),cycle(s=>-p.play*3*s.beat-11*s.tip+s.press*2));
  const markSize=cycle(s=>1+.13*s.beat);
  const prop=room?"miu-room-prop":undefined;
  return <View ref={root} pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
    testID={'dj-miu-'+action} style={{width:size,height:size*154/176,flexShrink:0}}>
    <Body unit={unit}/>
    <Head unit={unit} pose={p} move={move} room={room}/>
    <Deck unit={unit} room={room} separateLabel={webRoom&&animate&&!!plan?.frames.some(f=>f.pose.disk)}
      angle={room?phrase(s=>s.disk):p.play?times(sweep,p.play*77):0}/>
    {action==='waiting'?(room?<MiuLayer testID={prop} unit={unit} x={146} y={27} w={26} h={26}
      dx={phrase(s=>s.propX)} dy={phrase(s=>s.propY)} opacity={phrase(s=>s.lamp)}>
      <Circle cx={146} cy={27} r={8} stroke={honey} strokeWidth={1.6} fill="none" opacity={.8}/>
      <Circle cx={146} cy={27} r={3.8} fill={cream}/>
    </MiuLayer>:[0,1,2].map(n=><MiuLayer key={n} unit={unit} x={137+n*10} y={27} w={12} h={12}
      dy={cycle(s=>-3.6*Math.sin(s.phase*4-n))} opacity={cycle(s=>.7+.29*Math.sin(s.phase*4-n))}>
      <Circle cx={137+n*10} cy={27} r={4} fill={honey}/>
    </MiuLayer>)):action==='search'?<MiuLayer testID={prop} unit={unit} x={62} y={87} w={80} h={80}
      dx={sum(times(sweep,8),phrase(s=>s.propX))} dy={sum(cycle(s=>-2*s.sway),phrase(s=>s.propY))} angle={phrase(s=>s.propTurn)}>
      <Gesture action={action}/>
    </MiuLayer>:action!=='idle'&&action!=='listening'&&(!(action==='complete'||action==='speaking')||
      expression==='surprised'||expression==='thoughtful'||expression==='curious')?
      <MiuLayer testID={prop} unit={unit} x={147} y={27} w={48} h={48}
        dx={sum(times(sweep,2),phrase(s=>s.propX))} dy={sum(cycle(s=>-2*s.sway),phrase(s=>s.propY))}
        angle={!room&&animate&&action==='schedule'?clock.interpolate({inputRange:[0,1],outputRange:[0,360]}):sum(times(sweep,8),phrase(s=>s.propTurn))}>
        <Gesture action={action} expression={expression}/>
      </MiuLayer>:null}
    <Paw unit={unit} x={54} testID={room?"miu-room-left":undefined}
      dx={sum(claw,phrase(s=>s.leftX))} dy={sum(sum(lift,times(grip,-7)),phrase(s=>s.leftY))}/>
    <Paw unit={unit} x={122} testID={room?"miu-room-right":undefined} dx={sum(sum(times(trim,-1),times(sweep,-6*p.play)),phrase(s=>s.rightX))}
      dy={sum(sum(times(hand,-.36),cycle(s=>p.play*2*s.beat-3*s.tip)),phrase(s=>s.rightY))}/>
    {(p.heart||p.star)?<MiuLayer unit={unit} x={149} y={27} w={46} h={48} sx={markSize} sy={markSize}>
      {p.heart?<Path transform="translate(149 28)" opacity={p.heart}
        d="M0 11C-30 -4 -7 -21 0 -9C9 -21 29 -4 0 11" fill="#FC8178" stroke="#FFD3B4" strokeWidth={2}/>:null}
      {p.star?<G opacity={p.star} fill={cream}>
        <Path d={shine} transform="translate(149 25) scale(1.25)"/>
        <Path d={shine} transform="translate(161 40) scale(.6)"/>
      </G>:null}
    </MiuLayer>:null}
    {size>90&&<MiuLayer unit={unit} x={88} y={36} w={174} h={40} opacity={cycle(s=>.85+.15*s.sway)}>
      <G fill={honey}>
        <Path d={shine} transform="translate(21 32) scale(.82)"/>
        <Path d={shine} transform="translate(8 46) scale(.4)"/>
        {action==='idle'&&<Path d={shine} transform="translate(155 36) scale(.62)"/>}
      </G>
    </MiuLayer>}
  </View>;
});

// A contact shot has one timeline shared by the head, its traveling paw
// and the actual UI object. The right paw and arm are above that object.
export type Reach={lean:number;gaze:number;press:number;blink:number;x:number;y:number};
export function MiuAtDesk<T extends Reach>({unit,x,y,track,travel=10,look=.9,scale=1}:{
  unit:number;x:number;y:number;track:Track<T>;travel?:number;look?:number;scale?:number;
}){
  const k=unit*scale;
  const move:HeadMotion={
    tilt:track(p=>p.lean*9-p.press*4),bob:track(p=>4*p.press-2*p.lean),
    gaze:track(p=>p.gaze*3.7),drop:track(p=>p.gaze*2.5*look),
    aperture:track(p=>1-.96*p.blink),
  };
  return <Animated.View pointerEvents="none" style={{position:'absolute',left:x*unit,top:y*unit,width:k*176,height:k*154,
    transform:[{translateX:track(p=>unit*travel*p.lean)}]}}>
    <Body unit={k}/><Head unit={k} pose={rest} move={move}/>
    <Deck unit={k} angle={0}/><Paw unit={k} x={54} dy={track(p=>-4*p.lean)}/>
  </Animated.View>;
}

export function MiuReach<T extends Reach>({unit,track,x=112,y=133}:{unit:number;track:Track<T>;x?:number;y?:number}){
  // Two overlapping centred pieces keep both endpoints registered,
  // including at high text zoom or if JS is busy writing the receipt.
  return <>
    <MiuLayer unit={unit} x={x} y={y} w={110} h={30}
      dx={track(p=>(p.x-x)/2)} dy={track(p=>(p.y-y)/2)}
      sx={track(p=>Math.max(.08,Math.hypot(p.x-x,p.y-y)/100))}
      angle={track(p=>Math.atan2(p.y-y,p.x-x)*180/Math.PI)}>
      <Rect x={x-50} y={y-10} width={100} height={20} rx={9} fill={ink}/>
    </MiuLayer>
    <Paw unit={unit} x={120} dx={track(p=>p.x-120)} dy={track(p=>p.y-132)}/>
  </>;
}
